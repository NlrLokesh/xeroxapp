import { DocumentPage, PaperSize, PrintSettings, PrinterInfo } from '../types';
import { computeSheetImageRect, getNUpGrid, PAPER_SIZES_MM } from './helpers';
import { generatePrintPdf, parsePageRange } from './pdfUtils';

export interface WebUsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

export interface WebUsbAlternate {
  alternateSetting: number;
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
  endpoints: WebUsbEndpoint[];
}

export interface WebUsbInterface {
  interfaceNumber: number;
  alternates: WebUsbAlternate[];
}

export interface WebUsbDevice {
  vendorId: number;
  productId: number;
  manufacturerName?: string;
  productName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration?: {
    configurationValue: number;
    interfaces: WebUsbInterface[];
  } | null;
  configurations?: Array<{ configurationValue: number }>;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  selectAlternateInterface(interfaceNumber: number, alternateSetting: number): Promise<void>;
  controlTransferIn(
    setup: {
      requestType: 'standard' | 'class' | 'vendor';
      recipient: 'device' | 'interface' | 'endpoint' | 'other';
      request: number;
      value: number;
      index: number;
    },
    length: number
  ): Promise<{ status: string; data?: DataView }>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<{ status: string; bytesWritten: number }>;
}

export interface WebUsbConnectionEvent {
  device: WebUsbDevice;
}

export interface WebUsbNavigator {
  usb: {
    getDevices: () => Promise<WebUsbDevice[]>;
    requestDevice: (opts: { filters: Array<{ vendorId?: number; classCode?: number }> }) => Promise<WebUsbDevice>;
    addEventListener: (type: 'connect' | 'disconnect', listener: (event: WebUsbConnectionEvent) => void) => void;
    removeEventListener: (type: 'connect' | 'disconnect', listener: (event: WebUsbConnectionEvent) => void) => void;
  };
}

interface PrinterEndpointInfo {
  interfaceNumber: number;
  alternateSetting: number;
  outEndpointNumber: number;
}

export function findPrinterInterface(device: WebUsbDevice): PrinterEndpointInfo | null {
  const interfaces = device.configuration?.interfaces ?? [];
  for (const iface of interfaces) {
    for (const alt of iface.alternates) {
      if (alt.interfaceClass === 7) {
        const outEp = alt.endpoints.find(ep => ep.direction === 'out' && ep.type === 'bulk');
        if (outEp) {
          return {
            interfaceNumber: iface.interfaceNumber,
            alternateSetting: alt.alternateSetting,
            outEndpointNumber: outEp.endpointNumber,
          };
        }
      }
    }
  }
  return null;
}

export function parseIeee1284Id(raw: string): {
  mfg?: string;
  mdl?: string;
  cmd: string[];
  raw: string;
} {
  const fields: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf(':');
    if (idx > 0) {
      const k = part.slice(0, idx).trim().toUpperCase();
      const v = part.slice(idx + 1).trim();
      fields[k] = v;
    }
  }
  const cmdStr = fields['CMD'] || fields['COMMAND SET'] || '';
  const cmd = cmdStr
    .split(',')
    .map(s => s.trim().toUpperCase())
    .filter(Boolean);

  return {
    mfg: fields['MFG'] || fields['MANUFACTURER'],
    mdl: fields['MDL'] || fields['MODEL'],
    cmd,
    raw,
  };
}

function pickDirectPdl(langs: string[]): 'PDF' | 'PS' | 'PCL6' | 'PCL5' | null {
  const upper = langs.map(l => l.toUpperCase());
  if (upper.some(l => l === 'PDF' || l.includes('PDF'))) return 'PDF';
  if (upper.some(l => l === 'PS' || l.includes('POSTSCRIPT'))) return 'PS';
  if (upper.some(l => l === 'PCL6' || l === 'PCLXL' || l.includes('PCL6') || l.includes('PCL-XL'))) return 'PCL6';
  if (upper.some(l => l === 'PCL5' || l === 'PCL5E' || l === 'PCL5C' || l === 'PCL3' || l === 'PCL')) return 'PCL5';
  return null;
}

/**
 * Probes an authorized WebUSB device using USB Printer Class GET_DEVICE_ID (IEEE 1284)
 * to discover real manufacturer, model, and supported page description languages (PDLs).
 */
