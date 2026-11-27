import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload, Sliders, FileText, Printer, Scan,
  ChevronLeft, ChevronRight, Settings,
  FileX, Wifi, WifiOff, Clock
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import DocumentPreview from '../components/preview/DocumentPreview';
import { cn, formatFileSize } from '../utils/helpers';

export default function HomePage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const {
    pages,
    currentPageIndex,
    connectedPrinter,
    recentDocuments,
    setCurrentPageIndex,
    loadRecentDoc,
  } = useDocument();
  const { homeScreen, printerSettingsVisibility } = settings;

  const hasDocument = pages.length > 0;
  const currentPage = pages[currentPageIndex];

  const workflowSteps = [
    {
      key: 'upload',
      icon: Upload,
      label: 'Upload',
      desc: 'Add documents',
      path: '/upload',
      show: homeScreen.showUploadButton,
      color: 'from-blue-500 to-cyan-500',
      active: true,
    },
    {
      key: 'enhance',
      icon: Sliders,
      label: 'Enhance',
      desc: 'Crop & improve',
      path: '/enhance',
      show: homeScreen.showCropEnhanceButton,
      color: 'from-purple-500 to-pink-500',
      active: hasDocument,
    },
    {
      key: 'settings',
      icon: FileText,
      label: 'Print Setup',
      desc: 'Paper & copies',
      path: '/print-settings',
      show: homeScreen.showPrintSettings,
      color: 'from-orange-500 to-yellow-500',
      active: hasDocument,
    },
    {
      key: 'printer',
      icon: Printer,
      label: 'Connect',
      desc: 'USB & Print',
      path: '/printer',
      show: homeScreen.showPrinterConnection,
      color: 'from-green-500 to-emerald-500',
      active: true,
    },
  ].filter(s => s.show);

  return (
    <div className="page-container pb-24 min-h-screen">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="px-4 pt-5 pb-2 flex items-center justify-between safe-top">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-glow-sm">
              <Scan size={22} className="text-white" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight text-gradient">Xerox Editor</h1>
              <p className="text-[10px] text-slate-500 leading-none">Smart Print Studio</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {printerSettingsVisibility.connectionStatus && (
              <button
                onClick={() => navigate('/printer')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                  connectedPrinter?.status === 'ready'
                    ? 'bg-green-500/10 border-green-500/30 text-green-400'
                    : connectedPrinter
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                      : 'bg-white/5 border-white/10 text-slate-500'
                )}
              >
                {connectedPrinter?.status === 'ready' ? <Wifi size={12} /> : <WifiOff size={12} />}
                <span className="max-w-[110px] truncate">
                  {connectedPrinter ? connectedPrinter.name : 'No printer'}
                </span>
              </button>
            )}
            <button
              onClick={() => navigate('/settings')}
              className="btn-icon w-9 h-9"
              aria-label="Open App Settings"
              title="App Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </div>

        {/* Document Preview */}
        {homeScreen.showDocumentPreview && (
          <div className="mx-4 mt-3 mb-4">
            {hasDocument ? (
              <DocumentPreview />
            ) : (
              <EmptyPreview
                showUploadButton={homeScreen.showUploadButton}
                onUpload={() => navigate('/upload')}
              />
            )}
          </div>
        )}

        {/* Recent Documents */}
        {homeScreen.showRecentDocuments && recentDocuments.length > 0 && (
          <div className="px-4 mb-4">
            <div className="flex items-center gap-1.5 mb-2">
              <Clock size={13} className="text-slate-500" />
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Recent Documents</p>
            </div>
            <div className="flex gap-2.5 overflow-x-auto scrollbar-hide pb-1">
              {recentDocuments.map(doc => (
                <button
                  key={doc.id}
                  onClick={() => loadRecentDoc(doc)}
                  className="glass-card p-2.5 flex items-center gap-2.5 flex-shrink-0 min-w-[180px] max-w-[220px] hover:border-cyan-500/30 transition-all text-left"
                >
                  <img
                    src={doc.thumbnailDataUrl}
                    alt={doc.name}
                    className="w-10 h-12 rounded-lg object-cover bg-white/5 flex-shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{doc.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {doc.pageCount} pg{doc.pageCount !== 1 ? 's' : ''} · {formatFileSize(doc.sizeBytes)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Workflow Steps */}
        {workflowSteps.length > 0 && (
          <div className="px-4 mb-4">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Workflow</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {workflowSteps.map((step) => {
                const Icon = step.icon;
                return (
                  <button
                    key={step.key}
                    onClick={() => navigate(step.path)}
                    className={cn(
                      'glass-card compact-pad p-4 text-left transition-all duration-200 active:scale-95',
                      step.active
                        ? 'hover:border-white/20 hover:bg-white/8'
                        : 'opacity-50 cursor-not-allowed'
                    )}
                    disabled={!step.active}
                  >
                    <div className={cn(
                      'w-10 h-10 rounded-xl bg-gradient-to-br flex items-center justify-center mb-3 shadow-glow-sm',
                      step.color
                    )}>
                      <Icon size={20} className="text-white" />
                    </div>
                    <p className="font-semibold text-white text-sm">{step.label}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{step.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Page Info Bar */}
        {hasDocument && (
          <div className="mx-4 mb-4 glass-card p-3 flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/15 flex items-center justify-center flex-shrink-0">
                <FileText size={16} className="text-cyan-400" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{pages.length} page{pages.length !== 1 ? 's' : ''}</p>
                <p className="text-xs text-slate-500 truncate">
                  {currentPage?.fileName || 'Document'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))}
                disabled={currentPageIndex === 0}
                className="btn-icon w-8 h-8 disabled:opacity-30"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-xs text-slate-400 min-w-[36px] text-center">
                {currentPageIndex + 1}/{pages.length}
              </span>
              <button
                onClick={() => setCurrentPageIndex(Math.min(pages.length - 1, currentPageIndex + 1))}
                disabled={currentPageIndex === pages.length - 1}
                className="btn-icon w-8 h-8 disabled:opacity-30"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Print Button */}
        {homeScreen.showQuickPrintButton && (
          <div className="px-4">
            <button
              onClick={() => navigate(hasDocument ? '/print-preview' : '/upload')}
              className={cn(
                'w-full py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all duration-200 active:scale-95',
                hasDocument
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-glow-cyan'
                  : 'bg-white/5 border border-white/10 text-slate-400'
              )}
            >
              <Printer size={22} />
              {hasDocument ? 'Print Document' : 'Upload to Print'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyPreview({ showUploadButton, onUpload }: { showUploadButton: boolean; onUpload: () => void }) {
  return (
    <div
      className={cn(
        'glass-card rounded-2xl flex flex-col items-center justify-center py-12 px-6 border-dashed border-2 border-white/10 transition-all duration-300',
        showUploadButton && 'cursor-pointer hover:border-cyan-500/30 hover:bg-white/5'
      )}
      onClick={showUploadButton ? onUpload : undefined}
    >
      <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/20 flex items-center justify-center mb-4">
        <FileX size={36} className="text-cyan-400/60" />
      </div>
      <p className="text-white font-semibold text-lg mb-1">No document</p>
      <p className="text-slate-500 text-sm text-center mb-5">Upload a photo or PDF to get started</p>
      {showUploadButton && (
        <div className="flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-blue-600 text-white px-6 py-3 rounded-xl font-semibold text-sm shadow-glow-sm">
          <Upload size={16} />
          Upload Documents
        </div>
      )}
    </div>
  );
}
