import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, RotateCw, Layers, Copy, ChevronDown, ChevronUp, ArrowRight, AlertTriangle, type LucideIcon
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { PrintSettings, PaperSize, ColorMode, ScalingMode, PagesPerSheet } from '../types';
import { cn } from '../utils/helpers';

export default function PrintSettingsPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { printSettings, updatePrintSettings, connectedPrinter } = useDocument();
  const { printSettingsVisibility: v } = settings;

  const set = <K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) =>
    updatePrintSettings({ [key]: value });

  const colorUnsupported = connectedPrinter?.capabilities.supportsColor === false;
  const duplexUnsupported = connectedPrinter?.capabilities.supportsDuplex === false;
  const maxCopies = connectedPrinter?.capabilities.maxCopies ?? 99;
  const supportedSizes = connectedPrinter?.capabilities.supportedPaperSizes;

  const anyVisible = Object.values(v).some(Boolean);

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader title="Print Settings" showBack showSettings />

      <div className="px-4 space-y-3 max-w-3xl mx-auto">
        {connectedPrinter && (
          <div className="glass-card p-3 flex items-center gap-2.5 border-cyan-500/20 bg-cyan-500/5 text-xs text-slate-300">
            <AlertTriangle size={15} className="text-cyan-400 flex-shrink-0" />
            <span>
              Using capability profile for <strong>{connectedPrinter.name}</strong>. Unsupported hardware options are disabled.
            </span>
          </div>
        )}

        {!anyVisible && (
          <div className="glass-card p-6 text-center text-sm text-slate-400">
            All Print Settings options are hidden in App Settings. Default print settings will be used.
          </div>
        )}

        {/* Paper Size */}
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
                    type="number"
                    min={50}
                    max={600}
                    value={printSettings.customWidth}
                    onChange={e => set('customWidth', Math.max(50, Number(e.target.value)))}
                    className="input-field py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Height (mm)</label>
                  <input
                    type="number"
                    min={50}
                    max={900}
                    value={printSettings.customHeight}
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
            <div className="flex items-center gap-4">
              <button
                onClick={() => set('copies', Math.max(1, printSettings.copies - 1))}
                className="btn-icon w-10 h-10 text-lg font-bold"
              >
                −
              </button>
              <input
                type="number"
                min={1}
                max={maxCopies}
                value={printSettings.copies}
                onChange={e => set('copies', Math.min(maxCopies, Math.max(1, Number(e.target.value) || 1)))}
                className="input-field w-20 text-center text-lg font-bold py-1.5"
              />
              <button
                onClick={() => set('copies', Math.min(maxCopies, printSettings.copies + 1))}
                className="btn-icon w-10 h-10 text-lg font-bold"
              >
                +
              </button>
              <span className="text-xs text-slate-500">Max {maxCopies}</span>
            </div>
          </SettingCard>
        )}

        {/* Color Mode */}
        {v.colorMode && (
          <SettingCard title="Colour Mode" icon={Layers}>
            <div className="grid grid-cols-3 gap-2">
              {([
                { key: 'color', label: colorUnsupported ? 'Color (Unsupported)' : 'Color', disabled: colorUnsupported },
                { key: 'grayscale', label: 'Grayscale', disabled: false },
                { key: 'blackAndWhite', label: 'B&W', disabled: false },
              ] as Array<{ key: ColorMode; label: string; disabled: boolean }>).map(opt => (
                <OptionButton
                  key={opt.key}
                  label={opt.label}
                  active={printSettings.colorMode === opt.key}
                  disabled={opt.disabled}
                  onClick={() => set('colorMode', opt.key)}
                />
              ))}
            </div>
          </SettingCard>
        )}

        {/* Print Sides */}
        {v.printSides && (
          <SettingCard title="Print Sides" icon={Layers}>
            <div className="grid grid-cols-2 gap-2">
              <OptionButton label="Single-sided" active={printSettings.printSides === 'single'} onClick={() => set('printSides', 'single')} />
              <OptionButton
                label={duplexUnsupported ? 'Double (Unsupported)' : 'Double-sided'}
                active={printSettings.printSides === 'double'}
                disabled={duplexUnsupported}
                onClick={() => set('printSides', 'double')}
              />
            </div>
          </SettingCard>
        )}

        {/* Duplex Binding */}
        {v.duplexBinding && printSettings.printSides === 'double' && !duplexUnsupported && (
          <SettingCard title="Duplex Binding" icon={Layers}>
            <div className="grid grid-cols-2 gap-2">
              <OptionButton label="Long Edge" active={printSettings.duplexBinding === 'longEdge'} onClick={() => set('duplexBinding', 'longEdge')} />
              <OptionButton label="Short Edge" active={printSettings.duplexBinding === 'shortEdge'} onClick={() => set('duplexBinding', 'shortEdge')} />
            </div>
          </SettingCard>
        )}

        {/* Scaling */}
        {v.scaling && (
          <SettingCard title="Scaling" icon={FileText}>
            <div className="grid grid-cols-3 gap-2">
              {([
                { key: 'actual', label: 'Actual' },
                { key: 'fit', label: 'Fit to Page' },
                { key: 'custom', label: 'Custom %' },
              ] as Array<{ key: ScalingMode; label: string }>).map(opt => (
                <OptionButton
                  key={opt.key}
                  label={opt.label}
                  active={printSettings.scaling === opt.key}
                  onClick={() => set('scaling', opt.key)}
                />
              ))}
            </div>
            {printSettings.scaling === 'custom' && (
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range" min={25} max={200} step={5}
                  value={printSettings.customScalePercent}
                  onChange={e => set('customScalePercent', Number(e.target.value))}
                  className="flex-1"
                  style={{ accentColor: '#00d4ff' }}
                />
                <span className="text-sm font-bold text-cyan-400 w-14 text-right">
                  {printSettings.customScalePercent}%
                </span>
              </div>
            )}
          </SettingCard>
        )}

        {/* Pages Per Sheet */}
        {v.pagesPerSheet && (
          <SettingCard title="Pages per Sheet" icon={Layers}>
            <div className="grid grid-cols-3 gap-2">
              {([1, 2, 4] as PagesPerSheet[]).map(n => (
                <OptionButton
                  key={n}
                  label={`${n} page${n > 1 ? 's' : ''}`}
                  active={printSettings.pagesPerSheet === n}
                  onClick={() => set('pagesPerSheet', n)}
                />
              ))}
            </div>
          </SettingCard>
        )}

        {/* Page Range */}
        {v.pageRange && (
          <SettingCard title="Page Range" icon={FileText}>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <OptionButton label="All Pages" active={printSettings.pageRange === 'all'} onClick={() => set('pageRange', 'all')} />
              <OptionButton label="Custom" active={printSettings.pageRange === 'custom'} onClick={() => set('pageRange', 'custom')} />
            </div>
            {printSettings.pageRange === 'custom' && (
              <input
                type="text"
                placeholder="e.g. 1-3, 5, 7-9"
                value={printSettings.customPageRange}
                onChange={e => set('customPageRange', e.target.value)}
                className="input-field text-sm"
              />
            )}
          </SettingCard>
        )}

        {/* Margins */}
        {v.margins && (
          <SettingCard title="Margins" icon={FileText}>
            <div className="grid grid-cols-4 gap-2">
              {(['none', 'minimal', 'normal', 'wide'] as const).map(m => (
                <OptionButton
                  key={m}
                  label={m.charAt(0).toUpperCase() + m.slice(1)}
                  active={printSettings.margins === m}
                  onClick={() => set('margins', m)}
                />
              ))}
            </div>
          </SettingCard>
        )}

        {/* Collate */}
        {v.collation && (
          <div className="glass-card p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-white">Collate</p>
              <p className="text-xs text-slate-500">Group pages by copy</p>
            </div>
            <ToggleSwitch value={printSettings.collate} onChange={v => set('collate', v)} />
          </div>
        )}

        {/* Continue */}
        <button
          onClick={() => navigate('/print-preview')}
          className="btn-primary w-full flex items-center justify-center gap-2 py-4 mt-2"
        >
          Preview & Print
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}

function SettingCard({ title, icon: Icon, children }: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="glass-card overflow-hidden">
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full px-4 py-3 flex items-center justify-between"
      >
        <div className="flex items-center gap-2">
          <Icon size={16} className="text-cyan-400" />
          <span className="text-sm font-semibold text-white">{title}</span>
        </div>
        {expanded ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
      </button>
      {expanded && (
        <div className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  );
}

function OptionButton({ label, active, disabled, onClick }: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'py-2.5 px-2.5 rounded-xl text-xs font-semibold border transition-all duration-200 text-center',
        disabled
          ? 'opacity-40 cursor-not-allowed bg-white/3 border-white/5 text-slate-500'
          : active
            ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
            : 'bg-white/3 border-white/8 text-slate-400 hover:border-white/15 hover:text-slate-200'
      )}
    >
      {label}
    </button>
  );
}

function ToggleSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!value)}
      className={cn(
        'toggle-switch',
        value ? 'bg-cyan-500' : 'bg-white/15'
      )}
      role="switch"
      aria-checked={value}
    >
      <span className={cn('toggle-thumb', value ? 'translate-x-5' : 'translate-x-1')} />
    </button>
  );
}
