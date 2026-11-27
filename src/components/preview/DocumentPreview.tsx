import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2, X, Sliders } from 'lucide-react';
import { useDocument } from '../../contexts/DocumentContext';
import { useSettings } from '../../contexts/SettingsContext';

export default function DocumentPreview() {
  const navigate = useNavigate();
  const { pages, currentPageIndex, setCurrentPageIndex } = useDocument();
  const { settings } = useSettings();
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);

  const currentPage = pages[currentPageIndex];
  if (!currentPage) return null;

  const heightMap = {
    small: 180,
    medium: 260,
    large: 360,
  };
  const previewMaxH = heightMap[settings.appearance.previewSize] || 300;

  return (
    <>
      <div className="glass-card rounded-2xl overflow-hidden">
        {/* Preview area */}
        <div
          className="relative bg-black/20 overflow-auto flex items-center justify-center p-2"
          style={{ minHeight: Math.min(200, previewMaxH), maxHeight: previewMaxH }}
        >
          <img
            src={currentPage.dataUrl}
            alt={currentPage.fileName}
            className="object-contain transition-transform duration-200 cursor-pointer"
            style={{
              maxHeight: previewMaxH - 16,
              transform: `scale(${zoom}) rotate(${currentPage.rotation || 0}deg)`,
              transformOrigin: 'center',
            }}
            onClick={() => setFullscreen(true)}
          />
          <div className="absolute top-2 right-2 flex gap-1.5">
            {settings.homeScreen.showCropEnhanceButton && (
              <button
                onClick={(e) => { e.stopPropagation(); navigate('/enhance'); }}
                className="btn-icon w-8 h-8 bg-black/50 border-white/10"
                title="Crop & Enhance"
              >
                <Sliders size={14} />
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); setFullscreen(true); }}
              className="btn-icon w-8 h-8 bg-black/50 border-white/10"
              title="Full-screen preview"
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-white/5">
          {/* Zoom */}
          <div className="flex items-center gap-1">
            <button onClick={() => setZoom(z => Math.max(0.5, z - 0.25))} className="btn-icon w-7 h-7" aria-label="Zoom out">
              <ZoomOut size={13} />
            </button>
            <span className="text-xs text-slate-400 w-10 text-center">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(z => Math.min(3, z + 0.25))} className="btn-icon w-7 h-7" aria-label="Zoom in">
              <ZoomIn size={13} />
            </button>
          </div>

          {/* Page navigation */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))}
              disabled={currentPageIndex === 0}
              className="btn-icon w-7 h-7 disabled:opacity-30"
              aria-label="Previous page"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="text-xs text-slate-400">
              {currentPageIndex + 1} / {pages.length}
            </span>
            <button
              onClick={() => setCurrentPageIndex(Math.min(pages.length - 1, currentPageIndex + 1))}
              disabled={currentPageIndex === pages.length - 1}
              className="btn-icon w-7 h-7 disabled:opacity-30"
              aria-label="Next page"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        {/* Full Thumbnail Strip */}
        {pages.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto scrollbar-hide px-3 py-2 border-t border-white/5">
            {pages.map((page, idx) => (
              <button
                key={page.id}
                onClick={() => setCurrentPageIndex(idx)}
                className={`relative w-10 h-12 rounded-lg flex-shrink-0 overflow-hidden border-2 transition-all ${
                  idx === currentPageIndex ? 'border-cyan-500 scale-105' : 'border-transparent opacity-60 hover:opacity-90'
                }`}
                title={`Page ${idx + 1}: ${page.fileName}`}
              >
                <img src={page.dataUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
                <span className="absolute bottom-0 right-0 bg-black/70 text-white text-[9px] px-1 rounded-tl">
                  {idx + 1}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Fullscreen Modal */}
      {fullscreen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-sm font-medium text-white truncate">
              {currentPage.fileName} ({currentPageIndex + 1}/{pages.length})
            </span>
            <button
              onClick={() => setFullscreen(false)}
              className="btn-icon w-9 h-9 bg-white/10"
              aria-label="Close fullscreen"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 overflow-auto flex items-center justify-center p-4">
            <img
              src={currentPage.dataUrl}
              alt={currentPage.fileName}
              className="max-w-full max-h-full object-contain"
              style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
            />
          </div>
        </div>
      )}
    </>
  );
}
