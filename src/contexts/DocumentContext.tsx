import React, { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import {
  CustomerOrder,
  DocumentPage,
  PrintSettings,
  PrinterInfo,
  RecentDocument,
  SavedPrinter,
  ShopConfig,
  DEFAULT_PRINT_SETTINGS,
  DEFAULT_ENHANCEMENTS,
} from '../types';
import { generateId, fileToDataUrl } from '../utils/helpers';
import { renderPdfToImages } from '../utils/pdfUtils';
import { applyEnhancements } from '../utils/imageProcessing';
import {
  saveTempPages,
  clearTempDocuments,
  saveRecentDocument,
  getRecentDocuments,
  clearRecentHistory,
  loadSavedPrinters,
  upsertSavedPrinter,
  deleteSavedPrinter,
  loadShopConfig,
  saveShopConfig,
  createFreshShopConfig,
  saveIncomingOrder,
  getIncomingOrders,
  sortIncomingOrders,
  markIncomingOrderRead,
  deleteIncomingOrder,
  clearOpenedIncomingOrders,
  clearIncomingOrders,
} from '../utils/storage';
import { pullShopOrdersOnce, startShopRelayListener } from '../utils/mqttRelay';
import { playIncomingOrderBell, primeNotificationAudio } from '../utils/notificationSound';
import {
  probeWebUsbPrinter,
  type WebUsbConnectionEvent,
  type WebUsbNavigator,
} from '../utils/webUsbPrinter';
import { useSettings } from './SettingsContext';

interface DocumentContextType {
  pages: DocumentPage[];
  currentPageIndex: number;
  printSettings: PrintSettings;
  connectedPrinter: PrinterInfo | null;
  savedPrinters: SavedPrinter[];
  recentDocuments: RecentDocument[];
  shopConfig: ShopConfig;
  incomingOrders: CustomerOrder[];
  activeCustomerName: string | null;
  relayOnline: boolean;
  addFiles: (files: File[]) => Promise<void>;
  removePage: (id: string) => void;
  movePage: (fromIndex: number, toIndex: number) => void;
  updatePage: (id: string, updates: Partial<DocumentPage>) => void;
  setCurrentPageIndex: (index: number) => void;
  updatePrintSettings: (updates: Partial<PrintSettings>) => void;
  resetPrintSettingsToDefaults: () => void;
  setConnectedPrinter: (printer: PrinterInfo | null) => void;
  savePrinter: (printer: PrinterInfo) => void;
  removeSavedPrinter: (printerId: string) => void;
  updateShopConfig: (updates: Partial<ShopConfig>) => void;
  regenerateShopRoom: () => void;
  openIncomingOrder: (order: CustomerOrder) => Promise<void>;
  removeIncomingOrder: (orderId: string) => Promise<void>;
  clearOpenedOrders: () => Promise<void>;
  clearAllOrders: () => Promise<void>;
  syncIncomingOrders: () => Promise<boolean>;
  clearAll: () => Promise<void>;
  clearRecent: () => Promise<void>;
  loadRecentDoc: (doc: RecentDocument) => void;
  refreshRecent: () => Promise<void>;
}

const DocumentContext = createContext<DocumentContextType | null>(null);

export function DocumentProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [recentDocuments, setRecentDocuments] = useState<RecentDocument[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const buildDefaultsPrintSettings = useCallback((): PrintSettings => ({
    ...DEFAULT_PRINT_SETTINGS,
    paperSize: settings.defaults.paperSize,
    orientation: settings.defaults.orientation,
    copies: settings.defaults.copies,
    colorMode: settings.defaults.colorMode,
    scaling: settings.defaults.scalingMode,
    printSides: settings.defaults.printSides,
  }), [settings.defaults]);

  const [printSettings, setPrintSettings] = useState<PrintSettings>(buildDefaultsPrintSettings);
  const [connectedPrinter, setConnectedPrinterState] = useState<PrinterInfo | null>(null);
  const [savedPrinters, setSavedPrinters] = useState<SavedPrinter[]>(() => loadSavedPrinters());
  const [shopConfig, setShopConfig] = useState<ShopConfig>(() => loadShopConfig());
  const [incomingOrders, setIncomingOrders] = useState<CustomerOrder[]>([]);
  const [activeCustomerName, setActiveCustomerName] = useState<string | null>(null);
  const [relayOnline, setRelayOnline] = useState(false);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());

  const updateShopConfig = useCallback((updates: Partial<ShopConfig>) => {
    setShopConfig(prev => {
      const next = { ...prev, ...updates };
      saveShopConfig(next);
      return next;
    });
  }, []);

  const regenerateShopRoom = useCallback(() => {
    setShopConfig(prev => {
      const next = createFreshShopConfig({
        shopName: prev.shopName,
        whatsappNumber: prev.whatsappNumber,
        enabled: prev.enabled,
        customRoom: true,
      });
      saveShopConfig(next);
      return next;
    });
  }, []);

  const ingestIncomingOrder = useCallback((order: CustomerOrder) => {
    const isBrandNew = !knownOrderIdsRef.current.has(order.id);
    knownOrderIdsRef.current.add(order.id);
    void saveIncomingOrder(order);
    setIncomingOrders(prev => {
      const existing = prev.find(o => o.id === order.id);
      const merged: CustomerOrder = existing?.read ? { ...order, read: true } : order;
      const rest = prev.filter(o => o.id !== order.id);
      return sortIncomingOrders([merged, ...rest]).slice(0, 25);
    });
    if (isBrandNew) {
      void playIncomingOrderBell();
    }
  }, []);

  const savePrinter = useCallback((printer: PrinterInfo) => {
    setSavedPrinters(upsertSavedPrinter(printer));
  }, []);

  const removeSavedPrinter = useCallback((printerId: string) => {
    setSavedPrinters(deleteSavedPrinter(printerId));
  }, []);

  const setConnectedPrinter = useCallback((printer: PrinterInfo | null) => {
    setConnectedPrinterState(printer);
    if (
      printer &&
      printer.connectionType !== 'system-print' &&
      (printer.status === 'ready' || printer.status === 'detected')
    ) {
      setSavedPrinters(upsertSavedPrinter(printer));
    }
  }, []);

  // Auto-connect any already-authorized & plugged-in saved WebUSB printer on startup or USB attach,
  // and clear the active tick if it is physically unplugged.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('usb' in navigator)) return;
    const usb = (navigator as unknown as WebUsbNavigator).usb;
    let active = true;

    const tryAutoConnect = async (candidateDevices?: WebUsbConnectionEvent['device'][]) => {
      try {
        const knownSavedIds = new Set(loadSavedPrinters().map(p => p.id));
        if (knownSavedIds.size === 0) return;
        const devices = candidateDevices ?? await usb.getDevices();
        const match = devices.find(d => knownSavedIds.has(`webusb-${d.vendorId}-${d.productId}`));
        if (!match || !active) return;
        const probed = await probeWebUsbPrinter(match);
        if (!active) return;
        setConnectedPrinterState(prev => (prev && prev.id !== probed.id && prev.status === 'ready' ? prev : probed));
        setSavedPrinters(upsertSavedPrinter(probed));
      } catch {
        // Ignore transient USB probe errors during background auto-connect
      }
    };

    tryAutoConnect();

    const handleConnect = (event: WebUsbConnectionEvent) => {
      void tryAutoConnect([event.device]);
    };
    const handleDisconnect = (event: WebUsbConnectionEvent) => {
      const disconnectedId = `webusb-${event.device.vendorId}-${event.device.productId}`;
      setConnectedPrinterState(prev => (prev?.id === disconnectedId ? null : prev));
    };

    usb.addEventListener('connect', handleConnect);
    usb.addEventListener('disconnect', handleDisconnect);
    return () => {
      active = false;
      usb.removeEventListener('connect', handleConnect);
      usb.removeEventListener('disconnect', handleDisconnect);
    };
  }, []);

  // Unlock Web Audio reception bell on first user interaction
  useEffect(() => primeNotificationAudio(), []);

  // Hydrate recent docs & customer orders from IndexedDB; always start fresh with no stale active selection
  useEffect(() => {
    let active = true;
    (async () => {
      const [recent, orders] = await Promise.all([
        getRecentDocuments(),
        getIncomingOrders(),
        clearTempDocuments(),
      ]);
      if (!active) return;
      for (const existingOrder of orders) {
        knownOrderIdsRef.current.add(existingOrder.id);
      }
      setRecentDocuments(recent);
      setIncomingOrders(orders);
      setHydrated(true);
    })();
    return () => { active = false; };
  }, []);

  // Listen for customer orders sent from the scannable QR Customer Portal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (/\/send\/?$/.test(window.location.pathname)) return;
    if (!shopConfig.enabled || !shopConfig.roomId || !shopConfig.secretKey) {
      setRelayOnline(false);
      return;
    }

    return startShopRelayListener({
      roomId: shopConfig.roomId,
      secretKey: shopConfig.secretKey,
      onStatusChange: setRelayOnline,
      onOrder: ingestIncomingOrder,
    });
  }, [shopConfig.enabled, shopConfig.roomId, shopConfig.secretKey, ingestIncomingOrder]);

  // Sync print settings defaults when user changes Category G defaults (if no document yet or explicit reset)
  useEffect(() => {
    setPrintSettings(prev => ({
      ...prev,
      paperSize: settings.defaults.paperSize,
      orientation: settings.defaults.orientation,
      copies: settings.defaults.copies,
      colorMode: settings.defaults.colorMode,
      scaling: settings.defaults.scalingMode,
      printSides: settings.defaults.printSides,
    }));
  }, [settings.defaults]);

  // Persist temp pages whenever pages change after initial hydration
  useEffect(() => {
    if (!hydrated) return;
    saveTempPages(pages);
  }, [pages, hydrated]);

  const refreshRecent = useCallback(async () => {
    const recent = await getRecentDocuments();
    setRecentDocuments(recent);
  }, []);

  const addFiles = useCallback(async (files: File[]) => {
    const newPages: DocumentPage[] = [];
    const preset = settings.defaults.defaultEnhancementPreset;

    for (const file of files) {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const originalPdfDataUrl = await fileToDataUrl(file);
        const renderedPages = await renderPdfToImages(file);
        for (const rp of renderedPages) {
          const baseEnh = { ...DEFAULT_ENHANCEMENTS, fadedRecovery: preset };
          const dataUrl = preset !== 'none'
            ? await applyEnhancements(rp.dataUrl, baseEnh)
            : rp.dataUrl;
          newPages.push({
            id: generateId(),
            fileName: renderedPages.length > 1
              ? `${file.name} (Page ${rp.pageIndex + 1})`
              : file.name,
            fileSize: file.size,
            file,
            type: 'pdf',
            pageIndex: rp.pageIndex,
            pdfPageCount: rp.totalPages,
            dataUrl,
            originalDataUrl: rp.dataUrl,
            originalPdfDataUrl,
            enhancements: baseEnh,
            rotation: 0,
            width: rp.width,
            height: rp.height,
          });
        }
      } else if (file.type.startsWith('image/')) {
        const originalDataUrl = await fileToDataUrl(file);
        // Keep newly uploaded photos clean/fresh; B&W activates automatically on Confirm Crop
        const baseEnh = { ...DEFAULT_ENHANCEMENTS, fadedRecovery: preset };
        const dataUrl = preset !== 'none'
          ? await applyEnhancements(originalDataUrl, baseEnh)
          : originalDataUrl;
        newPages.push({
          id: generateId(),
          fileName: file.name,
          fileSize: file.size,
          file,
          type: 'image',
          dataUrl,
          originalDataUrl,
          enhancements: baseEnh,
          rotation: 0,
        });
      }
    }

    if (newPages.length > 0) {
      setPages(prev => {
        if (prev.length === 0) setCurrentPageIndex(0);
        const updated = [...prev, ...newPages];
        saveRecentDocument(updated).then(refreshRecent);
        return updated;
      });
    }
  }, [settings.defaults.defaultEnhancementPreset, refreshRecent]);

  const removePage = useCallback((id: string) => {
    setPages(prev => {
      const next = prev.filter(p => p.id !== id);
      setCurrentPageIndex(idx => Math.min(idx, Math.max(0, next.length - 1)));
      return next;
    });
  }, []);

  const movePage = useCallback((fromIndex: number, toIndex: number) => {
    setPages(prev => {
      const result = [...prev];
      const [removed] = result.splice(fromIndex, 1);
      result.splice(toIndex, 0, removed);
      return result;
    });
  }, []);

  const updatePage = useCallback((id: string, updates: Partial<DocumentPage>) => {
    setPages(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
  }, []);

  const updatePrintSettings = useCallback((updates: Partial<PrintSettings>) => {
    setPrintSettings(prev => ({ ...prev, ...updates }));
  }, []);

  const resetPrintSettingsToDefaults = useCallback(() => {
    setPrintSettings(buildDefaultsPrintSettings());
  }, [buildDefaultsPrintSettings]);

  const clearAll = useCallback(async () => {
    setPages([]);
    setCurrentPageIndex(0);
    setActiveCustomerName(null);
    await clearTempDocuments();
  }, []);

  const clearRecent = useCallback(async () => {
    await clearRecentHistory();
    setRecentDocuments([]);
  }, []);

  const loadRecentDoc = useCallback((doc: RecentDocument) => {
    setPages(doc.pages as DocumentPage[]);
    setCurrentPageIndex(0);
    setActiveCustomerName(null);
  }, []);

  const openIncomingOrder = useCallback(async (order: CustomerOrder) => {
    const importedPages: DocumentPage[] = [];

    for (let idx = 0; idx < order.photos.length; idx += 1) {
      const photo = order.photos[idx];
      if (photo.type === 'pdf' || photo.dataUrl.startsWith('data:application/pdf')) {
        const parts = photo.dataUrl.split(',');
        const base64 = parts[1] || '';
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const pdfFile = new File(
          [bytes],
          photo.name || `${order.customerName}_doc_${idx + 1}.pdf`,
          { type: 'application/pdf' },
        );
        const renderedPages = await renderPdfToImages(pdfFile);
        for (const rp of renderedPages) {
          importedPages.push({
            id: `${photo.id || generateId()}_p${rp.pageIndex}`,
            fileName: renderedPages.length > 1
              ? `${pdfFile.name} (Page ${rp.pageIndex + 1})`
              : pdfFile.name,
            fileSize: photo.fileSize || pdfFile.size,
            file: pdfFile,
            type: 'pdf',
            pageIndex: rp.pageIndex,
            pdfPageCount: rp.totalPages,
            dataUrl: rp.dataUrl,
            originalDataUrl: rp.dataUrl,
            originalPdfDataUrl: photo.dataUrl,
            enhancements: { ...DEFAULT_ENHANCEMENTS },
            rotation: 0,
            width: rp.width,
            height: rp.height,
          });
        }
      } else {
        importedPages.push({
          id: photo.id || generateId(),
          fileName: photo.name || `${order.customerName}_photo_${idx + 1}.jpg`,
          fileSize: photo.fileSize || 0,
          type: 'image',
          dataUrl: photo.dataUrl,
          originalDataUrl: photo.dataUrl,
          enhancements: { ...DEFAULT_ENHANCEMENTS },
          rotation: 0,
        });
      }
    }

    if (importedPages.length === 0) return;

    setPages(importedPages);
    setCurrentPageIndex(0);
    setActiveCustomerName(order.customerName);
    setPrintSettings(prev => ({
      ...prev,
      copies: Math.max(1, Math.min(99, order.copies || 1)),
    }));
    void markIncomingOrderRead(order.id);
    setIncomingOrders(prev =>
      sortIncomingOrders(prev.map(o => (o.id === order.id ? { ...o, read: true } : o)))
    );
    void saveRecentDocument(importedPages).then(refreshRecent);
  }, [refreshRecent]);

  const removeIncomingOrder = useCallback(async (orderId: string) => {
    await deleteIncomingOrder(orderId);
    setIncomingOrders(prev => prev.filter(o => o.id !== orderId));
  }, []);

  const clearOpenedOrders = useCallback(async () => {
    await clearOpenedIncomingOrders();
    setIncomingOrders(prev => prev.filter(o => !o.read));
  }, []);

  const clearAllOrders = useCallback(async () => {
    await clearIncomingOrders();
    setIncomingOrders([]);
  }, []);

  const syncIncomingOrders = useCallback(async (): Promise<boolean> => {
    if (!shopConfig.enabled || !shopConfig.roomId || !shopConfig.secretKey) return false;
    try {
      const ok = await pullShopOrdersOnce(
        shopConfig.roomId,
        shopConfig.secretKey,
        ingestIncomingOrder,
      );
      setRelayOnline(ok);
      return ok;
    } catch {
      setRelayOnline(false);
      return false;
    }
  }, [shopConfig.enabled, shopConfig.roomId, shopConfig.secretKey, ingestIncomingOrder]);

  return (
    <DocumentContext.Provider value={{
      pages,
      currentPageIndex,
      printSettings,
      connectedPrinter,
      savedPrinters,
      recentDocuments,
      shopConfig,
      incomingOrders,
      activeCustomerName,
      relayOnline,
      addFiles,
      removePage,
      movePage,
      updatePage,
      setCurrentPageIndex,
      updatePrintSettings,
      resetPrintSettingsToDefaults,
      setConnectedPrinter,
      savePrinter,
      removeSavedPrinter,
      updateShopConfig,
      regenerateShopRoom,
      openIncomingOrder,
      removeIncomingOrder,
      clearOpenedOrders,
      clearAllOrders,
      syncIncomingOrders,
      clearAll,
      clearRecent,
      loadRecentDoc,
      refreshRecent,
    }}>
      {children}
    </DocumentContext.Provider>
  );
}

export function useDocument() {
  const ctx = useContext(DocumentContext);
  if (!ctx) throw new Error('useDocument must be used within DocumentProvider');
  return ctx;
}
