# Xerox Editor

**Smart Mobile Xerox Printing PWA**

A beautiful, mobile-first Progressive Web App for uploading, enhancing and printing documents with Xerox printers.

## ✨ Features

- 📄 **Upload** — Images (JPG, PNG, WebP) and PDFs
- ✂️ **Crop & Enhance** — Brightness, contrast, sharpness, faded photo recovery, and more — all locally
- 🖨️ **Print Settings** — Paper size, orientation, copies, color mode, duplex, scaling
- 🔌 **Printer Connection** — USB detection, Android companion app support
- ⚙️ **App Settings** — Full control over which features are visible
- 🌙 **Dark/Light Mode** — System-aware theming
- 📲 **PWA** — Installable on Android, works offline

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| React 18 + TypeScript | UI framework |
| Vite | Build tool |
| Tailwind CSS | Styling |
| React Router | Navigation |
| pdf-lib | PDF generation |
| pdfjs-dist | PDF rendering |
| Canvas 2D API | Local image processing |
| localStorage | Settings persistence |
| vite-plugin-pwa | PWA support |

## 🚀 Getting Started

### Prerequisites
- Node.js 18+
- npm 9+

### Development
```bash
git clone https://github.com/NlrLokesh/xeroxapp.git
cd xeroxapp
npm install
npm run dev
```
Open http://localhost:5173

### Build
```bash
npm run build
```

### Preview Build
```bash
npm run preview
```

## 📱 Installing on Android
1. Open in Chrome on Android
2. Tap menu → **Add to Home Screen**
3. App installs as a PWA

## ⚙️ App Settings
Toggle every feature via the Settings page — changes survive refresh and reinstall.

## 🔒 Privacy
- All processing happens locally in-browser
- No documents uploaded automatically
- No paid APIs required

## 📂 Project Structure
```
src/
├── components/layout/     # Header, BottomNav
├── components/preview/    # DocumentPreview
├── contexts/              # DocumentContext, SettingsContext
├── pages/                 # All page components
├── types/index.ts         # TypeScript types
├── utils/helpers.ts
└── utils/imageProcessing.ts
```

## 📜 License
MIT License
