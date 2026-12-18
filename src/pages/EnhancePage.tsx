import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RotateCcw, RotateCw, Maximize2, Undo2, Redo2,
  RefreshCw, ChevronLeft, ChevronRight, ArrowRight,
  Sun, Contrast, Eye, Droplets, Eraser, Wind, Sparkles,
  Layers, Crop, Scan, Scale, Check, X, Contrast as BwIcon,
  type LucideIcon
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { cn, dataUrlToImage } from '../utils/helpers';
import {
  CropCorners,
  CropPreset,
  ImageEnhancements,
  DEFAULT_ENHANCEMENTS,
  DocumentPage
} from '../types';
import { applyEnhancements, cornersForPreset, detectDocumentBounds } from '../utils/imageProcessing';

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

  const [enhanceTab, setEnhanceTab] = useState<'adjust' | 'faded'>('adjust');
  const [showComparison, setShowComparison] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [history, setHistory] = useState<ImageEnhancements[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);

  // Interactive crop state
  const [draftCorners, setDraftCorners] = useState<CropCorners>(FULL_CORNERS);
  const [activePreset, setActivePreset] = useState<CropPreset>('free');
  const [customRatioW, setCustomRatioW] = useState<string>('4');
  const [customRatioH, setCustomRatioH] = useState<string>('5');
  const [isEditingCrop, setIsEditingCrop] = useState(false);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 1000, h: 1400 });

  useEffect(() => {
    if (currentPage) {
      setHistory([{ ...currentPage.enhancements }]);
      setHistoryIndex(0);
      setDraftCorners(currentPage.enhancements.cropCorners ?? FULL_CORNERS);
      setActivePreset(currentPage.enhancements.cropPreset ?? 'free');
      if (currentPage.enhancements.customCropRatio) {
        setCustomRatioW(String(currentPage.enhancements.customCropRatio.w));
        setCustomRatioH(String(currentPage.enhancements.customCropRatio.h));
      }
      setIsEditingCrop(false);

      dataUrlToImage(currentPage.originalDataUrl)
        .then(img => setImgDims({ w: img.naturalWidth || 1000, h: img.naturalHeight || 1400 }))
        .catch(() => {});
    }
    // Intentionally re-initialize editor history and crop draft only when switching pages
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage?.id]);

  const anyAdjustVisible =
    editing.brightness || editing.contrast || editing.exposure || editing.sharpness ||
    editing.noiseReduction || editing.shadowRemoval || editing.backgroundCleaning ||
    editing.grayscale || editing.scaling;

  const anyCropVisible =
    editing.manualCrop || editing.autoCrop || editing.squareCrop ||
    editing.portraitCrop || editing.landscapeCrop || editing.a4Crop ||
    editing.customCrop || editing.resize;

  useEffect(() => {
    if (!anyAdjustVisible && editing.fadedPhotoRecovery && enhanceTab === 'adjust') {
      setEnhanceTab('faded');
    } else if (anyAdjustVisible && !editing.fadedPhotoRecovery && enhanceTab === 'faded') {
      setEnhanceTab('adjust');
    }
  }, [anyAdjustVisible, editing.fadedPhotoRecovery, enhanceTab]);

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
    setActivePreset(enh.cropPreset ?? 'free');
    await applyAndSave(enh, false);
  };

  const handleRedo = async () => {
    if (historyIndex >= history.length - 1 || !currentPage) return;
    const newIndex = historyIndex + 1;
    const enh = history[newIndex];
    setHistoryIndex(newIndex);
    setDraftCorners(enh.cropCorners ?? FULL_CORNERS);
    setActivePreset(enh.cropPreset ?? 'free');
    await applyAndSave(enh, false);
  };

  const handleReset = async () => {
    if (!currentPage) return;
    const resetEnh = { ...DEFAULT_ENHANCEMENTS };
    setDraftCorners(FULL_CORNERS);
    setActivePreset('free');
    setIsEditingCrop(false);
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
      setActivePreset('free');
      setDraftCorners(detected);
      setIsEditingCrop(true);
    } finally {
      setProcessing(false);
    }
  };

  const handleSelectCropPreset = (preset: CropPreset) => {
    setActivePreset(preset);
    const customRatio = {
      w: Math.max(0.1, Number(customRatioW) || 1),
      h: Math.max(0.1, Number(customRatioH) || 1),
    };
    if (preset === 'free' && enhancements.cropCorners) {
      setDraftCorners(enhancements.cropCorners);
    } else {
      setDraftCorners(cornersForPreset(preset, imgDims.w, imgDims.h, customRatio));
    }
    setShowComparison(false);
    setIsEditingCrop(true);
  };

  const handleConfirmCrop = async () => {
    const newEnh: ImageEnhancements = {
      ...enhancements,
      cropCorners: draftCorners,
      cropPreset: activePreset,
      customCropRatio: activePreset === 'custom'
        ? { w: Math.max(0.1, Number(customRatioW) || 1), h: Math.max(0.1, Number(customRatioH) || 1) }
        : enhancements.customCropRatio,
    };
    setIsEditingCrop(false);
    await applyAndSave(newEnh, true);
  };

  const handleCancelCrop = () => {
    setDraftCorners(enhancements.cropCorners ?? FULL_CORNERS);
    setActivePreset(enhancements.cropPreset ?? 'free');
    setIsEditingCrop(false);
  };

  const handleResetCropToOriginal = async () => {
    setDraftCorners(FULL_CORNERS);
    setActivePreset('free');
    setIsEditingCrop(false);
    await applyAndSave({
      ...enhancements,
      cropCorners: undefined,
      cropPreset: 'free',
    }, true);
  };

  const handleRotate = (direction: 'left' | 'right') => {
    if (!currentPage) return;
    const delta = direction === 'left' ? -90 : 90;
    const newRotation = ((currentPage.rotation || 0) + delta + 360) % 360;
    updatePage(currentPage.id, { rotation: newRotation });
  };

  if (!currentPage) {
    return (
      <div className="page-container pb-28 min-h-screen flex flex-col">
        <PageHeader title="Edit" showSettings />
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
          <p className="text-slate-400 mb-4">No document loaded yet. Upload images or PDFs on Home to start editing.</p>
          <button onClick={() => navigate('/')} className="btn-primary">
            Go to Home & Upload
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container h-[calc(100dvh-68px)] flex flex-col overflow-hidden">
      <div className="flex-shrink-0">
        <PageHeader
          title="Edit"
          subtitle={currentPage.fileName}
          showSettings
          className="py-2.5"
          actions={
            <div className="flex items-center gap-1">
              <button onClick={handleUndo} disabled={historyIndex <= 0} className="btn-icon w-8 h-8 disabled:opacity-30" title="Undo" aria-label="Undo">
                <Undo2 size={15} />
              </button>
              <button onClick={handleRedo} disabled={historyIndex >= history.length - 1} className="btn-icon w-8 h-8 disabled:opacity-30" title="Redo" aria-label="Redo">
                <Redo2 size={15} />
              </button>
              <button onClick={handleReset} className="btn-icon w-8 h-8" title="Reset All" aria-label="Reset All">
                <RefreshCw size={15} />
              </button>
            </div>
          }
        />
      </div>

      {/* A. Fixed ~50% height preview (never scrolls away) */}
      <div
        className="flex-shrink-0 sticky-preview-bar px-3 py-2 flex flex-col"
        style={{ height: '48dvh', minHeight: 230, maxHeight: 440 }}
      >
        <div className="max-w-4xl mx-auto w-full h-full flex flex-col min-h-0">
          <div className="glass-card rounded-2xl overflow-hidden relative flex-1 min-h-0 flex items-center justify-center bg-black/30 p-2">
            {processing && (
              <div className="absolute inset-0 bg-navy-900/60 flex items-center justify-center z-30 backdrop-blur-sm">
                <div className="spinner" />
              </div>
            )}

            {isEditingCrop ? (
              <InteractiveCropPreview
                imageUrl={currentPage.originalDataUrl}
                corners={draftCorners}
                preset={activePreset}
                onChange={setDraftCorners}
              />
            ) : showComparison && editing.beforeAfterComparison ? (
              <div className="flex w-full h-full">
                <div className="flex-1 overflow-hidden flex flex-col">
                  <p className="text-[11px] text-center text-slate-400 py-0.5 bg-black/40">Original</p>
                  <div className="flex-1 min-h-0 flex items-center justify-center p-1">
                    <img
                      src={currentPage.originalDataUrl}
                      alt="Original"
                      className="max-w-full max-h-full object-contain"
                      style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                    />
                  </div>
                </div>
                <div className="w-px bg-cyan-500/40" />
                <div className="flex-1 overflow-hidden flex flex-col">
                  <p className="text-[11px] text-center text-cyan-400 py-0.5 bg-black/40">Enhanced</p>
                  <div className="flex-1 min-h-0 flex items-center justify-center p-1">
                    <img
                      src={currentPage.dataUrl}
                      alt="Enhanced"
                      className="max-w-full max-h-full object-contain"
                      style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <img
                src={currentPage.dataUrl}
                alt="Document preview"
                className="max-w-full max-h-full object-contain transition-transform duration-200"
                style={{ transform: `rotate(${currentPage.rotation || 0}deg)` }}
              />
            )}

            {/* Overlay controls: Page switcher & Before/After */}
            {pages.length > 1 && !isEditingCrop && (
              <div className="absolute bottom-2 left-2 flex items-center gap-1 bg-navy-900/80 backdrop-blur-md border border-white/10 rounded-full px-1.5 py-0.5 z-10">
                <button
                  onClick={() => setCurrentPageIndex(Math.max(0, currentPageIndex - 1))}
                  disabled={currentPageIndex === 0}
                  className="p-1 text-slate-300 disabled:opacity-30"
                  aria-label="Previous page"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="text-[11px] font-semibold text-white px-1">
                  {currentPageIndex + 1}/{pages.length}
                </span>
                <button
                  onClick={() => setCurrentPageIndex(Math.min(pages.length - 1, currentPageIndex + 1))}
                  disabled={currentPageIndex === pages.length - 1}
                  className="p-1 text-slate-300 disabled:opacity-30"
                  aria-label="Next page"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}

            {!isEditingCrop && editing.beforeAfterComparison && (
              <button
                onClick={() => setShowComparison(c => !c)}
                className={cn(
                  'absolute top-2 right-2 btn-icon w-8 h-8 z-10',
                  showComparison && 'bg-cyan-500/25 border-cyan-500/50 text-cyan-400'
                )}
                title="Original vs Enhanced comparison"
                aria-label="Before and after comparison"
              >
                <Layers size={14} />
              </button>
            )}
          </div>

          {/* Crop Confirm / Cancel action bar inside sticky frame when cropping */}
          {isEditingCrop && (
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={handleCancelCrop}
                className="btn-secondary flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1"
              >
                <X size={14} /> Cancel
              </button>
              <button
                onClick={handleResetCropToOriginal}
                className="btn-secondary px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1"
              >
                <RefreshCw size={13} /> Original
              </button>
              <button
                onClick={handleConfirmCrop}
                className="btn-primary flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1"
              >
                <Check size={14} /> Confirm Crop
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Scrollable workspace strictly below the fixed preview */}
      <div className="edit-scroll-pane flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-4xl mx-auto px-4 pt-3 pb-8 space-y-4">
        {/* Multi-page thumbnail strip when > 1 pages */}
        {pages.length > 1 && (
          <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
            {pages.map((p, idx) => (
              <button
                key={p.id}
                onClick={() => setCurrentPageIndex(idx)}
                className={cn(
                  'relative flex-shrink-0 w-12 h-14 rounded-lg overflow-hidden border-2 transition-all',
                  idx === currentPageIndex ? 'border-cyan-400 shadow-glow-sm' : 'border-white/10 opacity-65 hover:opacity-100'
                )}
              >
                <img
                  src={p.dataUrl}
                  alt={`Page ${idx + 1}`}
                  className="w-full h-full object-cover"
                  style={{ transform: `rotate(${p.rotation || 0}deg)` }}
                />
                <span className="absolute bottom-0 right-0 bg-black/70 text-[9px] text-white px-1 rounded-tl">
                  {idx + 1}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* B. Existing Quick Rotated Symbols & Auto Enhance immediately below preview */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1 items-center">
          {editing.autoEnhancement && (
            <button
              onClick={handleAutoEnhance}
              className="flex-shrink-0 flex items-center gap-1.5 bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-glow-sm active:scale-95 transition-all"
            >
              <Sparkles size={14} />
              Auto Enhance
            </button>
          )}
          {editing.autoCrop && (
            <button
              onClick={handleAutoCrop}
              className="btn-secondary flex-shrink-0 flex items-center gap-1.5 text-xs px-3 py-2"
            >
              <Scan size={14} />
              Auto Crop
            </button>
          )}
          {editing.rotation && (
            <>
              <button
                onClick={() => handleRotate('left')}
                className="btn-icon flex-shrink-0 w-9 h-9"
                title="Rotate Left"
                aria-label="Rotate Left"
              >
                <RotateCcw size={16} />
              </button>
              <button
                onClick={() => handleRotate('right')}
                className="btn-icon flex-shrink-0 w-9 h-9"
                title="Rotate Right"
                aria-label="Rotate Right"
              >
                <RotateCw size={16} />
              </button>
            </>
          )}
        </div>

        {/* Enhancement Controls (Adjust + Faded Recovery) */}
        {(anyAdjustVisible || editing.fadedPhotoRecovery) && (
          <div className="space-y-3">
            {anyAdjustVisible && editing.fadedPhotoRecovery && (
              <div className="flex gap-1.5">
                <button
                  onClick={() => setEnhanceTab('adjust')}
                  className={cn(
                    'flex-1 py-2 rounded-xl text-xs font-semibold transition-all border',
                    enhanceTab === 'adjust'
                      ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30'
                      : 'bg-white/3 text-slate-400 border-white/8'
                  )}
                >
                  Adjustments
                </button>
                <button
                  onClick={() => setEnhanceTab('faded')}
                  className={cn(
                    'flex-1 py-2 rounded-xl text-xs font-semibold transition-all border',
                    enhanceTab === 'faded'
                      ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30'
                      : 'bg-white/3 text-slate-400 border-white/8'
                  )}
                >
                  Faded Recovery
                </button>
              </div>
            )}

            {enhanceTab === 'adjust' && anyAdjustVisible && (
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
                {editing.grayscale && (
                  <ToggleControl
                    label="Grayscale"
                    value={enhancements.grayscale}
                    onChange={v => updateEnhancement('grayscale', v)}
                  />
                )}
              </div>
            )}

            {enhanceTab === 'faded' && editing.fadedPhotoRecovery && (
              <FadedRecoveryPanel
                value={enhancements.fadedRecovery}
                onChange={v => updateEnhancement('fadedRecovery', v)}
              />
            )}
          </div>
        )}

        {/* C. Dedicated Crop Section below enhancement controls */}
        {anyCropVisible && (
          <CropSectionPanel
            page={currentPage}
            editing={editing}
            isEditingCrop={isEditingCrop}
            activePreset={activePreset}
            customRatioW={customRatioW}
            customRatioH={customRatioH}
            onChangeCustomRatioW={setCustomRatioW}
            onChangeCustomRatioH={setCustomRatioH}
            onSelectPreset={handleSelectCropPreset}
            onAutoCrop={handleAutoCrop}
            onConfirmCrop={handleConfirmCrop}
            onCancelCrop={handleCancelCrop}
            onResetCrop={handleResetCropToOriginal}
            onResize={(w, h) => applyAndSave({ ...enhancements, resizeWidth: w, resizeHeight: h }, true)}
          />
        )}

        {/* D. Dedicated Black & White Option below Crop */}
        {editing.blackAndWhite && (
          <div className="glass-card p-4 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className={cn(
                'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors',
                enhancements.blackAndWhite ? 'bg-cyan-500/20 text-cyan-400' : 'bg-white/5 text-slate-400'
              )}>
                <BwIcon size={20} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white">Black & White</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  High-contrast Xerox scan mode · Preserves crisp text clarity & sharp edges
                </p>
              </div>
            </div>
            <button
              onClick={() => updateEnhancement('blackAndWhite', !enhancements.blackAndWhite)}
              className={cn(
                'toggle-switch flex-shrink-0',
                enhancements.blackAndWhite ? 'bg-cyan-500' : 'bg-white/15'
              )}
              role="switch"
              aria-checked={enhancements.blackAndWhite}
              aria-label="Black and White mode"
            >
              <span className={cn('toggle-thumb', enhancements.blackAndWhite ? 'translate-x-5' : 'translate-x-1')} />
            </button>
          </div>
        )}

        {/* Continue to Copies */}
        <button
          onClick={() => navigate('/copies')}
          className="btn-primary w-full flex items-center justify-center gap-2 py-4"
        >
          Continue to Copies
          <ArrowRight size={18} />
        </button>
        </div>
      </div>
    </div>
  );
}

type DragTarget =
  | { kind: 'corner'; idx: number }
  | { kind: 'edge'; side: 'top' | 'right' | 'bottom' | 'left' }
  | { kind: 'move'; startX: number; startY: number; initial: CropCorners };

/**
 * Interactive Crop Overlay supporting:
 * - 4 draggable corner handles
 * - 4 draggable boundary side lines (top, right, bottom, left)
 * - Dragging inside the crop polygon to move the entire selected crop area
 */
function InteractiveCropPreview({
  imageUrl,
  corners,
  preset,
  onChange,
}: {
  imageUrl: string;
  corners: CropCorners;
  preset: CropPreset;
  onChange: (c: CropCorners) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0.5, y: 0.5 };
    const rect = el.getBoundingClientRect();
    return {
      x: clamp01((clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp01((clientY - rect.top) / Math.max(1, rect.height)),
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragTarget) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    const minSpan = 0.08;

    if (dragTarget.kind === 'corner') {
      const next: CropCorners = corners.map(p => ({ ...p })) as CropCorners;
      next[dragTarget.idx] = pt;
      onChange(next);
      return;
    }

    if (dragTarget.kind === 'edge') {
      const next: CropCorners = corners.map(p => ({ ...p })) as CropCorners;
      const [tl, tr, br, bl] = next;
      switch (dragTarget.side) {
        case 'top': {
          const maxY = Math.min(bl.y, br.y) - minSpan;
          const y = Math.min(maxY, pt.y);
          tl.y = y;
          tr.y = y;
          break;
        }
        case 'bottom': {
          const minY = Math.max(tl.y, tr.y) + minSpan;
          const y = Math.max(minY, pt.y);
          bl.y = y;
          br.y = y;
          break;
        }
        case 'left': {
          const maxX = Math.min(tr.x, br.x) - minSpan;
          const x = Math.min(maxX, pt.x);
          tl.x = x;
          bl.x = x;
          break;
        }
        case 'right': {
          const minX = Math.max(tl.x, bl.x) + minSpan;
          const x = Math.max(minX, pt.x);
          tr.x = x;
          br.x = x;
          break;
        }
      }
      onChange(next);
      return;
    }

    if (dragTarget.kind === 'move') {
      const dx = pt.x - dragTarget.startX;
      const dy = pt.y - dragTarget.startY;
      const xs = dragTarget.initial.map(p => p.x);
      const ys = dragTarget.initial.map(p => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      const clampedDx = Math.max(-minX, Math.min(1 - maxX, dx));
      const clampedDy = Math.max(-minY, Math.min(1 - maxY, dy));

      const moved = dragTarget.initial.map(p => ({
        x: p.x + clampedDx,
        y: p.y + clampedDy,
      })) as CropCorners;
      onChange(moved);
    }
  };

  const endDrag = () => setDragTarget(null);

  const [tl, tr, br, bl] = corners;
  const pointsStr = corners.map(p => `${p.x * 100},${p.y * 100}`).join(' ');
  const topMid = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
  const rightMid = { x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2 };
  const bottomMid = { x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2 };
  const leftMid = { x: (tl.x + bl.x) / 2, y: (tl.y + bl.y) / 2 };

  // Dark outer overlay with cutout polygon via SVG evenodd rule
  const outerMaskPath = `M 0 0 H 100 V 100 H 0 Z M ${tl.x * 100} ${tl.y * 100} L ${tr.x * 100} ${tr.y * 100} L ${br.x * 100} ${br.y * 100} L ${bl.x * 100} ${bl.y * 100} Z`;

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center justify-center select-none touch-none max-w-full max-h-full"
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <img
        src={imageUrl}
        alt="Crop target"
        className="max-w-full max-h-[38dvh] w-auto object-contain block pointer-events-none"
      />

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
      >
        <path d={outerMaskPath} fill="rgba(5, 10, 22, 0.55)" fillRule="evenodd" className="pointer-events-none" />
        {/* Interior move zone */}
        <polygon
          points={pointsStr}
          fill="rgba(0, 212, 255, 0.06)"
          stroke="#00d4ff"
          strokeWidth="0.9"
          className="cursor-move"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as unknown as HTMLElement).setPointerCapture(e.pointerId);
            const pt = getNormalizedPoint(e.clientX, e.clientY);
            setDragTarget({
              kind: 'move',
              startX: pt.x,
              startY: pt.y,
              initial: corners.map(p => ({ ...p })) as CropCorners,
            });
          }}
        />
        {/* Four draggable boundary lines */}
        <line
          x1={tl.x * 100} y1={tl.y * 100} x2={tr.x * 100} y2={tr.y * 100}
          stroke="transparent" strokeWidth="5" className="cursor-ns-resize"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as unknown as HTMLElement).setPointerCapture(e.pointerId);
            setDragTarget({ kind: 'edge', side: 'top' });
          }}
        />
        <line
          x1={tr.x * 100} y1={tr.y * 100} x2={br.x * 100} y2={br.y * 100}
          stroke="transparent" strokeWidth="5" className="cursor-ew-resize"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as unknown as HTMLElement).setPointerCapture(e.pointerId);
            setDragTarget({ kind: 'edge', side: 'right' });
          }}
        />
        <line
          x1={bl.x * 100} y1={bl.y * 100} x2={br.x * 100} y2={br.y * 100}
          stroke="transparent" strokeWidth="5" className="cursor-ns-resize"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as unknown as HTMLElement).setPointerCapture(e.pointerId);
            setDragTarget({ kind: 'edge', side: 'bottom' });
          }}
        />
        <line
          x1={tl.x * 100} y1={tl.y * 100} x2={bl.x * 100} y2={bl.y * 100}
          stroke="transparent" strokeWidth="5" className="cursor-ew-resize"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as unknown as HTMLElement).setPointerCapture(e.pointerId);
            setDragTarget({ kind: 'edge', side: 'left' });
          }}
        />
      </svg>

      {/* Preset badge */}
      <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-navy-900/80 border border-cyan-500/30 text-[10px] font-bold uppercase text-cyan-400 pointer-events-none">
        {preset} crop
      </span>

      {/* 4 side edge grab bars */}
      {([
        { side: 'top' as const, pt: topMid, cls: 'w-7 h-2 -ml-3.5 -mt-1 cursor-ns-resize' },
        { side: 'bottom' as const, pt: bottomMid, cls: 'w-7 h-2 -ml-3.5 -mt-1 cursor-ns-resize' },
        { side: 'left' as const, pt: leftMid, cls: 'w-2 h-7 -ml-1 -mt-3.5 cursor-ew-resize' },
        { side: 'right' as const, pt: rightMid, cls: 'w-2 h-7 -ml-1 -mt-3.5 cursor-ew-resize' },
      ]).map(({ side, pt, cls }) => (
        <div
          key={side}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            setDragTarget({ kind: 'edge', side });
          }}
          className={cn(
            'absolute rounded-full bg-cyan-400 border border-white shadow-glow-sm',
            cls
          )}
          style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
        />
      ))}

      {/* 4 corner handles */}
      {corners.map((pt, idx) => (
        <div
          key={idx}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            setDragTarget({ kind: 'corner', idx });
          }}
          className="absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full bg-cyan-400 border-2 border-white shadow-glow-cyan cursor-grab active:cursor-grabbing flex items-center justify-center"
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
        'w-full py-3 rounded-xl text-xs font-semibold border transition-all duration-200',
        value
          ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
          : 'glass-card text-slate-400'
      )}
    >
      {label}: {value ? 'ON' : 'OFF'}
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

