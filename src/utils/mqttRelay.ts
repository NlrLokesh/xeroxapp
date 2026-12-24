import type { CustomerOrder, CustomerOrderPhoto } from '../types';
import { generateId } from './helpers';
import { renderPdfToImages } from './pdfUtils';

const BROKER_URLS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const CHUNK_BYTE_LIMIT = 64 * 1024; // 64 KB per encrypted MQTT packet
const KEEPALIVE_SEC = 25;

// ============================================================
// End-to-End AES-256-GCM Encryption (uses QR secretKey)
// ============================================================

async function deriveAesKey(secretKey: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const enc = new TextEncoder().encode(secretKey);
  const hash = await crypto.subtle.digest('SHA-256', enc);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function xorFallback(data: Uint8Array, secretKey: string): Uint8Array {
  let seed = 2166136261;
  for (let i = 0; i < secretKey.length; i++) {
    seed ^= secretKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  const out = new Uint8Array(data.length);
  let state = seed || 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    out[i] = data[i] ^ (state & 0xff);
  }
  return out;
}

async function encryptBytes(plain: Uint8Array, secretKey: string): Promise<Uint8Array> {
  const key = await deriveAesKey(secretKey);
  if (!key) {
    const xored = xorFallback(plain, secretKey);
    const out = new Uint8Array(1 + xored.length);
    out[0] = 0x00; // fallback marker (non-secure HTTP LAN only)
    out.set(xored, 1);
    return out;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain.buffer.slice(plain.byteOffset, plain.byteOffset + plain.byteLength) as ArrayBuffer)
  );
  const out = new Uint8Array(1 + 12 + cipher.length);
  out[0] = 0x01; // AES-GCM marker
  out.set(iv, 1);
  out.set(cipher, 13);
  return out;
}

async function decryptBytes(payload: Uint8Array, secretKey: string): Promise<Uint8Array> {
  if (payload.length < 2) throw new Error('Empty payload');
  if (payload[0] === 0x00) {
    return xorFallback(payload.subarray(1), secretKey);
  }
  if (payload[0] !== 0x01 || payload.length < 14) {
    throw new Error('Invalid encrypted frame');
  }
  const key = await deriveAesKey(secretKey);
  if (!key) throw new Error('WebCrypto required to decrypt customer order');
  const iv = payload.subarray(1, 13);
  const cipher = payload.subarray(13);
  const ivCopy = new Uint8Array(iv.length);
  ivCopy.set(iv);
  const cipherCopy = new Uint8Array(cipher.length);
  cipherCopy.set(cipher);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivCopy }, key, cipherCopy);
  return new Uint8Array(plain);
}

// ============================================================
// Minimal Zero-Dependency MQTT 3.1.1 over WSS Binary Client
// ============================================================

function encodeVarInt(len: number): number[] {
  const out: number[] = [];
  let x = len;
  do {
    let b = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) b |= 0x80;
    out.push(b);
  } while (x > 0);
  return out;
}

function encodeUtf8Field(str: string): Uint8Array {
  const body = new TextEncoder().encode(str);
  const out = new Uint8Array(2 + body.length);
  out[0] = (body.length >> 8) & 0xff;
  out[1] = body.length & 0xff;
  out.set(body, 2);
  return out;
}

