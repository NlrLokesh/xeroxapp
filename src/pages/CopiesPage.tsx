import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, RotateCw, Layers, Copy, AlertTriangle,
  Settings, Printer, Minus, Plus, ChevronLeft, ChevronRight,
  Maximize2, Move
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import { PrintSettings, PaperSize, ColorMode, PagesPerSheet, PlacementPosition } from '../types';
import { cn, getNUpGrid, getPlacementAlign, PAPER_SIZES_MM } from '../utils/helpers';
import { parsePageRange } from '../utils/pdfUtils';

const MARGIN_PREVIEW_PX: Record<PrintSettings['margins'], number> = {
  none: 0,
  minimal: 4,
  normal: 9,
  wide: 16,
};

const PPS_LIST: PagesPerSheet[] = [1, 2, 4, 6, 9, 16];

const PLACEMENT_GRID: PlacementPosition[][] = [
  ['tl', 'tc', 'tr'],
  ['ml', 'mc', 'mr'],
  ['bl', 'bc', 'br'],
];

const PLACEMENT_LABELS: Record<PlacementPosition, string> = {
  tl: 'Top Left', tc: 'Top Center', tr: 'Top Right',
  ml: 'Middle Left', mc: 'Middle Center', mr: 'Middle Right',
  bl: 'Bottom Left', bc: 'Bottom Center', br: 'Bottom Right',
};

