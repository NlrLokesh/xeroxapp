package com.xeroxeditor.companion

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.util.Base64
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets

/**
 * Implements Android USB Host inspection (IEEE 1284 Device ID + PDL command set parsing),
 * USB bulk transfer printing ONLY for printers reporting PDF/PostScript/PCLm/PWG,
 * and Android PrintManager fallback for all other printers (GDI/PCL/Mopria/Xerox Plugin).
 */
class UsbPrinterManager(private val context: Context) {

    private val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
    private val actionUsbPermission = "com.xeroxeditor.companion.USB_PERMISSION"

    @Volatile
    private var cancelRequested = false

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
            if (intent.action == actionUsbPermission) {
                // Permission result handled; PWA can re-query getConnectedUsbPrinters()
            }
        }
    }

    fun registerReceiver() {
        val filter = IntentFilter(actionUsbPermission)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(usbReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(usbReceiver, filter)
        }
    }

    fun unregisterReceiver() {
        try {
            context.unregisterReceiver(usbReceiver)
        } catch (_: Exception) {
        }
    }

    @JavascriptInterface
    fun isAvailable(): Boolean = true

    @JavascriptInterface
    fun getConnectedUsbPrinters(): String {
        val arr = JSONArray()
        for ((_, device) in usbManager.deviceList) {
            if (findPrinterInterface(device) != null || device.vendorId == 0x0924) {
                arr.put(buildPrinterJson(device, probeIeee1284 = usbManager.hasPermission(device)))
            }
        }
        return arr.toString()
    }

    @JavascriptInterface
    fun requestUsbPermission(deviceId: String): Boolean {
        val device = findDeviceById(deviceId) ?: return false
        if (usbManager.hasPermission(device)) return true
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val pendingIntent = PendingIntent.getBroadcast(context, 0, Intent(actionUsbPermission), flags)
        usbManager.requestPermission(device, pendingIntent)
        return false
    }

    @JavascriptInterface
    fun probePrinterProtocol(deviceId: String): String {
        val device = findDeviceById(deviceId) ?: return JSONObject().toString()
        return buildPrinterJson(device, probeIeee1284 = usbManager.hasPermission(device)).toString()
    }

    @JavascriptInterface
    fun testConnection(deviceId: String): String {
        val device = findDeviceById(deviceId)
            ?: return JSONObject().put("ok", false).put("message", "USB device disconnected.").toString()

        if (!usbManager.hasPermission(device)) {
            return JSONObject().put("ok", false).put("message", "USB permission not granted.").toString()
        }

        val iface = findPrinterInterface(device)
            ?: return JSONObject().put("ok", false).put("message", "No USB Printer Class (0x07) interface found.").toString()

        val conn = usbManager.openDevice(device)
            ?: return JSONObject().put("ok", false).put("message", "Failed to open USB device.").toString()

        return try {
            val claimed = conn.claimInterface(iface, true)
            val idStr = readIeee1284DeviceId(conn, iface.id)
            conn.releaseInterface(iface)
            JSONObject()
                .put("ok", claimed)
                .put("message", if (claimed) "USB interface claimed. IEEE-1284: ${idStr ?: "No response"}" else "Could not claim interface.")
                .toString()
        } finally {
            conn.close()
        }
    }

    @JavascriptInterface
    fun printPdfBase64(deviceId: String, base64Pdf: String, jobOptionsJson: String): String {
        cancelRequested = false
        val device = findDeviceById(deviceId)
            ?: return JSONObject().put("ok", false).put("message", "Printer not connected.").toString()

        if (!usbManager.hasPermission(device)) {
            return JSONObject().put("ok", false).put("message", "Android USB permission required.").toString()
        }

        val iface = findPrinterInterface(device)
            ?: return JSONObject().put("ok", false).put("message", "Device has no USB Printer Class interface.").toString()

        val conn = usbManager.openDevice(device)
            ?: return JSONObject().put("ok", false).put("message", "Cannot open USB connection.").toString()

        return try {
            val ieeeId = readIeee1284DeviceId(conn, iface.id)
            val langs = parseCommandSet(ieeeId)
            val supportsDirectPdf = langs.any { it.equals("PDF", true) || it.equals("POSTSCRIPT", true) }

            if (!supportsDirectPdf) {
                return JSONObject()
                    .put("ok", false)
                    .put("message", "Printer reports languages [${langs.joinToString()}] and does not advertise raw PDF over USB. Use Android Print Framework fallback.")
                    .toString()
            }

            if (!conn.claimInterface(iface, true)) {
                return JSONObject().put("ok", false).put("message", "Could not claim USB printer interface.").toString()
            }

            val outEp = findBulkOutEndpoint(iface)
            if (outEp == null) {
                conn.releaseInterface(iface)
                return JSONObject().put("ok", false).put("message", "No USB bulk OUT endpoint available.").toString()
            }

            val pdfBytes = Base64.decode(base64Pdf, Base64.DEFAULT)
            var offset = 0
            val chunkSize = outEp.maxPacketSize.coerceAtLeast(512)

            while (offset < pdfBytes.size) {
                if (cancelRequested) {
                    conn.releaseInterface(iface)
                    return JSONObject().put("ok", false).put("message", "Print job cancelled by user.").toString()
                }
                val len = minOf(chunkSize, pdfBytes.size - offset)
                val slice = pdfBytes.copyOfRange(offset, offset + len)
                val sent = conn.bulkTransfer(outEp, slice, len, 5000)
                if (sent < 0) {
                    conn.releaseInterface(iface)
                    return JSONObject().put("ok", false).put("message", "USB bulk transfer failed at byte $offset.").toString()
                }
                offset += sent
            }

            conn.releaseInterface(iface)
            JSONObject().put("ok", true).put("message", "Sent ${pdfBytes.size} bytes to ${device.productName ?: "USB Printer"}.").toString()
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("message", e.message ?: "USB print error").toString()
        } finally {
            conn.close()
        }
    }

    @JavascriptInterface
    fun printViaAndroidPrintFramework(base64Pdf: String, jobName: String): String {
        return try {
            val pdfBytes = Base64.decode(base64Pdf, Base64.DEFAULT)
            val printManager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager

            val adapter = object : PrintDocumentAdapter() {
                override fun onLayout(
                    oldAttributes: PrintAttributes?,
                    newAttributes: PrintAttributes,
                    cancellationSignal: CancellationSignal?,
                    callback: LayoutResultCallback,
                    extras: Bundle?
                ) {
                    if (cancellationSignal?.isCanceled == true) {
                        callback.onLayoutCancelled()
                        return
                    }
                    val info = PrintDocumentInfo.Builder("$jobName.pdf")
                        .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                        .build()
                    callback.onLayoutFinished(info, true)
                }

                override fun onWrite(
                    pages: Array<PageRange>,
                    destination: ParcelFileDescriptor,
                    cancellationSignal: CancellationSignal?,
                    callback: WriteResultCallback
                ) {
                    try {
                        FileOutputStream(destination.fileDescriptor).use { out ->
                            out.write(pdfBytes)
                        }
                        callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                    } catch (e: Exception) {
                        callback.onWriteFailed(e.message)
                    }
                }
            }

            (context as? android.app.Activity)?.runOnUiThread {
                printManager.print(jobName, adapter, null)
            }
            JSONObject().put("ok", true).put("message", "Android Print Framework opened.").toString()
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("message", e.message ?: "Android Print failed").toString()
        }
    }

    @JavascriptInterface
    fun cancelActiveJob(): Boolean {
        cancelRequested = true
        return true
    }

    private fun findDeviceById(deviceId: String): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { "android-usb-${it.vendorId}-${it.productId}" == deviceId }
    }

    private fun findPrinterInterface(device: UsbDevice): UsbInterface? {
        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            if (iface.interfaceClass == UsbConstants.USB_CLASS_PRINTER) return iface
        }
        return null
    }

    private fun findBulkOutEndpoint(iface: UsbInterface): UsbEndpoint? {
        for (i in 0 until iface.endpointCount) {
            val ep = iface.getEndpoint(i)
            if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK && ep.direction == UsbConstants.USB_DIR_OUT) {
                return ep
            }
        }
        return null
    }

    private fun readIeee1284DeviceId(conn: UsbDeviceConnection, interfaceIndex: Int): String? {
        val buf = ByteArray(1024)
        // USB Printer Class GET_DEVICE_ID request (bmRequestType=0xA1, bRequest=0x00)
        val len = conn.controlTransfer(0xA1, 0x00, 0, interfaceIndex, buf, buf.size, 2000)
        if (len <= 2) return null
        return String(buf, 2, len - 2, StandardCharsets.UTF_8).trim()
    }

    private fun parseCommandSet(ieeeId: String?): List<String> {
        if (ieeeId.isNullOrBlank()) return listOf("Unknown")
        val regex = Regex("(?:CMD|COMMAND SET):([^;]+)", RegexOption.IGNORE_CASE)
        val match = regex.find(ieeeId) ?: return listOf("Unknown")
        return match.groupValues[1].split(",").map { it.trim() }.filter { it.isNotEmpty() }
    }

    private fun buildPrinterJson(device: UsbDevice, probeIeee1284: Boolean): JSONObject {
        val hasPermission = usbManager.hasPermission(device)
        val iface = findPrinterInterface(device)
        var ieeeId: String? = null
        if (probeIeee1284 && hasPermission && iface != null) {
            usbManager.openDevice(device)?.let { conn ->
                try {
                    ieeeId = readIeee1284DeviceId(conn, iface.id)
                } finally {
                    conn.close()
                }
            }
        }

        val langs = parseCommandSet(ieeeId)
        val directPdf = langs.any { it.equals("PDF", true) }

        val status = when {
            !hasPermission -> "permission-required"
            iface == null -> "unsupported"
            directPdf -> "ready"
            else -> "detected"
        }

        val warning = when {
            !hasPermission -> "Tap to grant Android USB Host permission before probing capabilities."
            iface == null -> "Device does not expose USB Printer Class (0x07)."
            !directPdf -> "Printer IEEE-1284 command set: [${langs.joinToString()}]. Raw USB PDF spooling is disabled unless printer supports PDF; use Android Print Framework fallback."
            else -> null
        }

        val caps = JSONObject()
            .put("supportsColor", JSONObject.NULL)
            .put("supportsDuplex", JSONObject.NULL)
            .put("supportedPaperSizes", JSONArray())
            .put("maxCopies", 99)
            .put("supportedPagesPerSheet", JSONArray(listOf(1, 2, 4)))
            .put("supportedLanguages", JSONArray(langs))

        return JSONObject()
            .put("id", "android-usb-${device.vendorId}-${device.productId}")
            .put("name", "${device.manufacturerName ?: "USB"} ${device.productName ?: "Printer"}".trim())
            .put("manufacturer", device.manufacturerName ?: "Unknown")
            .put("model", device.productName ?: "PID 0x${device.productId.toString(16)}")
            .put("vendorId", device.vendorId)
            .put("productId", device.productId)
            .put("connectionType", "android-usb")
            .put("status", status)
            .put("directUsbPrintSupported", directPdf)
            .put("compatibilityWarning", warning ?: JSONObject.NULL)
            .put("ieee1284Id", ieeeId ?: JSONObject.NULL)
            .put("capabilities", caps)
    }
}
