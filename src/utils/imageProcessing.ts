import { CropCorners, CropPreset, DEFAULT_ENHANCEMENTS, ImageEnhancements } from '../types';

/**
 * Computes centered normalized 4-corner crop coordinates for a given preset and image dimensions.
 */
export function cornersForPreset(
  preset: CropPreset,
  imgW: number,
  imgH: number,
  customRatio?: { w: number; h: number }
): CropCorners {
  if (preset === 'free' || imgW <= 0 || imgH <= 0) {
    return [
      { x: 0.05, y: 0.05 },
      { x: 0.95, y: 0.05 },
      { x: 0.95, y: 0.95 },
      { x: 0.05, y: 0.95 },
    ];
  }

  let targetRatio = 1;
  switch (preset) {
    case 'square':
      targetRatio = 1;
      break;
    case 'portrait':
      targetRatio = 3 / 4;
      break;
    case 'landscape':
      targetRatio = 4 / 3;
      break;
    case 'a4':
      targetRatio = 210 / 297;
      break;
    case 'custom': {
      const rw = Math.max(0.1, customRatio?.w || 1);
      const rh = Math.max(0.1, customRatio?.h || 1);
      targetRatio = rw / rh;
      break;
    }
  }

  // Normalized crop fractions such that (normW * imgW) / (normH * imgH) === targetRatio
  const imgAspect = imgW / imgH;
  const maxFill = 0.9;
  let normW = maxFill;
  let normH = (normW * imgAspect) / targetRatio;

  if (normH > maxFill) {
    normH = maxFill;
    normW = (normH * targetRatio) / imgAspect;
  }

  const left = Math.max(0, (1 - normW) / 2);
  const top = Math.max(0, (1 - normH) / 2);
  const right = Math.min(1, left + normW);
  const bottom = Math.min(1, top + normH);

  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

export function isDefaultEnhancements(e: ImageEnhancements): boolean {
  return (
    e.brightness === DEFAULT_ENHANCEMENTS.brightness &&
    e.contrast === DEFAULT_ENHANCEMENTS.contrast &&
    e.sharpness === DEFAULT_ENHANCEMENTS.sharpness &&
    e.exposure === DEFAULT_ENHANCEMENTS.exposure &&
    e.grayscale === DEFAULT_ENHANCEMENTS.grayscale &&
    e.blackAndWhite === DEFAULT_ENHANCEMENTS.blackAndWhite &&
    e.noiseReduction === DEFAULT_ENHANCEMENTS.noiseReduction &&
    e.shadowRemoval === DEFAULT_ENHANCEMENTS.shadowRemoval &&
    e.backgroundCleaning === DEFAULT_ENHANCEMENTS.backgroundCleaning &&
    e.fadedRecovery === DEFAULT_ENHANCEMENTS.fadedRecovery &&
    (e.scalePercent ?? 100) === 100 &&
    !e.resizeWidth &&
    !e.resizeHeight &&
    (!e.cropCorners || isFullFrame(e.cropCorners))
  );
}

/**
 * Applies crop (4-corner perspective warp), resize/scale, noise reduction,
 * faded photo recovery, color adjustments, and sharpening locally in Canvas 2D.
 */
export async function applyEnhancements(
  originalDataUrl: string,
  enhancements: ImageEnhancements
): Promise<string> {
  if (isDefaultEnhancements(enhancements)) {
    return originalDataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      // 1. Perspective / manual crop if corners are specified
      let sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = img.naturalWidth;
      sourceCanvas.height = img.naturalHeight;
      const srcCtx = sourceCanvas.getContext('2d');
      if (!srcCtx) {
        resolve(originalDataUrl);
        return;
      }
      srcCtx.drawImage(img, 0, 0);

      if (enhancements.cropCorners && !isFullFrame(enhancements.cropCorners)) {
        sourceCanvas = perspectiveWarp(sourceCanvas, enhancements.cropCorners);
      }

      // 2. Resize & Scale
      let targetW = enhancements.resizeWidth && enhancements.resizeWidth > 0
        ? enhancements.resizeWidth
        : sourceCanvas.width;
      let targetH = enhancements.resizeHeight && enhancements.resizeHeight > 0
        ? enhancements.resizeHeight
        : sourceCanvas.height;

      const scaleFactor = Math.max(0.25, Math.min(2.0, (enhancements.scalePercent ?? 100) / 100));
      targetW = Math.max(16, Math.round(targetW * scaleFactor));
      targetH = Math.max(16, Math.round(targetH * scaleFactor));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(originalDataUrl);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

      // 3. Noise reduction (3x3 weighted smoothing before sharpening)
      if (enhancements.noiseReduction > 0) {
        applyNoiseReduction(ctx, targetW, targetH, enhancements.noiseReduction / 100);
      }

      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const data = imageData.data;

      let brightness = enhancements.brightness;
      let contrast = enhancements.contrast;
      let sharpness = enhancements.sharpness;
      let shadowRemoval = enhancements.shadowRemoval;
      let backgroundCleaning = enhancements.backgroundCleaning;
      let yellowFix = 0;

      if (enhancements.fadedRecovery !== 'none') {
        const intensity = { light: 0.45, balanced: 0.75, strong: 1.0 }[enhancements.fadedRecovery];
        brightness = Math.min(100, brightness + 16 * intensity);
        contrast = Math.min(100, contrast + 42 * intensity);
        sharpness = Math.min(100, sharpness + 35 * intensity);
        shadowRemoval = Math.min(100, shadowRemoval + 35 * intensity);
        backgroundCleaning = Math.min(100, backgroundCleaning + 35 * intensity);
        yellowFix = intensity;
      }

      // Estimate paper white-point tint if faded recovery is active
      let avgR = 255, avgG = 255, avgB = 255;
      if (yellowFix > 0) {
        let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
        const step = Math.max(4, Math.floor(data.length / 4000) * 4);
        for (let i = 0; i < data.length; i += step) {
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (l > 165) {
            sumR += data[i];
            sumG += data[i + 1];
            sumB += data[i + 2];
            cnt++;
          }
        }
        if (cnt > 20) {
          avgR = sumR / cnt;
          avgG = sumG / cnt;
          avgB = sumB / cnt;
        }
      }

      for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        // Yellowish paper neutralization (white balance correction)
        if (yellowFix > 0) {
          const maxCh = Math.max(avgR, avgG, avgB, 1);
          const gainR = 1 + ((maxCh / Math.max(avgR, 1)) - 1) * yellowFix * 0.85;
          const gainG = 1 + ((maxCh / Math.max(avgG, 1)) - 1) * yellowFix * 0.85;
          const gainB = 1 + ((maxCh / Math.max(avgB, 1)) - 1) * yellowFix * 0.95;
          r = clamp(r * gainR);
          g = clamp(g * gainG);
          b = clamp(b * gainB);
        }

        // Exposure
        if (enhancements.exposure !== 0) {
          const expFactor = enhancements.exposure > 0
            ? 1 + enhancements.exposure / 100
            : 1 + enhancements.exposure / 200;
          r = clamp(r * expFactor);
          g = clamp(g * expFactor);
          b = clamp(b * expFactor);
        }

        // Brightness
        if (brightness !== 0) {
          const delta = (brightness / 100) * 128;
          r = clamp(r + delta);
          g = clamp(g + delta);
          b = clamp(b + delta);
        }

        // Contrast
        if (contrast !== 0) {
          const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
          r = clamp(factor * (r - 128) + 128);
          g = clamp(factor * (g - 128) + 128);
          b = clamp(factor * (b - 128) + 128);
        }

        // Shadow removal: lift dark background shadows while preserving crisp dark ink
        if (shadowRemoval > 0) {
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma > 45 && luma < 165) {
            const lift = (shadowRemoval / 100) * (165 - luma) * 0.45;
            r = clamp(r + lift);
            g = clamp(g + lift);
            b = clamp(b + lift);
          }
        }

        // Background cleaning: push near-white paper pixels to pure white
        if (backgroundCleaning > 0) {
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const threshold = 225 - (backgroundCleaning / 100) * 70;
          if (luma > threshold) {
            const factor = Math.min(1, backgroundCleaning / 100);
            r = clamp(r + (255 - r) * factor * 0.75);
            g = clamp(g + (255 - g) * factor * 0.75);
            b = clamp(b + (255 - b) * factor * 0.75);
          }
        }

        // Grayscale / Black & White
        if (enhancements.grayscale || enhancements.blackAndWhite) {
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          r = g = b = clamp(gray);
        }

        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      }

      if (enhancements.blackAndWhite) {
        applyAdaptiveBlackAndWhite(data, targetW, targetH);
      }

      ctx.putImageData(imageData, 0, 0);

      if (sharpness > 0) {
        applySharpness(ctx, targetW, targetH, sharpness / 100);
      } else if (enhancements.blackAndWhite) {
        // Light crisp edge pass to preserve sharp text edges after adaptive B&W
        applySharpness(ctx, targetW, targetH, 0.25);
      }

      resolve(canvas.toDataURL('image/jpeg', 0.94));
    };
    img.onerror = () => resolve(originalDataUrl);
    img.src = originalDataUrl;
  });
}

