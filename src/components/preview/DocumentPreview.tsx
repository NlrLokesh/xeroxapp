import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2, FileText } from 'lucide-react';
import { useDocument } from '../../contexts/DocumentContext';

export default function DocumentPreview() {
  const navigate = useNavigate();
  const { pages, currentPageIndex, setCurrentPageIndex } = useDocument();
  const [zoom, setZoom] = useState(1);

  const currentPage = pages[currentPageIndex];
  if (!currentPage) return null;

  return (
    <div className="glass-card rounded-2xl overflow-hidden">
      {/* Preview area */}
      <div
        className="relative bg-black/20 overflow-hidden"
        style={{ minHeight: 240 }}
        onClick={() => navigate('/enhance')}
      >
        <img
          src={currentPage.dataUrl}
          alt="Document preview"
          className="w-full object-contain transition-transform duration-200 cursor-zoom-in"
          style={{
            maxHeight: 300,
            transform: `scale(${zoom}) rotate(${currentPage.rotation || 0}deg)`,
            transformOrigin: 'center',
          }}
        />
        {/* Fullscreen hint */}
        <button
          onClick={(e) => { e.stopPropagation(); navigate('/enhance'); }}
          className="absolute top-2 right-2 btn-icon w-8 h-8 bg-black/50 border-white/10"
          title="Open in editor"
        >
          <Maximize2 size={14} />
        </button>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between px-3 py-2 border-t border-white/5">
        {/* Zoom */}
        <div className="flex items-center gap-1">
          <button onClick={() => setZoom(z => Math.max(0.5, z - 0.25))} className="btn-icon w-7 h-7">
            <ZoomOut size={13} />
          </button>
          <span className="text-xs text-slate-500 w-10 text-center">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom(z => Math.min(3, z + 0.25))} className="btn-icon w-7 h-7">
            <ZoomIn size={13} />
          </button>
        </div>

        {/* Page navigation */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))}
            disabled={currentPageIndex === 0}
            className="btn-icon w-7 h-7 disabled:opacity-30"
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
          >
            <ChevronRight size={14} />
          </button>
        </div>

        {/* Thumbnail strip */}
        <div className="flex gap-1 overflow-x-auto scrollbar-hide max-w-[100px]">
          {pages.slice(0, 5).map((page, idx) => (
            <button
              key={page.id}
              onClick={() => setCurrentPageIndex(idx)}
              className={`w-8 h-8 rounded flex-shrink-0 overflow-hidden border-2 transition-all ${
                idx === currentPageIndex ? 'border-cyan-500' : 'border-transparent opacity-50'
              }`}
            >
              {page.type === 'image' ? (
                <img src={page.dataUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-white/5 flex items-center justify-center">
                  <FileText size={12} className="text-cyan-400" />
                </div>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
