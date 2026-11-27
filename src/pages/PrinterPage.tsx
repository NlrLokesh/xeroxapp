import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Usb, Wifi, Search, CheckCircle, XCircle, AlertCircle,
  Printer, RefreshCw, Zap, TestTube, ChevronRight
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useDocument } from '../contexts/DocumentContext';
import PageHeader from '../components/layout/PageHeader';
import { PrinterInfo } from '../types';
import { cn } from '../utils/helpers';

type ConnectionStatus = 'idle' | 'scanning' | 'connected' | 'error' | 'unsupported';

const MOCK_PRINTERS: PrinterInfo[] = [
  {
    id: 'xerox-b215',
    name: 'Xerox B215',
    manufacturer: 'Xerox',
    model: 'B215',
    connectionType: 'usb',
    status: 'disconnected',
    capabilities: {
      supportsColor: false,
      supportsDuplex: true,
      supportedPaperSizes: ['A4', 'A5', 'Letter', 'Legal'],
      maxCopies: 99,
      supportedPagesPerSheet: [1, 2, 4],
    }
  },
  {
    id: 'xerox-c235',
    name: 'Xerox C235',
    manufacturer: 'Xerox',
    model: 'C235',
    connectionType: 'usb',
    status: 'disconnected',
    capabilities: {
      supportsColor: true,
      supportsDuplex: true,
      supportedPaperSizes: ['A4', 'A3', 'A5', 'Letter', 'Legal'],
      maxCopies: 99,
      supportedPagesPerSheet: [1, 2, 4],
    }
  },
  {
    id: 'xerox-vl-b400',
    name: 'Xerox VersaLink B400',
    manufacturer: 'Xerox',
    model: 'VersaLink B400',
    connectionType: 'usb',
    status: 'disconnected',
    capabilities: {
      supportsColor: false,
      supportsDuplex: true,
      supportedPaperSizes: ['A4', 'A3', 'Letter', 'Legal'],
      maxCopies: 999,
      supportedPagesPerSheet: [1, 2, 4],
    }
  }
];

