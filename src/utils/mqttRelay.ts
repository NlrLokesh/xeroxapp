import { SimplePool, type SubCloser } from 'nostr-tools/pool';
import { finalizeEvent, generateSecretKey, type Event } from 'nostr-tools/pure';
import type { CustomerOrder, CustomerOrderPhoto } from '../types';

const NOSTR_RELAYS = [
  'wss://nos.lol',
  'wss://relay.damus.io',
  'wss://relay.primal.net',
];

const NOSTR_APP_KIND = 30078;
const ORDER_LOOKBACK_SEC = 3 * 60 * 60; // 3 hours store-and-forward window
const ORDER_TTL_SEC = 4 * 60 * 60;
const CHUNK_RAW_BYTES = 26 * 1024; // ~35 KB encrypted base64 per Nostr event (<128 KB relay limit)
const SEEN_IDS_KEY_PREFIX = 'xerox_relay_seen_';
const LOCAL_CHANNEL_PREFIX = 'xerox_point_local_v3_';

interface RelayTags {
  roomTag: string;
  presenceTag: string;
  ackTag: string;
}

type DecryptedEnvelope =
  | {
      v: 3;
      kind: 'chunk';
      orderId: string;
      index: number;
      total: number;
      data: string;
    }
  | {
      v: 3;
      kind: 'ack';
      orderId: string;
      at: number;
    }
  | {
      v: 3;
      kind: 'presence';
      at: number;
    };

interface PendingChunkGroup {
  total: number;
  chunks: Map<number, Uint8Array>;
  updatedAt: number;
}

type LocalChannelMessage =
  | { type: 'order'; order: CustomerOrder }
  | { type: 'ack'; orderId: string }
  | { type: 'ping'; at: number };

const pendingChunkGroups = new Map<string, PendingChunkGroup>();

