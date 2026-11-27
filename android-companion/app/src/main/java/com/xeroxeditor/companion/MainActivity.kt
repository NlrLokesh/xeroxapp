package com.xeroxeditor.companion

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity

/**
 * Lightweight Android Companion WebView host that bridges the Xerox Editor PWA
 * to Android USB Host APIs (UsbManager) and Android Print Framework (PrintManager).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var usbPrinterManager: UsbPrinterManager

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        usbPrinterManager = UsbPrinterManager(this)
        usbPrinterManager.registerReceiver()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            webViewClient = WebViewClient()
        }

        // Controlled JavaScript Interface matching window.XeroxAndroidBridge in the PWA
        webView.addJavascriptInterface(usbPrinterManager, "XeroxAndroidBridge")
        setContentView(webView)

        // Point to deployed PWA URL or local Vite dev server
        val pwaUrl = intent.getStringExtra("pwa_url") ?: "https://nlrlokesh.github.io/xeroxapp/"
        webView.loadUrl(pwaUrl)
    }

    override fun onDestroy() {
        usbPrinterManager.unregisterReceiver()
        super.onDestroy()
    }
}
