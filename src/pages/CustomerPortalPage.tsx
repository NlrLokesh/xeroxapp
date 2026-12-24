import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Image, Upload, User, Minus, Plus, CheckCircle2, Send,
  X, FilePlus, ShieldCheck, Sparkles, FileText, AlertCircle, RotateCcw, Link2
} from 'lucide-react';
import { CustomerOrderPhoto } from '../types';
import { DEFAULT_SHOP_WHATSAPP, loadShopConfig, normalizeWhatsAppDigits } from '../utils/storage';
import { prepareCustomerFiles, sendCustomerOrder, watchShopPresence } from '../utils/mqttRelay';
import { cn, formatFileSize } from '../utils/helpers';

const NAME_STORAGE_KEY = 'xerox-point-customer-name';

export default function CustomerPortalPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fallbackConfig = useMemo(() => loadShopConfig(), []);

  // Read QR parameters (or fall back to local shop config when testing locally)
  const hasQrLink = Boolean(searchParams.get('r') && searchParams.get('k'));
  const roomId = searchParams.get('r') || fallbackConfig.roomId;
  const secretKey = searchParams.get('k') || fallbackConfig.secretKey;
  const shopName = (searchParams.get('s') || fallbackConfig.shopName || 'XEROX POINT').trim();
  const whatsappDigits = normalizeWhatsAppDigits(
    searchParams.get('w') || fallbackConfig.whatsappNumber || DEFAULT_SHOP_WHATSAPP
  ) || DEFAULT_SHOP_WHATSAPP;
  const [pasteUrl, setPasteUrl] = useState('');

  const [customerName, setCustomerName] = useState<string>(() => {
    try {
      return sessionStorage.getItem(NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [nameError, setNameError] = useState<string | null>(null);
  const [photos, setPhotos] = useState<CustomerOrderPhoto[]>([]);
  const [copies, setCopies] = useState<number>(1);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; label: string }>({ percent: 0, label: '' });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shopOnline, setShopOnline] = useState(false);
  const [sentResult, setSentResult] = useState<{
    orderId: string;
    confirmedByShop: boolean;
    photoCount: number;
    copies: number;
    name: string;
  } | null>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  const nameInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(NAME_STORAGE_KEY, customerName);
    } catch {
      // ignore
    }
  }, [customerName]);

  useEffect(() => {
    if (!roomId || !secretKey) return;
    return watchShopPresence(roomId, secretKey, setShopOnline);
  }, [roomId, secretKey]);

  const handleLinkFromPaste = () => {
    const trimmed = pasteUrl.trim();
    if (!trimmed) return;
    try {
      const qIdx = trimmed.indexOf('?');
      const qs = qIdx >= 0 ? trimmed.slice(qIdx) : trimmed;
      const p = new URLSearchParams(qs);
      const r = p.get('r');
      const k = p.get('k');
      if (r && k) {
        navigate(`/send?${p.toString()}`, { replace: true });
        setPasteUrl('');
        setErrorMsg(null);
        return;
      }
      setErrorMsg('Invalid counter link. Scan the Counter QR code or paste the full Copy URL.');
    } catch {
      setErrorMsg('Could not read that counter link.');
    }
  };

  const handleStageMouseMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const { innerWidth: w, innerHeight: h } = window;
    const nx = (e.clientX / Math.max(1, w) - 0.5) * 2;
    const ny = (e.clientY / Math.max(1, h) - 0.5) * 2;
    setTilt({ rx: -ny * 5, ry: nx * 6 });
  };

  const requireName = (): boolean => {
    if (!customerName.trim()) {
      setNameError('Please enter your name for reference at the counter');
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }
    setNameError(null);
    return true;
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setPreparing(true);
    try {
      const prepared = await prepareCustomerFiles(Array.from(fileList));
      if (prepared.length === 0) {
        setErrorMsg('Please select supported image (JPG, PNG, WebP) or PDF files.');
        return;
      }
      setPhotos(prev => [...prev, ...prepared]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare selected files.');
    } finally {
      setPreparing(false);
    }
  };

  const openGalleryPicker = () => {
    setErrorMsg(null);
    galleryInputRef.current?.click();
  };

  const openPdfFilePicker = () => {
    setErrorMsg(null);
    fileInputRef.current?.click();
  };

  const handleSendToXerox = async () => {
    if (!requireName()) return;
    if (photos.length === 0) {
      setErrorMsg('Please select at least one photo or document first.');
      return;
    }
    setErrorMsg(null);
    setSending(true);
    setProgress({ percent: 5, label: 'Starting secure transfer…' });

    try {
      const res = await sendCustomerOrder({
        roomId,
        secretKey,
        customerName: customerName.trim(),
        copies,
        photos,
        onProgress: setProgress,
      });
      setSentResult({
        orderId: res.orderId,
        confirmedByShop: res.confirmedByShop,
        photoCount: photos.length,
        copies,
        name: customerName.trim(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message}. You can retry or tap Option 2 (WhatsApp) below.`
          : 'Transfer failed. Try again or use WhatsApp below.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleOpenWhatsApp = () => {
    if (!requireName()) return;
    const cleanName = customerName.trim();
    const lines = [
      `Hello ${shopName}!`,
      `Name: ${cleanName}`,
      `Sending my Xerox documents:`,
    ];
    const encoded = encodeURIComponent(lines.join('\n'));
    const targetUrl = `https://wa.me/${whatsappDigits}?text=${encoded}`;
    window.location.href = targetUrl;
  };

  const resetForNextOrder = () => {
    setSentResult(null);
    setPhotos([]);
    setCopies(1);
    setErrorMsg(null);
    setProgress({ percent: 0, label: '' });
  };

  const totalSizeBytes = photos.reduce((acc, p) => acc + (p.fileSize || 0), 0);

  return (
    <div
      onPointerMove={handleStageMouseMove}
      onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
      className="xp-stage min-h-[100dvh] w-full text-white relative overflow-hidden flex flex-col justify-between px-3.5 py-4 sm:py-8"
    >
      {/* Hidden Gallery & PDF/File inputs */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={e => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={e => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* 3D Animated Background Layer */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        {/* Perspective Cyber Floor Grid */}
        <div className="xp-grid-floor absolute inset-x-0 bottom-[-10%] h-[58vh] opacity-60" />

        {/* Glowing Orbit Ring */}
        <div
          className="xp-orbit-ring absolute top-10 left-1/2 -translate-x-1/2 w-[360px] h-[360px] sm:w-[480px] sm:h-[480px] rounded-full border border-cyan-400/20 shadow-[0_0_60px_rgba(0,212,255,0.12)]"
        />

        {/* Floating 3D Glass Document Sheet (left) */}
        <div
          className="xp-float-card hidden sm:flex absolute top-24 left-[8%] w-24 h-32 rounded-2xl bg-gradient-to-br from-cyan-400/20 to-blue-600/10 border border-cyan-300/30 backdrop-blur-md shadow-glow-cyan flex-col p-3 gap-2 opacity-75"
          style={{ animationDelay: '-1.5s' }}
        >
          <div className="w-8 h-2 rounded-full bg-cyan-300/60" />
          <div className="w-full h-1.5 rounded-full bg-white/25" />
          <div className="w-4/5 h-1.5 rounded-full bg-white/20" />
          <div className="w-full h-1.5 rounded-full bg-white/15" />
          <div className="mt-auto self-end w-6 h-6 rounded-lg bg-cyan-400/30 border border-cyan-300/40" />
        </div>

        {/* Spinning 3D Isometric Cube (right) */}
        <div className="xp-cube-wrap absolute top-16 right-6 sm:right-[10%] w-16 h-16 sm:w-20 sm:h-20 opacity-70">
          <div className="xp-cube">
            <div className="xp-cube-face" style={{ transform: 'translateZ(36px)' }} />
            <div className="xp-cube-face" style={{ transform: 'rotateY(180deg) translateZ(36px)' }} />
            <div className="xp-cube-face" style={{ transform: 'rotateY(90deg) translateZ(36px)' }} />
            <div className="xp-cube-face" style={{ transform: 'rotateY(-90deg) translateZ(36px)' }} />
            <div className="xp-cube-face" style={{ transform: 'rotateX(90deg) translateZ(36px)' }} />
            <div className="xp-cube-face" style={{ transform: 'rotateX(-90deg) translateZ(36px)' }} />
          </div>
        </div>
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 w-full max-w-md mx-auto space-y-3.5 my-auto">
        {/* Compact 3D Title Only (no logo pic or description) */}
        <header
          className="text-center py-1 transition-transform duration-200 ease-out"
          style={{
            transform: `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          }}
        >
          <div className="inline-flex items-center justify-center gap-2">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight bg-gradient-to-r from-white via-cyan-200 to-cyan-400 bg-clip-text text-transparent drop-shadow-[0_4px_24px_rgba(0,212,255,0.35)] uppercase">
              {shopName}
            </h1>
            <span
              className={cn(
                'w-2.5 h-2.5 rounded-full flex-shrink-0',
                shopOnline
                  ? 'bg-emerald-400 shadow-[0_0_10px_#34d399] animate-pulse'
                  : 'bg-cyan-400 shadow-[0_0_10px_#22d3ee]'
              )}
              title={shopOnline ? 'Counter Connected Live' : 'Encrypted Counter Ready'}
            />
          </div>
        </header>

        {/* Unlinked counter notice if opened directly without scanning QR */}
        {!hasQrLink && !sentResult && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 px-3.5 py-2.5 space-y-2">
            <p className="text-[11px] text-amber-200 flex items-start gap-1.5">
              <Link2 size={13} className="text-amber-400 flex-shrink-0 mt-0.5" />
              <span>
                Open via your shop&apos;s <strong>Counter QR</strong> so photos go directly to the shop phone, or paste the Copy URL below:
              </span>
            </p>
            <div className="flex gap-1.5">
              <input
                type="url"
                value={pasteUrl}
                onChange={e => setPasteUrl(e.target.value)}
                placeholder="Paste Counter URL (?r=...&k=...)"
                className="flex-1 min-w-0 bg-navy-900/80 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={handleLinkFromPaste}
                className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-xs font-bold text-amber-200 flex-shrink-0"
              >
                Link
              </button>
            </div>
          </div>
        )}

        {/* Success View */}
        {sentResult ? (
          <div className="xp-card-3d rounded-3xl bg-navy-800/80 backdrop-blur-xl border border-emerald-400/35 p-6 text-center space-y-5 animate-fade-in">
            <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-br from-emerald-400/25 to-cyan-500/20 border border-emerald-400/40 flex items-center justify-center shadow-[0_0_32px_rgba(16,185,129,0.35)]">
              <CheckCircle2 size={42} className="text-emerald-400" />
            </div>

            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-bold text-emerald-300 uppercase tracking-wider mb-2">
                {sentResult.confirmedByShop ? 'Received by Counter' : 'Sent to Counter'}
              </span>
              <h2 className="text-2xl font-black text-white">Documents Sent!</h2>
              <p className="text-xs text-slate-300 mt-1">
                Tell the operator your name at the counter to get your printouts.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 bg-white/5 border border-white/10 rounded-2xl p-3">
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Name</p>
                <p className="text-sm font-bold text-white truncate">{sentResult.name}</p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Pages</p>
                <p className="text-sm font-bold text-cyan-300">{sentResult.photoCount}</p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400 uppercase">Copies</p>
                <p className="text-sm font-bold text-emerald-300">{sentResult.copies}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                onClick={resetForNextOrder}
                className="w-full py-3.5 rounded-2xl font-bold text-sm bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-glow-cyan flex items-center justify-center gap-2 active:scale-95 transition-transform"
              >
                <RotateCcw size={16} />
                Send More Documents
              </button>
              <button
                onClick={handleOpenWhatsApp}
                className="w-full py-3 rounded-2xl font-semibold text-xs bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center gap-2 active:scale-95 transition-transform"
              >
                <WhatsAppIcon className="w-4 h-4" />
                Also Message on WhatsApp
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Reference Name Card */}
            <div
              className={cn(
                'xp-card-3d rounded-2xl bg-navy-800/75 backdrop-blur-xl p-4 transition-all',
                nameError ? 'border border-red-400/60' : 'border border-white/10'
              )}
            >
              <label
                htmlFor="xp-customer-name"
                className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2"
              >
                <User size={14} />
                Your Name (For Reference)
              </label>
              <input
                ref={nameInputRef}
                id="xp-customer-name"
                type="text"
                value={customerName}
                onChange={e => {
                  setCustomerName(e.target.value);
                  if (nameError && e.target.value.trim()) setNameError(null);
                }}
                placeholder="Enter your name e.g. Rahul"
                className="w-full bg-navy-900/80 border border-white/15 rounded-xl px-4 py-3 text-white placeholder-slate-500 text-sm font-medium focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 transition-all"
              />
              {nameError && (
                <p className="text-[11px] text-red-400 mt-1.5 flex items-center gap-1">
                  <AlertCircle size={12} /> {nameError}
                </p>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-2xl bg-red-500/10 border border-red-400/40 px-4 py-3 flex items-start gap-2.5 text-xs text-red-300">
                <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
                <span className="flex-1">{errorMsg}</span>
                <button onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
                  <X size={14} />
                </button>
              </div>
            )}

            {/* OPTION 1: Gallery / Upload 3D Card */}
            <div className="xp-card-3d rounded-3xl bg-gradient-to-br from-cyan-500/15 via-navy-800/85 to-blue-600/15 backdrop-blur-xl border border-cyan-400/35 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-cyan-400/15 border border-cyan-400/30 text-cyan-300">
                  <Sparkles size={11} /> Option 1 · Instant Send
                </span>
                {photos.length > 0 && (
                  <span className="text-[11px] text-slate-300 font-semibold">
                    {photos.length} selected · {formatFileSize(totalSizeBytes)}
                  </span>
                )}
              </div>

              {photos.length === 0 ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={openGalleryPicker}
                    disabled={preparing}
                    className="w-full group relative overflow-hidden rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 p-4 flex items-center gap-4 text-left shadow-glow-cyan active:scale-[0.98] transition-all"
                  >
                    <div className="w-13 h-13 w-12 h-12 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center flex-shrink-0 border border-white/25 group-hover:scale-105 transition-transform">
                      {preparing ? <div className="spinner border-white/30 border-t-white" /> : <Image size={26} className="text-white" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-base font-black text-white">
                        {preparing ? 'Preparing Photos…' : 'Gallery / Upload Photos'}
                      </p>
                      <p className="text-xs text-cyan-100/90 mt-0.5">
                        Tap to choose photos from your gallery for Xerox
                      </p>
                    </div>
                    <Upload size={20} className="text-white/90 flex-shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={openPdfFilePicker}
                    disabled={preparing}
                    className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <FileText size={13} className="text-cyan-400" />
                    Or pick PDF / Document from Files
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Selected Photos Strip */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-white">Selected Photos ({photos.length})</p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={openGalleryPicker}
                          disabled={preparing || sending}
                          className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                        >
                          <FilePlus size={13} /> Add Photos
                        </button>
                        <button
                          type="button"
                          onClick={openPdfFilePicker}
                          disabled={preparing || sending}
                          className="text-xs text-slate-400 hover:text-white"
                        >
                          + PDF
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 max-h-44 overflow-y-auto pr-0.5">
                      {photos.map((photo, idx) => (
                        <div
                          key={photo.id}
                          className="relative aspect-[3/4] rounded-xl overflow-hidden border border-white/15 bg-navy-900 group"
                        >
                          <img
                            src={photo.dataUrl}
                            alt={photo.name}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white">
                            {idx + 1}
                          </span>
                          {!sending && (
                            <button
                              type="button"
                              onClick={() => setPhotos(prev => prev.filter(p => p.id !== photo.id))}
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-red-500 transition-colors"
                              aria-label={`Remove ${photo.name}`}
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Copies Selector */}
                  <div className="rounded-2xl bg-navy-900/70 border border-white/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-white">Number of Copies</p>
                        <p className="text-[10px] text-slate-400">How many copies of each page?</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCopies(c => Math.max(1, c - 1))}
                          disabled={copies <= 1 || sending}
                          className="w-9 h-9 rounded-xl bg-white/8 border border-white/10 flex items-center justify-center text-white disabled:opacity-30 active:scale-90"
                          aria-label="Decrease copies"
                        >
                          <Minus size={15} />
                        </button>
                        <span className="w-9 text-center text-xl font-black text-cyan-300">{copies}</span>
                        <button
                          type="button"
                          onClick={() => setCopies(c => Math.min(99, c + 1))}
                          disabled={copies >= 99 || sending}
                          className="w-9 h-9 rounded-xl bg-white/8 border border-white/10 flex items-center justify-center text-white disabled:opacity-30 active:scale-90"
                          aria-label="Increase copies"
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 5, 10].map(n => (
                        <button
                          key={n}
                          type="button"
                          disabled={sending}
                          onClick={() => setCopies(n)}
                          className={cn(
                            'py-1.5 rounded-xl text-xs font-bold border transition-all',
                            copies === n
                              ? 'bg-cyan-500/25 border-cyan-400 text-cyan-300'
                              : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                          )}
                        >
                          {n} {n === 1 ? 'Copy' : 'Copies'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Send Progress or Confirm Button */}
                  {sending ? (
                    <div className="rounded-2xl bg-cyan-500/10 border border-cyan-400/35 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-cyan-300 font-semibold">{progress.label}</span>
                        <span className="text-white font-bold">{progress.percent}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-200"
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendToXerox}
                      disabled={preparing}
                      className="w-full py-4 rounded-2xl bg-gradient-to-r from-cyan-500 via-sky-500 to-blue-600 text-white font-black text-base shadow-glow-cyan flex items-center justify-center gap-2.5 active:scale-[0.98] transition-all"
                    >
                      <Send size={18} />
                      Confirm & Send to Xerox
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* OPTION 2: WhatsApp 3D Card */}
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              className="xp-card-3d w-full text-left rounded-3xl bg-gradient-to-br from-emerald-500/20 via-navy-800/85 to-green-600/15 backdrop-blur-xl border border-emerald-400/35 p-4 flex items-center gap-4 hover:border-emerald-400/60 active:scale-[0.98] transition-all group"
            >
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center flex-shrink-0 shadow-[0_0_24px_rgba(16,185,129,0.4)] group-hover:scale-105 transition-transform">
                <WhatsAppIcon className="w-6 h-6 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="inline-block text-[10px] font-black uppercase tracking-widest text-emerald-300 mb-0.5">
                  Option 2 · Direct Chat
                </span>
                <p className="text-base font-black text-white">Send via WhatsApp</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Open our WhatsApp chat & send your photos directly
                </p>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-xs font-bold text-emerald-300 flex-shrink-0">
                Open →
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Footer Privacy Trust Badge */}
      <footer className="relative z-10 text-center pt-6">
        <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck size={13} className="text-cyan-400" />
          End-to-end encrypted direct transfer to {shopName}
        </p>
      </footer>
    </div>
  );
}

function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2ZM12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.15 12.04 20.15C10.56 20.15 9.11 19.76 7.85 19L7.55 18.83L4.43 19.65L5.26 16.61L5.06 16.29C4.24 14.98 3.8 13.47 3.8 11.91C3.81 7.37 7.5 3.67 12.05 3.67ZM8.53 7.33C8.37 7.33 8.1 7.39 7.87 7.64C7.65 7.89 7 8.5 7 9.71C7 10.93 7.89 12.1 8 12.27C8.14 12.44 9.76 14.94 12.25 16.01C14.32 16.9 14.74 16.72 15.19 16.68C15.65 16.64 16.67 16.07 16.87 15.49C17.08 14.91 17.08 14.41 17.02 14.31C16.96 14.21 16.79 14.15 16.54 14.02C16.29 13.9 15.07 13.3 14.84 13.21C14.61 13.13 14.45 13.09 14.28 13.34C14.12 13.58 13.64 14.15 13.5 14.31C13.36 14.48 13.21 14.5 12.96 14.37C12.71 14.25 11.91 13.98 10.96 13.14C10.22 12.48 9.72 11.67 9.58 11.42C9.43 11.17 9.56 11.04 9.69 10.91C9.8 10.8 9.94 10.62 10.06 10.48C10.18 10.33 10.23 10.23 10.31 10.07C10.39 9.9 10.35 9.76 10.29 9.63C10.23 9.51 9.73 8.29 9.53 7.79C9.33 7.31 9.12 7.37 8.97 7.36L8.53 7.33Z" />
    </svg>
  );
}
