// Core types for Xerox Editor

export interface Point {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export type CropCorners = [Point, Point, Point, Point]; // TL, TR, BR, BL

export interface ImageEnhancements {
  brightness: number;      // -100 to 100, default 0
  contrast: number;        // -100 to 100, default 0
  sharpness: number;       // 0 to 100, default 0
  exposure: number;        // -100 to 100, default 0
  grayscale: boolean;
  blackAndWhite: boolean;
  noiseReduction: number;  // 0 to 100
  shadowRemoval: number;   // 0 to 100
  backgroundCleaning: number; // 0 to 100
  fadedRecovery: 'none' | 'light' | 'balanced' | 'strong';
  scalePercent: number;    // 25 to 200, default 100
  resizeWidth?: number;
  resizeHeight?: number;
  cropCorners?: CropCorners;
  cropPreset?: CropPreset;
  customCropRatio?: { w: number; h: number };
}

export const DEFAULT_ENHANCEMENTS: ImageEnhancements = {
  brightness: 0,
  contrast: 0,
  sharpness: 0,
  exposure: 0,
  grayscale: false,
  blackAndWhite: false,
  noiseReduction: 0,
  shadowRemoval: 0,
  backgroundCleaning: 0,
  fadedRecovery: 'none',
  scalePercent: 100,
};

export interface DocumentPage {
  id: string;
  fileName: string;
  fileSize: number;
  file?: File;
  type: 'image' | 'pdf';
  pageIndex?: number; // 0-based page inside original PDF
  pdfPageCount?: number;
  dataUrl: string;          // Rendered / enhanced raster image dataUrl
  originalDataUrl: string;  // Original unenhanced raster image dataUrl (always preserved)
  originalPdfDataUrl?: string; // Original PDF dataUrl if source was PDF
  enhancements: ImageEnhancements;
  rotation: number;
  width?: number;
  height?: number;
}

export interface RecentDocument {
  id: string;
  name: string;
  pageCount: number;
  sizeBytes: number;
  thumbnailDataUrl: string;
  updatedAt: number;
  pages: Omit<DocumentPage, 'file'>[];
}

export interface ShopConfig {
  roomId: string;
  secretKey: string;
  shopName: string;
  whatsappNumber: string;
  enabled: boolean;
  customRoom?: boolean;
}

export interface CustomerOrderPhoto {
  id: string;
  name: string;
  dataUrl: string;
  fileSize: number;
  type: 'image' | 'pdf';
}

export interface CustomerOrder {
  id: string;
  customerName: string;
  copies: number;
  photos: CustomerOrderPhoto[];
  createdAt: number;
  read: boolean;
}

export type PaperSize = 'A4' | 'A3' | 'A5' | 'Legal' | 'Letter' | 'Custom';
export type Orientation = 'portrait' | 'landscape';
export type ColorMode = 'color' | 'grayscale' | 'blackAndWhite';
export type PrintSides = 'single' | 'double';
export type DuplexBinding = 'longEdge' | 'shortEdge';
export type ScalingMode = 'actual' | 'fit' | 'custom';
export type PagesPerSheet = 1 | 2 | 4 | 6 | 9 | 16;
export type PlacementPosition = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
export type CropPreset = 'free' | 'square' | 'portrait' | 'landscape' | 'a4' | 'custom';

export interface PrintSettings {
  paperSize: PaperSize;
  customWidth: number;  // mm
  customHeight: number; // mm
  orientation: Orientation;
  copies: number;
  printSides: PrintSides;
  duplexBinding: DuplexBinding;
  pageRange: 'all' | 'custom';
  customPageRange: string;
  scaling: ScalingMode;
  customScalePercent: number;
  scalingPercent: number;    // 50-150, default 100 (for Copies tab slider)
  placement: PlacementPosition; // 3x3 grid placement
  colorMode: ColorMode;
  pagesPerSheet: PagesPerSheet;
  margins: 'none' | 'minimal' | 'normal' | 'wide';
  collate: boolean;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperSize: 'A4',
  customWidth: 210,
  customHeight: 297,
  orientation: 'portrait',
  copies: 1,
  printSides: 'single',
  duplexBinding: 'longEdge',
  pageRange: 'all',
  customPageRange: '',
  scaling: 'fit',
  customScalePercent: 100,
  scalingPercent: 100,
  placement: 'mc',
  colorMode: 'grayscale',
  pagesPerSheet: 1,
  margins: 'normal',
  collate: true,
};

export interface PrinterCapabilities {
  supportsColor: boolean | null;  // null = unknown / unverified
  supportsDuplex: boolean | null; // null = unknown / unverified
  supportedPaperSizes: PaperSize[];
  maxCopies: number;
  supportedPagesPerSheet: PagesPerSheet[];
  supportedLanguages: string[];   // e.g., ['PCL6', 'PostScript', 'PDF', 'PWG'] or ['Unknown']
}

export interface PrinterInfo {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  vendorId?: number;
  productId?: number;
  serialNumber?: string;
  connectionType: 'webusb' | 'android-usb' | 'system-print';
  status: 'detected' | 'permission-required' | 'ready' | 'unsupported' | 'error';
  directUsbPrintSupported: boolean;
  compatibilityWarning?: string;
  ieee1284Id?: string;
  capabilities: PrinterCapabilities;
}

export interface SavedPrinter extends PrinterInfo {
  lastConnectedAt: number;
}

export interface XeroxAndroidBridge {
  isAvailable(): boolean;
  getConnectedUsbPrinters(): string; // JSON array of PrinterInfo
  requestUsbPermission(deviceId: string): boolean;
  probePrinterProtocol(deviceId: string): string; // JSON result
  printPdfBase64(deviceId: string, base64Pdf: string, jobOptionsJson: string): string; // JSON status
  printViaAndroidPrintFramework(base64Pdf: string, jobName: string): string; // JSON status
  testConnection(deviceId: string): string; // JSON status
  cancelActiveJob(): boolean;
}

declare global {
  interface Window {
    XeroxAndroidBridge?: XeroxAndroidBridge;
  }
}

// ============================================================
// App Settings Types
// ============================================================

export interface HomeScreenSettings {
  showDocumentPreview: boolean;
  showRecentDocuments: boolean;
  showUploadButton: boolean;
  showCropEnhanceButton: boolean;
  showPrintSettings: boolean;
  showPrinterConnection: boolean;
  showQuickPrintButton: boolean;
}

export interface UploadSettings {
  enableCameraCapture: boolean;
  enableMultipleImageUpload: boolean;
  enablePdfUpload: boolean;
  enableFileManager: boolean;
  enableDocumentMerging: boolean;
}

export interface EditingSettings {
  manualCrop: boolean;
  autoCrop: boolean;
  squareCrop: boolean;
  portraitCrop: boolean;
  landscapeCrop: boolean;
  a4Crop: boolean;
  customCrop: boolean;
  rotation: boolean;
  resize: boolean;
  scaling: boolean;
  blackAndWhite: boolean;
  grayscale: boolean;
  brightness: boolean;
  contrast: boolean;
  sharpness: boolean;
  exposure: boolean;
  fadedPhotoRecovery: boolean;
  shadowRemoval: boolean;
  backgroundCleaning: boolean;
  noiseReduction: boolean;
  autoEnhancement: boolean;
  beforeAfterComparison: boolean;
}

export interface PrintSettingsVisibility {
  paperSize: boolean;
  orientation: boolean;
  copies: boolean;
  printSides: boolean;
  duplexBinding: boolean;
  pageRange: boolean;
  scaling: boolean;
  placement: boolean;
  colorMode: boolean;
  pagesPerSheet: boolean;
  margins: boolean;
  collation: boolean;
}

export interface PrinterSettingsVisibility {
  usbConnection: boolean;
  compatibilityDetection: boolean;
  printerSelection: boolean;
  testPrint: boolean;
  connectionStatus: boolean;
}

export interface AppearanceSettings {
  theme: 'dark' | 'light' | 'system';
  density: 'compact' | 'comfortable';
  showLabels: boolean;
  previewSize: 'small' | 'medium' | 'large';
}

export interface DefaultSettings {
  paperSize: PaperSize;
  orientation: Orientation;
  copies: number;
  colorMode: ColorMode;
  scalingMode: ScalingMode;
  printSides: PrintSides;
  defaultEnhancementPreset: 'none' | 'light' | 'balanced' | 'strong';
}

export interface NavigationSettings {
  showEdit: boolean;
  showCopies: boolean;
  showConnect: boolean;
}

export interface AppSettings {
  homeScreen: HomeScreenSettings;
  upload: UploadSettings;
  editing: EditingSettings;
  printSettingsVisibility: PrintSettingsVisibility;
  printerSettingsVisibility: PrinterSettingsVisibility;
  appearance: AppearanceSettings;
  defaults: DefaultSettings;
  navigation: NavigationSettings;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  homeScreen: {
    showDocumentPreview: true,
    showRecentDocuments: true,
    showUploadButton: true,
    showCropEnhanceButton: true,
    showPrintSettings: true,
    showPrinterConnection: true,
    showQuickPrintButton: true,
  },
  upload: {
    enableCameraCapture: true,
    enableMultipleImageUpload: true,
    enablePdfUpload: true,
    enableFileManager: true,
    enableDocumentMerging: true,
  },
  editing: {
    manualCrop: true,
    autoCrop: true,
    squareCrop: true,
    portraitCrop: true,
    landscapeCrop: true,
    a4Crop: true,
    customCrop: true,
    rotation: true,
    resize: true,
    scaling: true,
    blackAndWhite: true,
    grayscale: true,
    brightness: true,
    contrast: true,
    sharpness: true,
    exposure: true,
    fadedPhotoRecovery: true,
    shadowRemoval: true,
    backgroundCleaning: true,
    noiseReduction: true,
    autoEnhancement: true,
    beforeAfterComparison: true,
  },
  printSettingsVisibility: {
    paperSize: true,
    orientation: true,
    copies: true,
    printSides: true,
    duplexBinding: true,
    pageRange: true,
    scaling: true,
    placement: true,
    colorMode: true,
    pagesPerSheet: true,
    margins: true,
    collation: true,
  },
  printerSettingsVisibility: {
    usbConnection: true,
    compatibilityDetection: true,
    printerSelection: true,
    testPrint: true,
    connectionStatus: true,
  },
  appearance: {
    theme: 'dark',
    density: 'comfortable',
    showLabels: true,
    previewSize: 'large',
  },
  defaults: {
    paperSize: 'A4',
    orientation: 'portrait',
    copies: 1,
    colorMode: 'grayscale',
    scalingMode: 'fit',
    printSides: 'single',
    defaultEnhancementPreset: 'none',
  },
  navigation: {
    showEdit: true,
    showCopies: true,
    showConnect: true,
  },
};

export type AppPage = 'home' | 'edit' | 'copies' | 'connect' | 'print' | 'settings';
