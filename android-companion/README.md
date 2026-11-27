# Xerox Editor — Android USB Companion

Lightweight Kotlin Android companion host using Android USB Host APIs (`UsbManager`) and Android Print Framework (`PrintManager`).

## How it works

1. Hosts the **Xerox Editor PWA** in an Android `WebView` with a controlled `@JavascriptInterface` (`window.XeroxAndroidBridge`).
2. Uses `UsbManager` + `ACTION_USB_PERMISSION` to discover connected USB Printer Class (`0x07`) and Xerox (`VID 0x0924`) devices.
3. Queries the printer's **IEEE-1284 Device ID** (`GET_DEVICE_ID`, `bmRequestType = 0xA1, bRequest = 0x00`) to inspect the actual `CMD` / `COMMAND SET` languages before attempting direct USB bulk printing.
4. If the printer does **not** advertise direct PDF input over USB (e.g., PCL6, GDI, PostScript-only), it disables raw USB PDF spooling and automatically offers **Android Print Framework (`PrintManager`)** as the reliable fallback (works with Xerox Print Service Plugin, Mopria, and OS drivers).

## Setup in Android Studio

1. Create a new Empty Activity Kotlin project (`minSdk 26`, `targetSdk 34`).
2. Copy `AndroidManifest.xml`, `MainActivity.kt`, and `UsbPrinterManager.kt` into `app/src/main/`.
3. Add `res/xml/device_filter.xml` with `<usb-device class="7" />` and `<usb-device vendor-id="2340" />` (`0x0924`).
4. Build and install on an Android device with USB OTG support.
