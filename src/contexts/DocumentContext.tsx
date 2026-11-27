import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { DocumentPage, PrintSettings, PrinterInfo, DEFAULT_PRINT_SETTINGS, DEFAULT_ENHANCEMENTS } from '../types';
import { generateId, fileToDataUrl } from '../utils/helpers';

interface DocumentContextType {
  pages: DocumentPage[];
  currentPageIndex: number;
  printSettings: PrintSettings;
  connectedPrinter: PrinterInfo | null;
  addFiles: (files: File[]) => Promise<void>;
  removePage: (id: string) => void;
  movePage: (fromIndex: number, toIndex: number) => void;
  updatePage: (id: string, updates: Partial<DocumentPage>) => void;
  setCurrentPageIndex: (index: number) => void;
  updatePrintSettings: (updates: Partial<PrintSettings>) => void;
  setConnectedPrinter: (printer: PrinterInfo | null) => void;
  clearAll: () => void;
}

const DocumentContext = createContext<DocumentContextType | null>(null);

export function DocumentProvider({ children }: { children: ReactNode }) {
  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [printSettings, setPrintSettings] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [connectedPrinter, setConnectedPrinter] = useState<PrinterInfo | null>(null);

  const addFiles = useCallback(async (files: File[]) => {
    const newPages: DocumentPage[] = [];

    for (const file of files) {
      if (file.type === 'application/pdf') {
        // For PDFs, create a single page entry (PDF.js will render it)
        const dataUrl = await fileToDataUrl(file);
        newPages.push({
          id: generateId(),
          file,
          type: 'pdf',
          pageIndex: 0,
          dataUrl,
          originalDataUrl: dataUrl,
          enhancements: { ...DEFAULT_ENHANCEMENTS },
          rotation: 0,
        });
      } else {
        // Image files
        const dataUrl = await fileToDataUrl(file);
        newPages.push({
          id: generateId(),
          file,
          type: 'image',
          dataUrl,
          originalDataUrl: dataUrl,
          enhancements: { ...DEFAULT_ENHANCEMENTS },
          rotation: 0,
        });
      }
    }

    setPages(prev => [...prev, ...newPages]);
  }, []);

  const removePage = useCallback((id: string) => {
    setPages(prev => {
      const next = prev.filter(p => p.id !== id);
      return next;
    });
    setCurrentPageIndex(prev => Math.max(0, prev - 1));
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

  const clearAll = useCallback(() => {
    setPages([]);
    setCurrentPageIndex(0);
  }, []);

  return (
    <DocumentContext.Provider value={{
      pages,
      currentPageIndex,
      printSettings,
      connectedPrinter,
      addFiles,
      removePage,
      movePage,
      updatePage,
      setCurrentPageIndex,
      updatePrintSettings,
      setConnectedPrinter,
      clearAll,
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