export async function probeWebUsbPrinter(device: WebUsbDevice): Promise<PrinterInfo> {
  const fallbackMfg = device.manufacturerName || `VID 0x${device.vendorId.toString(16).padStart(4, '0')}`;
  const fallbackModel = device.productName || `PID 0x${device.productId.toString(16).padStart(4, '0')}`;

  let ieeeRaw = '';
  let claimError: string | null = null;
  let parsed: ReturnType<typeof parseIeee1284Id> | null = null;
  let endpointInfo = findPrinterInterface(device);

  try {
    if (!device.opened) {
      await device.open();
    }
    if (!device.configuration) {
      const firstCfg = device.configurations?.[0]?.configurationValue ?? 1;
      await device.selectConfiguration(firstCfg);
    }
    endpointInfo = findPrinterInterface(device);
    if (endpointInfo) {
      await device.claimInterface(endpointInfo.interfaceNumber);
      if (endpointInfo.alternateSetting !== 0) {
        await device.selectAlternateInterface(endpointInfo.interfaceNumber, endpointInfo.alternateSetting);
      }
      // USB Printer Class GET_DEVICE_ID: bmRequestType=0xA1 (class, interface, IN), bRequest=0, wValue=0, wIndex=interface
      const res = await device.controlTransferIn(
        {
          requestType: 'class',
          recipient: 'interface',
          request: 0x00,
          value: 0x0000,
          index: endpointInfo.interfaceNumber,
        },
        1024
      );
      if (res.data && res.data.byteLength > 2) {
        const len = Math.min(res.data.byteLength, res.data.getUint16(0, false));
        const bytes = new Uint8Array(res.data.buffer, res.data.byteOffset + 2, Math.max(0, len - 2));
        ieeeRaw = new TextDecoder('ascii').decode(bytes).replace(/\0+$/, '').trim();
        if (ieeeRaw) {
          parsed = parseIeee1284Id(ieeeRaw);
        }
      }
    }
  } catch (err) {
    claimError = err instanceof Error ? err.message : String(err);
  } finally {
    try {
      if (endpointInfo) await device.releaseInterface(endpointInfo.interfaceNumber);
    } catch { /* ignore */ }
    try {
      if (device.opened) await device.close();
    } catch { /* ignore */ }
  }

  const mfg = parsed?.mfg || fallbackMfg;
  const model = parsed?.mdl || fallbackModel;
  const languages = parsed?.cmd.length ? parsed.cmd : ['Unverified in WebUSB'];
  const directPdl = parsed ? pickDirectPdl(parsed.cmd) : null;
  const hasPrinterClass = !!endpointInfo;

  let compatibilityWarning: string | undefined;
  let status: PrinterInfo['status'] = 'detected';
  let directUsbPrintSupported = false;

  if (!hasPrinterClass) {
    status = 'unsupported';
    compatibilityWarning = 'Device does not advertise USB Printer Class (0x07).';
  } else if (directPdl && !claimError) {
    status = 'ready';
    directUsbPrintSupported = true;
  } else if (claimError) {
    status = 'detected';
    compatibilityWarning = `USB Printer Class (0x07) detected, but browser could not claim the USB interface (${claimError}). Tap Print to use System / Android Print Service instead.`;
  } else if (parsed) {
    status = 'detected';
    compatibilityWarning = `Detected IEEE 1284 languages: ${languages.join(', ')}. Direct WebUSB supports PDF, PostScript, PCL6, and PCL5; tapping Print will automatically use System / Android Print Service for this model.`;
  } else {
    status = 'detected';
    compatibilityWarning = 'USB Printer Class (0x07) detected, but IEEE 1284 Device ID could not be read. Tapping Print will use System / Android Print Service.';
  }

  return {
    id: `webusb-${device.vendorId}-${device.productId}`,
    name: `${mfg} ${model}`.trim(),
    manufacturer: mfg,
    model,
    vendorId: device.vendorId,
    productId: device.productId,
    serialNumber: device.serialNumber,
    connectionType: 'webusb',
    status,
    directUsbPrintSupported,
    ieee1284Id: ieeeRaw || undefined,
    compatibilityWarning,
    capabilities: {
      supportsColor: null,
      supportsDuplex: null,
      supportedPaperSizes: ['A4', 'Letter', 'Legal', 'A5', 'A3'],
      maxCopies: 99,
      supportedPagesPerSheet: [1, 2, 4, 6, 9, 16],
      supportedLanguages: languages,
    },
  };
}

