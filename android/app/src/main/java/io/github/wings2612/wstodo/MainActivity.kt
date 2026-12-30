package io.github.wings2612.wstodo

import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.*
import java.io.ByteArrayInputStream

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var store: Store
    private var picker: ValueCallback<Array<Uri>>? = null

    private var pendingPool: ByteArray? = null

    private fun poolResult(status: String) {
        if (!isDestroyed) web.evaluateJavascript("window.poolExportResult?.('$status')", null)
    }

    private fun savePool(text: String) {
        if (pendingPool != null) return
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (bytes.size > 4 * 1024 * 1024) return poolResult("failed")
        pendingPool = bytes
        val create = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, "Ws-To-Do-Tasks.json")
            putExtra(Intent.EXTRA_LOCAL_ONLY, true)
        }
        try { startActivityForResult(create, 44) }
        catch (_: android.content.ActivityNotFoundException) {
            pendingPool = null
            poolResult("failed")
        }
    }

    private var safeArea = "0,0,0,0"
    private fun sendInsets() {
        web.evaluateJavascript("window.wsInsets?.($safeArea)", null)
    }

    @Suppress("DEPRECATION")
    private fun edgeToEdge(container: android.widget.FrameLayout) {
        val decor = window.decorView
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
        } else {
            decor.systemUiVisibility = android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarDividerColor = android.graphics.Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        web.setBackgroundColor(android.graphics.Color.TRANSPARENT)
        container.setOnApplyWindowInsetsListener { view, insets ->
            val edges = if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                val keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom
                // Resize the viewport for the keyboard only. Backgrounds extend under system bars.
                view.setPadding(0,0,0,keyboard)
                listOf(bars.left,bars.top,bars.right,if (keyboard > 0) 0 else bars.bottom)
            } else {
                listOf(insets.systemWindowInsetLeft,insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,insets.systemWindowInsetBottom)
            }
            safeArea = edges.joinToString(",") { (it / resources.displayMetrics.density).toString() }
            sendInsets()
            if (Build.VERSION.SDK_INT >= 30) WindowInsets.CONSUMED else insets.consumeSystemWindowInsets()
        }
    }

    @Suppress("DEPRECATION")
    private fun barIcons(lightTop: Boolean, lightBottom: Boolean) {
        val decor = window.decorView
        if (Build.VERSION.SDK_INT >= 30) {
            val status = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
            val nav = android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(
                (if (lightTop) status else 0) or (if (lightBottom) nav else 0), status or nav)
        } else {
            val status = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            val nav = android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            decor.systemUiVisibility = (decor.systemUiVisibility and (status or nav).inv()) or
                (if (lightTop) status else 0) or (if (lightBottom) nav else 0)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        store = Store(applicationContext)
        web = WebView(this)
        val container = android.widget.FrameLayout(this)
        container.addView(web)
        edgeToEdge(container)
        web.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
            setSupportMultipleWindows(false)
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        web.addJavascriptInterface(store,"WsStorage")
        web.addJavascriptInterface(object {
            @JavascriptInterface fun savePool(text: String) {
                runOnUiThread { this@MainActivity.savePool(text) }
            }
        }, "WsFiles")
        web.addJavascriptInterface(object {
            @JavascriptInterface fun setBarIcons(lightTop: Boolean, lightBottom: Boolean) {
                runOnUiThread { barIcons(lightTop,lightBottom) }
            }
            @JavascriptInterface fun isDark(): Boolean = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
            @JavascriptInterface fun requestPermission() {
                if (Build.VERSION.SDK_INT >= 33 && !Reminders.allowed(this@MainActivity)) {
                    runOnUiThread { requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"),43) }
                }
            }
        },"WsAlerts")
        // Synthetic HTTPS origin, served entirely from APK assets. No HTTP server.
        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) { sendInsets() }
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse {
                val name = req.url.path.orEmpty().removePrefix("/")
                val mime = when(name) {
                    "index.html" -> "text/html"
                    "todo.js","local.js","avatar.js","schedule.js" -> "application/javascript"
                    "todo.css" -> "text/css"
                    "assets/mountains.svg" -> "image/svg+xml"
                    else -> null
                }
                if (mime != null && req.url.scheme=="https" && req.url.authority=="appassets.androidplatform.net")
                    return WebResourceResponse(mime,"UTF-8",assets.open(name))
                return WebResourceResponse("text/plain","UTF-8",403,"Denied",emptyMap(),ByteArrayInputStream(byteArrayOf()))
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                picker?.onReceiveValue(null)
                picker=callback
                val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type=if ("application/json" in params.acceptTypes) "application/json" else "image/*"
                    putExtra(Intent.EXTRA_LOCAL_ONLY,true)
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.mode==FileChooserParams.MODE_OPEN_MULTIPLE)
                }
                try { startActivityForResult(pick,42) }
                catch (_:android.content.ActivityNotFoundException) { picker=null;callback.onReceiveValue(null) }
                return true
            }
        }
        setContentView(container)
        web.loadUrl("https://appassets.androidplatform.net/index.html")
    }

    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request,result,data)
        if (request == 44) {
            val bytes = pendingPool
            pendingPool = null
            val uri = data?.data
            if (result != RESULT_OK) return poolResult("cancel")
            if (bytes == null || uri == null || uri.scheme != "content" || uri.authority == packageName)
                return poolResult("failed")
            Thread {
                val saved = runCatching {
                    requireNotNull(contentResolver.openOutputStream(uri, "wt")).use { it.write(bytes) }
                }.isSuccess
                runOnUiThread { poolResult(if (saved) "ok" else "failed") }
            }.start()
            return
        }
        if (request!=42) return
        val uris = mutableListOf<Uri>()
        if(result==RESULT_OK) {
            data?.data?.let { uris.add(it) }
            data?.clipData?.let { clip ->
                for(i in 0 until minOf(clip.itemCount,50)) clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        }
        val valid=uris.distinct().filter { it.scheme=="content" && it.authority!=packageName }
        picker?.onReceiveValue(if(valid.isEmpty()) null else valid.toTypedArray())
        picker=null
    }
    override fun onRequestPermissionsResult(code:Int, permissions:Array<out String>, results:IntArray) {
        super.onRequestPermissionsResult(code,permissions,results)
        if(code==43 && !Reminders.allowed(this)) {
            web.evaluateJavascript("if(document.getElementById('ws-alert')) document.getElementById('ws-alert').checked=false",null)
            android.widget.Toast.makeText(this,"未允许通知，日程仍会保存",android.widget.Toast.LENGTH_LONG).show()
        }
    }
    override fun onConfigurationChanged(config: Configuration) {
        super.onConfigurationChanged(config)
        web.evaluateJavascript("window.wsResume?.()",null)
    }
    override fun onPause() { web.onPause();super.onPause() }
    override fun onResume() {
        super.onResume()
        web.onResume()
        web.evaluateJavascript("window.wsResume?.()",null)
    }
    @Deprecated("Android WebView navigation")
    override fun onBackPressed() {
        web.evaluateJavascript("window.wsBack?.()") { if(it!="true") moveTaskToBack(true) }
    }
    override fun onDestroy() {
        picker?.onReceiveValue(null)
        web.destroy()
        store.close()
        super.onDestroy()
    }
}
