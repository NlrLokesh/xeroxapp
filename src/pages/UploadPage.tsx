import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import {
  Upload, Camera, FolderOpen, FilePlus,
  X, GripVertical, ArrowRight, Image, FileText, LucideIcon
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { cn, formatFileSize } from '../utils/helpers';

export default function UploadPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { pages, addFiles, removePage, movePage } = useDocument();
  const { upload } = settings;
  const [loading, setLoading] = useState(false);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const acceptedFormats: Record<string, string[]> = {};
  if (upload.enableMultipleImageUpload) {
    acceptedFormats['image/jpeg'] = ['.jpg', '.jpeg'];
    acceptedFormats['image/png'] = ['.png'];
    acceptedFormats['image/webp'] = ['.webp'];
  }
  if (upload.enablePdfUpload) {
    acceptedFormats['application/pdf'] = ['.pdf'];
  }

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (!acceptedFiles.length) return;
    setLoading(true);
    try {
      await addFiles(acceptedFiles);
    } finally {
      setLoading(false);
    }
  }, [addFiles]);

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
      if (files?.length) {
        setLoading(true);
        await addFiles(Array.from(files));
        setLoading(false);
      }
    };
    input.click();
  };

  const openGallery = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files?.length) {
        setLoading(true);
        await addFiles(Array.from(files));
        setLoading(false);
      }
    };
    input.click();
  };

  const openFileManager = () => {
    const accept = [
      ...(upload.enableMultipleImageUpload ? ['image/jpeg', 'image/png', 'image/webp'] : []),
      ...(upload.enablePdfUpload ? ['application/pdf'] : []),
    ].join(',');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files?.length) {
        setLoading(true);
        await addFiles(Array.from(files));
        setLoading(false);
      }
    };
    input.click();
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
        subtitle={`${pages.length} page${pages.length !== 1 ? 's' : ''} added`}
        showBack
        showSettings
      />

      <div className="px-4 space-y-4">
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
                {isDragActive ? 'Drop files here' : 'Drag & drop files'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {[
                  upload.enableMultipleImageUpload && 'JPG, PNG, WebP',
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
          {upload.enableMultipleImageUpload && (
            <QuickAction icon={Image} label="Gallery" color="from-purple-500 to-indigo-500" onClick={openGallery} />
          )}
          {upload.enableFileManager && (
            <QuickAction icon={FolderOpen} label="Files" color="from-orange-500 to-amber-500" onClick={openFileManager} />
          )}
        </div>

        {/* Page List */}
        {pages.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-white">Pages ({pages.length})</p>
              <button
                onClick={openFileManager}
                className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
              >
                <FilePlus size={14} />
                Add more
              </button>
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
                  <GripVertical size={18} className="text-slate-600 cursor-grab flex-shrink-0" />

                  {/* Thumbnail */}
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-white/5 flex-shrink-0">
                    {page.type === 'image' ? (
                      <img src={page.dataUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <FileText size={20} className="text-cyan-400" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{page.file.name}</p>
                    <p className="text-xs text-slate-500">
                      {page.type.toUpperCase()} · {formatFileSize(page.file.size)} · Page {index + 1}
                    </p>
                  </div>

                  <button
                    onClick={() => removePage(page.id)}
                    className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-red-500/15 hover:text-red-400 text-slate-500 transition-colors flex-shrink-0"
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Continue button */}
        {pages.length > 0 && (
          <button
            onClick={() => navigate('/enhance')}
            className="btn-primary w-full flex items-center justify-center gap-2 py-4"
          >
            Continue to Enhance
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