/**
 * Finds an already-authorized WebUSB device matching a PrinterInfo id.
 */
export async function findAuthorizedWebUsbDevice(printerId: string): Promise<WebUsbDevice | null> {
  if (typeof navigator === 'undefined' || !('usb' in navigator)) return null;
  const devices = await (navigator as unknown as WebUsbNavigator).usb.getDevices();
  return devices.find(d => `webusb-${d.vendorId}-${d.productId}` === printerId) ?? null;
}

/**
 * Waits for an authorized WebUSB printer to become available and probes it over IEEE 1284.
 * Never simulates a connection: returns the real probed PrinterInfo, or null if aborted/timed out.
 */
export async function waitAndConnectWebUsbPrinter(
  printer: PrinterInfo,
  options: {
    signal: AbortSignal;
    timeoutMs?: number;
    onStatus?: (msg: string) => void;
  }
): Promise<PrinterInfo | null> {
  if (typeof navigator === 'undefined' || !('usb' in navigator)) return null;
  const { signal, timeoutMs = 25000, onStatus } = options;
  const usb = (navigator as unknown as WebUsbNavigator).usb;
  const deadline = Date.now() + timeoutMs;

  const sleep = (ms: number) =>
    new Promise<void>(resolve => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        window.clearTimeout(timer);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });

  let arrivedDevice: WebUsbDevice | null = null;
  let lastDetectedFallback: PrinterInfo | null = null;
  let waitingNotified = false;

  const onConnect = (event: WebUsbConnectionEvent) => {
    const devId = `webusb-${event.device.vendorId}-${event.device.productId}`;
    if (devId === printer.id) {
      arrivedDevice = event.device;
    }
  };

  usb.addEventListener('connect', onConnect);
  try {
    while (!signal.aborted && Date.now() < deadline) {
      const device = arrivedDevice ?? await findAuthorizedWebUsbDevice(printer.id);
      if (signal.aborted) return null;

      if (device) {
        arrivedDevice = null;
        onStatus?.(`Verifying ${printer.name}…`);
        const probed = await probeWebUsbPrinter(device);
        if (signal.aborted) return null;

        const isClaimFailure =
          probed.status === 'detected' &&
          Boolean(probed.compatibilityWarning?.includes('could not claim the USB interface'));

        if (probed.status === 'ready' || !isClaimFailure) {
          return probed;
        }

        // Transient claim failure (e.g., printer waking up): keep retrying until timeout
        lastDetectedFallback = probed;
        onStatus?.(`Printer found — waiting for USB interface to be free…`);
        await sleep(1200);
        continue;
      }

      if (!waitingNotified) {
        waitingNotified = true;
        onStatus?.(`Waiting for ${printer.name}… Plug in USB cable or power on printer`);
      }

      await sleep(1000);
    }

    return signal.aborted ? null : lastDetectedFallback;
  } finally {
    usb.removeEventListener('connect', onConnect);
  }
}

/**
 * Sends raw bytes to a WebUSB printer bulk OUT endpoint in 16KB chunks.
 */
async function writeBytesToWebUsb(device: WebUsbDevice, bytes: Uint8Array): Promise<void> {
  if (!device.opened) await device.open();
  if (!device.configuration) {
    const firstCfg = device.configurations?.[0]?.configurationValue ?? 1;
    await device.selectConfiguration(firstCfg);
  }
  const ep = findPrinterInterface(device);
  if (!ep) throw new Error('No USB Printer Class (0x07) bulk OUT endpoint found.');

  await device.claimInterface(ep.interfaceNumber);
  try {
    if (ep.alternateSetting !== 0) {
      await device.selectAlternateInterface(ep.interfaceNumber, ep.alternateSetting);
    }
    const CHUNK = 16384;
    for (let offset = 0; offset < bytes.length; offset += CHUNK) {
      const slice = bytes.slice(offset, Math.min(bytes.length, offset + CHUNK));
      const res = await device.transferOut(ep.outEndpointNumber, slice as unknown as BufferSource);
      if (res.status !== 'ok') {
        throw new Error(
          res.status === 'stall'
            ? 'USB printer endpoint stalled. Check cable, power, and paper tray.'
            : `USB transferOut status: ${res.status}`
        );
      }
    }
  } finally {
    try { await device.releaseInterface(ep.interfaceNumber); } catch { /* ignore */ }
    try { if (device.opened) await device.close(); } catch { /* ignore */ }
  }
}

