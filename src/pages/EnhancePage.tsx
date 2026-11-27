import React, { useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RotateCcw, RotateCw, Maximize2, Undo2, Redo2,
  RefreshCw, ChevronLeft, ChevronRight, ArrowRight,
  Sun, Contrast, Eye, Droplets, Eraser, Wind, Sparkles,
  Layers, type LucideIcon
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { cn } from '../utils/helpers';
import { ImageEnhancements, DEFAULT_ENHANCEMENTS, DocumentPage } from '../types';
import { applyEnhancements } from '../utils/imageProcessing';

type TabKey = 'adjust' | 'faded' | 'crop';

export default function EnhancePage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { pages, currentPageIndex, updatePage, setCurrentPageIndex } = useDocument();
  const { editing } = settings;

  const [activeTab, setActiveTab] = useState<TabKey>('adjust');
  const [showComparison, setShowComparison] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [history, setHistory] = useState<ImageEnhancements[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const _canvasRef = useRef<HTMLCanvasElement>(null);

  const currentPage = pages[currentPageIndex];
  const enhancements = currentPage?.enhancements ?? DEFAULT_ENHANCEMENTS;

  const pushHistory = useCallback((enh: ImageEnhancements) => {
    setHistory(h => {
      const trimmed = h.slice(0, historyIndex + 1);
      return [...trimmed, enh];
    });
    setHistoryIndex(i => i + 1);
  }, [historyIndex]);

  const updateEnhancement = async <K extends keyof ImageEnhancements>(
    key: K, value: ImageEnhancements[K]
  ) => {
    if (!currentPage) return;
    const newEnh = { ...enhancements, [key]: value };
    setProcessing(true);
    const processed = await applyEnhancements(currentPage.originalDataUrl, newEnh);
    updatePage(currentPage.id, { enhancements: newEnh, dataUrl: processed });
    pushHistory(newEnh);
    setProcessing(false);
  };

  const handleUndo = async () => {
    if (historyIndex <= 0 || !currentPage) return;
    const newIndex = historyIndex - 1;
    const enh = history[newIndex];
    setHistoryIndex(newIndex);
    setProcessing(true);
    const processed = await applyEnhancements(currentPage.originalDataUrl, enh);
    updatePage(currentPage.id, { enhancements: enh, dataUrl: processed });
    setProcessing(false);
  };

  const handleRedo = async () => {
    if (historyIndex >= history.length - 1 || !currentPage) return;
    const newIndex = historyIndex + 1;
    const enh = history[newIndex];
    setHistoryIndex(newIndex);
    setProcessing(true);
    const processed = await applyEnhancements(currentPage.originalDataUrl, enh);
    updatePage(currentPage.id, { enhancements: enh, dataUrl: processed });
    setProcessing(false);
  };

  const handleReset = async () => {
    if (!currentPage) return;
    setProcessing(true);
    updatePage(currentPage.id, { enhancements: { ...DEFAULT_ENHANCEMENTS }, dataUrl: currentPage.originalDataUrl });
    pushHistory({ ...DEFAULT_ENHANCEMENTS });
    setProcessing(false);
  };

  const handleAutoEnhance = async () => {
    if (!currentPage) return;
    setProcessing(true);
    const autoEnh: ImageEnhancements = {
      ...enhancements,
      brightness: 10,
      contrast: 20,
      sharpness: 30,
      backgroundCleaning: 40,
      shadowRemoval: 30,
    };
    const processed = await applyEnhancements(currentPage.originalDataUrl, autoEnh);
    updatePage(currentPage.id, { enhancements: autoEnh, dataUrl: processed });
    pushHistory(autoEnh);
    setProcessing(false);
  };

  const handleRotate = async (direction: 'left' | 'right') => {
    if (!currentPage) return;
    const delta = direction === 'left' ? -90 : 90;
    const newRotation = ((currentPage.rotation || 0) + delta + 360) % 360;
    updatePage(currentPage.id, { rotation: newRotation });
  };

  if (!currentPage) {
    return (
      <div className="page-container pb-28 flex flex-col items-center justify-center min-h-screen">
        <p className="text-slate-400">No document loaded.</p>
        <button onClick={() => navigate('/upload')} className="btn-primary mt-4">Upload a Document</button>
      </div>
    );
  }

  const tabs = [
    { key: 'adjust' as TabKey, label: 'Adjust', show: true },
    { key: 'faded' as TabKey, label: 'Faded Recovery', show: editing.fadedPhotoRecovery },
    { key: 'crop' as TabKey, label: 'Crop & Rotate', show: editing.manualCrop || editing.rotation },
  ].filter(t => t.show);

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader
        title="Crop & Enhance"
        subtitle={currentPage.file.name}
        showBack
        actions={
          <div className="flex items-center gap-1">
            <button onClick={handleUndo} disabled={historyIndex <= 0} className="btn-icon w-8 h-8 disabled:opacity-30" title="Undo">
              <Undo2 size={16} />
            </button>
            <button onClick={handleRedo} disabled={historyIndex >= history.length - 1} className="btn-icon w-8 h-8 disabled:opacity-30" title="Redo">
              <Redo2 size={16} />
            </button>
            <button onClick={handleReset} className="btn-icon w-8 h-8" title="Reset">
              <RefreshCw size={16} />
            </button>
          </div>
        }
      />

      {/* Page navigation */}
      {pages.length > 1 && (
        <div className="flex items-center justify-center gap-3 px-4 mb-2">
          <button onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))} disabled={currentPageIndex === 0} className="btn-icon w-8 h-8 disabled:opacity-30">
            <ChevronLeft size={16} />
          </button>
          <span className="text-sm text-slate-400">{currentPageIndex + 1} / {pages.length}</span>
          <button onClick={() => setCurrentPageIndex(Math.min(pages.length - 1, currentPageIndex + 1))} disabled={currentPageIndex === pages.length - 1} className="btn-icon w-8 h-8 disabled:opacity-30">
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      {/* Image Preview */}
      <div className="mx-4 mb-4">
        <div className="glass-card rounded-2xl overflow-hidden relative" style={{ minHeight: 220 }}>
          {processing && (
            <div className="absolute inset-0 bg-navy-900/50 flex items-center justify-center z-10 backdrop-blur-sm">
              <div className="spinner" />
            </div>
          )}
          {showComparison && editing.beforeAfterComparison ? (
            <div className="flex h-56">
              <div className="flex-1 overflow-hidden">
                <p className="text-xs text-center text-slate-500 py-1 bg-black/30">Original</p>
                <img src={currentPage.originalDataUrl} alt="Original"
                  className="w-full h-48 object-contain"
                  style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                />
              </div>
              <div className="w-px bg-cyan-500/30" />
              <div className="flex-1 overflow-hidden">
                <p className="text-xs text-center text-slate-500 py-1 bg-black/30">Enhanced</p>
                <img src={currentPage.dataUrl} alt="Enhanced"
                  className="w-full h-48 object-contain"
                  style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                />
              </div>
            </div>
          ) : (
            <img
              src={currentPage.dataUrl}
              alt="Preview"
              className="w-full object-contain max-h-56 transition-transform duration-300"
              style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
            />
          )}

          {/* Top actions */}
          <div className="absolute top-2 right-2 flex gap-1">
            {editing.beforeAfterComparison && (
              <button
                onClick={() => setShowComparison(c => !c)}
                className={cn('btn-icon w-8 h-8 text-xs', showComparison && 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400')}
                title="Compare"
              >
                <Layers size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quick actions row */}
      <div className="flex gap-2 px-4 mb-4 overflow-x-auto scrollbar-hide pb-1">
        {editing.autoEnhancement && (
          <button onClick={handleAutoEnhance} className="flex-shrink-0 flex items-center gap-1.5 bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-glow-sm">
            <Sparkles size={14} />
            Auto Enhance
          </button>
        )}
        {editing.rotation && (
          <>
            <button onClick={() => handleRotate('left')} className="btn-icon flex-shrink-0 w-9 h-9" title="Rotate Left">
              <RotateCcw size={16} />
            </button>
            <button onClick={() => handleRotate('right')} className="btn-icon flex-shrink-0 w-9 h-9" title="Rotate Right">
              <RotateCw size={16} />
            </button>
          </>
        )}
      </div>

      {/* Tabs */}
      {tabs.length > 1 && (
        <div className="flex gap-1 px-4 mb-4 overflow-x-auto scrollbar-hide">
          {tabs.map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'flex-shrink-0 px-4 py-2 rounded-xl text-sm font-medium transition-all',
                activeTab === tab.key
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Controls */}
      <div className="px-4 space-y-3">
        {activeTab === 'adjust' && (
          <>
            {editing.brightness && (
              <SliderControl
                icon={Sun} label="Brightness"
                value={enhancements.brightness} min={-100} max={100} step={5}
                onChange={v => updateEnhancement('brightness', v)}
              />
            )}
            {editing.contrast && (
              <SliderControl
                icon={Contrast} label="Contrast"
                value={enhancements.contrast} min={-100} max={100} step={5}
                onChange={v => updateEnhancement('contrast', v)}
              />
            )}
            {editing.exposure && (
              <SliderControl
                icon={Eye} label="Exposure"
                value={enhancements.exposure} min={-100} max={100} step={5}
                onChange={v => updateEnhancement('exposure', v)}
              />
            )}
            {editing.sharpness && (
              <SliderControl
                icon={Eye} label="Sharpness"
                value={enhancements.sharpness} min={0} max={100} step={5}
                onChange={v => updateEnhancement('sharpness', v)}
              />
            )}
            {editing.noiseReduction && (
              <SliderControl
                icon={Wind} label="Noise Reduction"
                value={enhancements.noiseReduction} min={0} max={100} step={5}
                onChange={v => updateEnhancement('noiseReduction', v)}
              />
            )}
            {editing.shadowRemoval && (
              <SliderControl
                icon={Droplets} label="Shadow Removal"
                value={enhancements.shadowRemoval} min={0} max={100} step={5}
                onChange={v => updateEnhancement('shadowRemoval', v)}
              />
            )}
            {editing.backgroundCleaning && (
              <SliderControl
                icon={Eraser} label="Background Clean"
                value={enhancements.backgroundCleaning} min={0} max={100} step={5}
                onChange={v => updateEnhancement('backgroundCleaning', v)}
              />
            )}
            <div className="flex gap-3">
              {editing.grayscale && (
                <ToggleControl
                  label="Grayscale"
                  value={enhancements.grayscale}
                  onChange={v => updateEnhancement('grayscale', v)}
                />
              )}
              {editing.blackAndWhite && (
                <ToggleControl
                  label="B&W"
                  value={enhancements.blackAndWhite}
                  onChange={v => updateEnhancement('blackAndWhite', v)}
                />
              )}
            </div>
          </>
        )}

        {activeTab === 'faded' && editing.fadedPhotoRecovery && (
          <FadedRecoveryPanel
            value={enhancements.fadedRecovery}
            onChange={v => updateEnhancement('fadedRecovery', v)}
          />
        )}

        {activeTab === 'crop' && (
          <CropPanel page={currentPage} onRotate={handleRotate} />
        )}
      </div>

      {/* Continue */}
      <div className="px-4 mt-6">
        <button
          onClick={() => navigate('/print-settings')}
          className="btn-primary w-full flex items-center justify-center gap-2 py-4"
        >
          Continue to Print Settings
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}

function SliderControl({ icon: Icon, label, value, min, max, step, onChange }: {
  icon: LucideIcon;
  label: string; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="glass-card p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Icon size={16} className="text-cyan-400" />
          <span className="text-sm font-medium text-white">{label}</span>
        </div>
        <span className="text-sm font-semibold text-cyan-400 w-10 text-right">
          {value > 0 ? `+${value}` : value}
        </span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full"
        style={{ accentColor: '#00d4ff' }}
      />
    </div>
  );
}

function ToggleControl({ label, value, onChange }: {
  label: string; value: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <button
      onClick={() => onChange(!value)}
      className={cn(
        'flex-1 py-3 rounded-xl text-sm font-medium border transition-all duration-200',
        value
          ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
          : 'glass-card text-slate-400'
      )}
    >
      {label}
    </button>
  );
}

function FadedRecoveryPanel({ value, onChange }: {
  value: 'none' | 'light' | 'balanced' | 'strong';
  onChange: (v: 'none' | 'light' | 'balanced' | 'strong') => void;
}) {
  const options: Array<{ key: 'none' | 'light' | 'balanced' | 'strong'; label: string; desc: string }> = [
    { key: 'none', label: 'Off', desc: 'No recovery' },
    { key: 'light', label: 'Light', desc: 'Subtle boost' },
    { key: 'balanced', label: 'Balanced', desc: 'Recommended' },
    { key: 'strong', label: 'Strong', desc: 'Maximum recovery' },
  ];

  return (
    <div className="glass-card p-4 space-y-4">
      <div>
        <p className="text-sm font-bold text-white mb-1">Faded Photo Recovery</p>
        <p className="text-xs text-slate-500">Restores faded text, yellowed paper and poor contrast</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {options.map(opt => (
          <button
            key={opt.key}
            onClick={() => onChange(opt.key)}
            className={cn(
              'p-3 rounded-xl border text-left transition-all',
              value === opt.key
                ? 'bg-cyan-500/20 border-cyan-500/40'
                : 'bg-white/3 border-white/8 hover:border-white/15'
            )}
          >
            <p className={cn('text-sm font-semibold', value === opt.key ? 'text-cyan-400' : 'text-white')}>{opt.label}</p>
            <p className="text-xs text-slate-500">{opt.desc}</p>
          </button>
        ))}
      </div>
      <div className="bg-white/3 rounded-xl p-3">
        <p className="text-xs text-slate-400">
          ✦ Improves faded text · Removes yellowing · Fixes shadows · Enhances text visibility
        </p>
      </div>
    </div>
  );
}

function CropPanel({ page, onRotate }: { page: DocumentPage; onRotate: (d: 'left' | 'right') => void }) {
  return (
    <div className="glass-card p-4 space-y-3">
      <p className="text-sm font-semibold text-white">Crop & Rotate</p>
      <p className="text-xs text-slate-500">Use pinch-to-zoom on the preview to crop, or rotate the document</p>
      <div className="flex gap-3">
        <button onClick={() => onRotate('left')} className="btn-secondary flex-1 flex items-center justify-center gap-2 py-3">
          <RotateCcw size={16} /> Rotate Left
        </button>
        <button onClick={() => onRotate('right')} className="btn-secondary flex-1 flex items-center justify-center gap-2 py-3">
          <RotateCw size={16} /> Rotate Right
        </button>
      </div>
      <p className="text-xs text-slate-500 text-center">Rotation: {page.rotation || 0}°</p>
    </div>
  );
}


