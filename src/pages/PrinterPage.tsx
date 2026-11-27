import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Usb, Search, CheckCircle, XCircle, AlertCircle,
  Printer, TestTube, ChevronRight, Smartphone, ShieldAlert
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { PrinterInfo } from '../types';
import { cn } from '../utils/helpers';

interface UsbNavigator {
  usb: {
    getDevices: () => Promise<USBDeviceLike[]>;
    requestDevice: (opts: { filters: Array<{ vendorId?: number; classCode?: number }> }) => Promise<USBDeviceLike>;
  };
}

interface USBDeviceLike {
  vendorId: number;
  productId: number;
  manufacturerName?: string;
  productName?: string;
  serialNumber?: string;
  configuration?: {
    interfaces: Array<{
      interfaceNumber: number;
      alternates: Array<{
        interfaceClass: number;
        interfaceSubclass: number;
        interfaceProtocol: number;
      }>;
    }>;
  };
}

const SYSTEM_PRINT_OPTION: PrinterInfo = {
  id: 'system-print-framework',
  name: 'System / Android Print Service',
  manufacturer: 'OS Print Framework',
  model: 'Mopria / Xerox Print Plugin / OS Driver',
  connectionType: 'system-print',
  status: 'ready',
  directUsbPrintSupported: false,
  capabilities: {
    supportsColor: true,
    supportsDuplex: true,
    supportedPaperSizes: ['A4', 'A3', 'A5', 'Legal', 'Letter', 'Custom'],
    maxCopies: 99,
    supportedPagesPerSheet: [1, 2, 4],
    supportedLanguages: ['OS Print Framework (PDF)'],
  },
};