function buildPacket(firstByte: number, parts: Uint8Array[]): Uint8Array {
  const remLen = parts.reduce((sum, p) => sum + p.length, 0);
  const lenBytes = encodeVarInt(remLen);
  const out = new Uint8Array(1 + lenBytes.length + remLen);
  out[0] = firstByte;
  out.set(lenBytes, 1);
  let pos = 1 + lenBytes.length;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

interface ParsedMessage {
  topic: string;
  payload: Uint8Array;
  retain: boolean;
}

class MiniMqttClient {
  private ws: WebSocket | null = null;
  private rxBuf: Uint8Array = new Uint8Array(0);
  private nextPacketId = 1;
  private pubWaiters = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
  private subWaiters = new Map<number, () => void>();
  private pingTimer: number | null = null;
  private closed = false;

  onMessage: ((msg: ParsedMessage) => void) | null = null;
  onClose: (() => void) | null = null;

  private allocPacketId(): number {
    const id = this.nextPacketId;
    this.nextPacketId = id >= 65535 ? 1 : id + 1;
    return id;
  }

  async connect(timeoutMs = 7000): Promise<void> {
    let lastError: Error = new Error('Unable to connect to relay');
    for (const url of BROKER_URLS) {
      if (this.closed) throw new Error('Client closed');
      try {
        await this.connectSingle(url, timeoutMs);
        return;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw lastError;
  }

  private connectSingle(url: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url, 'mqtt');
      ws.binaryType = 'arraybuffer';

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch { /* ignore */ }
          reject(new Error(`Timeout connecting to ${url}`));
        }
      }, timeoutMs);

      ws.onopen = () => {
        this.ws = ws;
        const clientId = `xp_${generateId()}${Math.random().toString(36).slice(2, 6)}`.slice(0, 22);
        const varHdr = new Uint8Array([
          0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // "MQTT"
          0x04, // protocol level 4 (3.1.1)
          0x02, // Clean session
          (KEEPALIVE_SEC >> 8) & 0xff,
          KEEPALIVE_SEC & 0xff,
        ]);
        ws.send(buildPacket(0x10, [varHdr, encodeUtf8Field(clientId)]));
      };

      ws.onmessage = (event) => {
        const chunk = new Uint8Array(event.data as ArrayBuffer);
        const merged = new Uint8Array(this.rxBuf.length + chunk.length);
        merged.set(this.rxBuf, 0);
        merged.set(chunk, this.rxBuf.length);
        this.rxBuf = merged;

        this.drainPackets((connOk, errMsg) => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            if (connOk) {
              this.startPing();
              resolve();
            } else {
              try { ws.close(); } catch { /* ignore */ }
              reject(new Error(errMsg || 'MQTT CONNACK rejected'));
            }
          }
        });
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error(`WebSocket error on ${url}`));
        }
      };

      ws.onclose = () => {
        this.stopPing();
        for (const [, w] of this.pubWaiters) {
          w.reject(new Error('Relay connection closed'));
        }
        this.pubWaiters.clear();
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error(`Closed before CONNACK on ${url}`));
        } else {
          this.ws = null;
          if (!this.closed) this.onClose?.();
        }
      };
    });
  }

  private drainPackets(onConnAck?: (ok: boolean, msg?: string) => void) {
    while (this.rxBuf.length >= 2) {
      let mult = 1;
      let remLen = 0;
      let idx = 1;
      let incomplete = false;

      while (idx <= 4) {
        if (idx >= this.rxBuf.length) {
          incomplete = true;
          break;
        }
        const byte = this.rxBuf[idx++];
        remLen += (byte & 127) * mult;
        if ((byte & 128) === 0) break;
        mult *= 128;
      }
      if (incomplete || this.rxBuf.length < idx + remLen) break;

      const headerByte = this.rxBuf[0];
      const body = this.rxBuf.subarray(idx, idx + remLen);
      this.rxBuf = this.rxBuf.subarray(idx + remLen);

      const type = (headerByte >> 4) & 0x0f;
      if (type === 2) {
        // CONNACK
        const code = body[1] ?? 1;
        onConnAck?.(code === 0, code === 0 ? undefined : `CONNACK code ${code}`);
      } else if (type === 3) {
        // PUBLISH
        const qos = (headerByte >> 1) & 0x03;
        const retain = (headerByte & 0x01) === 1;
        if (body.length < 2) continue;
        const topicLen = (body[0] << 8) | body[1];
        let pos = 2 + topicLen;
        if (pos > body.length) continue;
        const topic = new TextDecoder().decode(body.subarray(2, pos));
        if (qos > 0) {
          if (pos + 2 > body.length) continue;
          const pid = (body[pos] << 8) | body[pos + 1];
          pos += 2;
          // Acknowledge QoS 1
          this.ws?.send(new Uint8Array([0x40, 0x02, (pid >> 8) & 0xff, pid & 0xff]));
        }
        const payload = body.subarray(pos);
        this.onMessage?.({ topic, payload, retain });
      } else if (type === 4) {
        // PUBACK
        if (body.length >= 2) {
          const pid = (body[0] << 8) | body[1];
          const w = this.pubWaiters.get(pid);
          if (w) {
            this.pubWaiters.delete(pid);
            w.resolve();
          }
        }
      } else if (type === 9) {
        // SUBACK
        if (body.length >= 2) {
          const pid = (body[0] << 8) | body[1];
          const cb = this.subWaiters.get(pid);
          if (cb) {
            this.subWaiters.delete(pid);
            cb();
          }
        }
      }
    }
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(new Uint8Array([0xc0, 0x00]));
      }
    }, 18000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  subscribe(topic: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Not connected'));
        return;
      }
      const pid = this.allocPacketId();
      const pidBytes = new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]);
      const qosByte = new Uint8Array([0x01]);
      this.subWaiters.set(pid, resolve);
      this.ws.send(buildPacket(0x82, [pidBytes, encodeUtf8Field(topic), qosByte]));
      window.setTimeout(() => {
        if (this.subWaiters.has(pid)) {
          this.subWaiters.delete(pid);
          resolve();
        }
      }, 4000);
    });
  }

  publish(topic: string, payload: Uint8Array, options: { qos?: 0 | 1; retain?: boolean } = {}): Promise<void> {
    const qos = options.qos ?? 1;
    const retain = options.retain ?? false;
    const firstByte = 0x30 | (qos << 1) | (retain ? 1 : 0);

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Relay offline'));
    }

    if (qos === 0) {
      this.ws.send(buildPacket(firstByte, [encodeUtf8Field(topic), payload]));
      return Promise.resolve();
    }

    const pid = this.allocPacketId();
    const pidBytes = new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]);
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (this.pubWaiters.has(pid)) {
          this.pubWaiters.delete(pid);
          reject(new Error('Relay PUBACK timeout'));
        }
      }, 12000);
      this.pubWaiters.set(pid, {
        resolve: () => {
          window.clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          window.clearTimeout(timer);
          reject(err);
        },
      });
      this.ws!.send(buildPacket(firstByte, [encodeUtf8Field(topic), pidBytes, payload]));
    });
  }

  close() {
    this.closed = true;
    this.stopPing();
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(new Uint8Array([0xe0, 0x00])); // DISCONNECT
      }
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }
}

