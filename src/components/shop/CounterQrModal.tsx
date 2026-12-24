import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  QrCode, X, Download, Copy, Check, ExternalLink, RefreshCw, Radio, MessageCircle, Store
} from 'lucide-react';
import { useDocument } from '../../contexts/DocumentContext';
import { buildCustomerPortalUrl } from '../../utils/storage';

export default function CounterQrModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { shopConfig, updateShopConfig, regenerateShopRoom, relayOnline } = useDocument();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [downloadingPoster, setDownloadingPoster] = useState(false);

  const portalUrl = useMemo(() => buildCustomerPortalUrl(shopConfig), [shopConfig]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(portalUrl, {
      width: 340,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#060c1f',
        light: '#ffffff',
      },
    })
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [open, portalUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleDownloadPoster = async () => {
    if (!qrDataUrl) return;
    setDownloadingPoster(true);
    try {
      const w = 900;
      const h = 1180;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Deep navy gradient backdrop
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#050b1c');
      grad.addColorStop(0.55, '#0b1838');
      grad.addColorStop(1, '#040a17');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle cyan aura glow
      const glow = ctx.createRadialGradient(w / 2, 220, 40, w / 2, 220, 480);
      glow.addColorStop(0, 'rgba(0, 212, 255, 0.25)');
      glow.addColorStop(1, 'rgba(0, 212, 255, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Outer rounded border
      ctx.strokeStyle = 'rgba(0, 212, 255, 0.45)';
      ctx.lineWidth = 4;
      roundRectPath(ctx, 28, 28, w - 56, h - 56, 36);
      ctx.stroke();

      // Title
      ctx.fillStyle = '#00d4ff';
      ctx.font = '900 62px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((shopConfig.shopName || 'XEROX POINT').toUpperCase(), w / 2, 130);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 28px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText('SCAN QR CODE TO SEND DOCUMENTS', w / 2, 185);

      // White QR container
      const boxSize = 580;
      const boxX = (w - boxSize) / 2;
      const boxY = 250;
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, boxX, boxY, boxSize, boxSize, 32);
      ctx.fill();

      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = qrDataUrl;
      });
      const qrPad = 36;
      ctx.drawImage(qrImg, boxX + qrPad, boxY + qrPad, boxSize - qrPad * 2, boxSize - qrPad * 2);

      // Step badges at bottom
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 28px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText('1. Open Camera & Scan', w / 2, 910);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 24px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText('2. Enter Your Name & Select Copies', w / 2, 958);
      ctx.fillText('3. Send via Gallery Upload or WhatsApp', w / 2, 1002);

      ctx.fillStyle = 'rgba(0, 212, 255, 0.8)';
      ctx.font = '600 20px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillText('Powered by Xerox Editor', w / 2, 1100);

      const link = document.createElement('a');
      link.download = `${(shopConfig.shopName || 'xerox-point').toLowerCase().replace(/\s+/g, '-')}-qr-poster.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloadingPoster(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md glass-card bg-navy-900/95 border border-cyan-500/30 rounded-3xl p-5 space-y-4 shadow-glow-cyan my-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-glow-sm flex-shrink-0">
              <QrCode size={20} className="text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-white truncate">Customer Counter QR</h2>
              <div className="flex items-center gap-1.5 text-[11px]">
                <Radio size={11} className={relayOnline ? 'text-green-400 animate-pulse' : 'text-amber-400'} />
                <span className={relayOnline ? 'text-green-400 font-medium' : 'text-amber-300'}>
                  {relayOnline ? 'Counter Inbox Live · Ready' : 'Connecting to counter relay…'}
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="btn-icon w-9 h-9 flex-shrink-0"
            aria-label="Close Counter QR"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scannable QR Preview Card */}
        <div className="rounded-2xl bg-gradient-to-br from-cyan-500/10 via-navy-800 to-blue-600/10 border border-white/10 p-4 flex flex-col items-center gap-3">
          <p className="text-xs font-black tracking-widest uppercase text-cyan-400">
            {shopConfig.shopName || 'XEROX POINT'}
          </p>
          <div className="bg-white p-3 rounded-2xl shadow-xl">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Customer Portal QR Code"
                className="w-48 h-48 block"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center">
                <div className="spinner" />
              </div>
            )}
          </div>
          <p className="text-[11px] text-slate-400 text-center">
            Customers scan this QR with their phone camera to open your portal, upload photos, and choose copies.
          </p>
        </div>

        {/* Shop Heading & WhatsApp Setup */}
        <div className="space-y-2.5">
          <div>
            <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
              <Store size={12} className="text-cyan-400" />
              Customer Website Heading
            </label>
            <input
              type="text"
              value={shopConfig.shopName}
              onChange={e => updateShopConfig({ shopName: e.target.value })}
              placeholder="XEROX POINT"
              className="input-field py-2 text-sm"
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
              <MessageCircle size={12} className="text-green-400" />
              Shop WhatsApp Number (with country code, e.g. 919876543210)
            </label>
            <input
              type="tel"
              value={shopConfig.whatsappNumber}
              onChange={e => updateShopConfig({ whatsappNumber: e.target.value })}
              placeholder="919876543210"
              className="input-field py-2 text-sm"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleDownloadPoster}
            disabled={!qrDataUrl || downloadingPoster}
            className="btn-primary py-2.5 text-xs flex items-center justify-center gap-1.5 col-span-2"
          >
            <Download size={15} />
            {downloadingPoster ? 'Generating Poster…' : 'Download Counter QR Poster (PNG)'}
          </button>

          <button
            onClick={handleCopy}
            className="btn-secondary py-2.5 text-xs flex items-center justify-center gap-1.5"
          >
            {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
            {copied ? 'Link Copied' : 'Copy URL'}
          </button>

          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary py-2.5 text-xs flex items-center justify-center gap-1.5"
          >
            <ExternalLink size={14} />
            Preview Site
          </a>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[11px] text-slate-500">
          <span className="truncate max-w-[200px]">Room: {shopConfig.roomId}</span>
          <button
            type="button"
            onClick={regenerateShopRoom}
            className="flex items-center gap-1 text-slate-400 hover:text-cyan-400 transition-colors"
          >
            <RefreshCw size={11} />
            New QR Link
          </button>
        </div>
      </div>
    </div>
  );
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
