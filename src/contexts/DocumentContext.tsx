import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import {
  DocumentPage,
  PrintSettings,
  PrinterInfo,
  RecentDocument,
  SavedPrinter,
  DEFAULT_PRINT_SETTINGS,
  DEFAULT_ENHANCEMENTS,
} from '../types';
import { generateId, fileToDataUrl } from '../utils/helpers';
import { renderPdfToImages } from '../utils/pdfUtils';
import { applyEnhancements } from '../utils/imageProcessing';
import {
  saveTempPages,
  loadTempPages,
  clearTempDocuments,
  saveRecentDocument,
  getRecentDocuments,
  clearRecentHistory,
  loadSavedPrinters,
  upsertSavedPrinter,
  deleteSavedPrinter,
} from '../utils/storage';
import type { WebUsbConnectionEvent, WebUsbNavigator } from '../utils/webUsbPrinter';
import { useSettings } from './SettingsContext';

interface DocumentContextType {
  pages: DocumentPage[];
  currentPageIndex: number;
  printSettings: PrintSettings;
  connectedPrinter: PrinterInfo | null;
  savedPrinters: SavedPrinter[];
  recentDocuments: RecentDocument[];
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

  // Clear active tick when a connected WebUSB printer is physically unplugged
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('usb' in navigator)) return;
    const usb = (navigator as unknown as WebUsbNavigator).usb;
    const handleDisconnect = (event: WebUsbConnectionEvent) => {
      const disconnectedId = `webusb-${event.device.vendorId}-${event.device.productId}`;
      setConnectedPrinterState(prev => (prev?.id === disconnectedId ? null : prev));
    };
    usb.addEventListener('disconnect', handleDisconnect);
    return () => usb.removeEventListener('disconnect', handleDisconnect);
  }, []);

  // Hydrate temp pages & recent docs from IndexedDB
  useEffect(() => {
    let active = true;
    (async () => {
      const [temp, recent] = await Promise.all([loadTempPages(), getRecentDocuments()]);
      if (!active) return;
      if (temp.length > 0) setPages(temp);
      setRecentDocuments(recent);
      setHydrated(true);
    })();
    return () => { active = false; };
  }, []);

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
    const autoBw = settings.editing.blackAndWhite;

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
        const baseEnh = { ...DEFAULT_ENHANCEMENTS, fadedRecovery: preset, blackAndWhite: autoBw };
        const dataUrl = (preset !== 'none' || autoBw)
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
        const updated = [...prev, ...newPages];
        saveRecentDocument(updated).then(refreshRecent);
        return updated;
      });
    }
  }, [settings.defaults.defaultEnhancementPreset, settings.editing.blackAndWhite, refreshRecent]);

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
    await clearTempDocuments();
  }, []);

  const clearRecent = useCallback(async () => {
    await clearRecentHistory();
    setRecentDocuments([]);
  }, []);

  const loadRecentDoc = useCallback((doc: RecentDocument) => {
    setPages(doc.pages as DocumentPage[]);
    setCurrentPageIndex(0);
  }, []);

  return (
    <DocumentContext.Provider value={{
      pages,
      currentPageIndex,
      printSettings,
      connectedPrinter,
      savedPrinters,
      recentDocuments,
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