// ============================================================
// Customer Image / PDF Preparation (crisp & fast transfer)
// ============================================================

async function compressImageForOrder(file: File): Promise<CustomerOrderPhoto> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Invalid image ${file.name}`));
    el.src = dataUrl;
  });

  const maxSide = 2000;
  let w = img.naturalWidth || 1000;
  let h = img.naturalHeight || 1400;
  if (w > maxSide || h > maxSide) {
    const ratio = Math.min(maxSide / w, maxSide / h);
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const compressed = canvas.toDataURL('image/jpeg', 0.86);
  const approxSize = Math.round((compressed.length * 3) / 4);
  return {
    id: generateId(),
    name: file.name,
    dataUrl: compressed,
    fileSize: approxSize,
    type: 'image',
  };
}

export async function prepareCustomerFiles(files: File[]): Promise<CustomerOrderPhoto[]> {
  const photos: CustomerOrderPhoto[] = [];
  for (const file of files) {
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const rendered = await renderPdfToImages(file, 1.6);
      for (const rp of rendered) {
        photos.push({
          id: generateId(),
          name: rendered.length > 1 ? `${file.name} (p${rp.pageIndex + 1})` : file.name,
          dataUrl: rp.dataUrl,
          fileSize: Math.round((rp.dataUrl.length * 3) / 4),
          type: 'pdf',
        });
      }
    } else if (file.type.startsWith('image/')) {
      photos.push(await compressImageForOrder(file));
    }
  }
  return photos;
}

// ============================================================
// Customer Sender: Send Encrypted Order to Counter Xerox App
// ============================================================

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
  const orderId = `xp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const order: CustomerOrder = {
    id: orderId,
    customerName: customerName.trim(),
    copies: Math.max(1, copies),
    photos,
    createdAt: Date.now(),
    read: false,
  };

  onProgress?.({ percent: 8, label: 'Encrypting documents locally…' });
  const rawJson = new TextEncoder().encode(JSON.stringify(order));

  // Mirror over BroadcastChannel for instant same-browser testing
  let confirmedByShop = false;
  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(`xerox-point-${roomId}`);
      bc.onmessage = (e) => {
        if (e.data?.type === 'ack' && e.data?.orderId === orderId) {
          confirmedByShop = true;
        }
      };
      bc.postMessage({ type: 'order', order });
    }
  } catch {
    // ignore BroadcastChannel failures
  }

  // Split into encrypted chunks and publish over WSS MQTT with retain=true
  // (The Shopkeeper app deletes every retained packet the instant it saves the order)
  const totalChunks = Math.max(1, Math.ceil(rawJson.length / CHUNK_BYTE_LIMIT));
  const client = new MiniMqttClient();

  try {
    onProgress?.({ percent: 15, label: 'Connecting to counter relay…' });
    await client.connect();

    client.onMessage = ({ topic }) => {
      if (topic === `xp1/${roomId}/ack/${orderId}`) {
        confirmedByShop = true;
      }
    };
    await client.subscribe(`xp1/${roomId}/ack/${orderId}`);

    for (let i = 0; i < totalChunks; i++) {
      const slice = rawJson.subarray(i * CHUNK_BYTE_LIMIT, Math.min(rawJson.length, (i + 1) * CHUNK_BYTE_LIMIT));
      const encChunk = await encryptBytes(slice, secretKey);
      await client.publish(`xp1/${roomId}/c/${orderId}/${i}`, encChunk, { qos: 1, retain: true });
      const pct = 20 + Math.round(((i + 1) / totalChunks) * 65);
      onProgress?.({ percent: pct, label: `Sending packet ${i + 1} of ${totalChunks}…` });
    }

    const manifest = new TextEncoder().encode(
      JSON.stringify({ orderId, totalChunks, createdAt: order.createdAt })
    );
    const encManifest = await encryptBytes(manifest, secretKey);
    await client.publish(`xp1/${roomId}/m/${orderId}`, encManifest, { qos: 1, retain: true });
    onProgress?.({ percent: 94, label: 'Confirming with Xerox Editor counter…' });

    // Wait briefly (up to 3.5s) to catch instant shopkeeper ACK if online right now
    const waitStart = Date.now();
    while (!confirmedByShop && Date.now() - waitStart < 3500) {
      await new Promise(r => window.setTimeout(r, 200));
    }

    onProgress?.({
      percent: 100,
      label: confirmedByShop ? 'Received by Xerox Counter!' : 'Queued securely for counter pickup!',
    });
    return { orderId, confirmedByShop };
  } finally {
    client.close();
    bc?.close();
  }
}

