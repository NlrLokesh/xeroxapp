import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RotateCcw, RotateCw, Maximize2, Undo2, Redo2,
  RefreshCw, ChevronLeft, ChevronRight, ArrowRight,
  Sun, Contrast, Eye, Droplets, Eraser, Wind, Sparkles,
  Layers, Crop, Scan, Scale, type LucideIcon
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { cn } from '../utils/helpers';
import { CropCorners, ImageEnhancements, DEFAULT_ENHANCEMENTS, DocumentPage } from '../types';
import { applyEnhancements, detectDocumentBounds } from '../utils/imageProcessing';

type TabKey = 'adjust' | 'faded' | 'crop';

const FULL_CORNERS: CropCorners = [
  { x: 0.05, y: 0.05 },
  { x: 0.95, y: 0.05 },
  { x: 0.95, y: 0.95 },
  { x: 0.05, y: 0.95 },
];

export default function EnhancePage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { pages, currentPageIndex, updatePage, setCurrentPageIndex } = useDocument();
  const { editing } = settings;

  const currentPage = pages[currentPageIndex];
  const enhancements = currentPage?.enhancements ?? DEFAULT_ENHANCEMENTS;

  const [activeTab, setActiveTab] = useState<TabKey>('adjust');
  const [showComparison, setShowComparison] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [history, setHistory] = useState<ImageEnhancements[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [draftCorners, setDraftCorners] = useState<CropCorners>(FULL_CORNERS);
  const [isEditingCrop, setIsEditingCrop] = useState(false);

  // Initialize history per page so Undo works from the very first edit
  useEffect(() => {
    if (currentPage) {
      setHistory([{ ...currentPage.enhancements }]);
      setHistoryIndex(0);
      setDraftCorners(currentPage.enhancements.cropCorners ?? FULL_CORNERS);
      setIsEditingCrop(false);
    }
  }, [currentPage?.id]);

  const anyAdjustVisible =
    editing.brightness || editing.contrast || editing.exposure || editing.sharpness ||
    editing.noiseReduction || editing.shadowRemoval || editing.backgroundCleaning ||
    editing.grayscale || editing.blackAndWhite || editing.scaling;

  const anyCropVisible =
    editing.manualCrop || editing.autoCrop || editing.rotation || editing.resize;

  const tabs = [
    { key: 'adjust' as TabKey, label: 'Adjust', show: anyAdjustVisible },
    { key: 'faded' as TabKey, label: 'Faded Recovery', show: editing.fadedPhotoRecovery },
    { key: 'crop' as TabKey, label: 'Crop & Transform', show: anyCropVisible },
  ].filter(t => t.show);

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some(t => t.key === activeTab)) {
      setActiveTab(tabs[0].key);
    }
  }, [tabs.map(t => t.key).join(','), activeTab]);

  const pushHistory = useCallback((enh: ImageEnhancements) => {
    setHistory(h => {
      const trimmed = h.slice(0, historyIndex + 1);
      return [...trimmed, enh];
    });
    setHistoryIndex(i => i + 1);
  }, [historyIndex]);

  const applyAndSave = async (newEnh: ImageEnhancements, recordHistory = true) => {
    if (!currentPage) return;
    setProcessing(true);
    try {
      const processed = await applyEnhancements(currentPage.originalDataUrl, newEnh);
      updatePage(currentPage.id, { enhancements: newEnh, dataUrl: processed });
      if (recordHistory) pushHistory(newEnh);
    } finally {
      setProcessing(false);
    }
  };

  const updateEnhancement = async <K extends keyof ImageEnhancements>(
    key: K,
    value: ImageEnhancements[K]
  ) => {
    const newEnh = { ...enhancements, [key]: value };
    await applyAndSave(newEnh, true);
  };

  const handleUndo = async () => {
    if (historyIndex <= 0 || !currentPage) return;
    const newIndex = historyIndex - 1;
    const enh = history[newIndex];
    setHistoryIndex(newIndex);
    setDraftCorners(enh.cropCorners ?? FULL_CORNERS);
    await applyAndSave(enh, false);
  };

  const handleRedo = async () => {
    if (historyIndex >= history.length - 1 || !currentPage) return;
    const newIndex = historyIndex + 1;
    const enh = history[newIndex];
    setHistoryIndex(newIndex);
    setDraftCorners(enh.cropCorners ?? FULL_CORNERS);
    await applyAndSave(enh, false);
  };

  const handleReset = async () => {
    if (!currentPage) return;
    const resetEnh = { ...DEFAULT_ENHANCEMENTS };
    setDraftCorners(FULL_CORNERS);
    setProcessing(true);
    updatePage(currentPage.id, {
      enhancements: resetEnh,
      dataUrl: currentPage.originalDataUrl,
      rotation: 0,
    });
    pushHistory(resetEnh);
    setProcessing(false);
  };

  const handleAutoEnhance = async () => {
    if (!currentPage) return;
    const autoEnh: ImageEnhancements = {
      ...enhancements,
      brightness: 10,
      contrast: 22,
      sharpness: 30,
      backgroundCleaning: 40,
      shadowRemoval: 30,
    };
    await applyAndSave(autoEnh, true);
  };

  const handleAutoCrop = async () => {
    if (!currentPage) return;
    setProcessing(true);
    try {
      const detected = await detectDocumentBounds(currentPage.originalDataUrl);
      setDraftCorners(detected);
      setActiveTab('crop');
      setIsEditingCrop(true);
    } finally {
      setProcessing(false);
    }
  };

  const handleApplyCrop = async () => {
    await updateEnhancement('cropCorners', draftCorners);
    setIsEditingCrop(false);
  };

  const handleClearCrop = async () => {
    setDraftCorners(FULL_CORNERS);
    setIsEditingCrop(false);
    await updateEnhancement('cropCorners', undefined);
  };

  const handleRotate = (direction: 'left' | 'right') => {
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

  const showCornerOverlay = activeTab === 'crop' && editing.manualCrop && isEditingCrop;

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader
        title="Crop & Enhance"
        subtitle={currentPage.fileName}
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

      <div className="max-w-5xl mx-auto px-4">
        {/* Page navigation */}
        {pages.length > 1 && (
          <div className="flex items-center justify-center gap-3 mb-3">
            <button onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))} disabled={currentPageIndex === 0} className="btn-icon w-8 h-8 disabled:opacity-30">
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm text-slate-400">{currentPageIndex + 1} / {pages.length}</span>
            <button onClick={() => setCurrentPageIndex(Math.min(pages.length - 1, currentPageIndex + 1))} disabled={currentPageIndex === pages.length - 1} className="btn-icon w-8 h-8 disabled:opacity-30">
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        <div className="md:grid md:grid-cols-12 md:gap-6 items-start">
          {/* Left column: Large Preview */}
          <div className="md:col-span-7 mb-4 md:mb-0 md:sticky md:top-4">
            <div className="glass-card rounded-2xl overflow-hidden relative flex items-center justify-center bg-black/25 p-2" style={{ minHeight: 260 }}>
              {processing && (
                <div className="absolute inset-0 bg-navy-900/60 flex items-center justify-center z-20 backdrop-blur-sm">
                  <div className="spinner" />
                </div>
              )}

              {showCornerOverlay ? (
                <InteractiveCropPreview
                  imageUrl={currentPage.originalDataUrl}
                  corners={draftCorners}
                  onChange={setDraftCorners}
                />
              ) : showComparison && editing.beforeAfterComparison ? (
                <div className="flex w-full h-64 md:h-80">
                  <div className="flex-1 overflow-hidden flex flex-col">
                    <p className="text-xs text-center text-slate-400 py-1 bg-black/30">Original</p>
                    <img
                      src={currentPage.originalDataUrl}
                      alt="Original"
                      className="w-full flex-1 object-contain"
                      style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                    />
                  </div>
                  <div className="w-px bg-cyan-500/40" />
                  <div className="flex-1 overflow-hidden flex flex-col">
                    <p className="text-xs text-center text-cyan-400 py-1 bg-black/30">Enhanced</p>
                    <img
                      src={currentPage.dataUrl}
                      alt="Enhanced"
                      className="w-full flex-1 object-contain"
                      style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                    />
                  </div>
                </div>
              ) : (
                <img
                  src={currentPage.dataUrl}
                  alt="Preview"
                  className="w-full object-contain max-h-72 md:max-h-[420px] transition-transform duration-300"
                  style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                />
              )}

              {!showCornerOverlay && editing.beforeAfterComparison && (
                <div className="absolute top-2 right-2 flex gap-1">
                  <button
                    onClick={() => setShowComparison(c => !c)}
                    className={cn('btn-icon w-8 h-8 text-xs', showComparison && 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400')}
                    title="Original vs Enhanced comparison"
                  >
                    <Layers size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Quick actions row */}
            <div className="flex gap-2 mt-3 overflow-x-auto scrollbar-hide pb-1">
              {editing.autoEnhancement && (
                <button onClick={handleAutoEnhance} className="flex-shrink-0 flex items-center gap-1.5 bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-glow-sm">
                  <Sparkles size={14} />
                  Auto Enhance
                </button>
              )}
              {editing.autoCrop && (
                <button onClick={handleAutoCrop} className="btn-secondary flex-shrink-0 flex items-center gap-1.5 text-xs px-3 py-2">
                  <Scan size={14} />
                  Auto Crop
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
          </div>

          {/* Right column: Editing Controls */}
          <div className="md:col-span-5 space-y-3">
            {tabs.length === 0 ? (
              <div className="glass-card p-6 text-center text-sm text-slate-400">
                All editing tools are currently hidden in App Settings.
              </div>
            ) : (
              <>
                {tabs.length > 1 && (
                  <div className="flex gap-1 overflow-x-auto scrollbar-hide">
                    {tabs.map(tab => (
                      <button
                        key={tab.key}
                        onClick={() => setActiveTab(tab.key)}
                        className={cn(
                          'flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all',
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

                {activeTab === 'adjust' && (
                  <div className="space-y-2.5">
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
                        icon={Maximize2} label="Sharpness"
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
                    {editing.scaling && (
                      <SliderControl
                        icon={Scale} label="Scale (%)"
                        value={enhancements.scalePercent ?? 100} min={25} max={200} step={5}
                        unit="%"
                        onChange={v => updateEnhancement('scalePercent', v)}
                      />
                    )}
                    {(editing.grayscale || editing.blackAndWhite) && (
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
                            label="Black & White"
                            value={enhancements.blackAndWhite}
                            onChange={v => updateEnhancement('blackAndWhite', v)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'faded' && editing.fadedPhotoRecovery && (
                  <FadedRecoveryPanel
                    value={enhancements.fadedRecovery}
                    onChange={v => updateEnhancement('fadedRecovery', v)}
                  />
                )}

                {activeTab === 'crop' && (
                  <CropTransformPanel
                    page={currentPage}
                    editing={editing}
                    isEditingCrop={isEditingCrop}
                    onToggleEditCrop={() => setIsEditingCrop(v => !v)}
                    onRotate={handleRotate}
                    onAutoCrop={handleAutoCrop}
                    onApplyCrop={handleApplyCrop}
                    onClearCrop={handleClearCrop}
                    onResize={(w, h) => applyAndSave({ ...enhancements, resizeWidth: w, resizeHeight: h }, true)}
                  />
                )}
              </>
            )}

            <button
              onClick={() => navigate('/print-settings')}
              className="btn-primary w-full flex items-center justify-center gap-2 py-4 mt-4"
            >
              Continue to Print Settings
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function InteractiveCropPreview({
  imageUrl,
  corners,
  onChange,
}: {
  imageUrl: string;
  corners: CropCorners;
  onChange: (c: CropCorners) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const updatePoint = (clientX: number, clientY: number, idx: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const next: CropCorners = [...corners] as CropCorners;
    next[idx] = { x: nx, y: ny };
    onChange(next);
  };

  const pointsStr = corners.map(p => `${p.x * 100},${p.y * 100}`).join(' ');

  return (
    <div
      ref={containerRef}
      className="relative inline-block select-none touch-none max-w-full"
      onPointerMove={(e) => {
        if (draggingIdx !== null) updatePoint(e.clientX, e.clientY, draggingIdx);
      }}
      onPointerUp={() => setDraggingIdx(null)}
      onPointerCancel={() => setDraggingIdx(null)}
    >
      <img
        src={imageUrl}
        alt="Crop target"
        className="max-h-72 md:max-h-[400px] w-auto object-contain block pointer-events-none"
      />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <polygon
          points={pointsStr}
          fill="rgba(0, 212, 255, 0.14)"
          stroke="#00d4ff"
          strokeWidth="0.8"
        />
      </svg>
      {corners.map((pt, idx) => (
        <div
          key={idx}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            setDraggingIdx(idx);
          }}
          className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full bg-cyan-400 border-2 border-white shadow-glow-cyan cursor-grab active:cursor-grabbing flex items-center justify-center"
          style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
        >
          <div className="w-1.5 h-1.5 rounded-full bg-navy-900" />
        </div>
      ))}
    </div>
  );
}

function SliderControl({ icon: Icon, label, value, min, max, step, unit, onChange }: {
  icon: LucideIcon;
  label: string; value: number; min: number; max: number; step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="glass-card compact-pad p-3.5">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Icon size={15} className="text-cyan-400" />
          <span className="text-xs font-semibold text-white">{label}</span>
        </div>
        <span className="text-xs font-bold text-cyan-400 w-12 text-right">
          {unit ? `${value}${unit}` : value > 0 ? `+${value}` : value}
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
        'flex-1 py-3 rounded-xl text-xs font-semibold border transition-all duration-200',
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
    { key: 'none', label: 'Off', desc: 'Original tones' },
    { key: 'light', label: 'Light', desc: 'Subtle boost' },
    { key: 'balanced', label: 'Balanced', desc: 'Recommended' },
    { key: 'strong', label: 'Strong', desc: 'Maximum recovery' },
  ];

  return (
    <div className="glass-card p-4 space-y-4">
      <div>
        <p className="text-sm font-bold text-white mb-1">Faded Photo Recovery</p>
        <p className="text-xs text-slate-500">Restores faded text, yellowed paper, shadows and low contrast</p>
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
          ✦ Neutralizes yellowed paper · Recovers faded ink · Lifts uneven shadows
        </p>
      </div>
    </div>
  );
}

function CropTransformPanel({
  page,
  editing,
  isEditingCrop,
  onToggleEditCrop,
  onRotate,
  onAutoCrop,
  onApplyCrop,
  onClearCrop,
  onResize,
}: {
  page: DocumentPage;
  editing: {
    manualCrop: boolean;
    autoCrop: boolean;
    rotation: boolean;
    resize: boolean;
  };
  isEditingCrop: boolean;
  onToggleEditCrop: () => void;
  onRotate: (d: 'left' | 'right') => void;
  onAutoCrop: () => void;
  onApplyCrop: () => void;
  onClearCrop: () => void;
  onResize: (w?: number, h?: number) => void;
}) {
  const [wInput, setWInput] = useState<string>(page.enhancements.resizeWidth ? String(page.enhancements.resizeWidth) : '');
  const [hInput, setHInput] = useState<string>(page.enhancements.resizeHeight ? String(page.enhancements.resizeHeight) : '');

  return (
    <div className="space-y-3">
      {(editing.manualCrop || editing.autoCrop) && (
        <div className="glass-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Crop size={16} className="text-cyan-400" />
            <p className="text-sm font-semibold text-white">Crop & Perspective</p>
          </div>
          {editing.manualCrop && (
            <p className="text-xs text-slate-400">
              {isEditingCrop
                ? 'Drag the 4 cyan corner handles on the preview, then tap Apply Crop.'
                : 'Tap Edit Corners to adjust the 4-corner crop frame, or Auto Detect edges.'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {editing.autoCrop && (
              <button onClick={onAutoCrop} className="btn-secondary flex-1 text-xs py-2.5 flex items-center justify-center gap-1.5">
                <Scan size={14} /> Auto Detect
              </button>
            )}
            {editing.manualCrop && (
              isEditingCrop ? (
                <>
                  <button onClick={onApplyCrop} className="btn-primary flex-1 text-xs py-2.5">
                    Apply Crop
                  </button>
                  <button onClick={onClearCrop} className="btn-secondary text-xs px-3 py-2.5">
                    Reset
                  </button>
                </>
              ) : (
                <>
                  <button onClick={onToggleEditCrop} className="btn-primary flex-1 text-xs py-2.5">
                    Edit Crop Corners
                  </button>
                  {page.enhancements.cropCorners && (
                    <button onClick={onClearCrop} className="btn-secondary text-xs px-3 py-2.5">
                      Reset
                    </button>
                  )}
                </>
              )
            )}
          </div>
        </div>
      )}

      {editing.rotation && (
        <div className="glass-card p-4 space-y-2.5">
          <p className="text-sm font-semibold text-white">Rotation ({page.rotation || 0}°)</p>
          <div className="flex gap-2">
            <button onClick={() => onRotate('left')} className="btn-secondary flex-1 flex items-center justify-center gap-2 py-2.5 text-xs">
              <RotateCcw size={15} /> Rotate Left
            </button>
            <button onClick={() => onRotate('right')} className="btn-secondary flex-1 flex items-center justify-center gap-2 py-2.5 text-xs">
              <RotateCw size={15} /> Rotate Right
            </button>
          </div>
        </div>
      )}

      {editing.resize && (
        <div className="glass-card p-4 space-y-3">
          <p className="text-sm font-semibold text-white">Resize Output (px)</p>
          <div className="grid grid-cols-3 gap-2">
            <button onClick={() => { setWInput(''); setHInput(''); onResize(undefined, undefined); }} className="btn-secondary text-xs py-2 px-2">
              Original
            </button>
            <button onClick={() => { setWInput('1240'); setHInput('1754'); onResize(1240, 1754); }} className="btn-secondary text-xs py-2 px-2">
              A4 150dpi
            </button>
            <button onClick={() => { setWInput('2480'); setHInput('3508'); onResize(2480, 3508); }} className="btn-secondary text-xs py-2 px-2">
              A4 300dpi
            </button>
          </div>
          <div className="flex gap-2 items-center">
            <input
              type="number"
              placeholder="Width"
              value={wInput}
              onChange={e => setWInput(e.target.value)}
              className="input-field py-2 text-xs"
            />
            <span className="text-slate-500 text-xs">×</span>
            <input
              type="number"
              placeholder="Height"
              value={hInput}
              onChange={e => setHInput(e.target.value)}
              className="input-field py-2 text-xs"
            />
            <button
              onClick={() => onResize(Number(wInput) || undefined, Number(hInput) || undefined)}
              className="btn-primary px-3 py-2 text-xs flex-shrink-0"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
