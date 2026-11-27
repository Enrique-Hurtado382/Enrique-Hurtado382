package com.timon.app.service

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Path
import android.graphics.Rect
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.timon.app.logic.AppMatcher
import com.timon.app.logic.Direction
import com.timon.app.logic.InstalledApp
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/** Toques, deslizamientos y escritura sobre cualquier app. */
class Actions(
    private val service: AccessibilityService,
    private val reader: ScreenReader,
    /** Para que la burbuja no intercepte los gestos que inyectamos. */
    private val passThrough: (Boolean) -> Unit,
) {
    private var appsCache: List<InstalledApp> = emptyList()
    private var appsCacheAt = 0L

    // ----- Gestos -----

    private suspend fun dispatch(path: Path, durationMs: Long, startDelay: Long = 0): Boolean {
        passThrough(true)
        try {
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, startDelay, durationMs))
                .build()
            return suspendCancellableCoroutine { cont ->
                val ok = service.dispatchGesture(gesture, object : AccessibilityService.GestureResultCallback() {
                    override fun onCompleted(gestureDescription: GestureDescription?) { if (cont.isActive) cont.resume(true) }
                    override fun onCancelled(gestureDescription: GestureDescription?) { if (cont.isActive) cont.resume(false) }
                }, null)
                if (!ok && cont.isActive) cont.resume(false)
            }
        } finally {
            passThrough(false)
        }
    }

    suspend fun tapAt(x: Int, y: Int): Boolean = dispatch(Path().apply { moveTo(x.toFloat(), y.toFloat()) }, 60)

    suspend fun longPressAt(x: Int, y: Int): Boolean = dispatch(Path().apply { moveTo(x.toFloat(), y.toFloat()) }, 750)

    suspend fun doubleTapCenter(): Boolean {
        val (w, h) = reader.screenSize()
        val ok = tapAt(w / 2, h / 2)
        delay(90)
        return ok && tapAt(w / 2, h / 2)
    }

    suspend fun tapCenter(): Boolean {
        val (w, h) = reader.screenSize()
        return tapAt(w / 2, (h * 0.45).toInt())
    }

    /**
     * Desliza el dedo. UP = el dedo sube (en TikTok, Reels o Shorts pasa al siguiente vídeo;
     * en una página, baja el contenido).
     */
    suspend fun swipe(direction: Direction, long: Boolean = true): Boolean {
        val (w, h) = reader.screenSize()
        val cx = w / 2f
        val cy = h / 2f
        val dy = h * (if (long) 0.24f else 0.16f)
        val dx = w * 0.32f
        val p = Path()
        when (direction) {
            Direction.UP -> { p.moveTo(cx, cy + dy); p.lineTo(cx, cy - dy) }
            Direction.DOWN -> { p.moveTo(cx, cy - dy); p.lineTo(cx, cy + dy) }
            Direction.LEFT -> { p.moveTo(cx + dx, cy); p.lineTo(cx - dx, cy) }
            Direction.RIGHT -> { p.moveTo(cx - dx, cy); p.lineTo(cx + dx, cy) }
        }
        return dispatch(p, if (long) 260 else 320)
    }

    /** Toca un punto dado en milésimas (0..1000) de la zona [frame] de la pantalla. */
    suspend fun tapPoint(frame: com.timon.app.logic.Box, x: Int, y: Int): Boolean {
        val px = frame.left + frame.width * x / 1000
        val py = frame.top + frame.height * y / 1000
        return tapAt(px, py)
    }

    /**
     * Avanza una "pantalla" en una lista o página. Devuelve false si Android dice que ya no hay más.
     * En páginas web usa el desplazamiento del navegador; si no responde, desliza el dedo.
     */
    suspend fun scrollForward(target: AccessibilityNodeInfo?, web: Boolean): Boolean {
        val node = target?.takeIf { it.isScrollable }
            ?: (if (web) reader.webRoot()?.let { scrollableIn(it) } else null)
            ?: largestScrollable()
        if (node != null) {
            runCatching { node.refresh() }
            if (node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return true
            if (!web) return false
        }
        swipe(Direction.UP, long = true)
        return true
    }

    private fun scrollableIn(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (root.isScrollable) return root
        var best: AccessibilityNodeInfo? = null
        var bestArea = 0
        fun walk(x: AccessibilityNodeInfo, depth: Int) {
            if (depth > 12) return
            if (x.isScrollable) {
                val r = Rect().also { x.getBoundsInScreen(it) }
                if (r.width() * r.height() > bestArea) { best = x; bestArea = r.width() * r.height() }
            }
            for (i in 0 until x.childCount) x.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        return best ?: root.parent?.takeIf { it.isScrollable }
    }

    // ----- Nodos -----

    private fun center(n: AccessibilityNodeInfo): Pair<Int, Int> {
        val r = Rect().also { n.getBoundsInScreen(it) }
        return r.centerX() to r.centerY()
    }

    suspend fun tap(n: AccessibilityNodeInfo): Boolean {
        runCatching { n.refresh() }
        var target: AccessibilityNodeInfo? = n
        var depth = 0
        while (target != null && !target.isClickable && depth < 4) { target = target.parent; depth++ }
        if (target != null && target.isClickable && target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        val (x, y) = center(n)
        return tapAt(x, y)
    }

    suspend fun longPress(n: AccessibilityNodeInfo): Boolean {
        if (n.isLongClickable && n.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)) return true
        val (x, y) = center(n)
        return longPressAt(x, y)
    }

    sealed interface TypeResult {
        data object Ok : TypeResult
        data object Password : TypeResult
        data object NotEditable : TypeResult
    }

    /** Escribe texto. Se niega a escribir en campos de contraseña. */
    suspend fun type(n: AccessibilityNodeInfo, text: String, enter: Boolean): TypeResult {
        runCatching { n.refresh() }
        if (n.isPassword) return TypeResult.Password
        if (!n.isEditable) {
            // A veces el campo real aparece al tocar el elemento.
            tap(n)
            delay(500)
            val focused = service.rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            if (focused == null || !focused.isEditable) return TypeResult.NotEditable
            return type(focused, text, enter)
        }
        if (!n.isFocused) {
            n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            n.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            delay(200)
        }
        val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
        if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return TypeResult.NotEditable
        if (enter) {
            delay(250)
            pressEnter(n)
        }
        return TypeResult.Ok
    }

    /** Envía "Enter" desde el teclado (Android 11+). Devuelve false si no se pudo. */
    fun pressEnter(n: AccessibilityNodeInfo): Boolean {
        if (Build.VERSION.SDK_INT >= 30) {
            runCatching { n.refresh() }
            val id = AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id
            if (n.performAction(id)) return true
            service.rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.let { if (it.performAction(id)) return true }
        }
        return false
    }

    /** Desplaza una lista. Sin lista concreta, busca la más grande o desliza el dedo. */
    suspend fun scroll(n: AccessibilityNodeInfo?, direction: Direction): Boolean {
        val action = if (direction == Direction.UP || direction == Direction.LEFT) {
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        } else {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        }
        val target = n?.takeIf { it.isScrollable } ?: largestScrollable()
        if (target != null && target.performAction(action)) return true
        // Desplazar hacia abajo = el dedo sube.
        return swipe(if (direction == Direction.DOWN) Direction.UP else if (direction == Direction.UP) Direction.DOWN else direction, long = false)
    }

    private fun largestScrollable(): AccessibilityNodeInfo? {
        val root = service.rootInActiveWindow ?: return null
        var best: AccessibilityNodeInfo? = null
        var bestArea = 0
        fun walk(x: AccessibilityNodeInfo, depth: Int) {
            if (depth > 40) return
            if (x.isScrollable && x.isVisibleToUser) {
                val r = Rect().also { x.getBoundsInScreen(it) }
                val area = r.width() * r.height()
                if (area > bestArea) { best = x; bestArea = area }
            }
            for (i in 0 until x.childCount) x.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        return best
    }

    // ----- Sistema -----

    fun global(action: Int): Boolean = service.performGlobalAction(action)

    fun back() = global(AccessibilityService.GLOBAL_ACTION_BACK)
    fun home() = global(AccessibilityService.GLOBAL_ACTION_HOME)
    fun recents() = global(AccessibilityService.GLOBAL_ACTION_RECENTS)
    fun notifications() = global(AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS)
    fun screenshot() = Build.VERSION.SDK_INT >= 28 && global(AccessibilityService.GLOBAL_ACTION_TAKE_SCREENSHOT)

    fun volume(up: Boolean) {
        val am = service.getSystemService(AudioManager::class.java)
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, if (up) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
    }

    fun mediaPlayPause() {
        val am = service.getSystemService(AudioManager::class.java)
        val now = SystemClock.uptimeMillis()
        am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0))
        am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 0))
    }

    // ----- Apps -----

    fun installedApps(): List<InstalledApp> {
        val now = SystemClock.elapsedRealtime()
        if (appsCache.isNotEmpty() && now - appsCacheAt < 60_000) return appsCache
        val pm = service.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val list = if (Build.VERSION.SDK_INT >= 33) {
            pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(intent, 0)
        }
        appsCache = list.map { InstalledApp(it.loadLabel(pm).toString(), it.activityInfo.packageName) }
            .distinctBy { it.packageName }
            .filter { it.packageName != service.packageName }
        appsCacheAt = now
        return appsCache
    }

    fun labelOf(pkg: String?): String? {
        if (pkg == null) return null
        installedApps().firstOrNull { it.packageName == pkg }?.let { return it.label }
        return runCatching { service.packageManager.getApplicationLabel(service.packageManager.getApplicationInfo(pkg, 0)).toString() }.getOrNull()
    }

    fun findApp(name: String): InstalledApp? {
        val n = com.timon.app.logic.Text.normalize(name)
        if (n == "navegador" || n == "el navegador" || n == "internet") defaultBrowser()?.let { return it }
        return AppMatcher.find(name, installedApps())
    }

    private fun defaultBrowser(): InstalledApp? {
        val pm = service.packageManager
        val info = pm.resolveActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com")), PackageManager.MATCH_DEFAULT_ONLY)
            ?: return null
        val pkg = info.activityInfo?.packageName ?: return null
        if (pkg == "android") return null // selector de apps
        return InstalledApp(info.loadLabel(pm).toString(), pkg)
    }

    fun launch(app: InstalledApp): Boolean {
        val intent = service.packageManager.getLaunchIntentForPackage(app.packageName) ?: return false
        return start(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
    }

    /** Abre una URL en el navegador, reutilizando la misma pestaña en Chrome. */
    fun openUrl(url: String): Boolean {
        val i = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("com.android.browser.application_id", service.packageName)
        return start(i)
    }

    fun start(intent: Intent): Boolean = try {
        service.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }
}
