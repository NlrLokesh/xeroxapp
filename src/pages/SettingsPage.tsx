import React, { useState, useEffect, useCallback } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Check, AlertTriangle, Trash2, HardDrive } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import { cn, formatFileSize } from '../utils/helpers';
import { getStorageSummary } from '../utils/storage';
import PageHeader from '../components/layout/PageHeader';
import type { PaperSize, Orientation, ColorMode, ScalingMode, PrintSides } from '../types';

export default function SettingsPage() {
  const { settings, updateNestedSettings, resetSettings, resetCategory, enableAll, disableAll } = useSettings();
  const { clearAll, clearRecent } = useDocument();
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set(['homeScreen', 'appearance']));
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [storageMsg, setStorageMsg] = useState<string | null>(null);
  const [storageSummary, setStorageSummary] = useState<{
    usedBytes: number;
    quotaBytes: number;
    tempCount: number;
    recentCount: number;
    settingsBytes: number;
  } | null>(null);

  const refreshStorage = useCallback(async () => {
    const summary = await getStorageSummary();
    setStorageSummary(summary);
  }, []);

  useEffect(() => {
    refreshStorage();
  }, [refreshStorage]);

  const toggleCategory = (key: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleReset = () => {
    if (showResetConfirm) {
      resetSettings();
      setShowResetConfirm(false);
    } else {
      setShowResetConfirm(true);
    }
  };

  const handleClearTemp = async () => {
    await clearAll();
    await refreshStorage();
    setStorageMsg('Temporary documents cleared.');
  };

  const handleClearRecent = async () => {
    await clearRecent();
    await refreshStorage();
    setStorageMsg('Recent document history cleared.');
  };

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader title="App Settings" subtitle="Customize visible controls & defaults" showBack />

      <div className="px-4 space-y-3 max-w-3xl mx-auto">
        {/* Category A: Home Screen */}
        <SettingsCategory
          title="Home Screen Visibility"
          subtitle="Choose what appears on the Home upload tab"
          expanded={expandedCategories.has('homeScreen')}
          onToggle={() => toggleCategory('homeScreen')}
          onEnableAll={() => enableAll('homeScreen')}
          onDisableAll={() => disableAll('homeScreen')}
          onReset={() => resetCategory('homeScreen')}
        >
          <ToggleRow label="Upload Area" desc="Drag & drop upload zone on Home" value={settings.homeScreen.showUploadButton} onChange={v => updateNestedSettings('homeScreen', { showUploadButton: v })} />
          <ToggleRow label="Recent Documents" desc="Show recently opened files on Home" value={settings.homeScreen.showRecentDocuments} onChange={v => updateNestedSettings('homeScreen', { showRecentDocuments: v })} />
        </SettingsCategory>

        {/* Category B: Upload */}
        <SettingsCategory
          title="Upload Features"
          subtitle="Control available upload methods"
          expanded={expandedCategories.has('upload')}
          onToggle={() => toggleCategory('upload')}
          onEnableAll={() => enableAll('upload')}
          onDisableAll={() => disableAll('upload')}
          onReset={() => resetCategory('upload')}
        >
          <ToggleRow label="Camera Capture" desc="Take photo with device camera" value={settings.upload.enableCameraCapture} onChange={v => updateNestedSettings('upload', { enableCameraCapture: v })} />
          <ToggleRow label="Multiple Image Upload" desc="Select multiple images at once" value={settings.upload.enableMultipleImageUpload} onChange={v => updateNestedSettings('upload', { enableMultipleImageUpload: v })} />
          <ToggleRow label="PDF Upload" desc="Upload PDF documents" value={settings.upload.enablePdfUpload} onChange={v => updateNestedSettings('upload', { enablePdfUpload: v })} />
          <ToggleRow label="File Manager" desc="Browse device files" value={settings.upload.enableFileManager} onChange={v => updateNestedSettings('upload', { enableFileManager: v })} />
          <ToggleRow label="Document Merging" desc="Combine images and PDFs" value={settings.upload.enableDocumentMerging} onChange={v => updateNestedSettings('upload', { enableDocumentMerging: v })} />
        </SettingsCategory>

        {/* Category C: Editing */}
        <SettingsCategory
          title="Editing Features"
          subtitle="Control image enhancement & crop tools"
          expanded={expandedCategories.has('editing')}
          onToggle={() => toggleCategory('editing')}
          onEnableAll={() => enableAll('editing')}
          onDisableAll={() => disableAll('editing')}
          onReset={() => resetCategory('editing')}
        >
          <ToggleRow label="Manual Crop" desc="Four draggable crop corners" value={settings.editing.manualCrop} onChange={v => updateNestedSettings('editing', { manualCrop: v })} />
          <ToggleRow label="Automatic Crop" desc="Auto detect document edges" value={settings.editing.autoCrop} onChange={v => updateNestedSettings('editing', { autoCrop: v })} />
          <ToggleRow label="Square Crop" desc="Crop to square aspect ratio" value={settings.editing.squareCrop} onChange={v => updateNestedSettings('editing', { squareCrop: v })} />
          <ToggleRow label="Portrait Crop (3:4)" desc="Standard portrait preset" value={settings.editing.portraitCrop} onChange={v => updateNestedSettings('editing', { portraitCrop: v })} />
          <ToggleRow label="Landscape Crop (4:3)" desc="Standard landscape preset" value={settings.editing.landscapeCrop} onChange={v => updateNestedSettings('editing', { landscapeCrop: v })} />
          <ToggleRow label="A4 Crop" desc="A4 paper aspect ratio" value={settings.editing.a4Crop} onChange={v => updateNestedSettings('editing', { a4Crop: v })} />
          <ToggleRow label="Custom Crop Ratio" desc="Enter a custom W:H ratio" value={settings.editing.customCrop} onChange={v => updateNestedSettings('editing', { customCrop: v })} />
          <ToggleRow label="Rotation" desc="Rotate document left/right" value={settings.editing.rotation} onChange={v => updateNestedSettings('editing', { rotation: v })} />
          <ToggleRow label="Resize" desc="Change output pixel dimensions" value={settings.editing.resize} onChange={v => updateNestedSettings('editing', { resize: v })} />
          <ToggleRow label="Scaling" desc="Scale image percentage" value={settings.editing.scaling} onChange={v => updateNestedSettings('editing', { scaling: v })} />
          <ToggleRow label="Black & White" desc="High-contrast B&W mode" value={settings.editing.blackAndWhite} onChange={v => updateNestedSettings('editing', { blackAndWhite: v })} />
          <ToggleRow label="Grayscale" desc="Convert to grayscale" value={settings.editing.grayscale} onChange={v => updateNestedSettings('editing', { grayscale: v })} />
          <ToggleRow label="Brightness" desc="Adjust image brightness" value={settings.editing.brightness} onChange={v => updateNestedSettings('editing', { brightness: v })} />
          <ToggleRow label="Contrast" desc="Adjust image contrast" value={settings.editing.contrast} onChange={v => updateNestedSettings('editing', { contrast: v })} />
          <ToggleRow label="Sharpness" desc="Sharpen text and edges" value={settings.editing.sharpness} onChange={v => updateNestedSettings('editing', { sharpness: v })} />
          <ToggleRow label="Exposure" desc="Fix over/under exposure" value={settings.editing.exposure} onChange={v => updateNestedSettings('editing', { exposure: v })} />
          <ToggleRow label="Faded Photo Recovery" desc="Restore faded text and yellowed paper" value={settings.editing.fadedPhotoRecovery} onChange={v => updateNestedSettings('editing', { fadedPhotoRecovery: v })} />
          <ToggleRow label="Shadow Removal" desc="Lighten dark shadows" value={settings.editing.shadowRemoval} onChange={v => updateNestedSettings('editing', { shadowRemoval: v })} />
          <ToggleRow label="Background Cleaning" desc="Whiten paper background" value={settings.editing.backgroundCleaning} onChange={v => updateNestedSettings('editing', { backgroundCleaning: v })} />
          <ToggleRow label="Noise Reduction" desc="Remove grain and noise" value={settings.editing.noiseReduction} onChange={v => updateNestedSettings('editing', { noiseReduction: v })} />
          <ToggleRow label="Auto Enhancement" desc="One-tap auto improve" value={settings.editing.autoEnhancement} onChange={v => updateNestedSettings('editing', { autoEnhancement: v })} />
          <ToggleRow label="Before/After Comparison" desc="Original vs enhanced view" value={settings.editing.beforeAfterComparison} onChange={v => updateNestedSettings('editing', { beforeAfterComparison: v })} />
        </SettingsCategory>

        {/* Category D: Print / Copies Settings */}
        <SettingsCategory
          title="Copies & Print Settings Visibility"
          subtitle="Choose visible print & layout options"
          expanded={expandedCategories.has('printSettingsVisibility')}
          onToggle={() => toggleCategory('printSettingsVisibility')}
          onEnableAll={() => enableAll('printSettingsVisibility')}
          onDisableAll={() => disableAll('printSettingsVisibility')}
          onReset={() => resetCategory('printSettingsVisibility')}
        >
          <ToggleRow label="Paper Size" desc="A4, A3, Letter, Custom, etc." value={settings.printSettingsVisibility.paperSize} onChange={v => updateNestedSettings('printSettingsVisibility', { paperSize: v })} />
          <ToggleRow label="Orientation" desc="Portrait / Landscape" value={settings.printSettingsVisibility.orientation} onChange={v => updateNestedSettings('printSettingsVisibility', { orientation: v })} />
          <ToggleRow label="Copies" desc="Number of copies" value={settings.printSettingsVisibility.copies} onChange={v => updateNestedSettings('printSettingsVisibility', { copies: v })} />
          <ToggleRow label="Single/Double-Sided" desc="Print sides selection" value={settings.printSettingsVisibility.printSides} onChange={v => updateNestedSettings('printSettingsVisibility', { printSides: v })} />
          <ToggleRow label="Duplex Binding" desc="Long/Short edge binding" value={settings.printSettingsVisibility.duplexBinding} onChange={v => updateNestedSettings('printSettingsVisibility', { duplexBinding: v })} />
          <ToggleRow label="Page Range" desc="All pages or custom range" value={settings.printSettingsVisibility.pageRange} onChange={v => updateNestedSettings('printSettingsVisibility', { pageRange: v })} />
          <ToggleRow label="Scaling Slider" desc="50% – 150% image scaling" value={settings.printSettingsVisibility.scaling} onChange={v => updateNestedSettings('printSettingsVisibility', { scaling: v })} />
          <ToggleRow label="Placement Grid" desc="3×3 sheet placement alignment" value={settings.printSettingsVisibility.placement} onChange={v => updateNestedSettings('printSettingsVisibility', { placement: v })} />
          <ToggleRow label="Color Mode" desc="Color / Grayscale / B&W" value={settings.printSettingsVisibility.colorMode} onChange={v => updateNestedSettings('printSettingsVisibility', { colorMode: v })} />
          <ToggleRow label="Pages per Sheet" desc="1, 2, 4, 6, 9, or 16 pages" value={settings.printSettingsVisibility.pagesPerSheet} onChange={v => updateNestedSettings('printSettingsVisibility', { pagesPerSheet: v })} />
          <ToggleRow label="Margins" desc="None / Minimal / Normal / Wide" value={settings.printSettingsVisibility.margins} onChange={v => updateNestedSettings('printSettingsVisibility', { margins: v })} />
          <ToggleRow label="Collation" desc="Collate copies" value={settings.printSettingsVisibility.collation} onChange={v => updateNestedSettings('printSettingsVisibility', { collation: v })} />
        </SettingsCategory>

        {/* Category E: Printer Settings */}
        <SettingsCategory
          title="Printer Settings Visibility"
          subtitle="USB and connection options"
          expanded={expandedCategories.has('printerSettingsVisibility')}
          onToggle={() => toggleCategory('printerSettingsVisibility')}
          onEnableAll={() => enableAll('printerSettingsVisibility')}
          onDisableAll={() => disableAll('printerSettingsVisibility')}
          onReset={() => resetCategory('printerSettingsVisibility')}
        >
          <ToggleRow label="USB Connection" desc="Show USB connection controls" value={settings.printerSettingsVisibility.usbConnection} onChange={v => updateNestedSettings('printerSettingsVisibility', { usbConnection: v })} />
          <ToggleRow label="Compatibility Detection" desc="Scan and detect printers" value={settings.printerSettingsVisibility.compatibilityDetection} onChange={v => updateNestedSettings('printerSettingsVisibility', { compatibilityDetection: v })} />
          <ToggleRow label="Printer Selection" desc="Choose from detected printers" value={settings.printerSettingsVisibility.printerSelection} onChange={v => updateNestedSettings('printerSettingsVisibility', { printerSelection: v })} />
          <ToggleRow label="Test Print" desc="Print a test page" value={settings.printerSettingsVisibility.testPrint} onChange={v => updateNestedSettings('printerSettingsVisibility', { testPrint: v })} />
          <ToggleRow label="Connection Status" desc="Show printer status badge" value={settings.printerSettingsVisibility.connectionStatus} onChange={v => updateNestedSettings('printerSettingsVisibility', { connectionStatus: v })} />
        </SettingsCategory>

        {/* Category F: Appearance */}
        <SettingsCategory
          title="App Appearance"
          subtitle="Theme, density, labels, and preview size"
          expanded={expandedCategories.has('appearance')}
          onToggle={() => toggleCategory('appearance')}
          onReset={() => resetCategory('appearance')}
        >
          <div className="space-y-4 py-2">
            <div>
              <p className="text-sm font-medium text-white mb-2">Theme</p>
              <div className="grid grid-cols-3 gap-2">
                {(['dark', 'light', 'system'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => updateNestedSettings('appearance', { theme: t })}
                    className={cn(
                      'py-2.5 px-3 rounded-xl text-xs font-semibold border capitalize transition-all',
                      settings.appearance.theme === t
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                        : 'bg-white/3 border-white/8 text-slate-400'
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-sm font-medium text-white mb-2">Interface Density</p>
              <div className="grid grid-cols-2 gap-2">
                {(['comfortable', 'compact'] as const).map(d => (
                  <button
                    key={d}
                    onClick={() => updateNestedSettings('appearance', { density: d })}
                    className={cn(
                      'py-2.5 px-3 rounded-xl text-xs font-semibold border capitalize transition-all',
                      settings.appearance.density === d
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                        : 'bg-white/3 border-white/8 text-slate-400'
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-sm font-medium text-white mb-2">Preview Size</p>
              <div className="grid grid-cols-3 gap-2">
                {(['small', 'medium', 'large'] as const).map(sz => (
                  <button
                    key={sz}
                    onClick={() => updateNestedSettings('appearance', { previewSize: sz })}
                    className={cn(
                      'py-2.5 px-3 rounded-xl text-xs font-semibold border capitalize transition-all',
                      settings.appearance.previewSize === sz
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                        : 'bg-white/3 border-white/8 text-slate-400'
                    )}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
            <ToggleRow label="Show Navigation Labels" desc="Show labels below bottom nav icons" value={settings.appearance.showLabels} onChange={v => updateNestedSettings('appearance', { showLabels: v })} />
          </div>
        </SettingsCategory>

        {/* Category G: Defaults */}
        <SettingsCategory
          title="Default Settings"
          subtitle="Pre-fill print and enhancement defaults"
          expanded={expandedCategories.has('defaults')}
          onToggle={() => toggleCategory('defaults')}
          onReset={() => resetCategory('defaults')}
        >
          <div className="space-y-3 py-2">
            <SelectRow label="Paper Size" value={settings.defaults.paperSize} options={['A4','A3','A5','Legal','Letter','Custom']} onChange={v => updateNestedSettings('defaults', { paperSize: v as PaperSize })} />
            <SelectRow label="Orientation" value={settings.defaults.orientation} options={['portrait','landscape']} onChange={v => updateNestedSettings('defaults', { orientation: v as Orientation })} />
            <div className="flex items-center justify-between py-2">
              <p className="text-sm font-medium text-white">Default Copies</p>
              <input
                type="number"
                min={1}
                max={99}
                value={settings.defaults.copies}
                onChange={e => updateNestedSettings('defaults', { copies: Math.min(99, Math.max(1, Number(e.target.value) || 1)) })}
                className="bg-white/5 border border-white/10 text-white text-sm rounded-lg px-3 py-1.5 w-20 text-center"
              />
            </div>
            <SelectRow label="Color Mode" value={settings.defaults.colorMode} options={['color','grayscale','blackAndWhite']} onChange={v => updateNestedSettings('defaults', { colorMode: v as ColorMode })} />
            <SelectRow label="Scaling Mode" value={settings.defaults.scalingMode} options={['fit','actual','custom']} onChange={v => updateNestedSettings('defaults', { scalingMode: v as ScalingMode })} />
            <SelectRow label="Print Sides" value={settings.defaults.printSides} options={['single','double']} onChange={v => updateNestedSettings('defaults', { printSides: v as PrintSides })} />
            <SelectRow label="Default Enhancement Preset" value={settings.defaults.defaultEnhancementPreset} options={['none','light','balanced','strong']} onChange={v => updateNestedSettings('defaults', { defaultEnhancementPreset: v as 'none' | 'light' | 'balanced' | 'strong' })} />
          </div>
        </SettingsCategory>

        {/* Category I: Navigation */}
        <SettingsCategory
          title="Navigation Tabs"
          subtitle="Show or hide tabs in the bottom bar"
          expanded={expandedCategories.has('navigation')}
          onToggle={() => toggleCategory('navigation')}
          onReset={() => resetCategory('navigation')}
        >
          <div className="py-2 text-xs text-slate-500 italic">Home and Print are always visible.</div>
          <ToggleRow label="Edit Tab" desc="Image editing workspace" value={settings.navigation.showEdit} onChange={v => updateNestedSettings('navigation', { showEdit: v })} />
          <ToggleRow label="Copies Tab" desc="Page layout & copies settings" value={settings.navigation.showCopies} onChange={v => updateNestedSettings('navigation', { showCopies: v })} />
          <ToggleRow label="Connect Tab" desc="Printer connection" value={settings.navigation.showConnect} onChange={v => updateNestedSettings('navigation', { showConnect: v })} />
        </SettingsCategory>

        {/* Category H: Data & Storage */}
        <SettingsCategory
          title="Data & Storage"
          subtitle="Manage local documents, history, and usage"
          expanded={expandedCategories.has('storage')}
          onToggle={() => toggleCategory('storage')}
        >
          <div className="space-y-2.5 py-2">
            {storageSummary && (
              <div className="bg-white/3 rounded-xl p-3 space-y-1 text-xs">
                <div className="flex items-center gap-1.5 text-cyan-400 font-semibold mb-1">
                  <HardDrive size={14} />
                  <span>Local Storage Usage</span>
                </div>
                <p className="text-slate-300">
                  Browser Storage: {formatFileSize(storageSummary.usedBytes)} / {formatFileSize(storageSummary.quotaBytes)}
                </p>
                <p className="text-slate-400">
                  Temporary Pages: {storageSummary.tempCount} · Recent Documents: {storageSummary.recentCount} · Settings: {formatFileSize(storageSummary.settingsBytes)}
                </p>
              </div>
            )}
            <button onClick={refreshStorage} className="btn-secondary w-full py-2.5 text-xs">
              Refresh Storage Usage
            </button>
            <button onClick={handleClearTemp} className="btn-secondary w-full py-2.5 text-xs flex items-center justify-center gap-1.5 text-amber-400">
              <Trash2 size={14} />
              Clear Temporary Documents
            </button>
            <button onClick={handleClearRecent} className="btn-secondary w-full py-2.5 text-xs flex items-center justify-center gap-1.5 text-red-400">
              <Trash2 size={14} />
              Clear Recent History
            </button>
            {storageMsg && (
              <p className="text-xs text-center text-cyan-400">{storageMsg}</p>
            )}
          </div>
        </SettingsCategory>

        {/* Reset All */}
        <div className="glass-card p-4 space-y-3">
          <p className="text-sm font-semibold text-white">Reset Application Settings</p>
          {showResetConfirm ? (
            <div className="space-y-2">
              <div className="flex items-start gap-2 bg-orange-500/10 border border-orange-500/20 rounded-xl p-3">
                <AlertTriangle size={16} className="text-orange-400 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-orange-300">This will restore ALL app settings to their defaults. Are you sure?</p>
              </div>
              <div className="flex gap-2">
                <button onClick={handleReset} className="flex-1 py-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-sm font-semibold">
                  Yes, Restore Defaults
                </button>
                <button onClick={() => setShowResetConfirm(false)} className="flex-1 py-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-sm">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={handleReset}
              className="btn-secondary w-full py-3 text-sm flex items-center justify-center gap-2"
            >
              <RotateCcw size={16} />
              Restore All Defaults
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function SettingsCategory({ title, subtitle, expanded, onToggle, onEnableAll, onDisableAll, onReset, children }: {
  title: string; subtitle: string;
  expanded: boolean; onToggle: () => void;
  onEnableAll?: () => void; onDisableAll?: () => void; onReset?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="glass-card overflow-hidden">
      <button onClick={onToggle} className="w-full px-4 py-4 flex items-center justify-between text-left">
        <div>
          <p className="text-sm font-bold text-white">{title}</p>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        {expanded ? <ChevronUp size={18} className="text-slate-500 flex-shrink-0" /> : <ChevronDown size={18} className="text-slate-500 flex-shrink-0" />}
      </button>

      {expanded && (
        <div className="border-t border-white/5">
          {(onEnableAll || onDisableAll || onReset) && (
            <div className="flex gap-2 px-4 py-2 border-b border-white/5">
              {onEnableAll && (
                <button onClick={onEnableAll} className="text-xs text-green-400 hover:text-green-300 flex items-center gap-1">
                  <Check size={12} /> Enable all
                </button>
              )}
              {onDisableAll && (
                <button onClick={onDisableAll} className="text-xs text-red-400 hover:text-red-300 ml-2">
                  Disable all
                </button>
              )}
              {onReset && (
                <button onClick={onReset} className="text-xs text-slate-500 hover:text-slate-300 ml-auto flex items-center gap-1">
                  <RotateCcw size={10} /> Reset
                </button>
              )}
            </div>
          )}
          <div className="px-4 py-2 divide-y divide-white/5">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

function ToggleRow({ label, desc, value, onChange }: {
  label: string; desc: string; value: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between py-3">
      <div className="flex-1 min-w-0 mr-4">
        <p className="text-sm font-medium text-white">{label}</p>
        <p className="text-xs text-slate-500">{desc}</p>
      </div>
      <button
        onClick={() => onChange(!value)}
        className={cn('toggle-switch flex-shrink-0', value ? 'bg-cyan-500' : 'bg-white/15')}
        role="switch"
        aria-checked={value}
      >
        <span className={cn('toggle-thumb', value ? 'translate-x-5' : 'translate-x-1')} />
      </button>
    </div>
  );
}

function SelectRow({ label, value, options, onChange }: {
  label: string; value: string; options: string[]; onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <p className="text-sm font-medium text-white">{label}</p>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="bg-white/5 border border-white/10 text-white text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500/50"
      >
        {options.map(opt => (
          <option key={opt} value={opt} className="bg-navy-800">
            {opt.charAt(0).toUpperCase() + opt.slice(1)}
          </option>
        ))}
      </select>
    </div>
  );
}