/**
 * Checks whether the shopkeeper's Xerox Editor counter app sent a recent heartbeat.
 */
export function watchShopPresence(
  roomId: string,
  onOnlineChange: (online: boolean) => void
): () => void {
  let stopped = false;
  let client: MiniMqttClient | null = null;
  let bc: BroadcastChannel | null = null;
  let lastSeen = 0;

  const checkTimer = window.setInterval(() => {
    onOnlineChange(lastSeen > 0 && Date.now() - lastSeen < 55000);
  }, 5000);

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(`xerox-point-${roomId}`);
      bc.onmessage = (e) => {
        if (e.data?.type === 'ping') {
          lastSeen = Date.now();
          onOnlineChange(true);
        }
      };
      bc.postMessage({ type: 'who' });
    }
  } catch {
    // ignore
  }

  (async () => {
    const c = new MiniMqttClient();
    client = c;
    c.onMessage = ({ topic, payload }) => {
      if (topic === `xp1/${roomId}/ping` && payload.length > 0) {
        try {
          const ts = Number(new TextDecoder().decode(payload));
          if (!Number.isNaN(ts) && Date.now() - ts < 55000) {
            lastSeen = ts;
            onOnlineChange(true);
          }
        } catch {
          // ignore
        }
      }
    };
    try {
      await c.connect(6000);
      if (stopped) {
        c.close();
        return;
      }
      await c.subscribe(`xp1/${roomId}/ping`);
    } catch {
      onOnlineChange(false);
    }
  })();

  return () => {
    stopped = true;
    window.clearInterval(checkTimer);
    client?.close();
    bc?.close();
  };
}

// ============================================================
// Shopkeeper Listener: Receives Encrypted Orders into Inbox
// ============================================================

