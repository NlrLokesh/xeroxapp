import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, degrees } from 'pdf-lib';
import { DocumentPage, PrintSettings } from '../types';
import { getNUpGrid, getPlacementAlign, PAPER_SIZES_MM } from './helpers';

// Configure local worker so PDF rendering works 100% offline
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface RenderedPdfPage {
  pageIndex: number;
  totalPages: number;
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Renders every page of a PDF file into high-resolution PNG data URLs locally via PDF.js.
 */
export async function renderPdfToImages(file: File, scale = 2.0): Promise<RenderedPdfPage[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const rendered: RenderedPdfPage[] = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
    }).promise;

    rendered.push({
      pageIndex: pageNum - 1,
      totalPages,
      dataUrl: canvas.toDataURL('image/png'),
      width: canvas.width,
      height: canvas.height,
    });
  }

  return rendered;
}

/**
 * Parses a custom page range string (e.g. "1-3, 5, 7") into 0-based page indices.
 */
export function parsePageRange(rangeStr: string, totalPages: number): number[] {
  if (!rangeStr.trim()) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const indices = new Set<number>();
  const parts = rangeStr.split(',').map(p => p.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-');
      const start = Math.max(1, parseInt(startStr, 10));
      const end = Math.min(totalPages, parseInt(endStr, 10));
      if (!isNaN(start) && !isNaN(end) && start <= end) {
        for (let i = start; i <= end; i++) indices.add(i - 1);
      }
    } else {
      const num = parseInt(part, 10);
      if (!isNaN(num) && num >= 1 && num <= totalPages) {
        indices.add(num - 1);
      }
    }
  }

  const sorted = Array.from(indices).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : Array.from({ length: totalPages }, (_, i) => i);
}

function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

const MARGIN_MM: Record<PrintSettings['margins'], number> = {
  none: 0,
  minimal: 5,
  normal: 12,
  wide: 22,
};

/**
 * Renders a raster image with rotation and optional color mode applied onto a PNG byte buffer.
 */
async function preparePageImageBytes(
  page: DocumentPage,
  colorMode: PrintSettings['colorMode']
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const rot = ((page.rotation || 0) % 360 + 360) % 360;
      const swap = rot === 90 || rot === 270;
      const w = swap ? img.naturalHeight : img.naturalWidth;
      const h = swap ? img.naturalWidth : img.naturalHeight;

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();

      if (colorMode === 'grayscale' || colorMode === 'blackAndWhite') {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const gray = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          const val = colorMode === 'blackAndWhite' ? (gray > 135 ? 255 : 0) : gray;
          d[i] = d[i + 1] = d[i + 2] = val;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      canvas.toBlob(async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode image'));
          return;
        }
        const ab = await blob.arrayBuffer();
        resolve({ bytes: new Uint8Array(ab), width: w, height: h });
      }, 'image/jpeg', 0.92);
    };
    img.onerror = () => reject(new Error(`Failed to load page ${page.fileName}`));
    img.src = page.dataUrl;
  });
}

/**
 * Generates a print-ready PDF using pdf-lib respecting paper size, orientation,
 * margins, scaling, pages-per-sheet (1, 2, 4), page range, and color mode.
 */
