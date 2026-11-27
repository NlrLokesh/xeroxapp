# Xerox Editor

**Customizable Smart Mobile Xerox Printing PWA**

A mobile-first Progressive Web App for uploading, enhancing, cropping, configuring, and printing documents locally in the browser, with a companion Kotlin Android USB Host bridge for direct USB inspection and Android Print Framework integration.

## Workflow

`UPLOAD → CROP & ENHANCE → PRINT SETTINGS → CONNECT PRINTER → PRINT`

## Features

- **Upload Module**: Multiple images (`JPG`, `JPEG`, `PNG`, `WebP`), multi-page `PDF` rendering via `pdfjs-dist`, mobile camera capture, gallery/file manager, drag & button page reordering, page removal, and combining images + PDFs into one merged PDF via `pdf-lib`.
- **Crop & Enhance**: Local Canvas 2D processing with 4-corner manual crop + perspective correction, automatic document edge detection, rotation, resize, image scaling, brightness, contrast, sharpness, exposure, grayscale, B&W, shadow removal, background cleaning, noise reduction, Auto Enhance, original vs enhanced comparison, and undo/redo/reset.
- **Faded Photo Recovery**: One-tap recovery (`Light`, `Balanced`, `Strong`) that neutralizes yellowed paper, lifts shadows, and sharpens faded text.
- **Paper & Print Settings**: `A4`, `A3`, `A5`, `Legal`, `Letter`, `Custom` (mm), Portrait/Landscape, copies, single/double-sided, long/short-edge duplex binding, custom page ranges, scaling (`Actual`, `Fit`, `Custom %`), Color/Grayscale/B&W, pages per sheet (`1`, `2`, `4`), margins, and collation, with printer capability enforcement.
- **Complete App Settings**: 8 expandable categories (`Home Screen`, `Upload`, `Editing`, `Print Settings`, `Printer`, `Appearance`, `Defaults`, `Data & Storage`) that dynamically show/hide controls across the app and persist in `localStorage` + `IndexedDB`.
- **PWA & Offline Support**: Valid PNG manifest icons, Workbox precache (including local PDF.js worker), offline shell, and local IndexedDB storage for recent/temporary documents.

## Hardware & USB Printing Notes

- **Browser WebUSB**: Detects USB Printer Class (`0x07`) and Xerox (`VID 0x0924`) descriptors where supported by Chrome, and honestly warns that browsers alone cannot spool raw PCL/PostScript/GDI print streams over USB.
- **Kotlin Android Companion App (`android-companion/`)**: Uses Android `UsbManager` + `ACTION_USB_PERMISSION`, reads IEEE-1284 `GET_DEVICE_ID` command sets (`CMD:`), allows raw USB bulk transfer only when the printer advertises direct PDF support, and falls back to Android's native `PrintManager` (`PrintFramework`) for universal printer compatibility (Xerox Print Service Plugin, Mopria, etc.).
- **System Print Dialog**: Clean `@media print` sheet formatting + downloadable print-ready PDF via `pdf-lib`.

## Development & Build

```bash
npm install
npm run dev      # Start local dev server
npm run build    # Type-check & build production PWA into dist/
npm run preview  # Preview production build
```