export function startShopRelayListener(params: {
  roomId: string;
  secretKey: string;
  onOrder: (order: CustomerOrder) => void;
  onStatusChange?: (online: boolean) => void;
}): () => void {
  const { roomId, secretKey, onOrder, onStatusChange } = params;
  let stopped = false;
  let client: MiniMqttClient | null = null;
  let pingTimer: number | null = null;
  let reconnectTimer: number | null = null;

  const pendingOrders = new Map<
    string,
    {
      totalChunks?: number;
      chunks: Map<number, Uint8Array>;
      assembling?: boolean;
    }
  >();

  const deliveredIds = new Set<string>();

  const tryAssemble = async (orderId: string, activeClient: MiniMqttClient) => {
    const entry = pendingOrders.get(orderId);
    if (!entry || entry.assembling || typeof entry.totalChunks !== 'number') return;
    if (entry.chunks.size < entry.totalChunks) return;
    entry.assembling = true;

    try {
      const plainParts: Uint8Array[] = [];
      let totalLen = 0;
      for (let i = 0; i < entry.totalChunks; i++) {
        const enc = entry.chunks.get(i);
        if (!enc) {
          entry.assembling = false;
          return;
        }
        const dec = await decryptBytes(enc, secretKey);
        plainParts.push(dec);
        totalLen += dec.length;
      }

      const joined = new Uint8Array(totalLen);
      let pos = 0;
      for (const part of plainParts) {
        joined.set(part, pos);
        pos += part.length;
      }

      const parsed = JSON.parse(new TextDecoder().decode(joined)) as CustomerOrder;
      pendingOrders.delete(orderId);

      if (!deliveredIds.has(orderId)) {
        deliveredIds.add(orderId);
        onOrder({ ...parsed, read: false });
      }

      // Confirm receipt to customer and wipe retained packets from public broker immediately
      const empty = new Uint8Array(0);
      await activeClient.publish(`xp1/${roomId}/ack/${orderId}`, new Uint8Array([1]), { qos: 1, retain: false }).catch(() => {});
      await activeClient.publish(`xp1/${roomId}/m/${orderId}`, empty, { qos: 1, retain: true }).catch(() => {});
      for (let i = 0; i < entry.totalChunks; i++) {
        await activeClient.publish(`xp1/${roomId}/c/${orderId}/${i}`, empty, { qos: 1, retain: true }).catch(() => {});
      }
    } catch {
      // Mismatched secretKey or corrupted packet: drop cleanly
      pendingOrders.delete(orderId);
    }
  };

  // BroadcastChannel listener for same-browser / local testing
  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(`xerox-point-${roomId}`);
      bc.onmessage = (e) => {
        if (e.data?.type === 'order' && e.data?.order) {
          const order = e.data.order as CustomerOrder;
          if (!deliveredIds.has(order.id)) {
            deliveredIds.add(order.id);
            onOrder({ ...order, read: false });
          }
          bc?.postMessage({ type: 'ack', orderId: order.id });
        } else if (e.data?.type === 'who') {
          bc?.postMessage({ type: 'ping' });
        }
      };
      bc.postMessage({ type: 'ping' });
    }
  } catch {
    // ignore
  }

  const connectAndListen = async () => {
    if (stopped) return;
    const c = new MiniMqttClient();
    client = c;

    c.onMessage = ({ topic, payload }) => {
      if (payload.length === 0) return; // retained deletion marker
      const prefix = `xp1/${roomId}/`;
      if (!topic.startsWith(prefix)) return;
      const rest = topic.slice(prefix.length);

      if (rest.startsWith('c/')) {
        // c/{orderId}/{index}
        const parts = rest.split('/');
        const orderId = parts[1];
        const idx = Number(parts[2]);
        if (!orderId || Number.isNaN(idx)) return;
        const entry = pendingOrders.get(orderId) ?? { chunks: new Map<number, Uint8Array>() };
        entry.chunks.set(idx, payload);
        pendingOrders.set(orderId, entry);
        void tryAssemble(orderId, c);
      } else if (rest.startsWith('m/')) {
        // m/{orderId}
        const orderId = rest.slice(2);
        if (!orderId) return;
        (async () => {
          try {
            const plain = await decryptBytes(payload, secretKey);
            const meta = JSON.parse(new TextDecoder().decode(plain)) as { totalChunks: number };
            const entry = pendingOrders.get(orderId) ?? { chunks: new Map<number, Uint8Array>() };
            entry.totalChunks = meta.totalChunks;
            pendingOrders.set(orderId, entry);
            await tryAssemble(orderId, c);
          } catch {
            // ignore packets encrypted with a different key
          }
        })();
      }
    };

    c.onClose = () => {
      onStatusChange?.(false);
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!stopped) {
        reconnectTimer = window.setTimeout(connectAndListen, 4000);
      }
    };

    try {
      await c.connect(7000);
      if (stopped) {
        c.close();
        return;
      }
      await c.subscribe(`xp1/${roomId}/c/#`);
      await c.subscribe(`xp1/${roomId}/m/#`);
      onStatusChange?.(true);

      const sendPing = () => {
        const tsBytes = new TextEncoder().encode(String(Date.now()));
        void c.publish(`xp1/${roomId}/ping`, tsBytes, { qos: 0, retain: true }).catch(() => {});
      };
      sendPing();
      pingTimer = window.setInterval(sendPing, 22000);
    } catch {
      onStatusChange?.(false);
      if (!stopped) {
        reconnectTimer = window.setTimeout(connectAndListen, 6000);
      }
    }
  };

  void connectAndListen();

  const onVis = () => {
    if (document.visibilityState === 'visible' && !stopped) {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (!client) {
        void connectAndListen();
      }
    }
  };
  document.addEventListener('visibilitychange', onVis);

  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    if (pingTimer !== null) window.clearInterval(pingTimer);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    client?.close();
    bc?.close();
    onStatusChange?.(false);
  };
}