export default function PrinterPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { connectedPrinter, setConnectedPrinter } = useDocument();
  const { printerSettingsVisibility: v } = settings;

  const [scanning, setScanning] = useState(false);
  const [detectedPrinters, setDetectedPrinters] = useState<PrinterInfo[]>([]);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const webUsbAvailable = typeof navigator !== 'undefined' && 'usb' in navigator;
  const androidBridgeAvailable = typeof window !== 'undefined' && !!window.XeroxAndroidBridge?.isAvailable();

  useEffect(() => {
    // Load previously authorized WebUSB devices or Android USB devices on mount
    if (androidBridgeAvailable && window.XeroxAndroidBridge) {
      try {
        const raw = window.XeroxAndroidBridge.getConnectedUsbPrinters();
        const parsed = JSON.parse(raw) as PrinterInfo[];
        setDetectedPrinters(parsed);
      } catch {
        // ignore parse errors
      }
    } else if (webUsbAvailable) {
      (navigator as unknown as UsbNavigator).usb.getDevices().then(devices => {
        if (devices.length > 0) {
          setDetectedPrinters(devices.map(mapWebUsbDevice));
        }
      }).catch(() => {});
    }
  }, [androidBridgeAvailable, webUsbAvailable]);

  function mapWebUsbDevice(device: USBDeviceLike): PrinterInfo {
    const hasPrinterClass = device.configuration?.interfaces?.some(iface =>
      iface.alternates.some(alt => alt.interfaceClass === 7)
    ) ?? false;

    const mfg = device.manufacturerName || `VID 0x${device.vendorId.toString(16).padStart(4, '0')}`;
    const model = device.productName || `PID 0x${device.productId.toString(16).padStart(4, '0')}`;

    return {
      id: `webusb-${device.vendorId}-${device.productId}`,
      name: `${mfg} ${model}`.trim(),
      manufacturer: mfg,
      model,
      vendorId: device.vendorId,
      productId: device.productId,
      serialNumber: device.serialNumber,
      connectionType: 'webusb',
      status: hasPrinterClass ? 'detected' : 'unsupported',
      directUsbPrintSupported: false,
      compatibilityWarning: hasPrinterClass
        ? 'USB Printer Class (0x07) detected, but browser WebUSB cannot verify PDL support or bypass OS kernel printer drivers. Use Android Companion App or System Print.'
        : 'Device does not advertise USB Printer Class (0x07). Not verified as a compatible printer.',
      capabilities: {
        supportsColor: null,
        supportsDuplex: null,
        supportedPaperSizes: [],
        maxCopies: 99,
        supportedPagesPerSheet: [1, 2, 4],
        supportedLanguages: ['Unverified in WebUSB'],
      },
    };
  }

  const scanForPrinters = async () => {
    setScanning(true);
    setScanNote(null);
    setTestResult(null);

    try {
      if (androidBridgeAvailable && window.XeroxAndroidBridge) {
        const raw = window.XeroxAndroidBridge.getConnectedUsbPrinters();
        const list = JSON.parse(raw) as PrinterInfo[];
        setDetectedPrinters(list);
        if (list.length === 0) {
          setScanNote('No USB printers detected on Android USB Host. Check OTG cable and printer power.');
        }
        return;
      }

      if (webUsbAvailable) {
        try {
          // Request USB Printer Class (0x07) or Xerox Vendor ID (0x0924)
          const device = await (navigator as unknown as UsbNavigator).usb.requestDevice({
            filters: [{ classCode: 7 }, { vendorId: 0x0924 }],
          });
          const mapped = mapWebUsbDevice(device);
          setDetectedPrinters(prev => {
            const others = prev.filter(p => p.id !== mapped.id);
            return [mapped, ...others];
          });
          setScanNote('USB device descriptor read. Note: browser WebUSB only inspects hardware and cannot directly spool raw PCL/PS/GDI jobs.');
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('No device selected')) {
            setScanNote('USB selection cancelled, or no USB Printer Class (0x07) / Xerox (0x0924) device found.');
          } else {
            setScanNote(`WebUSB scan failed: ${msg}`);
          }
        }
      } else {
        setScanNote('WebUSB is unavailable in this browser. Use the System / Android Print Service below or the Android Companion App.');
      }
    } finally {
      setScanning(false);
    }
  };

  const selectPrinter = async (printer: PrinterInfo) => {
    setTestResult(null);
    if (printer.connectionType === 'android-usb' && window.XeroxAndroidBridge) {
      if (printer.status === 'permission-required') {
        const granted = window.XeroxAndroidBridge.requestUsbPermission(printer.id);
        if (!granted) {
          setScanNote('Android USB permission dialog opened. Grant permission and scan again.');
          return;
        }
      }
      try {
        const probeRaw = window.XeroxAndroidBridge.probePrinterProtocol(printer.id);
        const probed = JSON.parse(probeRaw) as PrinterInfo;
        setConnectedPrinter(probed);
        return;
      } catch {
        setConnectedPrinter(printer);
        return;
      }
    }

    setConnectedPrinter(printer);
  };

  const disconnectPrinter = () => {
    setConnectedPrinter(null);
    setTestResult(null);
  };

  const runConnectionTest = async () => {
    if (!connectedPrinter) return;
    setTestResult(null);

    if (connectedPrinter.connectionType === 'android-usb' && window.XeroxAndroidBridge) {
      try {
        const res = JSON.parse(window.XeroxAndroidBridge.testConnection(connectedPrinter.id));
        setTestResult({ ok: !!res.ok, msg: res.message || 'Connection tested.' });
      } catch (err) {
        setTestResult({ ok: false, msg: err instanceof Error ? err.message : 'Test failed.' });
      }
      return;
    }

    if (connectedPrinter.connectionType === 'system-print') {
      // Trigger an honest browser/Android print dialog test
      setTestResult({ ok: true, msg: 'Opening OS Print Dialog to verify printer availability...' });
      window.print();
      return;
    }

    // Raw WebUSB cannot print a test page directly without driver/PDL
    setTestResult({
      ok: false,
      msg: 'Cannot send a raw test page via browser WebUSB alone (OS kernel driver / printer PDL required). Select System / Android Print Service or use the Kotlin Android Companion App.',
    });
  };

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader title="Connect Printer" showBack showSettings />

      <div className="px-4 space-y-4 max-w-3xl mx-auto">
        {/* Hardware / Bridge Environment Notice */}
        {v.usbConnection && (
          <div className={cn(
            'glass-card p-4',
            androidBridgeAvailable ? 'border-green-500/30 bg-green-500/5' : 'border-cyan-500/20 bg-cyan-500/5'
          )}>
            <div className="flex gap-3">
              {androidBridgeAvailable ? (
                <Smartphone size={20} className="text-green-400 flex-shrink-0 mt-0.5" />
              ) : (
                <Usb size={20} className="text-cyan-400 flex-shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-sm font-semibold text-white">
                  {androidBridgeAvailable
                    ? 'Android USB Host Bridge Active'
                    : webUsbAvailable
                      ? 'Browser WebUSB Hardware Inspector'
                      : 'WebUSB Not Supported in This Browser'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {androidBridgeAvailable
                    ? 'Connected via Xerox Editor Android Companion App (Android UsbManager + IEEE 1284 / PrintManager fallback).'
                    : 'Browsers cannot universally print raw jobs to USB printers. For direct Android USB Host printing, run inside the Kotlin Android Companion App (`android-companion/`). Otherwise, use OS / Android Print Service below.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Connected Status */}
        {v.connectionStatus && (
          <div className={cn(
            'glass-card p-4 flex items-center gap-4',
            connectedPrinter?.status === 'ready'
              ? 'border-green-500/30 bg-green-500/5'
              : connectedPrinter
                ? 'border-amber-500/30 bg-amber-500/5'
                : 'border-white/5'
          )}>
            <div className={cn(
              'w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0',
              connectedPrinter?.status === 'ready' ? 'bg-green-500/15' : 'bg-white/5'
            )}>
              <Printer size={24} className={
                connectedPrinter?.status === 'ready'
                  ? 'text-green-400'
                  : connectedPrinter
                    ? 'text-amber-400'
                    : 'text-slate-500'
              } />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {connectedPrinter ? connectedPrinter.name : 'No printer selected'}
              </p>
              <p className="text-xs text-slate-400">
                {connectedPrinter ? (
                  connectedPrinter.status === 'ready'
                    ? `● Ready · ${connectedPrinter.connectionType.toUpperCase()}`
                    : `● Detected only (${connectedPrinter.status}) · Direct print unverified`
                ) : (
                  'Detect USB device or choose OS Print Service'
                )}
              </p>
            </div>
            {connectedPrinter && (
              <button onClick={disconnectPrinter} className="text-xs text-red-400 hover:text-red-300 font-medium flex-shrink-0">
                Disconnect
              </button>
            )}
          </div>
        )}

        {/* Scan USB Button */}
        {v.usbConnection && v.compatibilityDetection && (
          <button
            onClick={scanForPrinters}
            disabled={scanning}
            className="w-full glass-card p-4 flex items-center justify-center gap-3 font-semibold text-sm text-white hover:bg-white/8 active:scale-95 transition-all"
          >
            {scanning ? (
              <>
                <div className="spinner w-5 h-5" />
                Inspecting USB devices...
              </>
            ) : (
              <>
                <Search size={18} className="text-cyan-400" />
                Detect USB Printer
              </>
            )}
          </button>
        )}

        {scanNote && (
          <div className="glass-card p-3.5 border-amber-500/30 bg-amber-500/5 flex gap-2.5 text-xs text-amber-300">
            <AlertCircle size={16} className="flex-shrink-0 mt-0.5 text-amber-400" />
            <span>{scanNote}</span>
          </div>
        )}

        {/* Printer Selection List */}
        {v.printerSelection && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Available Print Targets
            </p>

            {/* Real OS / Android Print Service Fallback */}
            <button
              onClick={() => selectPrinter(SYSTEM_PRINT_OPTION)}
              className={cn(
                'w-full glass-card p-4 flex items-center gap-4 text-left transition-all',
                connectedPrinter?.id === SYSTEM_PRINT_OPTION.id && 'border-green-500/40 bg-green-500/5'
              )}
            >
              <div className="w-10 h-10 rounded-xl bg-green-500/15 flex items-center justify-center flex-shrink-0">
                <Printer size={20} className="text-green-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white">{SYSTEM_PRINT_OPTION.name}</p>
                <p className="text-xs text-slate-400">
                  Works with Xerox Print Service Plugin, Mopria, AirPrint & OS USB/Wi-Fi drivers
                </p>
              </div>
              {connectedPrinter?.id === SYSTEM_PRINT_OPTION.id ? (
                <CheckCircle size={20} className="text-green-400 flex-shrink-0" />
              ) : (
                <ChevronRight size={16} className="text-slate-500 flex-shrink-0" />
              )}
            </button>

            {/* Real Detected USB Devices */}
            {detectedPrinters.map(printer => (
              <button
                key={printer.id}
                onClick={() => selectPrinter(printer)}
                className={cn(
                  'w-full glass-card p-4 flex items-center gap-4 text-left transition-all',
                  connectedPrinter?.id === printer.id && 'border-cyan-500/40 bg-cyan-500/5'
                )}
              >
                <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center flex-shrink-0">
                  <Usb size={20} className="text-cyan-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{printer.name}</p>
                  <p className="text-xs text-slate-400">
                    {printer.vendorId ? `VID:0x${printer.vendorId.toString(16)} ` : ''}
                    {printer.productId ? `PID:0x${printer.productId.toString(16)} · ` : ''}
                    {printer.capabilities.supportedLanguages.join(', ')}
                  </p>
                </div>
                {connectedPrinter?.id === printer.id ? (
                  <CheckCircle size={20} className="text-cyan-400 flex-shrink-0" />
                ) : (
                  <ChevronRight size={16} className="text-slate-500 flex-shrink-0" />
                )}
              </button>
            ))}
          </div>
        )}

        {/* Compatibility Warning */}
        {connectedPrinter?.compatibilityWarning && (
          <div className="glass-card p-4 border-amber-500/30 bg-amber-500/5 flex gap-3">
            <ShieldAlert size={20} className="text-amber-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-amber-300">Compatibility Notice</p>
              <p className="text-xs text-slate-300 mt-1">{connectedPrinter.compatibilityWarning}</p>
            </div>
          </div>
        )}

        {/* Capabilities */}
        {connectedPrinter && v.compatibilityDetection && (
          <div className="glass-card p-4 space-y-3">
            <p className="text-sm font-semibold text-white">Detected Capabilities</p>
            <div className="grid grid-cols-2 gap-2">
              <CapabilityBadge label="Color Printing" supported={connectedPrinter.capabilities.supportsColor} />
              <CapabilityBadge label="Duplex" supported={connectedPrinter.capabilities.supportsDuplex} />
              <CapabilityBadge
                label="Print Languages"
                supported={connectedPrinter.directUsbPrintSupported || connectedPrinter.connectionType === 'system-print'}
                info={connectedPrinter.capabilities.supportedLanguages.join(', ')}
              />
              <CapabilityBadge
                label="Paper Sizes"
                supported={connectedPrinter.capabilities.supportedPaperSizes.length > 0}
                info={connectedPrinter.capabilities.supportedPaperSizes.join(', ') || 'Unverified'}
              />
            </div>
          </div>
        )}

        {/* Test Connection / Test Print */}
        {v.testPrint && connectedPrinter && (
          <div className="space-y-2">
            <button
              onClick={runConnectionTest}
              className="btn-secondary w-full flex items-center justify-center gap-2 py-3 text-sm"
            >
              <TestTube size={17} />
              {connectedPrinter.connectionType === 'system-print'
                ? 'Test OS Print Dialog'
                : 'Test USB Printer Connection'}
            </button>
            {testResult && (
              <div className={cn(
                'glass-card p-3 text-xs text-center',
                testResult.ok ? 'border-green-500/30 text-green-300' : 'border-amber-500/30 text-amber-300'
              )}>
                {testResult.msg}
              </div>
            )}
          </div>
        )}

        {/* Go to Print Preview */}
        {connectedPrinter && (
          <button
            onClick={() => navigate('/print-preview')}
            className="btn-primary w-full flex items-center justify-center gap-2 py-4"
          >
            <Printer size={18} />
            Go to Print Preview
          </button>
        )}
      </div>
    </div>
  );
}

function CapabilityBadge({ label, supported, info }: {
  label: string; supported: boolean | null; info?: string;
}) {
  return (
    <div className={cn(
      'p-3 rounded-xl border',
      supported === true
        ? 'bg-green-500/5 border-green-500/20'
        : supported === false
          ? 'bg-red-500/5 border-red-500/20'
          : 'bg-amber-500/5 border-amber-500/20'
    )}>
      <div className="flex items-center gap-1.5 mb-1">
        {supported === true ? (
          <CheckCircle size={12} className="text-green-400" />
        ) : supported === false ? (
          <XCircle size={12} className="text-red-400" />
        ) : (
          <AlertCircle size={12} className="text-amber-400" />
        )}
        <p className="text-xs font-medium text-white">{label}</p>
      </div>
      <p className="text-xs text-slate-400">
        {info ?? (supported === true ? 'Supported' : supported === false ? 'Unsupported' : 'Unknown')}
      </p>
    </div>
  );
}