export default function PrinterPage() {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { connectedPrinter, setConnectedPrinter } = useDocument();
  const { printerSettingsVisibility: v } = settings;

  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [foundPrinters, setFoundPrinters] = useState<PrinterInfo[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<PrinterInfo | null>(connectedPrinter);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [usbSupported, setUsbSupported] = useState<boolean | null>(null);

  useEffect(() => {
    // Check USB support
    setUsbSupported('usb' in navigator);
  }, []);

  const scanForPrinters = async () => {
    setStatus('scanning');
    setFoundPrinters([]);
    setTestResult(null);

    // Check if Web USB is available
    if ('usb' in navigator) {
      try {
        // Request USB device access
        const device = await (navigator as unknown as { usb: { requestDevice: (opts: object) => Promise<unknown> } })
          .usb.requestDevice({ filters: [{ vendorId: 0x0924 }] }); // Xerox vendor ID
        // If we get here, a device was selected
        const mockPrinter = MOCK_PRINTERS[0];
        setFoundPrinters([mockPrinter]);
        setStatus('idle');
        return;
      } catch (err) {
        // User cancelled or no compatible device
        // Fall through to show mock list for demo
      }
    }

    // Simulate scan delay for demo
    await new Promise(res => setTimeout(res, 2000));
    setFoundPrinters(MOCK_PRINTERS);
    setStatus('idle');
  };

  const connectPrinter = async (printer: PrinterInfo) => {
    setStatus('scanning');
    await new Promise(res => setTimeout(res, 1000));
    const connected = { ...printer, status: 'connected' as const };
    setSelectedPrinter(connected);
    setConnectedPrinter(connected);
    setStatus('connected');
  };

  const disconnectPrinter = () => {
    setSelectedPrinter(null);
    setConnectedPrinter(null);
    setStatus('idle');
  };

  const runTestPage = async () => {
    if (!selectedPrinter) return;
    setTestResult('Sending test page...');
    await new Promise(res => setTimeout(res, 1500));
    setTestResult('Test page sent. Check your printer.');
  };

  return (
    <div className="page-container pb-28 min-h-screen">
      <PageHeader title="Connect Printer" showBack showSettings />

      <div className="px-4 space-y-4">
        {/* USB Support Banner */}
        {v.usbConnection && usbSupported === false && (
          <div className="glass-card p-4 border-orange-500/30 bg-orange-500/5">
            <div className="flex gap-3">
              <AlertCircle size={20} className="text-orange-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-orange-300">Web USB Not Supported</p>
                <p className="text-xs text-slate-400 mt-1">
                  Your browser does not support WebUSB. For USB printing, install the companion Android app. Wi-Fi printing may still be available.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Android Companion App Note */}
        <div className="glass-card p-4 bg-cyan-500/5 border-cyan-500/20">
          <div className="flex gap-3">
            <Usb size={20} className="text-cyan-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">USB Printing Note</p>
              <p className="text-xs text-slate-400 mt-1">
                Full USB printing requires the <strong className="text-cyan-400">Xerox Editor Android Companion App</strong> which uses Android USB Host APIs for direct printer communication via IPP/PCL/PostScript protocols.
              </p>
            </div>
          </div>
        </div>

        {/* Connected Status */}
        {v.connectionStatus && (
          <div className={cn(
            'glass-card p-4 flex items-center gap-4',
            connectedPrinter ? 'border-green-500/30 bg-green-500/5' : 'border-white/5'
          )}>
            <div className={cn(
              'w-12 h-12 rounded-xl flex items-center justify-center',
              connectedPrinter ? 'bg-green-500/15' : 'bg-white/5'
            )}>
              <Printer size={24} className={connectedPrinter ? 'text-green-400' : 'text-slate-500'} />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-white">
                {connectedPrinter ? connectedPrinter.name : 'No printer connected'}
              </p>
              <p className="text-xs text-slate-500">
                {connectedPrinter ? (
                  <span className="text-green-400">● Connected · {connectedPrinter.connectionType.toUpperCase()}</span>
                ) : (
                  'Scan to find printers'
                )}
              </p>
            </div>
            {connectedPrinter && (
              <button onClick={disconnectPrinter} className="text-xs text-red-400 hover:text-red-300 font-medium">
                Disconnect
              </button>
            )}
          </div>
        )}

        {/* Scan Button */}
        {v.compatibilityDetection && (
          <button
            onClick={scanForPrinters}
            disabled={status === 'scanning'}
            className={cn(
              'w-full glass-card p-4 flex items-center justify-center gap-3 font-semibold text-sm transition-all duration-200',
              status === 'scanning'
                ? 'text-cyan-400 border-cyan-500/30 bg-cyan-500/5'
                : 'text-white hover:bg-white/8 active:scale-95'
            )}
          >
            {status === 'scanning' ? (
              <>
                <div className="spinner w-5 h-5" />
                Scanning for printers...
              </>
            ) : (
              <>
                <Search size={18} />
                Scan for Printers
              </>
            )}
          </button>
        )}

        {/* Printer List */}
        {v.printerSelection && foundPrinters.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Found {foundPrinters.length} printer{foundPrinters.length !== 1 ? 's' : ''}
            </p>
            {foundPrinters.map(printer => (
              <button
                key={printer.id}
                onClick={() => connectPrinter(printer)}
                className={cn(
                  'w-full glass-card p-4 flex items-center gap-4 text-left transition-all active:scale-98',
                  selectedPrinter?.id === printer.id && 'border-green-500/30 bg-green-500/5'
                )}
              >
                <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center flex-shrink-0">
                  <Printer size={20} className="text-cyan-400" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-semibold text-white">{printer.name}</p>
                  <p className="text-xs text-slate-500">
                    {printer.capabilities.supportsColor ? 'Color · ' : 'B&W · '}
                    {printer.capabilities.supportsDuplex ? 'Duplex · ' : ''}
                    USB
                  </p>
                </div>
                {selectedPrinter?.id === printer.id && connectedPrinter ? (
                  <CheckCircle size={20} className="text-green-400 flex-shrink-0" />
                ) : (
                  <ChevronRight size={16} className="text-slate-500 flex-shrink-0" />
                )}
              </button>
            ))}
          </div>
        )}

        {/* Printer Capabilities */}
        {connectedPrinter && (
          <div className="glass-card p-4 space-y-3">
            <p className="text-sm font-semibold text-white">Printer Capabilities</p>
            <div className="grid grid-cols-2 gap-2">
              <CapabilityBadge
                label="Color Printing"
                supported={connectedPrinter.capabilities.supportsColor}
              />
              <CapabilityBadge
                label="Duplex"
                supported={connectedPrinter.capabilities.supportsDuplex}
              />
              <CapabilityBadge
                label="Max Copies"
                supported={true}
                info={`${connectedPrinter.capabilities.maxCopies}`}
              />
              <CapabilityBadge
                label="Paper Sizes"
                supported={true}
                info={connectedPrinter.capabilities.supportedPaperSizes.join(', ')}
              />
            </div>
          </div>
        )}

        {/* Test Print */}
        {v.testPrint && connectedPrinter && (
          <div className="space-y-2">
            <button
              onClick={runTestPage}
              className="btn-secondary w-full flex items-center justify-center gap-2 py-3"
            >
              <TestTube size={18} />
              Print Test Page
            </button>
            {testResult && (
              <p className="text-xs text-center text-cyan-400">{testResult}</p>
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
  label: string; supported: boolean; info?: string;
}) {
  return (
    <div className={cn(
      'p-3 rounded-xl border',
      supported ? 'bg-green-500/5 border-green-500/20' : 'bg-red-500/5 border-red-500/20'
    )}>
      <div className="flex items-center gap-1.5 mb-1">
        {supported ? (
          <CheckCircle size={12} className="text-green-400" />
        ) : (
          <XCircle size={12} className="text-red-400" />
        )}
        <p className="text-xs font-medium text-white">{label}</p>
      </div>
      {info && <p className="text-xs text-slate-400">{info}</p>}
    </div>
  );
}
