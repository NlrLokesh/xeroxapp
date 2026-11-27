import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import {
  Upload, Camera, FolderOpen, FilePlus, ArrowUp, ArrowDown,
  X, GripVertical, ArrowRight, Image, Layers, AlertCircle, Download, type LucideIcon
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { cn, formatFileSize } from '../utils/helpers';
import { mergeDocumentsToPdf } from '../utils/pdfUtils';

export default function UploadPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { pages, addFiles, removePage, movePage } = useDocument();
  const { upload } = settings;
  const [loading, setLoading] = useState(false);
  const [merging, setMerging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  // Disabling PDF upload must NOT disable image upload.
  // Disabling multiple image upload allows single image selection instead.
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
      const limited = !upload.enableMultipleImageUpload
        ? files.slice(0, 1)
        : files;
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

  const openFileManager = () => {
    const accept = [
      'image/jpeg',
      'image/png',
      'image/webp',
      ...(upload.enablePdfUpload ? ['application/pdf'] : []),
    ].join(',');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = upload.enableMultipleImageUpload || upload.enablePdfUpload;
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files?.length) await handleFiles(Array.from(files));
    };
    input.click();
  };

  const handleMergePdf = async () => {
    if (pages.length === 0) return;
    setMerging(true);
    setErrorMsg(null);
    try {
      const pdfBytes = await mergeDocumentsToPdf(pages);
      const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `xerox-merged-${Date.now()}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to merge documents.');
    } finally {
      setMerging(false);
    }
  };

  // Drag reorder
  const handleDragStart = (index: number) => setDraggingIndex(index);
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOverIndex(index);
  };
  const handleDrop = (e: React.DragEvent, toIndex: number) => {
    e.preventDefault();
    if (draggingIndex !== null && draggingIndex !== toIndex) {
      movePage(draggingIndex, toIndex);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader
        title="Upload Documents"
        subtitle={`${pages.length} page${pages.length !== 1 ? 's' : ''} loaded`}
        showBack
        showSettings
      />

      <div className="px-4 space-y-4 max-w-3xl mx-auto">
        {errorMsg && (
          <div className="glass-card p-3 border-red-500/30 bg-red-500/10 flex items-center gap-2 text-xs text-red-300">
            <AlertCircle size={16} className="text-red-400 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Drop Zone */}
        <div
          {...getRootProps()}
          className={cn(
            'glass-card rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all duration-300',
            isDragActive
              ? 'border-cyan-500/60 bg-cyan-500/5 shadow-glow-sm'
              : 'border-white/10 hover:border-white/20 hover:bg-white/3'
          )}
        >
          <input {...getInputProps()} />
          <div className="flex flex-col items-center gap-3">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 flex items-center justify-center">
              {loading ? (
                <div className="spinner" />
              ) : (
                <Upload size={28} className="text-cyan-400" />
              )}
            </div>
            <div>
              <p className="font-semibold text-white">
                {loading
                  ? 'Processing files...'
                  : isDragActive
                    ? 'Drop files here'
                    : upload.enableMultipleImageUpload
                      ? 'Tap or drag & drop files'
                      : 'Tap to select a photo'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {[
                  upload.enableMultipleImageUpload ? 'JPG, PNG, WebP (Multi)' : 'JPG, PNG, WebP (Single)',
                  upload.enablePdfUpload && 'PDF',
                ].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-3 gap-2">
          {upload.enableCameraCapture && (
            <QuickAction icon={Camera} label="Camera" color="from-pink-500 to-rose-500" onClick={openCamera} />
          )}
          <QuickAction
            icon={Image}
            label={upload.enableMultipleImageUpload ? 'Gallery' : 'Photo'}
            color="from-purple-500 to-indigo-500"
            onClick={openGallery}
          />
          {upload.enableFileManager && (
            <QuickAction icon={FolderOpen} label="Files" color="from-orange-500 to-amber-500" onClick={openFileManager} />
          )}
        </div>

        {/* Document Merging Bar */}
        {upload.enableDocumentMerging && pages.length > 1 && (
          <div className="glass-card p-3.5 flex items-center justify-between gap-3 border-cyan-500/20 bg-cyan-500/5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Layers size={18} className="text-cyan-400 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">Document Merging Ready</p>
                <p className="text-[11px] text-slate-400 truncate">
                  {pages.length} pages will be combined into one document
                </p>
              </div>
            </div>
            <button
              onClick={handleMergePdf}
              disabled={merging}
              className="btn-secondary px-3 py-2 text-xs font-semibold flex items-center gap-1.5 flex-shrink-0"
            >
              <Download size={14} />
              {merging ? 'Merging...' : 'Save PDF'}
            </button>
          </div>
        )}

        {/* Page List */}
        {pages.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-white">Pages ({pages.length})</p>
              {(upload.enableFileManager || upload.enableMultipleImageUpload) && (
                <button
                  onClick={upload.enableFileManager ? openFileManager : openGallery}
                  className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
                >
                  <FilePlus size={14} />
                  Add more
                </button>
              )}
            </div>
            <div className="space-y-2">
              {pages.map((page, index) => (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => handleDragStart(index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDrop={(e) => handleDrop(e, index)}
                  className={cn(
                    'glass-card p-3 flex items-center gap-3 transition-all duration-200',
                    dragOverIndex === index && 'border-cyan-500/40 bg-cyan-500/5',
                    draggingIndex === index && 'opacity-50'
                  )}
                >
                  <GripVertical size={18} className="text-slate-600 cursor-grab flex-shrink-0 hidden sm:block" />

                  <div className="w-12 h-14 rounded-lg overflow-hidden bg-white/5 flex-shrink-0">
                    <img src={page.dataUrl} alt={page.fileName} className="w-full h-full object-cover" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{page.fileName}</p>
                    <p className="text-xs text-slate-500">
                      {page.type.toUpperCase()} · {formatFileSize(page.fileSize)} · Page {index + 1}
                    </p>
                  </div>

                  {/* Mobile-friendly reorder buttons */}
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => index > 0 && movePage(index, index - 1)}
                      disabled={index === 0}
                      className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-white/10 text-slate-400 disabled:opacity-25"
                      aria-label="Move page up"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      onClick={() => index < pages.length - 1 && movePage(index, index + 1)}
                      disabled={index === pages.length - 1}
                      className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-white/10 text-slate-400 disabled:opacity-25"
                      aria-label="Move page down"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      onClick={() => removePage(page.id)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-red-500/15 hover:text-red-400 text-slate-500 transition-colors"
                      aria-label="Remove page"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Continue button */}
        {pages.length > 0 && (
          <button
            onClick={() => navigate(settings.homeScreen.showCropEnhanceButton ? '/enhance' : '/print-settings')}
            className="btn-primary w-full flex items-center justify-center gap-2 py-4"
          >
            {settings.homeScreen.showCropEnhanceButton ? 'Continue to Enhance' : 'Continue to Print Settings'}
            <ArrowRight size={18} />
          </button>
        )}
      </div>
    </div>
  );
}

function QuickAction({ icon: Icon, label, color, onClick }: {
  icon: LucideIcon;
  label: string;
  color: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="glass-card p-4 flex flex-col items-center gap-2 hover:bg-white/8 active:scale-95 transition-all"
    >
      <div className={cn('w-10 h-10 rounded-xl bg-gradient-to-br flex items-center justify-center', color)}>
        <Icon size={20} className="text-white" />
      </div>
      <span className="text-xs text-slate-300 font-medium">{label}</span>
    </button>
  );
}
