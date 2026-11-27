import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, FileText, AlertTriangle, CheckCircle, X, RotateCcw } from 'lucide-react';
import { useDocument } from '../contexts/DocumentContext';
import { useSettings } from '../contexts/SettingsContext';
import PageHeader from '../components/layout/PageHeader';
import { cn, PAPER_SIZES_MM } from '../utils/helpers';

type PrintStatus = 'idle' | 'printing' | 'success' | 'error';

export default function PrintPreviewPage() {
  const navigate = useNavigate();
  const { pages, currentPageIndex, printSettings, connectedPrinter } = useDocument();
  const { settings } = useSettings();
  const [printStatus, setPrintStatus] = useState<PrintStatus>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const currentPage = pages[currentPageIndex];
  const paperDims = PAPER_SIZES_MM[printSettings.paperSize] || PAPER_SIZES_MM['A4'];
  const isLandscape = printSettings.orientation === 'landscape';
  const previewW = isLandscape ? 220 : 160;
  const previewH = isLandscape ? 160 : 220;

  const colorModeLabel = {
    color: 'Color',
    grayscale: 'Grayscale',
    blackAndWhite: 'Black & White',
  }[printSettings.colorMode];

  const handlePrint = async () => {
    if (!connectedPrinter) {
      setErrorMsg('No printer connected. Please connect a printer first.');
      return;
    }
    if (pages.length === 0) {
      setErrorMsg('No document loaded. Please upload a document first.');
      return;
    }

    setPrintStatus('printing');
    setErrorMsg('');

    // Attempt to use Web Print API or native print
    try {
      // Use browser's print dialog as fallback
      window.print();
      await new Promise(res => setTimeout(res, 2000));
      setPrintStatus('success');
    } catch (err) {
      setPrintStatus('error');
      setErrorMsg('Print failed. Please check your printer connection and try again.');
    }
  };

  const handleRetry = () => {
    setPrintStatus('idle');
    setErrorMsg('');
  };

  if (printStatus === 'success') {
    return (
      <div className="page-container min-h-screen flex flex-col items-center justify-center px-6">
        <div className="w-20 h-20 rounded-full bg-green-500/15 flex items-center justify-center mb-6">
          <CheckCircle size={40} className="text-green-400" />
        </div>
        <h2 className="text-2xl font-bold text-white mb-2">Print Sent!</h2>
        <p className="text-slate-400 text-center mb-8">
          Your document was sent to {connectedPrinter?.name}
        </p>
        <button onClick={() => { navigate('/'); }} className="btn-primary px-10 py-3">
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader title="Print Preview" showBack />

      <div className="px-4 space-y-4">
        {/* Document Preview */}
        <div className="glass-card p-6 flex flex-col items-center">
          <div
            className="bg-white rounded-lg shadow-card overflow-hidden relative mb-3"
            style={{ width: previewW, height: previewH }}
          >
            {currentPage ? (
              <img
                src={currentPage.dataUrl}
                alt="Preview"
                className="w-full h-full object-contain"
                style={{
                  transform: `rotate(${currentPage.rotation || 0}deg)`,
                  filter: printSettings.colorMode === 'grayscale'
                    ? 'grayscale(1)'
                    : printSettings.colorMode === 'blackAndWhite'
                      ? 'grayscale(1) contrast(2)'
                      : 'none',
                }}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gray-100">
                <FileText size={40} className="text-gray-300" />
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {printSettings.paperSize} · {printSettings.orientation === 'portrait' ? 'Portrait' : 'Landscape'}
          </p>
        </div>

        {/* Print Summary */}
        <div className="glass-card p-4 space-y-3">
          <p className="text-sm font-bold text-white">Print Summary</p>
          <div className="grid grid-cols-2 gap-2">
            <SummaryItem label="Pages" value={`${pages.length} page${pages.length !== 1 ? 's' : ''}`} />
            <SummaryItem label="Copies" value={`${printSettings.copies}`} />
            <SummaryItem label="Paper" value={printSettings.paperSize} />
            <SummaryItem label="Orientation" value={printSettings.orientation === 'portrait' ? 'Portrait' : 'Landscape'} />
            <SummaryItem label="Color" value={colorModeLabel} />
            <SummaryItem label="Sides" value={printSettings.printSides === 'single' ? 'Single' : 'Double'} />
            <SummaryItem label="Pages/Sheet" value={`${printSettings.pagesPerSheet}`} />
            <SummaryItem label="Scaling" value={
              printSettings.scaling === 'custom'
                ? `${printSettings.customScalePercent}%`
                : printSettings.scaling === 'fit' ? 'Fit' : 'Actual'
            } />
          </div>
        </div>

        {/* Printer Info */}
        {connectedPrinter ? (
          <div className="glass-card p-4 flex items-center gap-3 border-green-500/20 bg-green-500/5">
            <Printer size={20} className="text-green-400 flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">{connectedPrinter.name}</p>
              <p className="text-xs text-green-400">● Ready</p>
            </div>
          </div>
        ) : (
          <div className="glass-card p-4 flex items-center gap-3 border-orange-500/20 bg-orange-500/5">
            <AlertTriangle size={20} className="text-orange-400 flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">No Printer Connected</p>
              <button onClick={() => navigate('/printer')} className="text-xs text-cyan-400 hover:text-cyan-300">
                Connect a printer →
              </button>
            </div>
          </div>
        )}

        {/* Error */}
        {errorMsg && (
          <div className="glass-card p-4 border-red-500/30 bg-red-500/5 flex items-start gap-3">
            <AlertTriangle size={18} className="text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm text-red-300">{errorMsg}</p>
              <button onClick={handleRetry} className="text-xs text-cyan-400 mt-1 flex items-center gap-1 hover:text-cyan-300">
                <RotateCcw size={12} /> Try again
              </button>
            </div>
          </div>
        )}

        {/* Print Now button */}
        {printStatus !== 'printing' ? (
          <button
            onClick={handlePrint}
            disabled={!connectedPrinter || pages.length === 0}
            className={cn(
              'w-full py-5 rounded-2xl font-bold text-xl flex items-center justify-center gap-3 transition-all duration-200 active:scale-95',
              connectedPrinter && pages.length > 0
                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-glow-cyan hover:shadow-glow-cyan'
                : 'bg-white/5 border border-white/10 text-slate-500 cursor-not-allowed'
            )}
          >
            <Printer size={24} />
            PRINT NOW
          </button>
        ) : (
          <div className="w-full py-5 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center gap-3">
            <div className="spinner" />
            <span className="text-cyan-400 font-semibold">Printing...</span>
          </div>
        )}

        <p className="text-xs text-slate-500 text-center pb-2">
          Total: {pages.length * printSettings.copies} sheet{pages.length * printSettings.copies !== 1 ? 's' : ''}
          {printSettings.printSides === 'double' ? ' (double-sided)' : ''}
        </p>
      </div>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white/3 rounded-xl px-3 py-2">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-white">{value}</p>
    </div>
  );
}
