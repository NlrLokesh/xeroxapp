import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Printer, FileText, AlertTriangle, CheckCircle, RotateCcw,
  Download, ChevronLeft, ChevronRight, XCircle, Upload
} from 'lucide-react';
import { useDocument } from '../contexts/DocumentContext';
import { useSettings } from '../contexts/SettingsContext';
import PageHeader from '../components/layout/PageHeader';
import { cn, computeSheetImageRect, getNUpGrid, PAPER_SIZES_MM } from '../utils/helpers';
import { DEFAULT_PRINT_SETTINGS, PrintSettings } from '../types';
import { generatePrintPdf, parsePageRange } from '../utils/pdfUtils';
import { findAuthorizedWebUsbDevice, printViaWebUsb, probeWebUsbPrinter } from '../utils/webUsbPrinter';

type PrintStatus = 'idle' | 'printing' | 'success' | 'error';

const MARGIN_PX: Record<PrintSettings['margins'], number> = {
  none: 0,
  minimal: 6,
  normal: 14,
  wide: 24,
};

export default function PrintPreviewPage() {
  const navigate = useNavigate();
  const { pages, printSettings, connectedPrinter, setConnectedPrinter, clearAll } = useDocument();
  const { settings } = useSettings();
  const vis = settings.printSettingsVisibility;

  const [printStatus, setPrintStatus] = useState<PrintStatus>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [sheetIndex, setSheetIndex] = useState(0);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [offerSystemFallback, setOfferSystemFallback] = useState(false);
  const [imgSizes, setImgSizes] = useState<Record<string, { w: number; h: number }>>({});

  // Disabled visibility / unsupported hardware options are NEVER sent to the printer
  const effectiveSettings = useMemo<PrintSettings>(() => {
    const colorDisabledByHw = connectedPrinter?.capabilities.supportsColor === false;
    const duplexDisabledByHw = connectedPrinter?.capabilities.supportsDuplex === false;

    return {
      paperSize: vis.paperSize ? printSettings.paperSize : settings.defaults.paperSize,
      customWidth: printSettings.customWidth,
      customHeight: printSettings.customHeight,
      orientation: vis.orientation ? printSettings.orientation : settings.defaults.orientation,
      copies: vis.copies
        ? Math.min(connectedPrinter?.capabilities.maxCopies ?? 99, printSettings.copies)
        : settings.defaults.copies,
      printSides: vis.printSides && !duplexDisabledByHw ? printSettings.printSides : 'single',
      duplexBinding: vis.duplexBinding ? printSettings.duplexBinding : DEFAULT_PRINT_SETTINGS.duplexBinding,
      pageRange: vis.pageRange ? printSettings.pageRange : 'all',
      customPageRange: vis.pageRange ? printSettings.customPageRange : '',
      scaling: vis.scaling ? printSettings.scaling : settings.defaults.scalingMode,
      customScalePercent: printSettings.customScalePercent,
      scalingPercent: vis.scaling ? (printSettings.scalingPercent ?? 100) : 100,
      placement: vis.placement ? (printSettings.placement ?? 'mc') : 'mc',
      colorMode: vis.colorMode
        ? (colorDisabledByHw && printSettings.colorMode === 'color' ? 'grayscale' : printSettings.colorMode)
        : (colorDisabledByHw && settings.defaults.colorMode === 'color' ? 'grayscale' : settings.defaults.colorMode),
      pagesPerSheet: vis.pagesPerSheet ? printSettings.pagesPerSheet : 1,
      margins: vis.margins ? printSettings.margins : 'normal',
      collate: vis.collation ? printSettings.collate : true,
    };
  }, [vis, printSettings, settings.defaults, connectedPrinter]);

  const selectedIndices = useMemo(() => {
    return effectiveSettings.pageRange === 'custom'
      ? parsePageRange(effectiveSettings.customPageRange, pages.length)
      : pages.map((_, i) => i);
  }, [effectiveSettings.pageRange, effectiveSettings.customPageRange, pages]);

  const selectedPages = useMemo(() => selectedIndices.map(i => pages[i]).filter(Boolean), [selectedIndices, pages]);

  const sheets = useMemo(() => {
    const perSheet = effectiveSettings.pagesPerSheet;
    const out = [];
    for (let i = 0; i < selectedPages.length; i += perSheet) {
      out.push(selectedPages.slice(i, i + perSheet));
    }
    return out;
  }, [selectedPages, effectiveSettings.pagesPerSheet]);

  const safeSheetIdx = Math.min(sheetIndex, Math.max(0, sheets.length - 1));
  const currentSheet = sheets[safeSheetIdx] || [];

  const mmSize =
    effectiveSettings.paperSize === 'Custom'
      ? { width: effectiveSettings.customWidth || 210, height: effectiveSettings.customHeight || 297 }
      : PAPER_SIZES_MM[effectiveSettings.paperSize] || PAPER_SIZES_MM.A4;

  const isLandscape = effectiveSettings.orientation === 'landscape';
  const aspectW = isLandscape ? mmSize.height : mmSize.width;
  const aspectH = isLandscape ? mmSize.width : mmSize.height;
  const previewW = isLandscape ? 280 : 200;
  const previewH = Math.round((previewW * aspectH) / aspectW);

  const perSheet = effectiveSettings.pagesPerSheet || 1;
  const { cols, rows } = getNUpGrid(perSheet, isLandscape);
  const placement = effectiveSettings.placement ?? 'mc';
  const scalePct = effectiveSettings.scalingPercent ?? 100;
  const marginPx = MARGIN_PX[effectiveSettings.margins];
  const gapPx = perSheet > 1 ? 4 : 0;
  const usableW = Math.max(20, previewW - marginPx * 2);
  const usableH = Math.max(20, previewH - marginPx * 2);
  const cellW = (usableW - gapPx * (cols - 1)) / cols;
  const cellH = (usableH - gapPx * (rows - 1)) / rows;

  const colorModeLabel = {
    color: 'Color',
    grayscale: 'Grayscale',
    blackAndWhite: 'Black & White',
  }[effectiveSettings.colorMode];

  const handleDownloadPdf = async () => {
    if (selectedPages.length === 0) return;
    setGeneratingPdf(true);
    setErrorMsg('');
    try {
      const pdfBytes = await generatePrintPdf(pages, effectiveSettings, true);
      const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `xerox-print-${Date.now()}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handlePrint = async () => {
    if (selectedPages.length === 0) {
      setErrorMsg('No document pages selected. Please upload a document on Home first.');
      return;
    }

    setPrintStatus('printing');
    setErrorMsg('');
    setOfferSystemFallback(false);
    setStatusMessage('Preparing print-ready document...');

    try {
      // Case 1: Android Companion USB Direct Print (real UsbManager bridge)
      if (
        connectedPrinter?.connectionType === 'android-usb' &&
        connectedPrinter.directUsbPrintSupported &&
        window.XeroxAndroidBridge
      ) {
        const pdfBytes = await generatePrintPdf(pages, effectiveSettings, true);
        const base64 = uint8ToBase64(pdfBytes);
        const resultRaw = window.XeroxAndroidBridge.printPdfBase64(
          connectedPrinter.id,
          base64,
          JSON.stringify(effectiveSettings)
        );
        const res = JSON.parse(resultRaw);
        if (res.ok) {
          setPrintStatus('success');
          setStatusMessage(res.message || `Sent to ${connectedPrinter.name}`);
        } else {
          setPrintStatus('error');
          setErrorMsg(res.message || 'USB printer rejected or failed the job.');
        }
        return;
      }

      // Case 2: Android Print Framework fallback inside Companion App
      if (window.XeroxAndroidBridge?.isAvailable()) {
        const pdfBytes = await generatePrintPdf(pages, effectiveSettings, false);
        const base64 = uint8ToBase64(pdfBytes);
        const resultRaw = window.XeroxAndroidBridge.printViaAndroidPrintFramework(
          base64,
          `XeroxEditor_${Date.now()}`
        );
        const res = JSON.parse(resultRaw);
        if (res.ok) {
          setPrintStatus('success');
          setStatusMessage('Handed off to Android Print Framework.');
        } else {
          setPrintStatus('error');
          setErrorMsg(res.message || 'Android Print Framework cancelled or failed.');
        }
        return;
      }

      // Case 3: Direct WebUSB Print when printer advertises PDF / PostScript / PCL6 / PCL5
      if (connectedPrinter?.connectionType === 'webusb' && connectedPrinter.directUsbPrintSupported) {
        setStatusMessage(`Spooling directly to ${connectedPrinter.name} via USB...`);
        const res = await printViaWebUsb(connectedPrinter, pages, effectiveSettings);
        if (res.ok) {
          setPrintStatus('success');
          setStatusMessage(res.message);
          return;
        }
        setPrintStatus('error');
        setErrorMsg(res.message);
        setOfferSystemFallback(true);
        return;
      }

      // Case 4: WebUSB printer selected, but direct print was unverified (e.g. OS claimed USB or GDI/SPL printer)
      // Re-probe once in case USB interface became free; otherwise ask user transparently instead of jumping away
      if (connectedPrinter?.connectionType === 'webusb') {
        setStatusMessage(`Checking direct USB access for ${connectedPrinter.name}...`);
        const dev = await findAuthorizedWebUsbDevice(connectedPrinter.id);
        if (dev) {
          const reprobed = await probeWebUsbPrinter(dev);
          setConnectedPrinter(reprobed);
          if (reprobed.directUsbPrintSupported) {
            setStatusMessage(`Spooling directly to ${reprobed.name} via USB...`);
            const res = await printViaWebUsb(reprobed, pages, effectiveSettings);
            if (res.ok) {
              setPrintStatus('success');
              setStatusMessage(res.message);
              return;
            }
            setPrintStatus('error');
            setErrorMsg(res.message);
            setOfferSystemFallback(true);
            return;
          }
          setPrintStatus('error');
          setErrorMsg(
            reprobed.compatibilityWarning ||
            'Printer did not verify PDF/PostScript/PCL6/PCL5 over WebUSB.'
          );
          setOfferSystemFallback(true);
          return;
        }
        setPrintStatus('error');
        setErrorMsg(`${connectedPrinter.name} is disconnected. Plug in the USB OTG cable or reconnect on the Connect tab.`);
        setOfferSystemFallback(true);
        return;
      }

      // Case 5: Standard OS / Browser Print Dialog using clean @media print sheets
      setStatusMessage('Opening system print dialog...');
      window.print();
      setPrintStatus('idle');
    } catch (err) {
      setPrintStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Print failed. Check printer connection and try again.');
    }
  };

  const handleCancelPrint = () => {
    if (window.XeroxAndroidBridge?.isAvailable()) {
      window.XeroxAndroidBridge.cancelActiveJob();
    }
    setPrintStatus('idle');
    setStatusMessage('Print job cancelled.');
  };

  if (printStatus === 'success') {
    return (
      <div className="page-container min-h-screen flex flex-col items-center justify-center px-6 pb-28">
        <div className="w-20 h-20 rounded-full bg-green-500/15 flex items-center justify-center mb-6">
          <CheckCircle size={40} className="text-green-400" />
        </div>
        <h2 className="text-2xl font-bold text-white mb-2">Print Job Submitted</h2>
        <p className="text-slate-400 text-center mb-8 max-w-sm">
          {statusMessage || `Sent to ${connectedPrinter?.name || 'System Print'}`}
        </p>
        <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
          <button
            onClick={async () => {
              await clearAll();
              navigate('/');
            }}
            className="btn-primary flex-1 py-3 text-sm"
          >
            Start New Xerox
          </button>
          <button
            onClick={() => navigate('/')}
            className="btn-secondary flex-1 py-3 text-sm"
          >
            Keep Pages
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="no-print page-container pb-28 min-h-screen">
        <PageHeader title="Print" subtitle="Review summary & print" showSettings />

        {selectedPages.length === 0 ? (
          <div className="px-4 max-w-md mx-auto pt-8">
            <div className="glass-card p-8 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-cyan-500/15 flex items-center justify-center">
                <FileText size={30} className="text-cyan-400" />
              </div>
              <div>
                <p className="text-base font-bold text-white">No Documents Ready to Print</p>
                <p className="text-xs text-slate-400 mt-1">Upload images or PDFs on the Home tab first.</p>
              </div>
              <button onClick={() => navigate('/')} className="btn-primary w-full flex items-center justify-center gap-2">
                <Upload size={16} /> Go to Home & Upload
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 space-y-4 max-w-4xl mx-auto md:grid md:grid-cols-12 md:gap-6 md:space-y-0 items-start">
            {/* Accurate Visual Sheet Preview */}
            <div className="md:col-span-6 glass-card p-5 flex flex-col items-center">
              <div
                className="relative bg-white rounded-lg shadow-card overflow-hidden transition-all"
                style={{ width: previewW, height: previewH }}
              >
                {currentSheet.map((page, slotIdx) => {
                  const col = slotIdx % cols;
                  const row = Math.floor(slotIdx / cols);
                  const cellX = marginPx + col * (cellW + gapPx);
                  const cellY = marginPx + row * (cellH + gapPx);
                  const rot = ((page.rotation || 0) % 360 + 360) % 360;
                  const swap = rot === 90 || rot === 270;
                  const raw = imgSizes[page.id] ?? { w: page.width || 1000, h: page.height || 1400 };
                  const rect = computeSheetImageRect({
                    imgW: swap ? raw.h : raw.w,
                    imgH: swap ? raw.w : raw.h,
                    cellW,
                    cellH,
                    sheetW: previewW,
                    sheetH: previewH,
                    marginX: cellX,
                    marginY: cellY,
                    scalePct,
                    placement,
                    allowMarginExpand: perSheet === 1,
                  });
                  return (
                    <img
                      key={page.id}
                      src={page.dataUrl}
                      alt={page.fileName}
                      onLoad={e => {
                        const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                        if (w > 0 && h > 0) {
                          setImgSizes(prev =>
                            prev[page.id]?.w === w && prev[page.id]?.h === h
                              ? prev
                              : { ...prev, [page.id]: { w, h } }
                          );
                        }
                      }}
                      style={{
                        position: 'absolute',
                        left: rect.x + rect.width / 2,
                        top: rect.y + rect.height / 2,
                        width: swap ? rect.height : rect.width,
                        height: swap ? rect.width : rect.height,
                        maxWidth: 'none',
                        maxHeight: 'none',
                        transform: `translate(-50%, -50%) rotate(${rot}deg)`,
                        filter: effectiveSettings.colorMode === 'grayscale'
                          ? 'grayscale(1)'
                          : effectiveSettings.colorMode === 'blackAndWhite'
                            ? 'grayscale(1) contrast(2.2)'
                            : 'none',
                      }}
                    />
                  );
                })}
              </div>

              {sheets.length > 1 && (
                <div className="flex items-center gap-3 mt-3">
                  <button
                    onClick={() => setSheetIndex(Math.max(0, safeSheetIdx - 1))}
                    disabled={safeSheetIdx === 0}
                    className="btn-icon w-8 h-8 disabled:opacity-30"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span className="text-xs text-slate-400">
                    Sheet {safeSheetIdx + 1} / {sheets.length}
                  </span>
                  <button
                    onClick={() => setSheetIndex(Math.min(sheets.length - 1, safeSheetIdx + 1))}
                    disabled={safeSheetIdx === sheets.length - 1}
                    className="btn-icon w-8 h-8 disabled:opacity-30"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-500 mt-2">
                {effectiveSettings.paperSize === 'Custom'
                  ? `${effectiveSettings.customWidth}×${effectiveSettings.customHeight}mm`
                  : effectiveSettings.paperSize}{' '}
                · {effectiveSettings.orientation} · {effectiveSettings.margins} margins
              </p>
            </div>

            {/* Right column: Summary + Actions */}
            <div className="md:col-span-6 space-y-4">
              <div className="glass-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-white">Print Summary</p>
                  <button onClick={() => navigate('/copies')} className="text-xs text-cyan-400 hover:text-cyan-300">
                    Adjust layout →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <SummaryItem label="Selected Pages" value={`${selectedPages.length} of ${pages.length}`} />
                  <SummaryItem label="Copies" value={`${effectiveSettings.copies}`} />
                  <SummaryItem label="Paper" value={effectiveSettings.paperSize} />
                  <SummaryItem label="Orientation" value={effectiveSettings.orientation} />
                  <SummaryItem label="Color" value={colorModeLabel} />
                  <SummaryItem label="Sides" value={effectiveSettings.printSides === 'single' ? 'Single' : `Double (${effectiveSettings.duplexBinding})`} />
                  <SummaryItem label="Pages/Sheet" value={`${effectiveSettings.pagesPerSheet}`} />
                  <SummaryItem label="Scaling" value={`${effectiveSettings.scalingPercent}%`} />
                </div>
              </div>

              {/* Selected Printer */}
              {connectedPrinter ? (
                <div className={cn(
                  'glass-card p-4 flex items-center justify-between gap-3',
                  connectedPrinter.status === 'ready'
                    ? 'border-green-500/20 bg-green-500/5'
                    : 'border-amber-500/20 bg-amber-500/5'
                )}>
                  <div className="flex items-center gap-3 min-w-0">
                    <Printer size={20} className={connectedPrinter.status === 'ready' ? 'text-green-400' : 'text-amber-400'} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{connectedPrinter.name}</p>
                      <p className={cn('text-xs', connectedPrinter.status === 'ready' ? 'text-green-400' : 'text-amber-400')}>
                        ● {connectedPrinter.status === 'ready' ? 'Ready to print' : 'Detected only (use System Print or Android App)'}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => navigate('/connect')} className="text-xs text-cyan-400 flex-shrink-0">
                    Change
                  </button>
                </div>
              ) : (
                <div className="glass-card p-4 flex items-center justify-between gap-3 border-cyan-500/20 bg-cyan-500/5">
                  <div className="flex items-center gap-3">
                    <Printer size={20} className="text-cyan-400 flex-shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">System / OS Print Dialog</p>
                      <p className="text-xs text-slate-400">Or connect a USB printer</p>
                    </div>
                  </div>
                  <button onClick={() => navigate('/connect')} className="text-xs text-cyan-400 flex-shrink-0">
                    Connect →
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="glass-card p-4 border-red-500/30 bg-red-500/5 flex items-start gap-3">
                  <AlertTriangle size={18} className="text-red-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-2 flex-1">
                    <p className="text-xs text-red-300">{errorMsg}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        onClick={() => { setPrintStatus('idle'); setErrorMsg(''); setOfferSystemFallback(false); }}
                        className="text-xs text-cyan-400 flex items-center gap-1 hover:text-cyan-300"
                      >
                        <RotateCcw size={12} /> Dismiss & retry
                      </button>
                      {offerSystemFallback && (
                        <button
                          onClick={() => window.print()}
                          className="text-xs font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                        >
                          Use System / Android Print instead
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Generate PDF */}
              <button
                onClick={handleDownloadPdf}
                disabled={generatingPdf || selectedPages.length === 0}
                className="btn-secondary w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Download size={17} />
                {generatingPdf ? 'Generating PDF...' : 'Download Print-Ready PDF'}
              </button>

              {/* Print Now */}
              {printStatus !== 'printing' ? (
                <button
                  onClick={handlePrint}
                  disabled={selectedPages.length === 0}
                  className={cn(
                    'w-full py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all duration-200 active:scale-95',
                    selectedPages.length > 0
                      ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-glow-cyan'
                      : 'bg-white/5 border border-white/10 text-slate-500 cursor-not-allowed'
                  )}
                >
                  <Printer size={22} />
                  PRINT NOW
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="w-full py-4 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center gap-3">
                    <div className="spinner" />
                    <span className="text-cyan-400 text-sm font-semibold">{statusMessage || 'Printing...'}</span>
                  </div>
                  <button
                    onClick={handleCancelPrint}
                    className="btn-secondary w-full py-2.5 text-xs text-red-400 flex items-center justify-center gap-1.5"
                  >
                    <XCircle size={14} /> Cancel Job
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-500 text-center pb-2">
                Total sheets: {sheets.length * effectiveSettings.copies}
                {effectiveSettings.printSides === 'double' ? ' (double-sided)' : ''}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Hidden Print-Only Area for clean browser / OS printing */}
      <div className="print-only-area">
        {Array.from({ length: effectiveSettings.copies }).map((_, copyIdx) =>
          sheets.map((sheet, sIdx) => {
            const pMarginMm = { none: 0, minimal: 5, normal: 12, wide: 22 }[effectiveSettings.margins] ?? 12;
            const pGapMm = perSheet > 1 ? 4 : 0;
            const pUsableW = Math.max(10, aspectW - pMarginMm * 2);
            const pUsableH = Math.max(10, aspectH - pMarginMm * 2);
            const pCellW = (pUsableW - pGapMm * (cols - 1)) / cols;
            const pCellH = (pUsableH - pGapMm * (rows - 1)) / rows;
            return (
              <div
                key={`${copyIdx}-${sIdx}`}
                className="print-sheet"
                style={{ position: 'relative', display: 'block', width: `${aspectW}mm`, height: `${aspectH}mm` }}
              >
                {sheet.map((page, slotIdx) => {
                  const col = slotIdx % cols;
                  const row = Math.floor(slotIdx / cols);
                  const cellX = pMarginMm + col * (pCellW + pGapMm);
                  const cellY = pMarginMm + row * (pCellH + pGapMm);
                  const rot = ((page.rotation || 0) % 360 + 360) % 360;
                  const swap = rot === 90 || rot === 270;
                  const raw = imgSizes[page.id] ?? { w: page.width || 1000, h: page.height || 1400 };
                  const rect = computeSheetImageRect({
                    imgW: swap ? raw.h : raw.w,
                    imgH: swap ? raw.w : raw.h,
                    cellW: pCellW,
                    cellH: pCellH,
                    sheetW: aspectW,
                    sheetH: aspectH,
                    marginX: cellX,
                    marginY: cellY,
                    scalePct,
                    placement,
                    allowMarginExpand: perSheet === 1,
                  });
                  return (
                    <img
                      key={page.id}
                      src={page.dataUrl}
                      alt={page.fileName}
                      style={{
                        position: 'absolute',
                        left: `${rect.x + rect.width / 2}mm`,
                        top: `${rect.y + rect.height / 2}mm`,
                        width: `${swap ? rect.height : rect.width}mm`,
                        height: `${swap ? rect.width : rect.height}mm`,
                        maxWidth: 'none',
                        maxHeight: 'none',
                        transform: `translate(-50%, -50%) rotate(${rot}deg)`,
                        filter: effectiveSettings.colorMode === 'grayscale'
                          ? 'grayscale(1)'
                          : effectiveSettings.colorMode === 'blackAndWhite'
                            ? 'grayscale(1) contrast(2.2)'
                            : 'none',
                      }}
                    />
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white/3 rounded-xl px-3 py-2">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-white capitalize truncate">{value}</p>
    </div>
  );
}