export default function CopiesPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { printSettings, updatePrintSettings, connectedPrinter, pages } = useDocument();
  const { printSettingsVisibility: v, printerSettingsVisibility } = settings;
  const [sheetIdx, setSheetIdx] = useState(0);

  const set = <K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) =>
    updatePrintSettings({ [key]: value });

  const colorUnsupported = connectedPrinter?.capabilities.supportsColor === false;
  const duplexUnsupported = connectedPrinter?.capabilities.supportsDuplex === false;
  const maxCopies = connectedPrinter?.capabilities.maxCopies ?? 99;
  const supportedSizes = connectedPrinter?.capabilities.supportedPaperSizes;

  const mmSize =
    printSettings.paperSize === 'Custom'
      ? { width: printSettings.customWidth || 210, height: printSettings.customHeight || 297 }
      : PAPER_SIZES_MM[printSettings.paperSize] || PAPER_SIZES_MM.A4;

  const isLandscape = printSettings.orientation === 'landscape';
  const paperW = isLandscape ? mmSize.height : mmSize.width;
  const paperH = isLandscape ? mmSize.width : mmSize.height;

  // Compute exact paper box fitted inside the 37.5dvh preview area
  const maxBoxH = 196;
  const maxBoxW = 240;
  const ratio = paperW / paperH;
  let sheetW = Math.round(maxBoxH * ratio);
  let sheetH = maxBoxH;
  if (sheetW > maxBoxW) {
    sheetW = maxBoxW;
    sheetH = Math.round(maxBoxW / ratio);
  }

  const perSheet = printSettings.pagesPerSheet || 1;
  const { cols, rows } = getNUpGrid(perSheet, isLandscape);
  const scalePct = printSettings.scalingPercent ?? 100;
  const placement = printSettings.placement ?? 'mc';
  const align = getPlacementAlign(placement);

  const selectedIndices = useMemo(() => {
    return printSettings.pageRange === 'custom'
      ? parsePageRange(printSettings.customPageRange, pages.length)
      : pages.map((_, i) => i);
  }, [printSettings.pageRange, printSettings.customPageRange, pages]);

  const selectedPages = useMemo(
    () => selectedIndices.map(i => pages[i]).filter(Boolean),
    [selectedIndices, pages]
  );

  const sheets = useMemo(() => {
    if (selectedPages.length === 0) return [[]];
    const out = [];
    for (let i = 0; i < selectedPages.length; i += perSheet) {
      out.push(selectedPages.slice(i, i + perSheet));
    }
    return out;
  }, [selectedPages, perSheet]);

  const safeSheetIdx = Math.min(sheetIdx, Math.max(0, sheets.length - 1));
  const currentSheet = sheets[safeSheetIdx] || [];

  // Snap slider cleanly to 100% when within +-2%
  const handleScaleChange = (val: number) => {
    const snapped = Math.abs(val - 100) <= 2 ? 100 : val;
    set('scalingPercent', snapped);
  };

  const anyVisible = Object.values(v).some(Boolean);

  return (
    <div className="page-container !min-h-0 h-[100dvh] pb-[calc(76px+env(safe-area-inset-bottom,16px))] flex flex-col overflow-hidden">
      <div className="max-w-3xl mx-auto w-full flex flex-col h-full min-h-0">
        {/* Header */}
        <div className="flex-shrink-0 px-4 pt-3 pb-2 flex items-center justify-between safe-top">
          <div>
            <h1 className="text-lg font-black tracking-tight text-gradient">Copies & Layout</h1>
            <p className="text-[11px] text-slate-500">Arrange pages on sheet</p>
          </div>
          <div className="flex gap-2">
            {printerSettingsVisibility.connectionStatus && (
              <button onClick={() => navigate('/connect')} className="btn-icon w-9 h-9" title="Connect Printer" aria-label="Connect Printer">
                <Printer size={17} />
              </button>
            )}
            <button onClick={() => navigate('/settings')} className="btn-icon w-9 h-9" title="App Settings" aria-label="App Settings">
              <Settings size={17} />
            </button>
          </div>
        </div>

        {/* A. Fixed ~37.5vh Printable Page Preview */}
        <div
          className="flex-shrink-0 sticky-preview-bar px-4 py-2 flex items-center justify-center"
          style={{ height: '37.5dvh', minHeight: 205, maxHeight: 330 }}
        >
          <div className="w-full max-w-2xl flex items-center justify-center gap-4 h-full">
            <div className="flex flex-col items-center justify-center">
              <div
                className="relative bg-white rounded-md shadow-xl overflow-hidden transition-all duration-200 border border-slate-300/40"
                style={{
                  width: sheetW,
                  height: sheetH,
                  padding: MARGIN_PREVIEW_PX[printSettings.margins],
                }}
              >
                {/* Printable Grid Inside Margins */}
                <div
                  className="w-full h-full"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                    gap: perSheet > 1 ? '3px' : '0px',
                  }}
                >
                  {Array.from({ length: perSheet }).map((_, slotIdx) => {
                    const page = currentSheet[slotIdx];
                    return (
                      <div
                        key={slotIdx}
                        className="bg-slate-100/90 rounded-[2px] overflow-hidden relative flex"
                        style={{
                          justifyContent: align.justifyContent,
                          alignItems: align.alignItems,
                        }}
                      >
                        {page ? (
                          <img
                            src={page.dataUrl}
                            alt={`Slot ${slotIdx + 1}`}
                            className="max-w-full max-h-full object-contain transition-transform duration-150"
                            style={{
                              transformOrigin: `${align.originX} ${align.originY}`,
                              transform: `rotate(${page.rotation || 0}deg) scale(${scalePct / 100})`,
                              filter: printSettings.colorMode === 'grayscale'
                                ? 'grayscale(1)'
                                : printSettings.colorMode === 'blackAndWhite'
                                  ? 'grayscale(1) contrast(2.2)'
                                  : 'none',
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[9px] font-semibold text-slate-400">
                            {selectedPages.length === 0 ? 'Page' : ''}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {sheets.length > 1 && (
                <div className="flex items-center gap-2 mt-1.5">
                  <button
                    onClick={() => setSheetIdx(Math.max(0, safeSheetIdx - 1))}
                    disabled={safeSheetIdx === 0}
                    className="btn-icon w-6 h-6 disabled:opacity-30"
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span className="text-[11px] text-slate-400">
                    Sheet {safeSheetIdx + 1}/{sheets.length}
                  </span>
                  <button
                    onClick={() => setSheetIdx(Math.min(sheets.length - 1, safeSheetIdx + 1))}
                    disabled={safeSheetIdx === sheets.length - 1}
                    className="btn-icon w-6 h-6 disabled:opacity-30"
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              )}
            </div>

            {/* Live summary spec beside preview */}
            <div className="space-y-1 text-xs text-slate-400 min-w-[96px]">
              <p className="font-bold text-white text-sm">
                {printSettings.paperSize === 'Custom'
                  ? `${printSettings.customWidth}×${printSettings.customHeight}mm`
                  : printSettings.paperSize}
              </p>
              <p className="capitalize">{printSettings.orientation}</p>
              <p>{perSheet} page{perSheet > 1 ? 's' : ''}/sheet</p>
              <p className="text-cyan-400 font-semibold">{scalePct}% scale</p>
              <p>{PLACEMENT_LABELS[placement]}</p>
              <p>{printSettings.copies} {printSettings.copies === 1 ? 'copy' : 'copies'}</p>
            </div>
          </div>
        </div>

        {/* Scrollable print & layout settings below preview */}
        <div className="copies-scroll-pane flex-1 min-h-0 overflow-y-auto px-4 py-4 pb-8 space-y-3.5">
          {connectedPrinter && (
            <div className="glass-card p-3 flex items-center gap-2.5 border-cyan-500/20 bg-cyan-500/5 text-xs text-slate-300">
              <AlertTriangle size={15} className="text-cyan-400 flex-shrink-0" />
              <span>
                Using capability profile for <strong>{connectedPrinter.name}</strong>.
              </span>
            </div>
          )}

          {!anyVisible && (
            <div className="glass-card p-6 text-center text-sm text-slate-400">
              All Copies & Print Settings options are hidden in App Settings. Default layout will be used.
            </div>
          )}

          {/* B. Paper Size */}
          {v.paperSize && (
            <SettingCard title="Paper Size" icon={FileText}>
              <div className="grid grid-cols-3 gap-2">
                {(['A4', 'A3', 'A5', 'Legal', 'Letter', 'Custom'] as PaperSize[]).map(size => {
                  const isUnsupported =
                    size !== 'Custom' &&
                    supportedSizes &&
                    supportedSizes.length > 0 &&
                    !supportedSizes.includes(size);
                  return (
                    <OptionButton
                      key={size}
                      label={isUnsupported ? `${size} (N/A)` : size}
                      active={printSettings.paperSize === size}
                      disabled={!!isUnsupported}
                      onClick={() => set('paperSize', size)}
                    />
                  );
                })}
              </div>
              {printSettings.paperSize === 'Custom' && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Width (mm)</label>
                    <input
                      type="number" min={50} max={600} value={printSettings.customWidth}
                      onChange={e => set('customWidth', Math.max(50, Number(e.target.value)))}
                      className="input-field py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Height (mm)</label>
                    <input
                      type="number" min={50} max={900} value={printSettings.customHeight}
                      onChange={e => set('customHeight', Math.max(50, Number(e.target.value)))}
                      className="input-field py-2 text-sm"
                    />
                  </div>
                </div>
              )}
            </SettingCard>
          )}

          {/* Orientation */}
          {v.orientation && (
            <SettingCard title="Orientation" icon={RotateCw}>
              <div className="grid grid-cols-2 gap-2">
                <OptionButton label="Portrait" active={printSettings.orientation === 'portrait'} onClick={() => set('orientation', 'portrait')} />
                <OptionButton label="Landscape" active={printSettings.orientation === 'landscape'} onClick={() => set('orientation', 'landscape')} />
              </div>
            </SettingCard>
          )}

          {/* Copies */}
          {v.copies && (
            <SettingCard title="Copies" icon={Copy}>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => set('copies', Math.max(1, printSettings.copies - 1))}
                  className="btn-icon w-10 h-10"
                  disabled={printSettings.copies <= 1}
                  aria-label="Decrease copies"
                >
                  <Minus size={18} />
                </button>
                <span className="text-2xl font-bold text-white w-12 text-center">{printSettings.copies}</span>
                <button
                  onClick={() => set('copies', Math.min(maxCopies, printSettings.copies + 1))}
                  className="btn-icon w-10 h-10"
                  disabled={printSettings.copies >= maxCopies}
                  aria-label="Increase copies"
                >
                  <Plus size={18} />
                </button>
                <input
                  type="number" min={1} max={maxCopies} value={printSettings.copies}
                  onChange={e => set('copies', Math.min(maxCopies, Math.max(1, Number(e.target.value) || 1)))}
                  className="input-field py-2 text-sm w-20 ml-auto text-center"
                  aria-label="Copies count"
                />
              </div>
            </SettingCard>
          )}

          {/* C. Animated Scaling Slider (50% - 150%, default 100%) */}
          {v.scaling && (
            <SettingCard title="Scaling" icon={Maximize2}>
              <div className="space-y-3">
                <div className="flex items-baseline justify-center gap-2">
                  <span className={cn(
                    'text-3xl font-black transition-all duration-200',
                    scalePct === 100 ? 'text-cyan-400 scale-105' : 'text-white'
                  )}>
                    {scalePct}%
                  </span>
                  {scalePct === 100 && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400">
                      Default
                    </span>
                  )}
                </div>
                <div className="px-1">
                  <input
                    type="range"
                    min={50}
                    max={150}
                    step={1}
                    value={scalePct}
                    onChange={e => handleScaleChange(Number(e.target.value))}
                    className="w-full h-2 rounded-full cursor-pointer transition-all"
                    style={{
                      background: `linear-gradient(to right, #00d4ff 0%, #0ea5e9 ${((scalePct - 50) / 100) * 100}%, rgba(148,163,184,0.2) ${((scalePct - 50) / 100) * 100}%, rgba(148,163,184,0.2) 100%)`,
                    }}
                    aria-label="Image scaling percentage"
                  />
                  <div className="flex justify-between mt-1.5 text-[10px] text-slate-500">
                    <button type="button" onClick={() => set('scalingPercent', 50)} className="hover:text-cyan-400">50%</button>
                    <button type="button" onClick={() => set('scalingPercent', 75)} className="hover:text-cyan-400">75%</button>
                    <button
                      type="button"
                      onClick={() => set('scalingPercent', 100)}
                      className={cn('hover:text-cyan-400', scalePct === 100 && 'text-cyan-400 font-bold')}
                    >
                      100%
                    </button>
                    <button type="button" onClick={() => set('scalingPercent', 125)} className="hover:text-cyan-400">125%</button>
                    <button type="button" onClick={() => set('scalingPercent', 150)} className="hover:text-cyan-400">150%</button>
                  </div>
                </div>
              </div>
            </SettingCard>
          )}

          {/* D. Placement 3x3 Grid */}
          {v.placement && (
            <SettingCard title="Placement" icon={Move}>
              <div className="flex items-center justify-center gap-6">
                <div className="grid grid-cols-3 gap-1.5 p-2.5 bg-white/5 border border-white/10 rounded-2xl">
                  {PLACEMENT_GRID.map(row =>
                    row.map(pos => (
                      <button
                        key={pos}
                        onClick={() => set('placement', pos)}
                        className={cn(
                          'w-11 h-11 rounded-xl border transition-all duration-150 flex items-center justify-center active:scale-90',
                          placement === pos
                            ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-400 shadow-glow-sm'
                            : 'bg-white/5 border-white/10 text-slate-500 hover:border-white/25'
                        )}
                        title={PLACEMENT_LABELS[pos]}
                        aria-label={`Align ${PLACEMENT_LABELS[pos]}`}
                      >
                        <PlacementIcon pos={pos} />
                      </button>
                    ))
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-wider text-slate-500">Alignment</p>
                  <p className="text-sm font-bold text-white">{PLACEMENT_LABELS[placement]}</p>
                  <button
                    type="button"
                    onClick={() => set('placement', 'mc')}
                    className="text-xs text-cyan-400 hover:text-cyan-300"
                  >
                    Center reset
                  </button>
                </div>
              </div>
            </SettingCard>
          )}

          {/* E. Pages Per Sheet (1, 2, 4, 6, 9, 16) */}
          {v.pagesPerSheet && (
            <SettingCard title="Pages per Sheet" icon={Layers}>
              <div className="grid grid-cols-3 gap-2">
                {PPS_LIST.map(val => {
                  const grid = getNUpGrid(val, isLandscape);
                  const active = printSettings.pagesPerSheet === val;
                  return (
                    <button
                      key={val}
                      onClick={() => set('pagesPerSheet', val)}
                      className={cn(
                        'p-3 rounded-xl border flex flex-col items-center gap-2 transition-all active:scale-95',
                        active
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400'
                          : 'bg-white/3 border-white/8 text-slate-400 hover:border-white/20'
                      )}
                    >
                      <div className="w-10 h-12 bg-white/10 rounded-md p-1 overflow-hidden border border-white/10">
                        <div
                          className="w-full h-full"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
                            gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
                            gap: '1.5px',
                          }}
                        >
                          {Array.from({ length: val }).map((_, idx) => (
                            <div
                              key={idx}
                              className={cn(
                                'rounded-[1px]',
                                active ? 'bg-cyan-400/55' : 'bg-white/25'
                              )}
                            />
                          ))}
                        </div>
                      </div>
                      <span className="text-xs font-bold">{val} {val === 1 ? 'page' : 'pages'}</span>
                    </button>
                  );
                })}
              </div>
            </SettingCard>
          )}

          {/* Print Sides */}
          {v.printSides && (
            <SettingCard title="Print Sides" icon={Layers}>
              <div className="grid grid-cols-2 gap-2">
                <OptionButton label="Single-sided" active={printSettings.printSides === 'single'} onClick={() => set('printSides', 'single')} />
                <OptionButton
                  label={duplexUnsupported ? 'Double-sided (N/A)' : 'Double-sided'}
                  active={printSettings.printSides === 'double'}
                  disabled={duplexUnsupported}
                  onClick={() => set('printSides', 'double')}
                />
              </div>
              {printSettings.printSides === 'double' && !duplexUnsupported && v.duplexBinding && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <OptionButton label="Long edge" active={printSettings.duplexBinding === 'longEdge'} onClick={() => set('duplexBinding', 'longEdge')} small />
                  <OptionButton label="Short edge" active={printSettings.duplexBinding === 'shortEdge'} onClick={() => set('duplexBinding', 'shortEdge')} small />
                </div>
              )}
            </SettingCard>
          )}

          {/* Page Range */}
          {v.pageRange && (
            <SettingCard title="Page Range" icon={FileText}>
              <div className="grid grid-cols-2 gap-2">
                <OptionButton label="All pages" active={printSettings.pageRange === 'all'} onClick={() => set('pageRange', 'all')} />
                <OptionButton label="Custom range" active={printSettings.pageRange === 'custom'} onClick={() => set('pageRange', 'custom')} />
              </div>
              {printSettings.pageRange === 'custom' && (
                <input
                  type="text"
                  placeholder="e.g. 1-3, 5"
                  value={printSettings.customPageRange}
                  onChange={e => set('customPageRange', e.target.value)}
                  className="input-field py-2 text-sm mt-2"
                />
              )}
            </SettingCard>
          )}

          {/* Color Mode */}
          {v.colorMode && (
            <SettingCard title="Color Mode" icon={FileText}>
              <div className="grid grid-cols-3 gap-2">
                {(['color', 'grayscale', 'blackAndWhite'] as ColorMode[]).map(mode => (
                  <OptionButton
                    key={mode}
                    label={mode === 'blackAndWhite' ? 'B&W' : mode.charAt(0).toUpperCase() + mode.slice(1)}
                    active={printSettings.colorMode === mode}
                    disabled={mode === 'color' && !!colorUnsupported}
                    onClick={() => set('colorMode', mode)}
                  />
                ))}
              </div>
            </SettingCard>
          )}

          {/* Margins */}
          {v.margins && (
            <SettingCard title="Margins" icon={FileText}>
              <div className="grid grid-cols-2 gap-2">
                {(['none', 'minimal', 'normal', 'wide'] as const).map(m => (
                  <OptionButton key={m} label={m.charAt(0).toUpperCase() + m.slice(1)} active={printSettings.margins === m} onClick={() => set('margins', m)} />
                ))}
              </div>
            </SettingCard>
          )}

          {/* Collation */}
          {v.collation && (
            <div className="glass-card p-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-white">Collate Copies</p>
                <p className="text-xs text-slate-500">Print full document set before next copy</p>
              </div>
              <button
                onClick={() => set('collate', !printSettings.collate)}
                className={cn('toggle-switch', printSettings.collate ? 'bg-cyan-500' : 'bg-white/15')}
                role="switch"
                aria-checked={printSettings.collate}
              >
                <span className={cn('toggle-thumb', printSettings.collate ? 'translate-x-5' : 'translate-x-1')} />
              </button>
            </div>
          )}

          {/* Go to Print */}
          <button
            onClick={() => navigate('/print')}
            className="w-full py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all duration-200 active:scale-95 bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-glow-cyan"
          >
            <Printer size={22} />
            Go to Print
          </button>
        </div>
      </div>
    </div>
  );
}

function PlacementIcon({ pos }: { pos: PlacementPosition }) {
  const [v, h] = [pos[0], pos[1]];
  const cx = h === 'l' ? 3.5 : h === 'r' ? 10.5 : 7;
  const cy = v === 't' ? 3.5 : v === 'b' ? 10.5 : 7;
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
      <rect x="1" y="1" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <rect x={cx - 1.6} y={cy - 1.6} width="3.2" height="3.2" rx="0.8" fill="currentColor" />
    </svg>
  );
}

function SettingCard({ title, icon: Icon, children }: {
  title: string; icon: React.ElementType; children: React.ReactNode;
}) {
  return (
    <div className="glass-card p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Icon size={15} className="text-cyan-400" />
        <p className="text-sm font-bold text-white">{title}</p>
      </div>
      {children}
    </div>
  );
}

function OptionButton({ label, active, disabled, onClick, small }: {
  label: string; active: boolean; disabled?: boolean; onClick: () => void; small?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'rounded-xl border font-medium transition-all text-center',
        small ? 'py-1.5 px-2 text-xs' : 'py-2.5 px-3 text-xs',
        active
          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400'
          : disabled
            ? 'bg-white/3 border-white/8 text-slate-600 cursor-not-allowed'
            : 'bg-white/3 border-white/8 text-slate-300 hover:border-white/15 active:scale-95'
      )}
    >
      {label}
    </button>
  );
}