export async function generatePrintPdf(
  pages: DocumentPage[],
  printSettings: PrintSettings,
  includeCopies = false
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();

  const mmSize =
    printSettings.paperSize === 'Custom'
      ? { width: printSettings.customWidth || 210, height: printSettings.customHeight || 297 }
      : PAPER_SIZES_MM[printSettings.paperSize] || PAPER_SIZES_MM.A4;

  const isLandscape = printSettings.orientation === 'landscape';
  const pageW = mmToPt(isLandscape ? mmSize.height : mmSize.width);
  const pageH = mmToPt(isLandscape ? mmSize.width : mmSize.height);
  const marginPt = mmToPt(MARGIN_MM[printSettings.margins] ?? 12);

  const selectedIndices =
    printSettings.pageRange === 'custom'
      ? parsePageRange(printSettings.customPageRange, pages.length)
      : pages.map((_, idx) => idx);

  const selectedPages = selectedIndices.map(i => pages[i]).filter(Boolean);
  if (selectedPages.length === 0) {
    throw new Error('No pages match the selected page range.');
  }

  // Pre-embed images
  const embeddedImages: Array<{
    embedded: Awaited<ReturnType<typeof pdfDoc.embedJpg>>;
    origW: number;
    origH: number;
  }> = [];
  for (const p of selectedPages) {
    const prepared = await preparePageImageBytes(p, printSettings.colorMode);
    const embedded = await pdfDoc.embedJpg(prepared.bytes);
    embeddedImages.push({ embedded, origW: prepared.width, origH: prepared.height });
  }

  const perSheet = printSettings.pagesPerSheet || 1;
  const { cols, rows } = getNUpGrid(perSheet, isLandscape);
  const gapPt = perSheet > 1 ? 8 : 0;
  const align = getPlacementAlign(printSettings.placement ?? 'mc');
  const scalePct = Math.max(0.5, Math.min(1.5, (printSettings.scalingPercent ?? 100) / 100));

  const usableW = Math.max(20, pageW - marginPt * 2);
  const usableH = Math.max(20, pageH - marginPt * 2);
  const cellW = (usableW - gapPt * (cols - 1)) / cols;
  const cellH = (usableH - gapPt * (rows - 1)) / rows;

  const renderSequence = () => {
    for (let i = 0; i < embeddedImages.length; i += perSheet) {
      const sheetPage = pdfDoc.addPage([pageW, pageH]);
      for (let slot = 0; slot < perSheet && i + slot < embeddedImages.length; slot++) {
        const item = embeddedImages[i + slot];
        const col = slot % cols;
        const row = Math.floor(slot / cols);

        const cellX = marginPt + col * (cellW + gapPt);
        const cellY = pageH - marginPt - (row + 1) * cellH - row * gapPt;

        let drawW = cellW;
        let drawH = cellH;
        const imgAspect = item.origW / item.origH;
        const cellAspect = cellW / cellH;

        if (printSettings.scaling === 'actual') {
          // 96 CSS px per inch -> 72 pt per inch => 0.75 pt/px
          const scaleFactor = perSheet > 1 ? 0.5 : 1;
          drawW = Math.min(cellW, item.origW * 0.75 * scaleFactor);
          drawH = drawW / imgAspect;
          if (drawH > cellH) {
            drawH = cellH;
            drawW = drawH * imgAspect;
          }
          drawW *= scalePct;
          drawH *= scalePct;
        } else {
          // Fit within cell first, then apply scalingPercent (50%..150%) & legacy customScalePercent
          if (imgAspect > cellAspect) {
            drawW = cellW;
            drawH = cellW / imgAspect;
          } else {
            drawH = cellH;
            drawW = cellH * imgAspect;
          }
          const customFactor = printSettings.scaling === 'custom'
            ? (printSettings.customScalePercent || 100) / 100
            : 1;
          drawW = Math.min(usableW, drawW * customFactor * scalePct);
          drawH = Math.min(usableH, drawH * customFactor * scalePct);
        }

        // In pdf-lib coordinates, Y=0 is bottom so top aligns at yFactor=0 -> cellY + (cellH - drawH)
        const x = cellX + (cellW - drawW) * align.xFactor;
        const y = cellY + (cellH - drawH) * (1 - align.yFactor);

        sheetPage.drawImage(item.embedded, {
          x,
          y,
          width: drawW,
          height: drawH,
          rotate: degrees(0),
        });
      }
    }
  };

  const copyCount = includeCopies ? Math.max(1, printSettings.copies) : 1;
  for (let c = 0; c < copyCount; c++) {
    renderSequence();
  }

  return pdfDoc.save();
}

/**
 * Merges uploaded pages (images and PDFs) into a single combined PDF file (Blob).
 */
export async function mergeDocumentsToPdf(pages: DocumentPage[]): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  for (const page of pages) {
    const prepared = await preparePageImageBytes(page, 'color');
    const img = await pdfDoc.embedJpg(prepared.bytes);
    const pdfPage = pdfDoc.addPage([prepared.width * 0.75, prepared.height * 0.75]);
    pdfPage.drawImage(img, {
      x: 0,
      y: 0,
      width: prepared.width * 0.75,
      height: prepared.height * 0.75,
    });
  }
  return pdfDoc.save();
}
