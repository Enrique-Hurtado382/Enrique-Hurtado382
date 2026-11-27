package com.timon.app.service

import android.view.accessibility.AccessibilityNodeInfo
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext

/**
 * Lee una lista o una página entera: lee lo visible, desliza, vuelve a leer… hasta el final
 * (cuando Android dice que no hay más o deja de aparecer texto nuevo).
 */
class ScrollReader(private val reader: ScreenReader, private val actions: Actions) {

    suspend fun readAll(
        target: AccessibilityNodeInfo?,
        web: Boolean,
        maxScrolls: Int = 30,
        maxChars: Int = 40_000,
        onProgress: (scrolls: Int, chars: Int) -> Unit = { _, _ -> },
    ): String {
        val lines = LinkedHashSet<String>()
        var total = 0
        fun add(text: String): Int {
            var added = 0
            for (l in text.lines()) {
                val t = l.trim()
                if (t.length >= 2 && lines.add(t)) { total += t.length + 1; added++ }
            }
            return added
        }
        fun read() = if (web) reader.pageText(80_000) else reader.visibleText()

        add(read())
        var stale = 0
        for (i in 1..maxScrolls) {
            coroutineContext.ensureActive()
            if (total >= maxChars) break
            val moved = actions.scrollForward(target, web)
            delay(if (web) 750 else 600)
            val added = add(read())
            onProgress(i, total)
            stale = if (added == 0) stale + 1 else 0
            if ((!moved && stale >= 1) || stale >= 2) break
        }
        return lines.joinToString("\n").take(maxChars)
    }
}