/**
 * Renders formatted sheets to canvases at 150 DPI for PostScript / PCL5 direct spooling.
 */
async function renderSheetsToCanvases(
  pages: DocumentPage[],
  settings: PrintSettings
): Promise<HTMLCanvasElement[]> {
  const dpi = 150;
  const mmSize =
    settings.paperSize === 'Custom'
      ? { width: settings.customWidth || 210, height: settings.customHeight || 297 }
      : PAPER_SIZES_MM[settings.paperSize] || PAPER_SIZES_MM.A4;

  const isLandscape = settings.orientation === 'landscape';
  const paperWmm = isLandscape ? mmSize.height : mmSize.width;
  const paperHmm = isLandscape ? mmSize.width : mmSize.height;

  const sheetW = Math.round((paperWmm / 25.4) * dpi);
  const sheetH = Math.round((paperHmm / 25.4) * dpi);
  const marginMm = { none: 0, minimal: 5, normal: 12, wide: 22 }[settings.margins] ?? 12;
  const marginPx = Math.round((marginMm / 25.4) * dpi);

  const selectedIndices =
    settings.pageRange === 'custom'
      ? parsePageRange(settings.customPageRange, pages.length)
      : pages.map((_, idx) => idx);
  const selectedPages = selectedIndices.map(i => pages[i]).filter(Boolean);

  const loadedImgs = await Promise.all(
    selectedPages.map(
      p =>
        new Promise<{ img: HTMLImageElement; rot: number }>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve({ img, rot: ((p.rotation || 0) % 360 + 360) % 360 });
          img.onerror = () => reject(new Error(`Failed to load ${p.fileName}`));
          img.src = p.dataUrl;
        })
    )
  );

  const perSheet = settings.pagesPerSheet || 1;
  const { cols, rows } = getNUpGrid(perSheet, isLandscape);
  const gapPx = perSheet > 1 ? 16 : 0;
  const placement = settings.placement ?? 'mc';
  const scalePct = Math.max(50, Math.min(150, settings.scalingPercent ?? 100));

  const usableW = Math.max(40, sheetW - marginPx * 2);
  const usableH = Math.max(40, sheetH - marginPx * 2);
  const cellW = (usableW - gapPx * (cols - 1)) / cols;
  const cellH = (usableH - gapPx * (rows - 1)) / rows;

  const canvases: HTMLCanvasElement[] = [];

  for (let i = 0; i < loadedImgs.length; i += perSheet) {
    const canvas = document.createElement('canvas');
    canvas.width = sheetW;
    canvas.height = sheetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheetW, sheetH);

    for (let slot = 0; slot < perSheet && i + slot < loadedImgs.length; slot++) {
      const { img, rot } = loadedImgs[i + slot];
      const swap = rot === 90 || rot === 270;
      const origW = swap ? img.naturalHeight : img.naturalWidth;
      const origH = swap ? img.naturalWidth : img.naturalHeight;

      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const cellX = marginPx + col * (cellW + gapPx);
      const cellY = marginPx + row * (cellH + gapPx);

      const rect = computeSheetImageRect({
        imgW: origW,
        imgH: origH,
        cellW,
        cellH,
        sheetW,
        sheetH,
        marginX: cellX,
        marginY: cellY,
        scalePct,
        placement,
        allowMarginExpand: perSheet === 1,
      });

      ctx.save();
      ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
      ctx.rotate((rot * Math.PI) / 180);
      const targetW = swap ? rect.height : rect.width;
      const targetH = swap ? rect.width : rect.height;
      ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);
      ctx.restore();
    }
    canvases.push(canvas);
  }

  return canvases;
}

