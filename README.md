# Xerox Editor

**Customizable Smart Mobile Xerox Printing PWA**

A mobile-first Progressive Web App for uploading, enhancing, cropping, laying out, and printing documents locally in the browser—with direct WebUSB printing (IEEE 1284 probing + PDF / PostScript / PCL6 / PCL5 spooling), a companion Kotlin Android USB Host bridge, and OS / Android Print Service fallback.

## Workflow

`Home → Edit → Copies → Connect → Print`

- **Home (Upload Workspace)**: Drag & drop or pick multiple images (`JPG`, `JPEG`, `PNG`, `WebP`) and multi-page `PDF`s (rendered locally via `pdfjs-dist`), camera capture, gallery/file manager, drag & button page reordering, page removal, PDF merge export via `pdf-lib`, and collapsible recent documents.
- **Edit (Image Editing Workspace)**: Fixed ~48dvh document preview with a scrollable tool panel below:
  - **Auto Enhance** & **Faded Photo Recovery** (`Light`, `Balanced`, `Strong`) to neutralize yellowed paper, lift shadows, and sharpen faded text.
  - **Crop Tools**: 6 presets (`Free`, `Square`, `Portrait 3:4`, `Landscape 4:3`, `A4`, `Custom`), draggable 4-corner handles & 4 side edges, drag-to-move crop area, automatic document crop, and perspective correction.
  - **Adaptive Black & White** toggle, rotation, resize, scaling, grayscale, brightness, contrast, sharpness, exposure, shadow removal, background cleaning, and noise reduction.
  - **Before/After comparison**, Undo, Redo, and Reset (original image is always preserved).
- **Copies (Print Layout Workspace)**: Fixed ~37.5dvh live sheet preview with:
  - Paper sizes (`A4`, `A3`, `A5`, `Legal`, `Letter`, `Custom` mm), Orientation (`Portrait`, `Landscape`), Copies counter.
  - Smooth animated **Scaling slider** (`50%–150%`, snaps cleanly to `100%`).
  - **3×3 Placement grid** (Top/Middle/Bottom × Left/Center/Right) with visual alignment icons.
  - **Pages per Sheet** visual cards (`1`, `2`, `4`, `6`, `9`, `16`).
  - Print sides (single/double-sided), duplex binding (long/short edge), custom page range, Color / Grayscale / B&W, margins, and collation—respecting detected printer capabilities.
- **Connect (Printer Connection)**:
  - **Direct WebUSB**: Probes USB Printer Class (`0x07`) and Xerox (`VID 0x0924`) devices via IEEE 1284 `GET_DEVICE_ID` and spools **PDF, PostScript, PCL6 (PCL-XL), or PCL5** directly over USB (including Samsung M267x/287x series).
  - **Kotlin Android Companion App (`android-companion/`)**: Uses Android `UsbManager` + `ACTION_USB_PERMISSION`, IEEE 1284 probing, and Android `PrintManager` fallback.
  - **System / Android Print Service**: Works with Xerox Print Service Plugin, Mopria, AirPrint, and OS USB/Wi-Fi drivers.
- **Print (Final Printing)**: Accurate live sheet preview, print summary, downloadable print-ready PDF (`pdf-lib`), and **PRINT NOW** with direct WebUSB spooling, Android bridge printing, or OS print fallback.
- **App Settings**: Dynamic visibility toggles controlling tabs, home sections, upload methods, editing controls (including individual crop presets), print/layout controls, printer options, theme (`Dark` / `Light` / `System`), interface density, defaults, and IndexedDB storage management—all persisted in `localStorage` + `IndexedDB`.

## Live PWA & Mobile Install

Open the deployed app in Chrome on Android:

<https://nlrlokesh.github.io/xeroxapp/>

1. Wait for the page to finish loading (so offline assets and the PDF.js worker are cached).
2. Tap the browser menu (**⋮**) → **Add to Home screen** / **Install app**.
3. Confirm **Install** to launch Xerox Editor as a standalone mobile app.

## Hardware & USB Printing Notes

- **Direct WebUSB (Chrome on Android / Desktop over HTTPS)**: Supports printers that advertise `PDF`, `PS`/`PostScript`, `PCL6`/`PCLXL`, or `PCL5` via IEEE 1284 `CMD:`. The Android OS must not already hold an exclusive claim on the USB printer interface.
- **Samsung M267x / 287x Series**: Reports IEEE 1284 languages including `PCL6`; handled via the built-in PJL + PCL-XL 2.0 binary raster spooler (`src/utils/webUsbPrinter.ts`).
- **Proprietary GDI / SPL Printers**: Use the **Kotlin Android Companion App** (`android-companion/`) or **System / Android Print Service**.

## Development & Build

```bash
npm install      # Install dependencies
npm run dev      # Start local dev server
npm run lint     # Run ESLint (0 warnings allowed)
npm run build    # Type-check & build production PWA into dist/
npm run preview  # Preview production build
```

## Deployment

Pushes to `master` (or `main`) automatically build with `GITHUB_PAGES=true` and deploy to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
