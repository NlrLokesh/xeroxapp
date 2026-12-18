import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { PagesPerSheet, PlacementPosition } from '../types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(): string {
  return Math.random().toString(36).substring(2, 11);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function dataUrlToImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

export const PAPER_SIZES_MM: Record<string, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  A5: { width: 148, height: 210 },
  Legal: { width: 216, height: 356 },
  Letter: { width: 216, height: 279 },
};

/**
 * Computes consistent (cols, rows) grid dimensions for N-up sheets across previews and PDF generation.
 */
export function getNUpGrid(perSheet: PagesPerSheet, isLandscape: boolean): { cols: number; rows: number } {
  switch (perSheet) {
    case 2:
      return isLandscape ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
    case 4:
      return { cols: 2, rows: 2 };
    case 6:
      return isLandscape ? { cols: 3, rows: 2 } : { cols: 2, rows: 3 };
    case 9:
      return { cols: 3, rows: 3 };
    case 16:
      return { cols: 4, rows: 4 };
    default:
      return { cols: 1, rows: 1 };
  }
}

/**
 * Maps a 3x3 PlacementPosition ('tl'..'br') to normalized [0..1] flex alignments and transform origin.
 */
export function getPlacementAlign(pos: PlacementPosition = 'mc'): {
  justifyContent: 'flex-start' | 'center' | 'flex-end';
  alignItems: 'flex-start' | 'center' | 'flex-end';
  originX: string;
  originY: string;
  xFactor: number;
  yFactor: number;
} {
  const v = pos[0] || 'm';
  const h = pos[1] || 'c';

  const justifyContent = h === 'l' ? 'flex-start' : h === 'r' ? 'flex-end' : 'center';
  const alignItems = v === 't' ? 'flex-start' : v === 'b' ? 'flex-end' : 'center';
  const originX = h === 'l' ? '0%' : h === 'r' ? '100%' : '50%';
  const originY = v === 't' ? '0%' : v === 'b' ? '100%' : '50%';
  const xFactor = h === 'l' ? 0 : h === 'r' ? 1 : 0.5;
  const yFactor = v === 't' ? 0 : v === 'b' ? 1 : 0.5;

  return { justifyContent, alignItems, originX, originY, xFactor, yFactor };
}

/**
 * Computes the exact aspect-ratio-preserving image placement rectangle inside a sheet or N-up cell.
 * - Keeps aspect ratio intact (never clamps width and height independently).
 * - At scale <= 100%, moves the full image accurately to any of the 9 placement positions.
 * - At scale > 100% on single-page sheets, expands uniformly into margins up to the paper edges
 *   without clipping text off the top/bottom or inverting placement direction.
 */
export function computeSheetImageRect(params: {
  imgW: number;
  imgH: number;
  cellW: number;
  cellH: number;
  sheetW: number;
  sheetH: number;
  marginX: number;
  marginY: number;
  scalePct: number;
  placement?: PlacementPosition;
  allowMarginExpand?: boolean;
}): {
  /** Absolute X inside the full sheet (0..sheetW) */
  x: number;
  /** Absolute Y inside the full sheet (0..sheetH) */
  y: number;
  width: number;
  height: number;
  clampedToPaper: boolean;
  canMoveX: boolean;
  canMoveY: boolean;
} {
  const {
    imgW,
    imgH,
    cellW,
    cellH,
    sheetW,
    sheetH,
    marginX,
    marginY,
    scalePct,
    placement = 'mc',
    allowMarginExpand = false,
  } = params;

  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const align = getPlacementAlign(placement);
  const factor = Math.max(0.5, Math.min(1.5, scalePct / 100));

  const fitScale = Math.min(cellW / safeW, cellH / safeH);
  const rawScale = fitScale * factor;

  const boundW = allowMarginExpand ? sheetW : cellW;
  const boundH = allowMarginExpand ? sheetH : cellH;
  const maxScale = Math.min(boundW / safeW, boundH / safeH);

  const clampedToPaper = rawScale > maxScale + 1e-6;
  const finalScale = Math.min(rawScale, maxScale);

  const width = safeW * finalScale;
  const height = safeH * finalScale;

  // When expanding into margins (1-up > 100%), position within the outer sheet bounds;
  // otherwise position cleanly inside the margin cell.
  const useSheetBounds = allowMarginExpand && (width > cellW + 0.5 || height > cellH + 0.5);
  const containerX = useSheetBounds ? 0 : marginX;
  const containerY = useSheetBounds ? 0 : marginY;
  const containerW = useSheetBounds ? sheetW : cellW;
  const containerH = useSheetBounds ? sheetH : cellH;

  const slackX = Math.max(0, containerW - width);
  const slackY = Math.max(0, containerH - height);

  return {
    x: containerX + slackX * align.xFactor,
    y: containerY + slackY * align.yFactor,
    width,
    height,
    clampedToPaper,
    canMoveX: slackX > 1,
    canMoveY: slackY > 1,
  };
}