function buildPcl5Job(canvases: HTMLCanvasElement[], settings: PrintSettings): Uint8Array {
  const paperCode: Record<PaperSize, number> = {
    A4: 26,
    Letter: 2,
    Legal: 3,
    A5: 25,
    A3: 27,
    Custom: 26,
  };
  const copies = Math.max(1, settings.copies || 1);
  const orientCode = settings.orientation === 'landscape' ? 1 : 0;
  const parts: Uint8Array[] = [];
  const enc = new TextEncoder();

  const duplexCode = settings.printSides === 'double'
    ? (settings.duplexBinding === 'shortEdge' ? 2 : 1)
    : 0;
  parts.push(enc.encode(`\x1bE\x1b&l${paperCode[settings.paperSize] ?? 26}A\x1b&l${orientCode}O\x1b&l${duplexCode}S\x1b&l0E`));

  for (let c = 0; c < copies; c++) {
    for (const canvas of canvases) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const w = canvas.width;
      const h = canvas.height;
      const { data } = ctx.getImageData(0, 0, w, h);
      const rowByteLen = Math.ceil(w / 8);

      parts.push(enc.encode(`\x1b*t150R\x1b*p0x0Y\x1b*r1A\x1b*b0M`));
      const rowPrefix = enc.encode(`\x1b*b${rowByteLen}W`);

      for (let y = 0; y < h; y++) {
        const row = new Uint8Array(rowByteLen);
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const gray = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (gray < 145) {
            row[x >> 3] |= 0x80 >> (x & 7);
          }
        }
        parts.push(rowPrefix);
        parts.push(row);
      }
      parts.push(enc.encode(`\x1b*rB\x0c`));
    }
  }

  parts.push(enc.encode(`\x1bE`));

  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function buildPostScriptJob(canvases: HTMLCanvasElement[], settings: PrintSettings): Uint8Array {
  const copies = Math.max(1, settings.copies || 1);
  const isColor = settings.colorMode === 'color';
  const chunks: string[] = [`%!PS-Adobe-3.0\n%%Pages: ${canvases.length * copies}\n`];

  for (let c = 0; c < copies; c++) {
    for (const canvas of canvases) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const w = canvas.width;
      const h = canvas.height;
      const wPt = Math.round((w * 72) / 150);
      const hPt = Math.round((h * 72) / 150);
      const { data } = ctx.getImageData(0, 0, w, h);

      chunks.push(`<< /PageSize [${wPt} ${hPt}] >> setpagedevice\ngsave\n0 0 translate\n${wPt} ${hPt} scale\n`);
      chunks.push(`${w} ${h} 8 [${w} 0 0 -${h} 0 ${h}] currentfile /ASCIIHexDecode filter false ${isColor ? 3 : 1} colorimage\n`);

      let line = '';
      for (let i = 0; i < data.length; i += 4) {
        if (isColor) {
          line +=
            data[i].toString(16).padStart(2, '0') +
            data[i + 1].toString(16).padStart(2, '0') +
            data[i + 2].toString(16).padStart(2, '0');
        } else {
          const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
          const val = settings.colorMode === 'blackAndWhite' ? (gray > 135 ? 255 : 0) : gray;
          line += val.toString(16).padStart(2, '0');
        }
        if (line.length >= 120) {
          chunks.push(line + '\n');
          line = '';
        }
      }
      if (line) chunks.push(line + '\n');
      chunks.push(`>\ngrestore\nshowpage\n`);
    }
  }
  chunks.push('%%EOF\n');
  return new TextEncoder().encode(chunks.join(''));
}

