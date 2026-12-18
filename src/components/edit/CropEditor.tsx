import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { CropCorners, CropPreset, Point } from '../../types';
import { cn, dataUrlToImage } from '../../utils/helpers';

type DragKind =
  | { kind: 'corner'; idx: number }
  | { kind: 'edge'; side: 'top' | 'right' | 'bottom' | 'left' }
  | { kind: 'move' };

interface DragState {
  target: DragKind;
  start: Point;
  initial: CropCorners;
  frameRect: DOMRect;
  wrapRect: DOMRect;
}

interface View {
  zoom: number;
  tx: number;
  ty: number;
}

const MIN_SPAN = 0.06;
const FRAME_PAD = 10;
const CORNER_HIT_PX = 28;
const EDGE_HIT_PX = 28;
const EDGE_MID_HIT_PX = 26;
const LOUPE_SIZE = 144;
const LOUPE_ZOOM = 2.6;
const NO_ZOOM: View = { zoom: 1, tx: 0, ty: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-9) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function edgeMidpoints(c: CropCorners) {
  const [tl, tr, br, bl] = c;
  return {
    top: { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 },
    right: { x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2 },
    bottom: { x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2 },
    left: { x: (tl.x + bl.x) / 2, y: (tl.y + bl.y) / 2 },
  };
}

/**
 * Applies a drag delta (normalized to the image) to the crop corners.
 * Side edges move both of their endpoints together, so slanted (perspective) edges keep their shape.
 */
function applyDrag(target: DragKind, initial: CropCorners, dx: number, dy: number): CropCorners {
  const next = initial.map(p => ({ ...p })) as CropCorners;
  const [tl, tr, br, bl] = next;

  if (target.kind === 'corner') {
    const p = next[target.idx];
    p.x = clamp(p.x + dx, 0, 1);
    p.y = clamp(p.y + dy, 0, 1);
    return next;
  }

  if (target.kind === 'edge') {
    const heightMin = Math.min(bl.y - tl.y, br.y - tr.y);
    const widthMin = Math.min(tr.x - tl.x, br.x - bl.x);
    switch (target.side) {
      case 'top': {
        const d = clamp(dy, -Math.min(tl.y, tr.y), heightMin - MIN_SPAN);
        tl.y += d;
        tr.y += d;
        break;
      }
      case 'bottom': {
        const d = clamp(dy, -(heightMin - MIN_SPAN), 1 - Math.max(bl.y, br.y));
        bl.y += d;
        br.y += d;
        break;
      }
      case 'left': {
        const d = clamp(dx, -Math.min(tl.x, bl.x), widthMin - MIN_SPAN);
        tl.x += d;
        bl.x += d;
        break;
      }
      case 'right': {
        const d = clamp(dx, -(widthMin - MIN_SPAN), 1 - Math.max(tr.x, br.x));
        tr.x += d;
        br.x += d;
        break;
      }
    }
    return next;
  }

  const xs = initial.map(p => p.x);
  const ys = initial.map(p => p.y);
  const mdx = clamp(dx, -Math.min(...xs), 1 - Math.max(...xs));
  const mdy = clamp(dy, -Math.min(...ys), 1 - Math.max(...ys));
  return initial.map(p => ({ x: p.x + mdx, y: p.y + mdy })) as CropCorners;
}

/**
 * Full-size interactive crop editor:
 * - Image fills the whole preview area (contain fit)
 * - Large touch hit areas for 4 corners, 4 side bars (middle of each line) and the inside (move)
 * - After each drag the view zooms so the crop region fills the preview (Full View toggle available)
 * - Large magnifier loupe that follows the finger and shows the crop line being adjusted
 */
