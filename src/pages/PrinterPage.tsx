import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Usb, Search, CheckCircle, XCircle, AlertCircle,
  Printer, TestTube, ChevronRight, Smartphone, ShieldAlert,
  Loader2, Trash2, X, Bookmark
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { PrinterInfo } from '../types';
import { cn } from '../utils/helpers';
import {
  probeWebUsbPrinter,
  sendWebUsbTestPage,
  waitAndConnectWebUsbPrinter,
  WebUsbConnectionEvent,
  WebUsbDevice,
  WebUsbNavigator,
} from '../utils/webUsbPrinter';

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
    supportedPagesPerSheet: [1, 2, 4, 6, 9, 16],
    supportedLanguages: ['OS Print Framework (PDF)'],
  },
};

export default function PrinterPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const {
    connectedPrinter,
    setConnectedPrinter,
    savedPrinters,
    removeSavedPrinter,
  } = useDocument();
  const { printerSettingsVisibility: v } = settings;

  const [scanning, setScanning] = useState(false);
  const [detectedPrinters, setDetectedPrinters] = useState<PrinterInfo[]>([]);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [connectingPrinterId, setConnectingPrinterId] = useState<string | null>(null);
  const [connectHint, setConnectHint] = useState<string | null>(null);
  const connectAbortRef = useRef<AbortController | null>(null);

  const webUsbAvailable = typeof navigator !== 'undefined' && 'usb' in navigator;
  const androidBridgeAvailable = typeof window !== 'undefined' && !!window.XeroxAndroidBridge?.isAvailable();

  useEffect(() => {
    return () => {
      connectAbortRef.current?.abort();
    };
  }, []);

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
      return;
    }

    if (webUsbAvailable) {
      const usb = (navigator as unknown as WebUsbNavigator).usb;
      const refreshAuthorized = () => {
        usb.getDevices().then(async devices => {
          if (devices.length > 0) {
            const probed = await Promise.all(devices.map(d => probeWebUsbPrinter(d)));
            setDetectedPrinters(probed);
          } else {
            setDetectedPrinters([]);
          }
        }).catch(() => {});
      };
      refreshAuthorized();

      const onConnect = async (event: WebUsbConnectionEvent) => {
        const probed = await probeWebUsbPrinter(event.device);
        setDetectedPrinters(prev => [probed, ...prev.filter(p => p.id !== probed.id)]);
      };
      const onDisconnect = (event: WebUsbConnectionEvent) => {
        const disconnectedId = `webusb-${event.device.vendorId}-${event.device.productId}`;
        setDetectedPrinters(prev => prev.filter(p => p.id !== disconnectedId));
      };

      usb.addEventListener('connect', onConnect);
      usb.addEventListener('disconnect', onDisconnect);
      return () => {
        usb.removeEventListener('connect', onConnect);
        usb.removeEventListener('disconnect', onDisconnect);
      };
    }
  }, [androidBridgeAvailable, webUsbAvailable]);

  const cancelConnecting = () => {
    connectAbortRef.current?.abort();
    connectAbortRef.current = null;
    setConnectingPrinterId(null);
    setConnectHint(null);
  };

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
          const device: WebUsbDevice = await (navigator as unknown as WebUsbNavigator).usb.requestDevice({
            filters: [{ classCode: 7 }, { vendorId: 0x0924 }],
          });
          const mapped = await probeWebUsbPrinter(device);
          setDetectedPrinters(prev => {
            const others = prev.filter(p => p.id !== mapped.id);
            return [mapped, ...others];
          });
          setConnectedPrinter(mapped);
          if (mapped.directUsbPrintSupported) {
            setScanNote(`Ready! Detected ${mapped.capabilities.supportedLanguages.join(', ')} over IEEE 1284.`);
          } else {
            setScanNote(mapped.compatibilityWarning || 'USB printer detected. Print will use System / Android Print Service.');
          }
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
    cancelConnecting();
    setTestResult(null);
    setScanNote(null);

    if (printer.connectionType === 'system-print') {
      setConnectedPrinter(printer);
      return;
    }

    if (printer.connectionType === 'android-usb' && window.XeroxAndroidBridge) {
      const bridge = window.XeroxAndroidBridge;
      const controller = new AbortController();
      connectAbortRef.current = controller;
      setConnectingPrinterId(printer.id);
      setConnectHint(`Connecting to ${printer.name}…`);

      try {
        const deadline = Date.now() + 15000;
        let requestedPermission = false;

        while (!controller.signal.aborted && Date.now() < deadline) {
          const list = JSON.parse(bridge.getConnectedUsbPrinters()) as PrinterInfo[];
          setDetectedPrinters(list);
          const match = list.find(p => p.id === printer.id);

          if (match) {
            if (match.status === 'permission-required') {
              if (!requestedPermission) {
                requestedPermission = true;
                setConnectHint('Waiting for Android USB permission…');
                bridge.requestUsbPermission(match.id);
              }
            } else {
              try {
                const probeRaw = bridge.probePrinterProtocol(match.id);
                const probed = JSON.parse(probeRaw) as PrinterInfo;
                if (!controller.signal.aborted) {
                  setConnectedPrinter(probed);
                  setConnectingPrinterId(null);
                  setConnectHint(null);
                }
                return;
              } catch {
                if (!controller.signal.aborted) {
                  setConnectedPrinter(match);
                  setConnectingPrinterId(null);
                  setConnectHint(null);
                }
                return;
              }
            }
          } else {
            setConnectHint(`Waiting for ${printer.name}… Plug in USB cable or power on printer`);
          }

          await new Promise<void>(resolve => {
            const t = window.setTimeout(resolve, 1000);
            controller.signal.addEventListener('abort', () => {
              window.clearTimeout(t);
              resolve();
            }, { once: true });
          });
        }

        if (!controller.signal.aborted) {
          setConnectingPrinterId(null);
          setConnectHint(null);
          setScanNote(`Could not connect to ${printer.name}. Check the USB OTG cable, permission dialog, and printer power.`);
        }
      } catch {
        if (!controller.signal.aborted) {
          setConnectingPrinterId(null);
          setConnectHint(null);
          setScanNote(`Failed to connect to ${printer.name}.`);
        }
      } finally {
        if (connectAbortRef.current === controller) {
          connectAbortRef.current = null;
        }
      }
      return;
    }

    if (printer.connectionType === 'webusb') {
      const controller = new AbortController();
      connectAbortRef.current = controller;
      setConnectingPrinterId(printer.id);
      setConnectHint(`Connecting to ${printer.name}…`);

      try {
        const probed = await waitAndConnectWebUsbPrinter(printer, {
          signal: controller.signal,
          timeoutMs: 25000,
          onStatus: msg => {
            if (!controller.signal.aborted) setConnectHint(msg);
          },
        });
        if (controller.signal.aborted) return;

        if (probed) {
          setDetectedPrinters(prev => [probed, ...prev.filter(p => p.id !== probed.id)]);
          setConnectedPrinter(probed);
          setConnectingPrinterId(null);
          setConnectHint(null);
        } else {
          setConnectingPrinterId(null);
          setConnectHint(null);
          setScanNote(
            `Could not connect to ${printer.name}. Check the USB OTG cable and printer power, or tap "Detect USB Printer" to re-authorize.`
          );
        }
      } finally {
        if (connectAbortRef.current === controller) {
          connectAbortRef.current = null;
        }
      }
      return;
    }

    setConnectedPrinter(printer);
  };

  const disconnectPrinter = () => {
    cancelConnecting();
    setConnectedPrinter(null);
    setTestResult(null);
  };

  const handleRemoveSaved = (printerId: string) => {
    if (connectingPrinterId === printerId) cancelConnecting();
    removeSavedPrinter(printerId);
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

    if (connectedPrinter.connectionType === 'webusb') {
      if (connectedPrinter.directUsbPrintSupported) {
        setTestResult({ ok: true, msg: 'Sending USB test page...' });
        const res = await sendWebUsbTestPage(connectedPrinter);
        setTestResult({ ok: res.ok, msg: res.message });
        return;
      }
      setTestResult({
        ok: false,
        msg: 'Raw WebUSB test page requires PDF, PostScript, PCL6, or PCL5. Opening System / Android Print Dialog...',
      });
      window.print();
      return;
    }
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
                      ? 'Direct WebUSB Printing Ready'
                      : 'WebUSB Not Supported in This Browser'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {androidBridgeAvailable
                    ? 'Connected via Xerox Editor Android Companion App (Android UsbManager + IEEE 1284 / PrintManager fallback).'
                    : 'Probes USB printers via IEEE 1284 and spools PDF, PostScript, PCL6, or PCL5 directly over USB. For proprietary GDI/SPL printers, use the Kotlin Android Companion App (android-companion/) or OS / Android Print Service below.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Connected Status */}
        {v.connectionStatus && (() => {
          const connectingPrinter = connectingPrinterId
            ? [...savedPrinters, ...detectedPrinters].find(p => p.id === connectingPrinterId)
            : null;
          return (
            <div className={cn(
              'glass-card p-4 flex items-center gap-4 transition-colors',
              connectingPrinter
                ? 'border-cyan-500/40 bg-cyan-500/5'
                : connectedPrinter?.status === 'ready'
                  ? 'border-green-500/30 bg-green-500/5'
                  : connectedPrinter
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-white/5'
            )}>
              <div className={cn(
                'w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0',
                connectingPrinter
                  ? 'bg-cyan-500/15'
                  : connectedPrinter?.status === 'ready'
                    ? 'bg-green-500/15'
                    : 'bg-white/5'
              )}>
                {connectingPrinter ? (
                  <Loader2 size={24} className="text-cyan-400 animate-spin" />
                ) : (
                  <Printer size={24} className={
                    connectedPrinter?.status === 'ready'
                      ? 'text-green-400'
                      : connectedPrinter
                        ? 'text-amber-400'
                        : 'text-slate-500'
                  } />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  {connectingPrinter
                    ? connectingPrinter.name
                    : connectedPrinter
                      ? connectedPrinter.name
                      : 'No printer selected'}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {connectingPrinter ? (
                    connectHint || 'Connecting…'
                  ) : connectedPrinter ? (
                    connectedPrinter.status === 'ready'
                      ? `● Ready · ${connectedPrinter.connectionType.toUpperCase()}`
                      : `● Detected only (${connectedPrinter.status}) · Direct print unverified`
                  ) : (
                    'Detect USB device, tap a saved printer, or choose OS Print Service'
                  )}
                </p>
              </div>
              {connectingPrinter ? (
                <button
                  onClick={cancelConnecting}
                  className="text-xs text-slate-400 hover:text-white font-medium flex-shrink-0"
                >
                  Cancel
                </button>
              ) : connectedPrinter ? (
                <button onClick={disconnectPrinter} className="text-xs text-red-400 hover:text-red-300 font-medium flex-shrink-0">
                  Disconnect
                </button>
              ) : null}
            </div>
          );
        })()}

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
        {v.printerSelection && (() => {
          const savedIds = new Set(savedPrinters.map(p => p.id));
          const detectedIds = new Set(detectedPrinters.map(p => p.id));
          const unsavedDetected = detectedPrinters.filter(p => !savedIds.has(p.id));

          return (
            <div className="space-y-4">
              {/* Saved Printers (auto-populated whenever any USB printer connects) */}
              {savedPrinters.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Bookmark size={12} className="text-cyan-400" />
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Saved Printers
                    </p>
                  </div>

                  {savedPrinters.map(printer => {
                    const isConnecting = connectingPrinterId === printer.id;
                    const isConnected = connectedPrinter?.id === printer.id;
                    const isPluggedIn = detectedIds.has(printer.id);

                    return (
                      <div
                        key={printer.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => selectPrinter(printer)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            selectPrinter(printer);
                          }
                        }}
                        className={cn(
                          'w-full glass-card p-4 flex items-center gap-3 text-left transition-all cursor-pointer',
                          isConnecting
                            ? 'border-cyan-500/60 bg-cyan-500/10 animate-pulse'
                            : isConnected
                              ? 'border-green-500/40 bg-green-500/5'
                              : 'hover:border-white/20'
                        )}
                      >
                        <div className={cn(
                          'w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0',
                          isConnecting
                            ? 'bg-cyan-500/20'
                            : isConnected
                              ? 'bg-green-500/15'
                              : 'bg-white/5'
                        )}>
                          {isConnecting ? (
                            <Loader2 size={20} className="text-cyan-400 animate-spin" />
                          ) : (
                            <Usb size={20} className={isConnected ? 'text-green-400' : 'text-cyan-400'} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{printer.name}</p>
                          <p className={cn(
                            'text-xs truncate',
                            isConnecting ? 'text-cyan-300' : isConnected ? 'text-green-400' : 'text-slate-400'
                          )}>
                            {isConnecting
                              ? (connectHint || 'Connecting…')
                              : isConnected
                                ? `Connected · ${printer.capabilities.supportedLanguages.join(', ')}`
                                : isPluggedIn
                                  ? 'USB Ready · Tap to connect'
                                  : 'Saved · Tap to reconnect'}
                          </p>
                          {!isConnecting && (printer.vendorId || printer.productId) && (
                            <p className="text-[10px] text-slate-500 truncate mt-0.5">
                              {printer.vendorId ? `VID:0x${printer.vendorId.toString(16)} ` : ''}
                              {printer.productId ? `PID:0x${printer.productId.toString(16)}` : ''}
                            </p>
                          )}
                        </div>

                        {isConnecting ? (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              cancelConnecting();
                            }}
                            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 flex-shrink-0"
                            aria-label="Cancel connecting"
                          >
                            <X size={16} />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            {isConnected ? (
                              <CheckCircle size={20} className="text-green-400" />
                            ) : (
                              <ChevronRight size={16} className="text-slate-500" />
                            )}
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                handleRemoveSaved(printer.id);
                              }}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              aria-label={`Remove ${printer.name} from saved printers`}
                              title="Remove saved printer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Available Print Targets */}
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

                {/* Real Detected USB Devices not yet in Saved Printers */}
                {unsavedDetected.map(printer => {
                  const isConnecting = connectingPrinterId === printer.id;
                  const isConnected = connectedPrinter?.id === printer.id;

                  return (
                    <button
                      key={printer.id}
                      onClick={() => selectPrinter(printer)}
                      className={cn(
                        'w-full glass-card p-4 flex items-center gap-4 text-left transition-all',
                        isConnecting
                          ? 'border-cyan-500/60 bg-cyan-500/10 animate-pulse'
                          : isConnected
                            ? 'border-cyan-500/40 bg-cyan-500/5'
                            : 'hover:border-white/20'
                      )}
                    >
                      <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center flex-shrink-0">
                        {isConnecting ? (
                          <Loader2 size={20} className="text-cyan-400 animate-spin" />
                        ) : (
                          <Usb size={20} className="text-cyan-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{printer.name}</p>
                        <p className="text-xs text-slate-400 truncate">
                          {isConnecting
                            ? (connectHint || 'Connecting…')
                            : `${printer.vendorId ? `VID:0x${printer.vendorId.toString(16)} ` : ''}${printer.productId ? `PID:0x${printer.productId.toString(16)} · ` : ''}${printer.capabilities.supportedLanguages.join(', ')}`}
                        </p>
                      </div>
                      {isConnecting ? (
                        <Loader2 size={18} className="text-cyan-400 animate-spin flex-shrink-0" />
                      ) : isConnected ? (
                        <CheckCircle size={20} className="text-cyan-400 flex-shrink-0" />
                      ) : (
                        <ChevronRight size={16} className="text-slate-500 flex-shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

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

        {/* Go to Print */}
        {connectedPrinter && (
          <button
            onClick={() => navigate('/print')}
            className="btn-primary w-full flex items-center justify-center gap-2 py-4"
          >
            <Printer size={18} />
            Go to Print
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