function isFullFrame(corners: CropCorners): boolean {
  const [tl, tr, br, bl] = corners;
  const eps = 0.005;
  return (
    Math.abs(tl.x) < eps && Math.abs(tl.y) < eps &&
    Math.abs(tr.x - 1) < eps && Math.abs(tr.y) < eps &&
    Math.abs(br.x - 1) < eps && Math.abs(br.y - 1) < eps &&
    Math.abs(bl.x) < eps && Math.abs(bl.y - 1) < eps
  );
}

/**
 * Warps a quadrilateral region defined by 4 normalized corners [TL, TR, BR, BL]
 * into an axis-aligned rectangular canvas (perspective correction + crop).
 */
function perspectiveWarp(sourceCanvas: HTMLCanvasElement, corners: CropCorners): HTMLCanvasElement {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const [tl, tr, br, bl] = corners.map(p => ({ x: p.x * sw, y: p.y * sh }));

  const widthTop = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const widthBottom = Math.hypot(br.x - bl.x, br.y - bl.y);
  const heightLeft = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const heightRight = Math.hypot(br.x - tr.x, br.y - tr.y);

  const dstW = Math.max(32, Math.round(Math.max(widthTop, widthBottom)));
  const dstH = Math.max(32, Math.round(Math.max(heightLeft, heightRight)));

  const srcCtx = sourceCanvas.getContext('2d');
  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dstCtx = dstCanvas.getContext('2d');
  if (!srcCtx || !dstCtx) return sourceCanvas;

  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;
  const dstImg = dstCtx.createImageData(dstW, dstH);
  const dstData = dstImg.data;

  // Solve 3x3 homography mapping destination rectangle -> source quad
  const H = computeHomography(
    [{ x: 0, y: 0 }, { x: dstW, y: 0 }, { x: dstW, y: dstH }, { x: 0, y: dstH }],
    [tl, tr, br, bl]
  );

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const y1 = Math.min(sh - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const di = (y * dstW + x) * 4;

      for (let c = 0; c < 3; c++) {
        const top = srcData[i00 + c] * (1 - fx) + srcData[i10 + c] * fx;
        const bot = srcData[i01 + c] * (1 - fx) + srcData[i11 + c] * fx;
        dstData[di + c] = clamp(top * (1 - fy) + bot * fy);
      }
      dstData[di + 3] = 255;
    }
  }

  dstCtx.putImageData(dstImg, 0, 0);
  return dstCanvas;
}