function CropSectionPanel({
  page,
  editing,
  isEditingCrop,
  activePreset,
  customRatioW,
  customRatioH,
  onChangeCustomRatioW,
  onChangeCustomRatioH,
  onSelectPreset,
  onAutoCrop,
  onConfirmCrop,
  onCancelCrop,
  onResetCrop,
  onResize,
}: {
  page: DocumentPage;
  editing: {
    manualCrop: boolean;
    autoCrop: boolean;
    squareCrop: boolean;
    portraitCrop: boolean;
    landscapeCrop: boolean;
    a4Crop: boolean;
    customCrop: boolean;
    resize: boolean;
  };
  isEditingCrop: boolean;
  activePreset: CropPreset;
  customRatioW: string;
  customRatioH: string;
  onChangeCustomRatioW: (v: string) => void;
  onChangeCustomRatioH: (v: string) => void;
  onSelectPreset: (preset: CropPreset) => void;
  onAutoCrop: () => void;
  onConfirmCrop: () => void;
  onCancelCrop: () => void;
  onResetCrop: () => void;
  onResize: (w?: number, h?: number) => void;
}) {
  const [wInput, setWInput] = useState<string>(page.enhancements.resizeWidth ? String(page.enhancements.resizeWidth) : '');
  const [hInput, setHInput] = useState<string>(page.enhancements.resizeHeight ? String(page.enhancements.resizeHeight) : '');

  const rawCropPresets: Array<{ key: CropPreset; label: string; sub: string; show: boolean }> = [
    { key: 'free', label: 'Free', sub: 'Manual', show: editing.manualCrop },
    { key: 'square', label: 'Square', sub: '1:1', show: editing.squareCrop },
    { key: 'portrait', label: 'Portrait', sub: '3:4', show: editing.portraitCrop },
    { key: 'landscape', label: 'Landscape', sub: '4:3', show: editing.landscapeCrop },
    { key: 'a4', label: 'A4', sub: '210:297', show: editing.a4Crop },
    { key: 'custom', label: 'Custom', sub: 'Ratio', show: editing.customCrop },
  ];
  const cropPresets = rawCropPresets.filter(p => p.show);

  return (
    <div className="space-y-3">
      {(cropPresets.length > 0 || editing.autoCrop) && (
        <div className="glass-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Crop size={16} className="text-cyan-400" />
              <p className="text-sm font-bold text-white">Crop</p>
            </div>
            {editing.autoCrop && (
              <button onClick={onAutoCrop} className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1.5">
                <Scan size={13} /> Auto Detect
              </button>
            )}
          </div>

          <p className="text-xs text-slate-400">
            {isEditingCrop
              ? 'Drag the 4 side lines, corners, or inside the frame to move. Tap Confirm Crop when ready.'
              : 'Choose a crop mode below to adjust boundaries directly on the preview.'}
          </p>

          {cropPresets.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {cropPresets.map(p => (
                <button
                  key={p.key}
                  onClick={() => onSelectPreset(p.key)}
                  className={cn(
                    'py-2 px-2.5 rounded-xl border text-center transition-all',
                    (isEditingCrop || page.enhancements.cropCorners) && activePreset === p.key
                      ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                      : 'bg-white/3 border-white/8 text-slate-300 hover:border-white/15'
                  )}
                >
                  <p className="text-xs font-semibold">{p.label}</p>
                  <p className="text-[10px] text-slate-500">{p.sub}</p>
                </button>
              ))}
            </div>
          )}

          {editing.customCrop && activePreset === 'custom' && (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-slate-400">Ratio:</span>
              <input
                type="number"
                min={1}
                max={100}
                value={customRatioW}
                onChange={e => onChangeCustomRatioW(e.target.value)}
                className="input-field py-1.5 text-xs w-20 text-center"
                aria-label="Custom crop width ratio"
              />
              <span className="text-xs text-slate-400">:</span>
              <input
                type="number"
                min={1}
                max={100}
                value={customRatioH}
                onChange={e => onChangeCustomRatioH(e.target.value)}
                className="input-field py-1.5 text-xs w-20 text-center"
                aria-label="Custom crop height ratio"
              />
              <button
                onClick={() => onSelectPreset('custom')}
                className="btn-secondary px-3 py-1.5 text-xs flex-shrink-0"
              >
                Apply Ratio
              </button>
            </div>
          )}

          <div className="flex gap-2">
            {isEditingCrop ? (
              <>
                <button onClick={onConfirmCrop} className="btn-primary flex-1 text-xs py-2.5 flex items-center justify-center gap-1">
                  <Check size={14} /> Confirm Crop
                </button>
                <button onClick={onCancelCrop} className="btn-secondary text-xs px-3 py-2.5">
                  Cancel
                </button>
              </>
            ) : (
              page.enhancements.cropCorners && (
                <button onClick={onResetCrop} className="btn-secondary flex-1 text-xs py-2">
                  Reset Crop to Original
                </button>
              )
            )}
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
