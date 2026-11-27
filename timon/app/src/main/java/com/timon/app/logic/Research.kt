package com.timon.app.logic

import kotlinx.serialization.Serializable

@Serializable
data class ResearchSource(
    val title: String,
    val url: String,
    val summary: String,
    val read: Boolean = true,
    /** Datos concretos que aporta la página. */
    val points: List<String> = emptyList(),
    /** Cuánto texto se leyó (para saber si se leyó la página completa). */
    val chars: Int = 0,
)

@Serializable
data class ResearchReport(
    val id: String,
    val topic: String,
    val createdAt: Long,
    val conclusion: String,
    val sources: List<ResearchSource>,
    /** Aviso si terminó antes de tiempo (por ejemplo, se acabó el límite diario). */
    val note: String? = null,
    val keyPoints: List<String> = emptyList(),
    val disagreements: String? = null,
    val queries: List<String> = emptyList(),
    /** "investigacion" o "tarea" (resultado largo de una orden compleja). */
    val kind: String = "investigacion",
)

object ResearchMath {
    /** Peticiones a Gemini que gastará una investigación: búsquedas + un resumen por página + la conclusión. */
    fun requestsNeeded(pages: Int): Int = pages + 2

    /** Cuántas búsquedas distintas hacer según las páginas a revisar. */
    fun queryCount(pages: Int): Int = when {
        pages <= 2 -> 1
        pages <= 5 -> 2
        else -> 3
    }

    /** Mezcla los resultados de varias búsquedas por turnos (1º de cada una, luego 2º…) para variar fuentes. */
    fun interleave(lists: List<List<SearchHit>>): List<SearchHit> {
        val out = mutableListOf<SearchHit>()
        val max = lists.maxOfOrNull { it.size } ?: 0
        for (i in 0 until max) for (l in lists) l.getOrNull(i)?.let(out::add)
        return out
    }

    /** Conclusión de emergencia, sin Gemini, con los resúmenes que haya. */
    fun fallbackConclusion(topic: String, sources: List<ResearchSource>): String {
        val useful = sources.filter { it.read && !it.summary.startsWith("Sin información útil") }
        if (useful.isEmpty()) return "No conseguí información suficiente sobre $topic."
        return "No pude pedir la conclusión final a Gemini. Esto es lo que encontré sobre $topic: " +
            useful.joinToString(" ") { it.summary.trim().let { s -> if (s.endsWith('.')) s else "$s." } }
    }
}