function computeHomography(
  src: Array<{ x: number; y: number }>,
  dst: Array<{ x: number; y: number }>
): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear8(A, b);
  return [...h, 1];
}

function solveLinear8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];
    const pivot = M[col][col] || 1e-10;
    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map(row => row[n]);
}

/**
 * Automatic document bounds detection using gradient/edge energy projection.
 */
export async function detectDocumentBounds(dataUrl: string): Promise<CropCorners> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const sampleW = 160;
      const sampleH = Math.max(80, Math.round((img.naturalHeight / img.naturalWidth) * sampleW));
      const canvas = document.createElement('canvas');
      canvas.width = sampleW;
      canvas.height = sampleH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve([{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.05 }, { x: 0.95, y: 0.95 }, { x: 0.05, y: 0.95 }]);
        return;
      }
      ctx.drawImage(img, 0, 0, sampleW, sampleH);
      const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

      // Compute grayscale & border reference color
      const gray = new Float32Array(sampleW * sampleH);
      for (let i = 0; i < sampleW * sampleH; i++) {
        gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      }

      // Compute Sobel-like edge magnitude & find bounding box of strong content/edges
      const colEnergy = new Float32Array(sampleW);
      const rowEnergy = new Float32Array(sampleH);
      let totalEnergy = 0;

      for (let y = 2; y < sampleH - 2; y++) {
        for (let x = 2; x < sampleW - 2; x++) {
          const gx = Math.abs(gray[y * sampleW + (x + 1)] - gray[y * sampleW + (x - 1)]);
          const gy = Math.abs(gray[(y + 1) * sampleW + x] - gray[(y - 1) * sampleW + x]);
          const e = gx + gy;
          if (e > 24) {
            colEnergy[x] += e;
            rowEnergy[y] += e;
            totalEnergy += e;
          }
        }
      }

      if (totalEnergy < 500) {
        resolve([{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }]);
        return;
      }

      // Find outer 2%-98% quantile bounds of edge energy
      const lowThresh = totalEnergy * 0.015;
      const highThresh = totalEnergy * 0.985;

      let acc = 0, minX = 0, maxX = sampleW - 1;
      for (let x = 0; x < sampleW; x++) {
        acc += colEnergy[x];
        if (acc >= lowThresh && minX === 0) minX = x;
        if (acc >= highThresh) { maxX = x; break; }
      }

      acc = 0;
      let minY = 0, maxY = sampleH - 1;
      for (let y = 0; y < sampleH; y++) {
        acc += rowEnergy[y];
        if (acc >= lowThresh && minY === 0) minY = y;
        if (acc >= highThresh) { maxY = y; break; }
      }

      const pad = 0.02;
      const left = Math.max(0, minX / sampleW - pad);
      const right = Math.min(1, maxX / sampleW + pad);
      const top = Math.max(0, minY / sampleH - pad);
      const bottom = Math.min(1, maxY / sampleH + pad);

      if (right - left < 0.25 || bottom - top < 0.25) {
        resolve([{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.05 }, { x: 0.95, y: 0.95 }, { x: 0.05, y: 0.95 }]);
        return;
      }

      resolve([
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ]);
    };
    img.onerror = () => resolve([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
    img.src = dataUrl;
  });
}