function buildPcl6Job(canvases: HTMLCanvasElement[], settings: PrintSettings): Uint8Array {
  const mediaCode: Record<PaperSize, number> = {
    Letter: 0,
    Legal: 1,
    A4: 2,
    A3: 5,
    A5: 16,
    Custom: 2,
  };
  const copies = Math.max(1, settings.copies || 1);
  const orient = settings.orientation === 'landscape' ? 1 : 0;
  const media = mediaCode[settings.paperSize] ?? 2;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];

  const u8 = (v: number) => v & 0xff;
  const u16le = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32le = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff];
  const attrUbyte = (attr: number, val: number) => new Uint8Array([0xc0, u8(val), 0xf8, attr]);
  const attrU16 = (attr: number, val: number) => new Uint8Array([0xc1, ...u16le(val), 0xf8, attr]);
  const attrU16XY = (attr: number, x: number, y: number) =>
    new Uint8Array([0xd1, ...u16le(x), ...u16le(y), 0xf8, attr]);
  const op = (code: number) => new Uint8Array([code]);

  // PJL enter PCL-XL (include hardware duplex directives when double-sided is selected)
  const pjlDuplex = settings.printSides === 'double'
    ? `@PJL SET DUPLEX=ON\r\n@PJL SET BINDING=${settings.duplexBinding === 'shortEdge' ? 'SHORTEDGE' : 'LONGEDGE'}\r\n`
    : `@PJL SET DUPLEX=OFF\r\n`;
  chunks.push(
    enc.encode(
      `\x1b%-12345X@PJL JOB NAME="XeroxEditor"\r\n@PJL SET RESOLUTION=600\r\n${pjlDuplex}@PJL ENTER LANGUAGE=PCLXL\r\n` +
      `) HP-PCL XL;2;0;Comment XeroxEditor\n`
    )
  );

  // BeginSession (Measure=Inch(0), UnitsPerMeasure=(150,150), ErrorReport=NoReporting(0))
  chunks.push(attrUbyte(0x86, 0), attrU16XY(0x89, 150, 150), attrUbyte(0x8f, 0), op(0x41));
  // OpenDataSource (SourceType=0, DataOrg=BinaryLowByteFirst(1))
  chunks.push(attrUbyte(0x88, 0), attrUbyte(0x82, 1), op(0x48));

  for (let c = 0; c < copies; c++) {
    for (const canvas of canvases) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const w = canvas.width;
      const h = canvas.height;
      const { data } = ctx.getImageData(0, 0, w, h);

      // BeginPage
      chunks.push(attrUbyte(0x28, orient), attrUbyte(0x25, media), op(0x43));
      // SetColorSpace (eGray = 1)
      chunks.push(attrUbyte(0x03, 1), op(0x6a));
      // SetCursor (0, 0)
      chunks.push(attrU16XY(0x4c, 0, 0), op(0x6b));
      // BeginImage (DirectPixel=0, 8-bit=2, SourceWidth=w, SourceHeight=h, DestinationSize=(w,h))
      chunks.push(
        attrUbyte(0x64, 0),
        attrUbyte(0x62, 2),
        attrU16(0x6c, w),
        attrU16(0x6b, h),
        attrU16XY(0x67, w, h),
        op(0xb0)
      );

      // PCL-XL scanlines must be padded to a 4-byte boundary
      const stride = Math.ceil(w / 4) * 4;
      const stripH = 64;
      for (let startY = 0; startY < h; startY += stripH) {
        const blockH = Math.min(stripH, h - startY);
        const buf = new Uint8Array(blockH * stride);
        buf.fill(255); // white padding

        for (let dy = 0; dy < blockH; dy++) {
          const y = startY + dy;
          const rowOut = dy * stride;
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const gray = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
            buf[rowOut + x] = settings.colorMode === 'blackAndWhite' ? (gray > 135 ? 255 : 0) : gray;
          }
        }

        // ReadImage (StartLine=startY, BlockHeight=blockH, CompressMode=0) + dataLength(0xfa) + bytes
        chunks.push(
          attrU16(0x6d, startY),
          attrU16(0x63, blockH),
          attrUbyte(0x65, 0),
          op(0xb1),
          new Uint8Array([0xfa, ...u32le(buf.length)]),
          buf
        );
      }

      // EndImage
      chunks.push(op(0xb2));
      // EndPage (PageCopies=1)
      chunks.push(attrU16(0x31, 1), op(0x44));
    }
  }

  // CloseDataSource + EndSession + PJL EOJ
  chunks.push(op(0x49), op(0x42), enc.encode(`\x1b%-12345X@PJL EOJ\r\n\x1b%-12345X`));

  const totalLen = chunks.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/**
 * Spools a print job directly over WebUSB using the printer's supported PDL (PDF, PostScript, PCL6, or PCL5).
 */
