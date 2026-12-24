import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import {
  Upload, Camera, FolderOpen, FilePlus, FileText, ArrowUp, ArrowDown,
  X, Image, Layers, AlertCircle, Download, Scan, Settings, Check,
  Clock, Wifi, WifiOff, ChevronDown, ChevronRight, Sliders, Trash2, QrCode, UserCheck, RefreshCw
} from 'lucide-react';
import type { CustomerOrder } from '../types';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import CounterQrModal from '../components/shop/CounterQrModal';
import { cn, formatFileSize } from '../utils/helpers';
import { mergeDocumentsToPdf } from '../utils/pdfUtils';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.round(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(ts).toLocaleDateString();
}

export default function HomePage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const {
    pages,
    addFiles,
    removePage,
    movePage,
    clearAll,
    connectedPrinter,
    recentDocuments,
    loadRecentDoc,
    incomingOrders,
    openIncomingOrder,
    removeIncomingOrder,
    clearOpenedOrders,
    syncIncomingOrders,
    activeCustomerName,
    relayOnline,
  } = useDocument();
  const { upload, homeScreen, printerSettingsVisibility } = settings;

  const [loading, setLoading] = useState(false);
  const [merging, setMerging] = useState(false);
  const [syncingOrders, setSyncingOrders] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [showRecent, setShowRecent] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [openingOrderId, setOpeningOrderId] = useState<string | null>(null);

  const handleOpenCustomerOrder = async (order: CustomerOrder) => {
    if (openingOrderId) return;
    setOpeningOrderId(order.id);
    setErrorMsg(null);
    try {
      await openIncomingOrder(order);
      navigate('/edit');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load customer document.');
    } finally {
      setOpeningOrderId(null);
    }
  };

  const unreadOrderCount = incomingOrders.filter(o => !o.read).length;
  const openedOrderCount = incomingOrders.length - unreadOrderCount;

  const handleManualSyncOrders = async () => {
    setSyncingOrders(true);
    try {
      await syncIncomingOrders();
    } finally {
      setSyncingOrders(false);
    }
  };

  const acceptedFormats: Record<string, string[]> = {
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/png': ['.png'],
    'image/webp': ['.webp'],
  };
  if (upload.enablePdfUpload) {
    acceptedFormats['application/pdf'] = ['.pdf'];
  }

  const handleFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const limited = !upload.enableMultipleImageUpload ? files.slice(0, 1) : files;
      await addFiles(limited);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process selected file.');
    } finally {
      setLoading(false);
    }
  }, [addFiles, upload.enableMultipleImageUpload]);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    await handleFiles(acceptedFiles);
  }, [handleFiles]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: acceptedFormats,
    multiple: upload.enableMultipleImageUpload || upload.enablePdfUpload,
  });

  const openCamera = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files?.length) await handleFiles(Array.from(files));
    };
    input.click();
  };

  const openGallery = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/*';
    input.multiple = upload.enableMultipleImageUpload;
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files?.length) await handleFiles(Array.from(files));
    };
    input.click();
  };

  const openFiles = () => {
    const input = document.createElement('input');
    input.type = 'file';
    const accepts = ['image/jpeg', 'image/png', 'image/webp'];
    if (upload.enablePdfUpload) accepts.push('application/pdf');
    input.accept = accepts.join(',');
    input.multiple = upload.enableMultipleImageUpload || upload.enablePdfUpload;
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files?.length) await handleFiles(Array.from(files));
    };
    input.click();
  };

  const handleMergeDownload = async () => {
    setMerging(true);
    try {
      const pdfBytes = await mergeDocumentsToPdf(pages);
      const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'merged-document.pdf';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg('Failed to merge documents.');
    } finally {
      setMerging(false);
    }
  };

  const handleDragStart = (index: number) => setDraggingIndex(index);
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOverIndex(index);
  };
  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggingIndex !== null && draggingIndex !== index) {
      movePage(draggingIndex, index);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };
  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const hasPages = pages.length > 0;

  return (
    <div className="page-container pb-28 min-h-screen">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="px-4 pt-5 pb-4 flex items-center justify-between safe-top">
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
                onClick={() => navigate('/connect')}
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
                <span className="max-w-[90px] truncate">
                  {connectedPrinter ? connectedPrinter.name : 'No printer'}
                </span>
              </button>
            )}
            <button
              onClick={() => setShowQrModal(true)}
              className="btn-icon w-9 h-9 relative"
              title="Customer Counter QR"
              aria-label="Open Customer Counter QR"
            >
              <QrCode size={17} className="text-cyan-400" />
              <span
                className={cn(
                  'absolute top-1.5 right-1.5 w-2 h-2 rounded-full',
                  relayOnline ? 'bg-green-400' : 'bg-amber-400'
                )}
              />
            </button>
            <button
              onClick={() => navigate('/settings')}
              className="btn-icon w-9 h-9"
              aria-label="Open App Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </div>

        <div className="px-4 space-y-4">
          {/* Error */}
          {errorMsg && (
            <div className="glass-card p-3 flex items-center gap-2 border-red-500/20 bg-red-500/5 text-xs text-red-400">
              <AlertCircle size={14} className="flex-shrink-0" />
              <span className="flex-1">{errorMsg}</span>
              <button onClick={() => setErrorMsg(null)}><X size={14} /></button>
            </div>
          )}

          {/* Upload Zone */}
          {homeScreen.showUploadButton && (
            <div
              {...getRootProps()}
              className={cn(
                'glass-card rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all duration-200',
                isDragActive
                  ? 'border-cyan-500/60 bg-cyan-500/5 scale-[1.01]'
                  : 'border-white/10 hover:border-cyan-500/30 hover:bg-white/3'
              )}
            >
              <input {...getInputProps()} />
              {loading ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="spinner" />
                  <p className="text-sm text-slate-400">Processing files…</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/20 flex items-center justify-center">
                    <Upload size={30} className="text-cyan-400" />
                  </div>
                  <div>
                    <p className="font-semibold text-white text-base">
                      {isDragActive ? 'Drop files here' : 'Upload Documents'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      JPG, PNG, WebP{upload.enablePdfUpload ? ', PDF' : ''} · Drag & drop or tap
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Quick Action Buttons */}
          <div className={cn(
            'grid gap-2',
            [upload.enableCameraCapture, true, upload.enableFileManager].filter(Boolean).length === 3
              ? 'grid-cols-3'
              : [upload.enableCameraCapture, true, upload.enableFileManager].filter(Boolean).length === 2
                ? 'grid-cols-2'
                : 'grid-cols-1'
          )}>
            {upload.enableCameraCapture && (
              <QuickActionBtn icon={Camera} label="Camera" onClick={openCamera} color="from-pink-500 to-rose-500" />
            )}
            <QuickActionBtn icon={Image} label="Gallery" onClick={openGallery} color="from-purple-500 to-indigo-500" />
            {upload.enableFileManager && (
              <QuickActionBtn icon={FolderOpen} label="Files" onClick={openFiles} color="from-blue-500 to-cyan-500" />
            )}
          </div>

          {/* Page list */}
          {hasPages && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Layers size={13} className="text-cyan-400 flex-shrink-0" />
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider truncate">
                    {pages.length} Page{pages.length !== 1 ? 's' : ''}
                    {activeCustomerName ? ` · ${activeCustomerName}` : ''}
                  </p>
                </div>
                <div className="flex gap-3">
                  {upload.enableDocumentMerging && pages.length > 1 && (
                    <button
                      onClick={handleMergeDownload}
                      disabled={merging}
                      className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 disabled:opacity-50"
                    >
                      <Download size={12} />
                      {merging ? 'Merging…' : 'Save PDF'}
                    </button>
                  )}
                  <button
                    onClick={openFiles}
                    className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
                  >
                    <FilePlus size={12} />
                    Add more
                  </button>
                  <button
                    onClick={clearAll}
                    className="flex items-center gap-1 text-xs text-red-400/80 hover:text-red-300"
                    title="Clear current pages"
                  >
                    <Trash2 size={12} />
                    Clear
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto scrollbar-hide">
                {pages.map((page, index) => (
                  <div
                    key={page.id}
                    draggable
                    onDragStart={() => handleDragStart(index)}
                    onDragOver={(e) => handleDragOver(e, index)}
                    onDrop={(e) => handleDrop(e, index)}
                    onDragEnd={handleDragEnd}
                    className={cn(
                      'glass-card p-2.5 flex items-center gap-3 transition-all duration-150 cursor-grab active:cursor-grabbing',
                      dragOverIndex === index && draggingIndex !== index && 'border-cyan-500/40 bg-cyan-500/5',
                      draggingIndex === index && 'opacity-50'
                    )}
                  >
                    <img
                      src={page.dataUrl}
                      alt={page.fileName}
                      className="w-10 h-12 rounded-lg object-cover bg-white/5 flex-shrink-0"
                      style={{ transform: `rotate(${page.rotation || 0}deg)` }}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{page.fileName}</p>
                      <p className="text-[11px] text-slate-500">
                        {page.type === 'pdf' ? 'PDF' : 'Image'} · {formatFileSize(page.fileSize)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => movePage(index, Math.max(0, index - 1))}
                        disabled={index === 0}
                        className="btn-icon w-7 h-7 disabled:opacity-20"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        onClick={() => movePage(index, Math.min(pages.length - 1, index + 1))}
                        disabled={index === pages.length - 1}
                        className="btn-icon w-7 h-7 disabled:opacity-20"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        onClick={() => removePage(page.id)}
                        className="btn-icon w-7 h-7 text-red-400/60 hover:text-red-400"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Continue to Edit */}
              <button
                onClick={() => navigate('/edit')}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-glow-sm active:scale-95 transition-all"
              >
                <Sliders size={16} />
                Continue to Edit
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          {/* Recent Documents */}
          {homeScreen.showRecentDocuments && recentDocuments.length > 0 && (
            <div>
              <button
                onClick={() => setShowRecent(r => !r)}
                className="flex items-center gap-1.5 mb-2 w-full text-left"
              >
                <Clock size={13} className="text-slate-500" />
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex-1">Recent Documents</p>
                <ChevronDown size={14} className={cn('text-slate-500 transition-transform', showRecent && 'rotate-180')} />
              </button>
              {showRecent && (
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
              )}
            </div>
          )}
          {/* Customer Requests / Incoming QR Portal Orders at bottom of Home */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <UserCheck size={14} className={unreadOrderCount > 0 ? 'text-cyan-400' : 'text-slate-500'} />
                <p className={cn(
                  'text-xs font-semibold uppercase tracking-wider truncate',
                  unreadOrderCount > 0 ? 'text-cyan-400' : 'text-slate-400'
                )}>
                  Customer Orders{incomingOrders.length > 0 ? ` (${incomingOrders.length})` : ''}
                </p>
                {unreadOrderCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-400/40 text-[10px] font-black text-cyan-200 leading-none">
                    {unreadOrderCount} New
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5 flex-shrink-0">
                {openedOrderCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearOpenedOrders()}
                    className="text-[11px] text-slate-400 hover:text-red-300 transition-colors"
                    title="Delete all already opened orders"
                  >
                    Clear opened
                  </button>
                )}
                <button
                  onClick={handleManualSyncOrders}
                  disabled={syncingOrders}
                  className="text-[11px] text-slate-400 hover:text-cyan-400 flex items-center gap-1 disabled:opacity-50"
                  title="Check for new customer uploads"
                >
                  <RefreshCw size={12} className={syncingOrders ? 'animate-spin text-cyan-400' : ''} />
                  {syncingOrders ? 'Checking…' : 'Check'}
                </button>
                <button
                  onClick={() => setShowQrModal(true)}
                  className="text-[11px] text-slate-400 hover:text-cyan-400 flex items-center gap-1"
                >
                  <QrCode size={12} /> Show QR
                </button>
              </div>
            </div>

            {incomingOrders.length > 0 && (
              <div className="space-y-2">
                {incomingOrders.map(order => {
                  const firstItem = order.photos[0];
                  const hasPdf = order.photos.some(p => p.type === 'pdf');
                  const itemLabel = hasPdf ? 'file' : 'photo';
                  const isOpening = openingOrderId === order.id;
                  const isOpened = Boolean(order.read);
                  return (
                    <div
                      key={order.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleOpenCustomerOrder(order)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenCustomerOrder(order);
                        }
                      }}
                      className={cn(
                        'glass-card p-3 flex items-center gap-3 text-left cursor-pointer transition-all active:scale-[0.99]',
                        !isOpened
                          ? 'border-cyan-400/55 bg-gradient-to-r from-cyan-500/12 to-blue-600/8 shadow-[0_0_20px_rgba(34,211,238,0.1)] hover:border-cyan-300/70'
                          : 'border-white/5 bg-white/[0.02] opacity-80 hover:opacity-100 hover:border-white/20'
                      )}
                    >
                      <div className="relative flex-shrink-0">
                        {firstItem?.type === 'pdf' ? (
                          <div className="w-11 h-12 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex flex-col items-center justify-center text-cyan-300">
                            <FileText size={16} />
                            <span className="text-[8px] font-bold mt-0.5">PDF</span>
                          </div>
                        ) : firstItem?.dataUrl ? (
                          <img
                            src={firstItem.dataUrl}
                            alt={order.customerName}
                            className={cn(
                              'w-11 h-12 rounded-xl object-cover bg-white/5 border border-white/10',
                              isOpened && 'grayscale-[25%] opacity-85'
                            )}
                          />
                        ) : (
                          <div className="w-11 h-12 rounded-xl bg-cyan-500/15 flex items-center justify-center text-cyan-400 font-bold">
                            {order.customerName.charAt(0).toUpperCase() || '?'}
                          </div>
                        )}
                        {!isOpened && (
                          <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-cyan-400 border-2 border-navy-900 animate-pulse shadow-[0_0_8px_#22d3ee]" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className={cn(
                            'text-sm font-bold truncate',
                            isOpened ? 'text-slate-300' : 'text-white'
                          )}>
                            {order.customerName}
                          </p>
                          {!isOpened ? (
                            <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-cyan-400/20 border border-cyan-400/40 text-cyan-200 tracking-wide">
                              New
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-400">
                              <Check size={9} /> Opened
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {order.photos.length} {itemLabel}{order.photos.length !== 1 ? 's' : ''} ·{' '}
                          <span className={isOpened ? 'text-slate-300 font-medium' : 'text-cyan-400 font-semibold'}>
                            {order.copies} {order.copies === 1 ? 'copy' : 'copies'}
                          </span>
                          {' · '}
                          {formatRelativeTime(order.createdAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          disabled={isOpening}
                          onClick={e => {
                            e.stopPropagation();
                            void handleOpenCustomerOrder(order);
                          }}
                          className={cn(
                            'text-[11px] font-bold px-2.5 py-1.5 rounded-lg active:scale-95 disabled:opacity-60 transition-all',
                            !isOpened
                              ? 'text-white bg-gradient-to-r from-cyan-500 to-blue-600 shadow-glow-sm'
                              : 'text-slate-200 bg-white/10 border border-white/15 hover:bg-cyan-500/20 hover:border-cyan-400/40'
                          )}
                        >
                          {isOpening ? 'Opening…' : 'Edit →'}
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            void removeIncomingOrder(order.id);
                          }}
                          className={cn(
                            'btn-icon w-8 h-8 transition-colors',
                            isOpened
                              ? 'text-red-400/80 hover:text-red-300 hover:bg-red-500/15'
                              : 'text-red-400/50 hover:text-red-400'
                          )}
                          aria-label={`Delete order from ${order.customerName}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <CounterQrModal open={showQrModal} onClose={() => setShowQrModal(false)} />
    </div>
  );
}

function QuickActionBtn({ icon: Icon, label, onClick, color }: {
  icon: React.ElementType; label: string; onClick: () => void; color: string;
}) {
  return (
    <button
      onClick={onClick}
      className="glass-card p-3 flex flex-col items-center gap-2 hover:border-white/20 active:scale-95 transition-all"
    >
      <div className={cn('w-9 h-9 rounded-xl bg-gradient-to-br flex items-center justify-center', color)}>
        <Icon size={18} className="text-white" />
      </div>
      <span className="text-[11px] text-slate-400 font-medium">{label}</span>
    </button>
  );
}
