import { openDB, type IDBPDatabase } from 'idb';
import { CustomerOrder, DocumentPage, PrinterInfo, RecentDocument, SavedPrinter, ShopConfig } from '../types';

const DB_NAME = 'xerox-editor-db';
const DB_VERSION = 2;
const STORE_TEMP = 'temp_pages';
const STORE_RECENT = 'recent_docs';
const STORE_ORDERS = 'incoming_orders';
const SAVED_PRINTERS_KEY = 'xerox-editor-saved-printers';
const SHOP_CONFIG_KEY = 'xerox-editor-shop-config';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_TEMP)) {
          db.createObjectStore(STORE_TEMP, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_RECENT)) {
          db.createObjectStore(STORE_RECENT, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ORDERS)) {
          db.createObjectStore(STORE_ORDERS, { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

function stripFile(page: DocumentPage): Omit<DocumentPage, 'file'> {
  const { file: _file, ...rest } = page;
  return rest;
}

export async function saveTempPages(pages: DocumentPage[]): Promise<void> {
  try {
    const db = await getDb();
    const tx = db.transaction(STORE_TEMP, 'readwrite');
    await tx.store.clear();
    for (let i = 0; i < pages.length; i++) {
      await tx.store.put({ ...stripFile(pages[i]), order: i });
    }
    await tx.done;
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function loadTempPages(): Promise<DocumentPage[]> {
  try {
    const db = await getDb();
    const items = await db.getAll(STORE_TEMP);
    items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return items.map(({ order: _o, ...page }) => page as DocumentPage);
  } catch {
    return [];
  }
}

export async function clearTempDocuments(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear(STORE_TEMP);
  } catch {
    // ignore
  }
}

export async function saveRecentDocument(pages: DocumentPage[]): Promise<void> {
  if (pages.length === 0) return;
  try {
    const db = await getDb();
    const first = pages[0];
    const docId = pages.map(p => p.id).join('_').slice(0, 48);
    const totalSize = pages.reduce((acc, p) => acc + (p.fileSize || 0), 0);
    const recent: RecentDocument = {
      id: docId,
      name: pages.length > 1 ? `${first.fileName} (+${pages.length - 1})` : first.fileName,
      pageCount: pages.length,
      sizeBytes: totalSize,
      thumbnailDataUrl: first.dataUrl,
      updatedAt: Date.now(),
      pages: pages.map(stripFile),
    };

    const all = await getRecentDocuments();
    // Keep at most 8 recent items
    const filtered = all.filter(d => d.id !== recent.id).slice(0, 7);
    const tx = db.transaction(STORE_RECENT, 'readwrite');
    await tx.store.clear();
    await tx.store.put(recent);
    for (const item of filtered) {
      await tx.store.put(item);
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function getRecentDocuments(): Promise<RecentDocument[]> {
  try {
    const db = await getDb();
    const docs: RecentDocument[] = await db.getAll(STORE_RECENT);
    return docs.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function clearRecentHistory(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear(STORE_RECENT);
  } catch {
    // ignore
  }
}

export async function getStorageSummary(): Promise<{
  usedBytes: number;
  quotaBytes: number;
  tempCount: number;
  recentCount: number;
  settingsBytes: number;
}> {
  let usedBytes = 0;
  let quotaBytes = 0;
  try {
    if ('storage' in navigator && 'estimate' in navigator.storage) {
      const est = await navigator.storage.estimate();
      usedBytes = est.usage ?? 0;
      quotaBytes = est.quota ?? 0;
    }
  } catch {
    // ignore
  }

  let tempCount = 0;
  let recentCount = 0;
  try {
    const db = await getDb();
    tempCount = await db.count(STORE_TEMP);
    recentCount = await db.count(STORE_RECENT);
  } catch {
    // ignore
  }

  const settingsStr = localStorage.getItem('xerox-editor-settings') || '';
  const settingsBytes = new Blob([settingsStr]).size;

  return { usedBytes, quotaBytes, tempCount, recentCount, settingsBytes };
}

export function loadSavedPrinters(): SavedPrinter[] {
  try {
    const raw = localStorage.getItem(SAVED_PRINTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SavedPrinter[])
      .filter(p => p && typeof p.id === 'string' && p.connectionType !== 'system-print')
      .sort((a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0));
  } catch {
    return [];
  }
}

export function upsertSavedPrinter(printer: PrinterInfo): SavedPrinter[] {
  if (printer.connectionType === 'system-print') {
    return loadSavedPrinters();
  }
  const saved: SavedPrinter = {
    ...printer,
    // Never persist live 'ready' state across sessions; live probing verifies connection
    status: 'detected',
    lastConnectedAt: Date.now(),
  };
  const existing = loadSavedPrinters().filter(p => p.id !== saved.id);
  const next = [saved, ...existing].slice(0, 10);
  try {
    localStorage.setItem(SAVED_PRINTERS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return next;
}

export function deleteSavedPrinter(printerId: string): SavedPrinter[] {
  const next = loadSavedPrinters().filter(p => p.id !== printerId);
  try {
    localStorage.setItem(SAVED_PRINTERS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

// ============================================================
// Shop Counter QR & Customer Incoming Orders
// ============================================================

function randomToken(length: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export const DEFAULT_SHOP_WHATSAPP = '919550347976';
export const DEFAULT_SHOP_ROOM_ID = 'xp919550347976';
export const DEFAULT_SHOP_SECRET_KEY = 'xp-shared-key-919550347976';

export function normalizeWhatsAppDigits(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.length === 10 ? `91${digits}` : digits;
}

export function createFreshShopConfig(overrides?: Partial<ShopConfig>): ShopConfig {
  const useCustom = Boolean(overrides?.customRoom);
  return {
    roomId: useCustom ? randomToken(8).toLowerCase() : DEFAULT_SHOP_ROOM_ID,
    secretKey: useCustom ? randomToken(16) : DEFAULT_SHOP_SECRET_KEY,
    shopName: overrides?.shopName ?? 'XEROX POINT',
    whatsappNumber: overrides?.whatsappNumber ?? DEFAULT_SHOP_WHATSAPP,
    enabled: overrides?.enabled ?? true,
    customRoom: useCustom,
  };
}

export function loadShopConfig(): ShopConfig {
  try {
    const raw = localStorage.getItem(SHOP_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ShopConfig>;
      if (parsed.roomId && parsed.secretKey) {
        // Migrate prior random per-install rooms (not explicitly customized) to the shared
        // counter room so both Counter QR and direct /send links reach the shop automatically.
        const isLegacyAutoRoom = !parsed.customRoom && parsed.roomId !== DEFAULT_SHOP_ROOM_ID;
        const cfg: ShopConfig = {
          roomId: isLegacyAutoRoom ? DEFAULT_SHOP_ROOM_ID : parsed.roomId,
          secretKey: isLegacyAutoRoom ? DEFAULT_SHOP_SECRET_KEY : parsed.secretKey,
          shopName: parsed.shopName || 'XEROX POINT',
          whatsappNumber: parsed.whatsappNumber || DEFAULT_SHOP_WHATSAPP,
          enabled: parsed.enabled ?? true,
          customRoom: Boolean(parsed.customRoom),
        };
        if (isLegacyAutoRoom) {
          saveShopConfig(cfg);
        }
        return cfg;
      }
    }
  } catch {
    // ignore
  }
  const fresh = createFreshShopConfig();
  saveShopConfig(fresh);
  return fresh;
}

export function saveShopConfig(cfg: ShopConfig): void {
  try {
    localStorage.setItem(SHOP_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function buildCustomerPortalUrl(cfg: ShopConfig): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const params = new URLSearchParams();
  params.set('r', cfg.roomId);
  params.set('k', cfg.secretKey);
  if (cfg.shopName && cfg.shopName !== 'XEROX POINT') {
    params.set('s', cfg.shopName);
  }
  const cleanWa = normalizeWhatsAppDigits(cfg.whatsappNumber || DEFAULT_SHOP_WHATSAPP);
  if (cleanWa) {
    params.set('w', cleanWa);
  }
  return `${window.location.origin}${normalizedBase}send?${params.toString()}`;
}

export async function saveIncomingOrder(order: CustomerOrder): Promise<void> {
  try {
    const db = await getDb();
    await db.put(STORE_ORDERS, order);
    // Keep up to 25 most recent customer orders
    const all: CustomerOrder[] = await db.getAll(STORE_ORDERS);
    if (all.length > 25) {
      all.sort((a, b) => b.createdAt - a.createdAt);
      const tx = db.transaction(STORE_ORDERS, 'readwrite');
      for (const stale of all.slice(25)) {
        await tx.store.delete(stale.id);
      }
      await tx.done;
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function sortIncomingOrders(list: CustomerOrder[]): CustomerOrder[] {
  return [...list].sort(
    (a, b) => Number(Boolean(a.read)) - Number(Boolean(b.read)) || b.createdAt - a.createdAt,
  );
}

export async function getIncomingOrders(): Promise<CustomerOrder[]> {
  try {
    const db = await getDb();
    const list: CustomerOrder[] = await db.getAll(STORE_ORDERS);
    return sortIncomingOrders(list);
  } catch {
    return [];
  }
}

export async function markIncomingOrderRead(id: string): Promise<void> {
  try {
    const db = await getDb();
    const order: CustomerOrder | undefined = await db.get(STORE_ORDERS, id);
    if (order && !order.read) {
      await db.put(STORE_ORDERS, { ...order, read: true });
    }
  } catch {
    // ignore
  }
}

export async function deleteIncomingOrder(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete(STORE_ORDERS, id);
  } catch {
    // ignore
  }
}

export async function clearOpenedIncomingOrders(): Promise<void> {
  try {
    const db = await getDb();
    const list: CustomerOrder[] = await db.getAll(STORE_ORDERS);
    const tx = db.transaction(STORE_ORDERS, 'readwrite');
    for (const order of list) {
      if (order.read) {
        await tx.store.delete(order.id);
      }
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function clearIncomingOrders(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear(STORE_ORDERS);
  } catch {
    // ignore
  }
}