function hexFromBytes(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const sliceSize = 8192;
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const slice = bytes.subarray(i, i + sliceSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function fnvHex32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function deriveRelayTags(roomId: string, secretKey: string): Promise<RelayTags> {
  const seed = `xerox-point-v3:${roomId}:${secretKey}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
    const hash = hexFromBytes(new Uint8Array(digest));
    return {
      roomTag: `xp3-o-${hash.slice(0, 24)}`,
      presenceTag: `xp3-p-${hash.slice(24, 48)}`,
      ackTag: `xp3-a-${hash.slice(40, 64)}`,
    };
  }
  const f1 = fnvHex32(seed);
  const f2 = fnvHex32(`${seed}:p`);
  const f3 = fnvHex32(`${seed}:a`);
  return {
    roomTag: `xp3-o-${f1}${f2}`,
    presenceTag: `xp3-p-${f2}${f3}`,
    ackTag: `xp3-a-${f3}${f1}`,
  };
}

async function deriveAesKey(secretKey: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const raw = new TextEncoder().encode(`xerox-aes-v3:${secretKey}`);
  const hash = await crypto.subtle.digest('SHA-256', raw);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

function xorFallback(data: Uint8Array, secretKey: string): Uint8Array {
  const keyBytes = new TextEncoder().encode(secretKey || 'xerox');
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 1) {
    out[i] = data[i] ^ keyBytes[i % keyBytes.length] ^ ((i * 31) & 0xff);
  }
  return out;
}

async function encryptBytes(plaintext: Uint8Array, secretKey: string): Promise<Uint8Array> {
  const aesKey = await deriveAesKey(secretKey);
  if (!aesKey) {
    const marker = new Uint8Array(1 + plaintext.length);
    marker[0] = 0x58; // 'X' XOR fallback marker
    marker.set(xorFallback(plaintext, secretKey), 1);
    return marker;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const copy = new Uint8Array(plaintext.length);
  copy.set(plaintext);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, copy.buffer);
  const out = new Uint8Array(1 + iv.length + encrypted.byteLength);
  out[0] = 0x41; // 'A' AES-GCM marker
  out.set(iv, 1);
  out.set(new Uint8Array(encrypted), 13);
  return out;
}

async function decryptBytes(payload: Uint8Array, secretKey: string): Promise<Uint8Array> {
  if (payload.length < 2) {
    throw new Error('Encrypted payload too short');
  }
  if (payload[0] === 0x58) {
    return xorFallback(payload.subarray(1), secretKey);
  }
  if (payload[0] !== 0x41 || payload.length < 15) {
    throw new Error('Invalid encrypted payload format');
  }
  const aesKey = await deriveAesKey(secretKey);
  if (!aesKey) {
    throw new Error('WebCrypto subtle not available to decrypt payload');
  }
  const iv = new Uint8Array(12);
  iv.set(payload.subarray(1, 13));
  const cipher = new Uint8Array(payload.length - 13);
  cipher.set(payload.subarray(13));
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    cipher.buffer,
  );
  return new Uint8Array(plainBuffer);
}

async function encryptEnvelope(envelope: DecryptedEnvelope, secretKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(envelope));
  const encrypted = await encryptBytes(bytes, secretKey);
  return uint8ToBase64(encrypted);
}

async function decryptEnvelope(
  contentBase64: string,
  secretKey: string,
): Promise<DecryptedEnvelope | null> {
  try {
    const encrypted = base64ToUint8(contentBase64);
    const plain = await decryptBytes(encrypted, secretKey);
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as DecryptedEnvelope;
    if (!parsed || parsed.v !== 3) return null;
    return parsed;
  } catch {
    return null;
  }
}

function seenStorageKey(roomId: string): string {
  return `${SEEN_IDS_KEY_PREFIX}${roomId}`;
}

function loadSeenIds(roomId: string): Set<string> {
  try {
    const raw = localStorage.getItem(seenStorageKey(roomId));
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function saveSeenId(roomId: string, orderId: string): void {
  try {
    const seen = loadSeenIds(roomId);
    seen.add(orderId);
    const trimmed = Array.from(seen).slice(-200);
    localStorage.setItem(seenStorageKey(roomId), JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

function openLocalChannel(roomId: string): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(`${LOCAL_CHANNEL_PREFIX}${roomId}`);
  } catch {
    return null;
  }
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error(`Unable to read file: ${file.name}`));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error(`Failed reading ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function prepareImageForOrder(file: File): Promise<CustomerOrderPhoto> {
  const isStandardWebImage =
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    /\.(jpe?g|png|webp)$/i.test(file.name);

  // Preserve exact original pixels for files <= 1.5 MB so there is zero quality loss
  if (isStandardWebImage && file.size > 0 && file.size <= 1.5 * 1024 * 1024) {
    const dataUrl = await readDataUrl(file);
    return {
      id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name || `photo-${Date.now()}.jpg`,
      dataUrl,
      fileSize: file.size,
      type: 'image',
    };
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 2480; // ~300 DPI A4 crisp print quality
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        resolve({
          id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || `photo-${Date.now()}.jpg`,
          dataUrl,
          fileSize: Math.round((dataUrl.length * 3) / 4),
          type: 'image',
        });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unable to read image: ${file.name}`));
    };
    img.src = objectUrl;
  });
}

async function readPdfForOrder(file: File): Promise<CustomerOrderPhoto> {
  const dataUrl = await readDataUrl(file);
  return {
    id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name || `document-${Date.now()}.pdf`,
    dataUrl,
    fileSize: file.size,
    type: 'pdf',
  };
}

export async function prepareCustomerFiles(files: File[]): Promise<CustomerOrderPhoto[]> {
  const results: CustomerOrderPhoto[] = [];
  for (const file of files) {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      if (file.size > 8 * 1024 * 1024) {
        throw new Error(`"${file.name}" is larger than 8 MB. Use WhatsApp for very large PDFs.`);
      }
      results.push(await readPdfForOrder(file));
    } else if (
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name)
    ) {
      results.push(await prepareImageForOrder(file));
    }
  }
  return results;
}

function pruneStalePendingChunks(): void {
  const cutoff = Date.now() - ORDER_LOOKBACK_SEC * 1000;
  for (const [key, group] of pendingChunkGroups.entries()) {
    if (group.updatedAt < cutoff) {
      pendingChunkGroups.delete(key);
    }
  }
}

async function publishToAnyRelay(
  pool: SimplePool,
  event: Event,
  timeoutMs = 10000,
): Promise<boolean> {
  const attempts = pool.publish(NOSTR_RELAYS, event);
  if (attempts.length === 0) return false;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let rejections = 0;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, timeoutMs);

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };

    for (const attempt of attempts) {
      attempt.then(
        () => finish(true),
        () => {
          rejections += 1;
          if (rejections >= attempts.length) {
            finish(false);
          }
        },
      );
    }
  });
}

function createSignedEvent(
  dTag: string,
  topicTag: string,
  content: string,
  ttlSec: number,
): Event {
  const nowSec = Math.floor(Date.now() / 1000);
  const sk = generateSecretKey();
  return finalizeEvent(
    {
      kind: NOSTR_APP_KIND,
      created_at: nowSec,
      tags: [
        ['d', dTag],
        ['t', topicTag],
        ['expiration', String(nowSec + ttlSec)],
      ],
      content,
    },
    sk,
  );
}

async function consumeOrderChunkEvent(
  ev: Event,
  roomId: string,
  secretKey: string,
  seenOrderIds: Set<string>,
  onCompleteOrder: (order: CustomerOrder) => void,
): Promise<void> {
  const envelope = await decryptEnvelope(ev.content, secretKey);
  if (!envelope || envelope.kind !== 'chunk') return;

  const { orderId, index, total, data } = envelope;
  if (!orderId || total <= 0 || index < 0 || index >= total) return;
  if (seenOrderIds.has(orderId)) return;

  const chunkKey = `${roomId}:${orderId}`;
  let group = pendingChunkGroups.get(chunkKey);
  if (!group || group.total !== total) {
    group = { total, chunks: new Map(), updatedAt: Date.now() };
    pendingChunkGroups.set(chunkKey, group);
  }
  group.updatedAt = Date.now();
  if (!group.chunks.has(index)) {
    group.chunks.set(index, base64ToUint8(data));
  }

  if (group.chunks.size < total) return;

  // Assemble ordered chunks
  let totalBytes = 0;
  for (let i = 0; i < total; i += 1) {
    const part = group.chunks.get(i);
    if (!part) return;
    totalBytes += part.length;
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < total; i += 1) {
    const part = group.chunks.get(i)!;
    combined.set(part, offset);
    offset += part.length;
  }

  pendingChunkGroups.delete(chunkKey);
  pruneStalePendingChunks();

  try {
    const order = JSON.parse(new TextDecoder().decode(combined)) as CustomerOrder;
    if (!order || order.id !== orderId || !Array.isArray(order.photos)) return;
    if (seenOrderIds.has(order.id)) return;
    seenOrderIds.add(order.id);
    saveSeenId(roomId, order.id);
    onCompleteOrder(order);
  } catch {
    // ignore malformed order JSON
  }
}

export interface SendOrderProgress {
  percent: number;
  label: string;
}

export async function sendCustomerOrder(params: {
  roomId: string;
  secretKey: string;
  customerName: string;
  copies: number;
  photos: CustomerOrderPhoto[];
  onProgress?: (p: SendOrderProgress) => void;
}): Promise<{ orderId: string; confirmedByShop: boolean }> {
  const { roomId, secretKey, customerName, copies, photos, onProgress } = params;
  const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const order: CustomerOrder = {
    id: orderId,
    customerName: customerName.trim(),
    copies: Math.max(1, copies),
    photos,
    createdAt: Date.now(),
    read: false,
  };

  onProgress?.({ percent: 8, label: 'Encrypting documents...' });

  const tags = await deriveRelayTags(roomId, secretKey);
  const rawBytes = new TextEncoder().encode(JSON.stringify(order));
  const totalChunks = Math.max(1, Math.ceil(rawBytes.length / CHUNK_RAW_BYTES));

  // Mirror immediately on same-browser tabs via BroadcastChannel
  let localConfirmed = false;
  const channel = openLocalChannel(roomId);
  const waitForLocalAck = new Promise<void>((resolve) => {
    if (!channel) return;
    channel.onmessage = (e: MessageEvent<LocalChannelMessage>) => {
      if (e.data?.type === 'ack' && e.data.orderId === orderId) {
        localConfirmed = true;
        resolve();
      }
    };
    channel.postMessage({ type: 'order', order } satisfies LocalChannelMessage);
  });

  const pool = new SimplePool({ enablePing: false, enableReconnect: false });
  let ackSub: SubCloser | null = null;
  let relayConfirmed = false;

  try {
    // Listen for live ACK while uploading chunks
    const nowSec = Math.floor(Date.now() / 1000);
    let resolveAckWait!: () => void;
    const ackPromise = new Promise<void>((resolve) => {
      resolveAckWait = resolve;
    });

    ackSub = pool.subscribe(
      NOSTR_RELAYS,
      {
        kinds: [NOSTR_APP_KIND],
        '#t': [tags.ackTag],
        since: nowSec - 15,
      },
      {
        onevent: async (ev) => {
          const env = await decryptEnvelope(ev.content, secretKey);
          if (env?.kind === 'ack' && env.orderId === orderId) {
            relayConfirmed = true;
            resolveAckWait();
          }
        },
      },
    );

    let publishedCount = 0;
    const BATCH_SIZE = 4;
    for (let batchStart = 0; batchStart < totalChunks; batchStart += BATCH_SIZE) {
      const batchEnd = Math.min(totalChunks, batchStart + BATCH_SIZE);
      const batchIndices: number[] = [];
      for (let idx = batchStart; idx < batchEnd; idx += 1) {
        batchIndices.push(idx);
      }

      const results = await Promise.all(
        batchIndices.map(async (i) => {
          const start = i * CHUNK_RAW_BYTES;
          const end = Math.min(rawBytes.length, start + CHUNK_RAW_BYTES);
          const slice = rawBytes.subarray(start, end);
          const encryptedContent = await encryptEnvelope(
            {
              v: 3,
              kind: 'chunk',
              orderId,
              index: i,
              total: totalChunks,
              data: uint8ToBase64(slice),
            },
            secretKey,
          );

          const ev = createSignedEvent(
            `${orderId}:${i}`,
            tags.roomTag,
            encryptedContent,
            ORDER_TTL_SEC,
          );

          return publishToAnyRelay(pool, ev, 12000);
        }),
      );

      if (results.some((ok) => !ok)) {
        throw new Error(
          'Could not reach relay servers. Check mobile internet and tap Send again.',
        );
      }

      publishedCount += results.length;
      const pct = Math.min(90, 15 + Math.round((publishedCount / totalChunks) * 75));
      onProgress?.({
        percent: pct,
        label:
          totalChunks > 1
            ? `Sending part ${publishedCount} of ${totalChunks}...`
            : 'Uploading to counter...',
      });
    }

    onProgress?.({ percent: 94, label: 'Confirming with counter...' });

    // Wait briefly (up to 1.8s) to see if shopkeeper app is already open and ACKs live
    await Promise.race([
      ackPromise,
      waitForLocalAck,
      new Promise<void>((resolve) => setTimeout(resolve, 1800)),
    ]);

    onProgress?.({ percent: 100, label: 'Delivered' });
    return {
      orderId,
      confirmedByShop: relayConfirmed || localConfirmed,
    };
  } finally {
    try {
      ackSub?.close();
    } catch {
      // ignore
    }
    try {
      pool.destroy();
    } catch {
      // ignore
    }
    channel?.close();
  }
}

export function watchShopPresence(
  roomId: string,
  secretKey: string,
  onOnlineChange: (online: boolean) => void,
): () => void {
  let disposed = false;
  let lastPingAt = 0;
  let sub: SubCloser | null = null;
  let pool: SimplePool | null = null;
  const channel = openLocalChannel(roomId);

  const markAlive = (at: number) => {
    if (disposed) return;
    if (Date.now() - at < 90000 && at >= lastPingAt) {
      lastPingAt = at;
      onOnlineChange(true);
    }
  };

  if (channel) {
    channel.onmessage = (e: MessageEvent<LocalChannelMessage>) => {
      if (e.data?.type === 'ping') {
        markAlive(e.data.at);
      }
    };
  }

  const handlePresenceEvent = async (ev: Event) => {
    const env = await decryptEnvelope(ev.content, secretKey);
    if (env?.kind === 'presence') {
      markAlive(env.at);
    }
  };

  void (async () => {
    const tags = await deriveRelayTags(roomId, secretKey);
    if (disposed) return;

    pool = new SimplePool({ enablePing: true, enableReconnect: true });
    const sinceSec = Math.floor(Date.now() / 1000) - 90;

    sub = pool.subscribe(
      NOSTR_RELAYS,
      {
        kinds: [NOSTR_APP_KIND],
        '#t': [tags.presenceTag],
        since: sinceSec,
        limit: 5,
      },
      {
        onevent: (ev) => {
          void handlePresenceEvent(ev);
        },
      },
    );

    try {
      const existing = await pool.querySync(
        NOSTR_RELAYS,
        {
          kinds: [NOSTR_APP_KIND],
          '#t': [tags.presenceTag],
          since: sinceSec,
          limit: 5,
        },
        { maxWait: 4000 },
      );
      for (const ev of existing) {
        await handlePresenceEvent(ev);
      }
    } catch {
      // ignore initial query failure
    }
  })();

  const stalenessTimer = window.setInterval(() => {
    if (lastPingAt > 0 && Date.now() - lastPingAt > 95000) {
      onOnlineChange(false);
    }
  }, 10000);

  return () => {
    disposed = true;
    window.clearInterval(stalenessTimer);
    channel?.close();
    try {
      sub?.close();
    } catch {
      // ignore
    }
    try {
      pool?.destroy();
    } catch {
      // ignore
    }
  };
}

export async function pullShopOrdersOnce(
  roomId: string,
  secretKey: string,
  onOrder: (order: CustomerOrder) => void,
): Promise<boolean> {
  const tags = await deriveRelayTags(roomId, secretKey);
  const seenOrderIds = loadSeenIds(roomId);
  const pool = new SimplePool({ enablePing: false, enableReconnect: false });
  const channel = openLocalChannel(roomId);

  try {
    const sinceSec = Math.floor(Date.now() / 1000) - ORDER_LOOKBACK_SEC;
    const events = await pool.querySync(
      NOSTR_RELAYS,
      {
        kinds: [NOSTR_APP_KIND],
        '#t': [tags.roomTag],
        since: sinceSec,
        limit: 500,
      },
      { maxWait: 6000 },
    );

    const anyConnected = Array.from(pool.listConnectionStatus().values()).some(Boolean);
    const ackQueue: string[] = [];

    for (const ev of events) {
      await consumeOrderChunkEvent(ev, roomId, secretKey, seenOrderIds, (order) => {
        onOrder(order);
        ackQueue.push(order.id);
      });
    }

    for (const orderId of ackQueue) {
      channel?.postMessage({ type: 'ack', orderId } satisfies LocalChannelMessage);
      const ackContent = await encryptEnvelope(
        { v: 3, kind: 'ack', orderId, at: Date.now() },
        secretKey,
      );
      const ackEv = createSignedEvent(`ack:${orderId}`, tags.ackTag, ackContent, 600);
      void publishToAnyRelay(pool, ackEv, 4000);
    }

    return anyConnected || events.length > 0;
  } catch {
    return false;
  } finally {
    try {
      pool.destroy();
    } catch {
      // ignore
    }
    channel?.close();
  }
}

export function startShopRelayListener(params: {
  roomId: string;
  secretKey: string;
  onOrder: (order: CustomerOrder) => void;
  onStatusChange?: (online: boolean) => void;
}): () => void {
  const { roomId, secretKey, onOrder, onStatusChange } = params;
  let disposed = false;
  let sub: SubCloser | null = null;
  let pool: SimplePool | null = null;
  let tags: RelayTags | null = null;
  const seenEventIds = new Set<string>();
  const seenOrderIds = loadSeenIds(roomId);
  const channel = openLocalChannel(roomId);

  const updateConnectionStatus = () => {
    if (disposed || !pool) return;
    const anyConnected = Array.from(pool.listConnectionStatus().values()).some(Boolean);
    onStatusChange?.(anyConnected);
  };

  const emitAckForOrder = async (orderId: string) => {
    channel?.postMessage({ type: 'ack', orderId } satisfies LocalChannelMessage);
    if (!pool || !tags || disposed) return;
    try {
      const ackContent = await encryptEnvelope(
        { v: 3, kind: 'ack', orderId, at: Date.now() },
        secretKey,
      );
      const ackEv = createSignedEvent(`ack:${orderId}`, tags.ackTag, ackContent, 600);
      await publishToAnyRelay(pool, ackEv, 4000);
    } catch {
      // ignore ACK failures
    }
  };

  const acceptOrder = (order: CustomerOrder, sendAck: boolean) => {
    if (disposed) return;
    if (seenOrderIds.has(order.id)) return;
    seenOrderIds.add(order.id);
    saveSeenId(roomId, order.id);
    onOrder(order);
    if (sendAck) {
      void emitAckForOrder(order.id);
    }
  };

  const handleRelayEvent = async (ev: Event) => {
    if (disposed || seenEventIds.has(ev.id)) return;
    seenEventIds.add(ev.id);
    await consumeOrderChunkEvent(ev, roomId, secretKey, seenOrderIds, (order) => {
      if (disposed) return;
      onOrder(order);
      void emitAckForOrder(order.id);
    });
  };

  const publishPresence = async () => {
    if (disposed || !pool || !tags) return;
    channel?.postMessage({ type: 'ping', at: Date.now() } satisfies LocalChannelMessage);
    try {
      const pingContent = await encryptEnvelope(
        { v: 3, kind: 'presence', at: Date.now() },
        secretKey,
      );
      const dTag = `ping:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
      const pingEv = createSignedEvent(dTag, tags.presenceTag, pingContent, 120);
      await publishToAnyRelay(pool, pingEv, 4000);
    } catch {
      // ignore presence ping errors
    }
  };

  const fetchMissedOrders = async () => {
    if (disposed || !pool || !tags) return;
    try {
      const sinceSec = Math.floor(Date.now() / 1000) - ORDER_LOOKBACK_SEC;
      const events = await pool.querySync(
        NOSTR_RELAYS,
        {
          kinds: [NOSTR_APP_KIND],
          '#t': [tags.roomTag],
          since: sinceSec,
          limit: 500,
        },
        { maxWait: 5000 },
      );
      for (const ev of events) {
        await handleRelayEvent(ev);
      }
      updateConnectionStatus();
    } catch {
      updateConnectionStatus();
    }
  };

  if (channel) {
    channel.onmessage = (e: MessageEvent<LocalChannelMessage>) => {
      if (e.data?.type === 'order' && e.data.order) {
        acceptOrder(e.data.order, true);
      }
    };
  }

  void (async () => {
    tags = await deriveRelayTags(roomId, secretKey);
    if (disposed) return;

    pool = new SimplePool({ enablePing: true, enableReconnect: true });
    const sinceSec = Math.floor(Date.now() / 1000) - ORDER_LOOKBACK_SEC;

    sub = pool.subscribe(
      NOSTR_RELAYS,
      {
        kinds: [NOSTR_APP_KIND],
        '#t': [tags.roomTag],
        since: sinceSec,
        limit: 500,
      },
      {
        onevent: (ev) => {
          void handleRelayEvent(ev);
        },
        oneose: () => {
          updateConnectionStatus();
          void publishPresence();
        },
      },
    );

    // Fetch stored missed events cleanly on startup & verify connection state
    await fetchMissedOrders();
    void publishPresence();
  })();

  const syncTimer = window.setInterval(() => {
    updateConnectionStatus();
    void fetchMissedOrders();
  }, 15000);

  const presenceTimer = window.setInterval(() => {
    void publishPresence();
  }, 35000);

  const handleWake = () => {
    if (document.visibilityState === 'hidden') return;
    void fetchMissedOrders();
    void publishPresence();
  };

  window.addEventListener('focus', handleWake);
  window.addEventListener('online', handleWake);
  document.addEventListener('visibilitychange', handleWake);

  return () => {
    disposed = true;
    onStatusChange?.(false);
    window.clearInterval(syncTimer);
    window.clearInterval(presenceTimer);
    window.removeEventListener('focus', handleWake);
    window.removeEventListener('online', handleWake);
    document.removeEventListener('visibilitychange', handleWake);
    channel?.close();
    try {
      sub?.close();
    } catch {
      // ignore
    }
    try {
      pool?.destroy();
    } catch {
      // ignore
    }
  };
}
