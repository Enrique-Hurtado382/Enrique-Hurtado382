package com.timon.app.service

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import com.timon.app.logic.Box
import com.timon.app.logic.ScreenSnapshot
import com.timon.app.logic.SearchHit
import com.timon.app.logic.Text
import com.timon.app.logic.UiElement

/**
 * Una captura de pantalla "en texto" y los nodos reales para poder actuar sobre ellos.
 * [windowId] y [frame] dicen qué ventana es la app activa (para hacerle una captura de imagen).
 */
class Capture(
    val snapshot: ScreenSnapshot,
    val nodes: Map<Int, AccessibilityNodeInfo>,
    val windowId: Int? = null,
    val frame: Box = Box(0, 0, snapshot.width, snapshot.height),
)

class ScreenReader(private val service: AccessibilityService, private val appLabel: (String?) -> String?) {

    fun screenSize(): Pair<Int, Int> {
        val wm = service.getSystemService(android.view.WindowManager::class.java)
        return if (android.os.Build.VERSION.SDK_INT >= 30) {
            val b = wm.currentWindowMetrics.bounds
            b.width() to b.height()
        } else {
            val m = android.util.DisplayMetrics()
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(m)
            m.widthPixels to m.heightPixels
        }
    }

    private fun activeWindow(windows: List<AccessibilityWindowInfo>): AccessibilityWindowInfo? =
        windows.firstOrNull { it.isActive && it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            ?: windows.firstOrNull { it.isFocused && it.type == AccessibilityWindowInfo.TYPE_APPLICATION }

    /** Raíces a leer: la ventana activa y los diálogos grandes del sistema (huella, bloqueo). */
    private fun roots(): List<AccessibilityNodeInfo> {
        val (_, h) = screenSize()
        val result = mutableListOf<AccessibilityNodeInfo>()
        val windows = runCatching { service.windows }.getOrNull().orEmpty()
        val active = activeWindow(windows)
        active?.root?.let { result += it }
        for (w in windows) {
            if (w.type != AccessibilityWindowInfo.TYPE_SYSTEM) continue
            val r = Rect().also { w.getBoundsInScreen(it) }
            if (r.height() > h * 0.3) w.root?.let { result += it }
        }
        if (result.isEmpty()) service.rootInActiveWindow?.let { result += it }
        return result
    }

    fun activePackage(): String? = roots().firstOrNull()?.packageName?.toString()

    /**
     * Lee los elementos visibles. Los nodos tocables sin texto propio toman el texto de sus hijos
     * (así "botón [Enviar]" aparece una sola vez). Nunca se copia el texto de un campo de contraseña.
     */
    fun capture(maxElements: Int = 150): Capture {
        val (w, h) = screenSize()
        val elements = mutableListOf<UiElement>()
        val nodes = HashMap<Int, AccessibilityNodeInfo>()
        val rootList = roots()
        val pkg = rootList.firstOrNull()?.packageName?.toString()

        fun emit(n: AccessibilityNodeInfo, label: String?) {
            if (elements.size >= maxElements) return
            val r = Rect().also { n.getBoundsInScreen(it) }
            if (r.width() <= 1 || r.height() <= 1) return
            val id = elements.size + 1
            val password = n.isPassword
            elements += UiElement(
                id = id,
                className = n.className?.toString().orEmpty(),
                text = if (password) null else label,
                description = if (password) null else n.contentDescription?.toString()?.takeIf { it != label },
                hint = n.hintText?.toString(),
                viewId = n.viewIdResourceName,
                clickable = n.isClickable,
                longClickable = n.isLongClickable,
                editable = n.isEditable,
                scrollable = n.isScrollable,
                checkable = n.isCheckable,
                checked = @Suppress("DEPRECATION") n.isChecked,
                focused = n.isFocused,
                selected = n.isSelected,
                password = password,
                bounds = Box(r.left, r.top, r.right, r.bottom),
                packageName = n.packageName?.toString(),
            )
            nodes[id] = n
        }

        fun visit(n: AccessibilityNodeInfo, depth: Int, absorbedByParent: Boolean) {
            if (depth > 45 || elements.size >= maxElements) return
            if (!n.isVisibleToUser) return
            val own = if (n.isPassword) null else (n.text?.toString() ?: n.contentDescription?.toString())?.trim()?.takeIf { it.isNotEmpty() }
            val actionable = n.isClickable || n.isLongClickable || n.isEditable || n.isCheckable || n.isScrollable
            var absorbChildren = false
            if (actionable) {
                val label = own ?: if (!n.isScrollable && !n.isEditable) childText(n, 100) else null
                emit(n, label)
                absorbChildren = own == null && label != null
            } else if (own != null && !absorbedByParent) {
                emit(n, own)
            }
            for (i in 0 until n.childCount) {
                val c = n.getChild(i) ?: continue
                visit(c, depth + 1, absorbedByParent || absorbChildren)
            }
        }
        rootList.forEach { visit(it, 0, false) }

        val win = activeWindow(runCatching { service.windows }.getOrNull().orEmpty())
        val frame = win?.let { Rect().also { r -> it.getBoundsInScreen(r) } }?.takeIf { it.width() > 0 && it.height() > 0 }
        return Capture(
            ScreenSnapshot(pkg, appLabel(pkg), w, h, elements), nodes, win?.id,
            frame?.let { Box(it.left, it.top, it.right, it.bottom) } ?: Box(0, 0, w, h),
        )
    }

    /** Texto de los descendientes (sin contraseñas), para etiquetar un botón sin texto propio. */
    private fun childText(n: AccessibilityNodeInfo, max: Int): String? {
        val sb = StringBuilder()
        fun walk(x: AccessibilityNodeInfo, depth: Int) {
            if (depth > 6 || sb.length >= max) return
            for (i in 0 until x.childCount) {
                val c = x.getChild(i) ?: continue
                if (!c.isPassword && c.isVisibleToUser) {
                    val t = (c.text?.toString() ?: c.contentDescription?.toString())?.trim()
                    if (!t.isNullOrEmpty()) { if (sb.isNotEmpty()) sb.append(" · "); sb.append(t) }
                }
                walk(c, depth + 1)
            }
        }
        walk(n, 0)
        return sb.toString().takeIf { it.isNotBlank() }?.let { Text.truncate(it, max) }
    }

    /** Todo el texto visible ahora mismo (sin contraseñas), sin agrupar por botones. Para "leer_todo" en apps. */
    fun visibleText(): String {
        val seen = LinkedHashSet<String>()
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (depth > 50 || !n.isVisibleToUser) return
            if (!n.isPassword) {
                val t = n.text?.toString()?.trim().orEmpty().ifEmpty { n.contentDescription?.toString()?.trim().orEmpty() }
                if (t.length >= 2) seen += t
            }
            for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        roots().take(1).forEach { walk(it, 0) }
        return seen.joinToString("\n")
    }

    // ----- Lectura de páginas web (modo investigación) -----

    private fun findWebView(n: AccessibilityNodeInfo, depth: Int = 0): AccessibilityNodeInfo? {
        if (depth > 30) return null
        if (n.className?.toString() == "android.webkit.WebView") return n
        for (i in 0 until n.childCount) {
            val c = n.getChild(i) ?: continue
            findWebView(c, depth + 1)?.let { return it }
        }
        return null
    }

    fun browserRoot(): AccessibilityNodeInfo? = roots().firstOrNull()

    fun webRoot(): AccessibilityNodeInfo? = browserRoot()?.let { findWebView(it) ?: it }

    /** Todo el texto de la página, también lo que está fuera de la pantalla, sin contraseñas. */
    fun pageText(maxChars: Int = 14_000): String {
        val root = webRoot() ?: return ""
        val seen = LinkedHashSet<String>()
        var total = 0
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (depth > 60 || total >= maxChars) return
            if (!n.isPassword) {
                val t = n.text?.toString()?.trim().orEmpty().ifEmpty { n.contentDescription?.toString()?.trim().orEmpty() }
                if (t.length >= 3 && seen.add(t)) total += t.length + 1
            }
            for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        // Quitamos fragmentos que son parte de otros más largos (Chrome repite texto en nodos padre e hijo).
        val list = seen.toList()
        return list.filter { t -> t.length > 60 || list.none { o -> o !== t && o.length > t.length && o.contains(t) } }
            .joinToString("\n")
            .take(maxChars)
    }

    /**
     * Enlaces de la página de resultados. Chrome guarda la dirección de cada enlace en los
     * "extras" del nodo; aceptamos cualquier extra que sea una URL.
     */
    fun links(): List<SearchHit> {
        val root = webRoot() ?: return emptyList()
        val out = mutableListOf<SearchHit>()
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (depth > 60 || out.size > 60) return
            val extras = n.extras
            if (extras != null && !extras.isEmpty) {
                val url = extras.keySet().firstNotNullOfOrNull { k ->
                    @Suppress("DEPRECATION")
                    (extras.get(k) as? CharSequence)?.toString()?.takeIf { it.startsWith("http") }
                }
                val title = (n.text ?: n.contentDescription)?.toString()?.trim().orEmpty().ifEmpty { childText(n, 140).orEmpty() }
                if (url != null && title.isNotEmpty()) out += SearchHit(title, url)
            }
            for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        return out
    }
}
