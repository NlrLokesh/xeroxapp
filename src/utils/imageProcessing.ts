import { ImageEnhancements } from '../types';

/**
 * Applies image enhancements using HTML Canvas 2D API.
 * All processing is done locally in the browser.
 */
export async function applyEnhancements(
  originalDataUrl: string,
  enhancements: ImageEnhancements
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(originalDataUrl); return; }

      ctx.drawImage(img, 0, 0);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;

      // Apply faded recovery preset first
      let brightness = enhancements.brightness;
      let contrast = enhancements.contrast;
      let sharpness = enhancements.sharpness;
      let shadowRemoval = enhancements.shadowRemoval;
      let backgroundCleaning = enhancements.backgroundCleaning;

      if (enhancements.fadedRecovery !== 'none') {
        const intensity = { light: 0.4, balanced: 0.7, strong: 1.0 }[enhancements.fadedRecovery];
        brightness = Math.min(100, brightness + 20 * intensity);
        contrast = Math.min(100, contrast + 40 * intensity);
        sharpness = Math.min(100, sharpness + 30 * intensity);
        shadowRemoval = Math.min(100, shadowRemoval + 30 * intensity);
        backgroundCleaning = Math.min(100, backgroundCleaning + 25 * intensity);
      }

      // Process each pixel
      for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        // Exposure (gamma correction approach)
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

        // Shadow removal: lighten very dark pixels (shadows)
        if (shadowRemoval > 0) {
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma < 128) {
            const lift = (shadowRemoval / 100) * (128 - luma) * 0.5;
            r = clamp(r + lift);
            g = clamp(g + lift);
            b = clamp(b + lift);
          }
        }

        // Background cleaning: push near-white pixels to pure white
        if (backgroundCleaning > 0) {
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const threshold = 128 + (backgroundCleaning / 100) * 100;
          if (luma > threshold) {
            const factor = Math.min(1, (backgroundCleaning / 100));
            r = clamp(r + (255 - r) * factor * 0.6);
            g = clamp(g + (255 - g) * factor * 0.6);
            b = clamp(b + (255 - b) * factor * 0.6);
          }
        }

        // Noise reduction: simple box-blur-like averaging (applied separately below)

        // Grayscale
        if (enhancements.grayscale || enhancements.blackAndWhite) {
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          r = g = b = enhancements.blackAndWhite ? (gray > 128 ? 255 : 0) : gray;
        }

        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      }

      ctx.putImageData(imageData, 0, 0);

      // Sharpness using unsharp mask approach
      if (sharpness > 0) {
        applySharpness(ctx, canvas.width, canvas.height, sharpness / 100);
      }

      resolve(canvas.toDataURL('image/jpeg', 0.95));
    };
    img.onerror = () => resolve(originalDataUrl);
    img.src = originalDataUrl;
  });
}

function clamp(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function applySharpness(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  // Simple sharpening kernel
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const output = new Uint8ClampedArray(data);

  const kernel = [
    0, -amount,     0,
    -amount, 1 + 4 * amount, -amount,
    0, -amount,     0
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