function clamp(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/**
 * Adaptive local thresholding (integral-image Bradley-style) optimized for Xerox document B&W:
 * keeps uneven/shadowed backgrounds clean white while preserving thin faded ink and sharp edges.
 */
function applyAdaptiveBlackAndWhite(data: Uint8ClampedArray, w: number, h: number) {
  const n = w * h;
  const integral = new Float64Array(n);

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      rowSum += data[idx * 4];
      integral[idx] = rowSum + (y > 0 ? integral[(y - 1) * w + x] : 0);
    }
  }

  const radius = Math.max(8, Math.min(32, Math.round(Math.min(w, h) * 0.025)));

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(w - 1, x + radius);

      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const a = y1 > 0 && x1 > 0 ? integral[(y1 - 1) * w + (x1 - 1)] : 0;
      const b = y1 > 0 ? integral[(y1 - 1) * w + x2] : 0;
      const c = x1 > 0 ? integral[y2 * w + (x1 - 1)] : 0;
      const d = integral[y2 * w + x2];
      const localMean = (d - b - c + a) / count;

      const idx = (y * w + x) * 4;
      const lum = data[idx];
      // Dark ink relative to neighborhood OR solid dark fill, while clean paper stays white
      const isInk = (lum < localMean * 0.88 && lum < 215) || lum < 95;
      const val = isInk ? 0 : 255;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
    }
  }
}

function applyNoiseReduction(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number) {
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const output = new Uint8ClampedArray(data);
  const blend = Math.min(1, strength);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            sum += data[((y + ky) * w + (x + kx)) * 4 + c];
          }
        }
        const avg = sum / 9;
        output[idx + c] = clamp(data[idx + c] * (1 - blend) + avg * blend);
      }
    }
  }

  imageData.data.set(output);
  ctx.putImageData(imageData, 0, 0);
}

function applySharpness(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const output = new Uint8ClampedArray(data);

  const kernel = [
    0, -amount, 0,
    -amount, 1 + 4 * amount, -amount,
    0, -amount, 0
  ];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const kidx = ((y + ky) * w + (x + kx)) * 4;
            sum += data[kidx + c] * kernel[(ky + 1) * 3 + (kx + 1)];
          }
        }
        output[idx + c] = clamp(sum);
      }
    }
  }

  imageData.data.set(output);
  ctx.putImageData(imageData, 0, 0);
}
