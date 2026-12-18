import { openDB, type IDBPDatabase } from 'idb';
import { DocumentPage, PrinterInfo, RecentDocument, SavedPrinter } from '../types';

const DB_NAME = 'xerox-editor-db';
const DB_VERSION = 1;
const STORE_TEMP = 'temp_pages';
const STORE_RECENT = 'recent_docs';
const SAVED_PRINTERS_KEY = 'xerox-editor-saved-printers';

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