export async function printViaWebUsb(
  printer: PrinterInfo,
  pages: DocumentPage[],
  settings: PrintSettings
): Promise<{ ok: boolean; pdl?: string; message: string }> {
  const device = await findAuthorizedWebUsbDevice(printer.id);
  if (!device) {
    return {
      ok: false,
      message: 'USB printer disconnected or not authorized. Reconnect on the Connect tab.',
    };
  }

  const pdl = pickDirectPdl(printer.capabilities.supportedLanguages);
  if (!pdl) {
    return {
      ok: false,
      message: 'Printer does not advertise PDF, PostScript, PCL6, or PCL5 over IEEE 1284.',
    };
  }

  let payload: Uint8Array;
  if (pdl === 'PDF') {
    payload = await generatePrintPdf(pages, settings, true);
  } else {
    const canvases = await renderSheetsToCanvases(pages, settings);
    if (pdl === 'PS') payload = buildPostScriptJob(canvases, settings);
    else if (pdl === 'PCL6') payload = buildPcl6Job(canvases, settings);
    else payload = buildPcl5Job(canvases, settings);
  }

  await writeBytesToWebUsb(device, payload);
  return {
    ok: true,
    pdl,
    message: `Sent ${pdl} job (${Math.round(payload.byteLength / 1024)} KB) directly to ${printer.name} via USB.`,
  };
}

/**
 * Sends a minimal real test page over WebUSB for PDF / PostScript / PCL6 / PCL5 printers.
 */
export async function sendWebUsbTestPage(printer: PrinterInfo): Promise<{ ok: boolean; message: string }> {
  const device = await findAuthorizedWebUsbDevice(printer.id);
  if (!device) {
    return { ok: false, message: 'USB printer not found. Reconnect on Connect tab.' };
  }
  const pdl = pickDirectPdl(printer.capabilities.supportedLanguages);
  if (!pdl) {
    return {
      ok: false,
      message: `Printer languages (${printer.capabilities.supportedLanguages.join(', ')}) do not include PDF/PS/PCL6/PCL5 for raw WebUSB test print. Use System / Android Print Service.`,
    };
  }

  const enc = new TextEncoder();
  let bytes: Uint8Array;
  if (pdl === 'PS') {
    bytes = enc.encode(
      `%!PS-Adobe-3.0\n/Helvetica findfont 24 scalefont setfont\n72 720 moveto (Xerox Editor USB Test Page) show\n72 680 moveto (${printer.name}) show\nshowpage\n%%EOF\n`
    );
  } else if (pdl === 'PCL5') {
    bytes = enc.encode(
      `\x1bE\x1b&l26A\x1b&a10c10R\x1b(s1p18v0s3b16602T` +
      `Xerox Editor USB Test Page\r\nPrinter: ${printer.name}\r\nLanguage: PCL5\x0c\x1bE`
    );
  } else {
    // Minimal test page rendered via canvas (for PDF or PCL6)
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 800;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 600, 800);
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('Xerox Editor USB Test Page', 60, 120);
    ctx.font = '18px sans-serif';
    ctx.fillText(`Printer: ${printer.name}`, 60, 170);
    ctx.fillText(`Protocol: ${pdl}`, 60, 205);
    const dummyPage: DocumentPage = {
      id: 'test',
      fileName: 'test.png',
      fileSize: 0,
      type: 'image',
      dataUrl: c.toDataURL('image/png'),
      originalDataUrl: c.toDataURL('image/png'),
      enhancements: {
        brightness: 0, contrast: 0, sharpness: 0, exposure: 0,
        grayscale: false, blackAndWhite: false, noiseReduction: 0,
        shadowRemoval: 0, backgroundCleaning: 0, fadedRecovery: 'none', scalePercent: 100,
      },
      rotation: 0,
    };
    const testSettings: PrintSettings = {
      paperSize: 'A4', customWidth: 210, customHeight: 297,
      orientation: 'portrait', copies: 1, printSides: 'single', duplexBinding: 'longEdge',
      pageRange: 'all', customPageRange: '', scaling: 'fit', customScalePercent: 100,
      scalingPercent: 100, placement: 'mc', colorMode: 'grayscale',
      pagesPerSheet: 1, margins: 'normal', collate: true,
    };
    if (pdl === 'PCL6') {
      const canvases = await renderSheetsToCanvases([dummyPage], testSettings);
      bytes = buildPcl6Job(canvases, testSettings);
    } else {
      bytes = await generatePrintPdf([dummyPage], testSettings);
    }
  }

  await writeBytesToWebUsb(device, bytes);
  return { ok: true, message: `Sent ${pdl} test page to ${printer.name} via WebUSB.` };
}