export default function CropEditor({
  imageUrl,
  previewFilter = 'none',
  corners,
  preset,
  onChange,
}: {
  imageUrl: string;
  previewFilter?: string;
  corners: CropCorners;
  preset: CropPreset;
  onChange: (c: CropCorners) => void;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [wrapSize, setWrapSize] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [frozenView, setFrozenView] = useState<View | null>(null);
  const [autoZoom, setAutoZoom] = useState(true);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const update = () => setWrapSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    dataUrlToImage(imageUrl)
      .then(img => {
        if (active) setNatural({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [imageUrl]);

  // Contain-fit the image inside the whole preview area
  const availW = Math.max(0, wrapSize.w - FRAME_PAD * 2);
  const availH = Math.max(0, wrapSize.h - FRAME_PAD * 2);
  const aspect = natural ? natural.w / natural.h : 1;
  const frameW = Math.min(availW, availH * aspect);
  const frameH = aspect > 0 ? frameW / aspect : 0;

  const xs = corners.map(p => p.x);
  const ys = corners.map(p => p.y);
  const boxW = Math.max(0.05, Math.max(...xs) - Math.min(...xs));
  const boxH = Math.max(0.05, Math.max(...ys) - Math.min(...ys));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;

  // Zoom so the crop region (plus room for handles) fills the preview
  let fitView: View = NO_ZOOM;
  if (frameW > 0 && frameH > 0) {
    const margin = 30;
    const zoom = clamp(
      Math.min((wrapSize.w - margin * 2) / (boxW * frameW), (wrapSize.h - margin * 2) / (boxH * frameH)),
      1,
      4
    );
    if (zoom > 1.04) {
      fitView = { zoom, tx: -(cx - 0.5) * frameW * zoom, ty: -(cy - 0.5) * frameH * zoom };
    }
  }
  const canZoom = fitView.zoom > 1.04;
  const view = frozenView ?? (autoZoom ? fitView : NO_ZOOM);
  const inv = 1 / view.zoom;

  const toNormalized = (clientX: number, clientY: number, rect: DOMRect): Point => ({
    x: (clientX - rect.left) / Math.max(1, rect.width),
    y: (clientY - rect.top) / Math.max(1, rect.height),
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const frame = frameRef.current;
    const wrapper = wrapperRef.current;
    if (!frame || !wrapper) return;
    if ((e.target as HTMLElement).closest('[data-crop-ui]')) return;

    const frameRect = frame.getBoundingClientRect();
    const wrapRect = wrapper.getBoundingClientRect();
    const toScreen = (p: Point) => ({
      x: frameRect.left + p.x * frameRect.width,
      y: frameRect.top + p.y * frameRect.height,
    });
    const touch = { x: e.clientX, y: e.clientY };

    const screenCorners = corners.map(toScreen);
    const screenMids = edgeMidpoints(corners);

    // 1. Check closest corner
    let target: DragKind | null = null;
    let bestCornerDist = CORNER_HIT_PX;
    let bestCornerIdx = -1;
    screenCorners.forEach((s, idx) => {
      const d = Math.hypot(s.x - touch.x, s.y - touch.y);
      if (d < bestCornerDist) {
        bestCornerDist = d;
        bestCornerIdx = idx;
      }
    });

    // 2. Check closest side edge midpoint bar (explicit grab pill at the middle of each line)
    let bestMidDist = EDGE_MID_HIT_PX;
    let bestMidSide: 'top' | 'right' | 'bottom' | 'left' | null = null;
    (['top', 'right', 'bottom', 'left'] as const).forEach(side => {
      const s = toScreen(screenMids[side]);
      const d = Math.hypot(s.x - touch.x, s.y - touch.y);
      if (d < bestMidDist) {
        bestMidDist = d;
        bestMidSide = side;
      }
    });

    // Prefer the middle bar if the finger is closer to it than to any corner
    if (bestMidSide && (bestCornerIdx === -1 || bestMidDist <= bestCornerDist)) {
      target = { kind: 'edge', side: bestMidSide };
    } else if (bestCornerIdx !== -1) {
      target = { kind: 'corner', idx: bestCornerIdx };
    }

    // 3. Otherwise check anywhere along each of the 4 side lines
    if (!target) {
      const edges: Array<{ side: 'top' | 'right' | 'bottom' | 'left'; a: Point; b: Point }> = [
        { side: 'top', a: screenCorners[0], b: screenCorners[1] },
        { side: 'right', a: screenCorners[1], b: screenCorners[2] },
        { side: 'bottom', a: screenCorners[3], b: screenCorners[2] },
        { side: 'left', a: screenCorners[0], b: screenCorners[3] },
      ];
      let bestEdge = EDGE_HIT_PX;
      for (const edge of edges) {
        const d = distToSegment(touch, edge.a, edge.b);
        if (d < bestEdge) {
          bestEdge = d;
          target = { kind: 'edge', side: edge.side };
        }
      }
    }

    // 4. Inside the crop area moves the whole frame
    const start = toNormalized(e.clientX, e.clientY, frameRect);
    if (!target && pointInPolygon(start, corners)) {
      target = { kind: 'move' };
    }
    if (!target) return;

    e.preventDefault();
    wrapper.setPointerCapture(e.pointerId);
    setFrozenView(view);
    setDrag({ target, start, initial: corners.map(p => ({ ...p })) as CropCorners, frameRect, wrapRect });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const pt = toNormalized(e.clientX, e.clientY, drag.frameRect);
    onChange(applyDrag(drag.target, drag.initial, pt.x - drag.start.x, pt.y - drag.start.y));
  };

  const endDrag = () => {
    setDrag(null);
    setFrozenView(null);
  };

  const mids = edgeMidpoints(corners);
  const [tl, tr, br, bl] = corners;
  const polyPoints = corners.map(p => `${p.x * 100},${p.y * 100}`).join(' ');
  const maskPath = `M 0 0 H 100 V 100 H 0 Z M ${tl.x * 100} ${tl.y * 100} L ${tr.x * 100} ${tr.y * 100} L ${br.x * 100} ${br.y * 100} L ${bl.x * 100} ${bl.y * 100} Z`;

  // Loupe: focal point = the corner / edge being dragged, kept right near the finger
  let loupe: React.ReactNode = null;
  if (drag && drag.target.kind !== 'move') {
    const focal = drag.target.kind === 'corner' ? corners[drag.target.idx] : mids[drag.target.side];
    const fr = drag.frameRect;
    const wr = drag.wrapRect;
    const fx = fr.left - wr.left + focal.x * fr.width;
    const fy = fr.top - wr.top + focal.y * fr.height;
    const half = LOUPE_SIZE / 2;
    const gap = 54;

    // Position straight above the dragged point (flip straight below only if near top edge)
    let ly = fy - gap - half;
    if (ly - half < 6) ly = fy + gap + half;
    ly = clamp(ly, half + 6, Math.max(half + 6, wr.height - half - 6));

    // Stay centered horizontally on the dragged point (slight inward shift if near side edge)
    const lx = clamp(fx, half + 6, Math.max(half + 6, wr.width - half - 6));

    // Keep total magnification balanced even when the page is already zoomed in
    const relativeLoupeZoom = clamp((LOUPE_ZOOM * frameW) / Math.max(1, fr.width), 1.5, 2.6);
    const magW = fr.width * relativeLoupeZoom;
    const magH = fr.height * relativeLoupeZoom;
    const offX = half - focal.x * magW;
    const offY = half - focal.y * magH;

    loupe = (
      <div
        className="absolute z-30 rounded-full border-[3px] border-cyan-400 shadow-glow-cyan overflow-hidden bg-navy-900 pointer-events-none"
        style={{ width: LOUPE_SIZE, height: LOUPE_SIZE, left: lx - half, top: ly - half }}
      >
        <div className="absolute" style={{ width: magW, height: magH, left: offX, top: offY }}>
          <img src={imageUrl} alt="" className="w-full h-full block max-w-none" style={{ filter: previewFilter }} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
            <polygon
              points={polyPoints}
              fill="none"
              stroke="#00d4ff"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="absolute w-6 h-px bg-white/90" />
          <div className="absolute h-6 w-px bg-white/90" />
        </div>
      </div>
    );
  }

  const handleStyle = (p: Point): React.CSSProperties => ({
    left: `${p.x * 100}%`,
    top: `${p.y * 100}%`,
    transform: `translate(-50%, -50%) scale(${inv})`,
  });

  return (
    <div
      ref={wrapperRef}
      className="relative w-full h-full overflow-hidden select-none touch-none flex items-center justify-center"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {natural && frameW > 0 ? (
        <div
          ref={frameRef}
          className={cn('relative flex-shrink-0', !drag && 'transition-transform duration-300 ease-out')}
          style={{
            width: frameW,
            height: frameH,
            transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.zoom})`,
            transformOrigin: '50% 50%',
          }}
        >
          <img
            src={imageUrl}
            alt="Crop target"
            draggable={false}
            className="w-full h-full block pointer-events-none"
            style={{ filter: previewFilter }}
          />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
            <path d={maskPath} fill="rgba(5, 10, 22, 0.6)" fillRule="evenodd" />
            <polygon
              points={polyPoints}
              fill="rgba(0, 212, 255, 0.05)"
              stroke="#00d4ff"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Side bars at the middle of each crop line */}
          {(['top', 'bottom', 'left', 'right'] as const).map(side => {
            const horizontal = side === 'top' || side === 'bottom';
            const active = drag?.target.kind === 'edge' && drag.target.side === side;
            return (
              <div
                key={side}
                className={cn(
                  'absolute rounded-full border-2 border-white pointer-events-none transition-colors',
                  horizontal ? 'w-11 h-3' : 'w-3 h-11',
                  active ? 'bg-white' : 'bg-cyan-400'
                )}
                style={handleStyle(mids[side])}
              />
            );
          })}

          {/* Corner handles */}
          {corners.map((p, idx) => {
            const active = drag?.target.kind === 'corner' && drag.target.idx === idx;
            return (
              <div
                key={idx}
                className={cn(
                  'absolute w-6 h-6 rounded-full border-[3px] border-white shadow-glow-cyan pointer-events-none flex items-center justify-center',
                  active ? 'bg-white' : 'bg-cyan-400'
                )}
                style={handleStyle(p)}
              >
                <div className="w-1.5 h-1.5 rounded-full bg-navy-900" />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="spinner" />
      )}

      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-navy-900/80 border border-cyan-500/30 text-[10px] font-bold uppercase text-cyan-400 pointer-events-none z-10">
        {preset} crop
      </span>

      {canZoom && !drag && (
        <button
          type="button"
          data-crop-ui
          onClick={() => setAutoZoom(z => !z)}
          className="absolute bottom-2 right-2 z-20 flex items-center gap-1 px-2.5 py-1 rounded-full bg-navy-900/85 backdrop-blur-md border border-cyan-500/35 text-[10px] font-semibold text-cyan-300 shadow-lg active:scale-95 transition-all"
        >
          {autoZoom ? <ZoomOut size={12} /> : <ZoomIn size={12} />}
          {autoZoom ? 'Full View' : 'Zoom Crop'}
        </button>
      )}

      {loupe}
    </div>
  );
}
