package com.timon.app.logic

import java.text.Normalizer

object Text {
    private val marks = Regex("\\p{Mn}+")
    private val nonWord = Regex("[^\\p{L}\\p{N} ]+")
    private val spaces = Regex("\\s+")

    /** "¡Ábreme WhatsApp, por favor!" -> "abreme whatsapp por favor" */
    fun normalize(s: String): String {
        val noAccents = marks.replace(Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD), "")
        return spaces.replace(nonWord.replace(noAccents, " "), " ").trim()
    }

    /** Igual que [normalize] pero sin espacios: "Tik Tok" y "TikTok" coinciden. */
    fun compact(s: String): String = normalize(s).replace(" ", "")

    fun levenshtein(a: String, b: String): Int {
        if (a == b) return 0
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length
        var prev = IntArray(b.length + 1) { it }
        var cur = IntArray(b.length + 1)
        for (i in 1..a.length) {
            cur[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                cur[j] = minOf(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
            }
            val t = prev; prev = cur; cur = t
        }
        return prev[b.length]
    }

    /** Parecido entre 0 y 1. */
    fun similarity(a: String, b: String): Double {
        val max = maxOf(a.length, b.length)
        return if (max == 0) 1.0 else 1.0 - levenshtein(a, b).toDouble() / max
    }

    fun truncate(s: String, max: Int): String = if (s.length <= max) s else s.take(max - 1).trimEnd() + "…"
}
