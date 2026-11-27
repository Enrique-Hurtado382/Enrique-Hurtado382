package com.timon.app.logic

import kotlinx.serialization.Serializable

@Serializable
data class ResearchSource(
    val title: String,
    val url: String,
    val summary: String,
    val read: Boolean = true,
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
)

object ResearchMath {
    /** Peticiones a Gemini que gastará una investigación: un resumen por página + la conclusión. */
    fun requestsNeeded(pages: Int): Int = pages + 1

    /** Conclusión de emergencia, sin Gemini, con los resúmenes que haya. */
    fun fallbackConclusion(topic: String, sources: List<ResearchSource>): String {
        val useful = sources.filter { it.read && !it.summary.startsWith("Sin información útil") }
        if (useful.isEmpty()) return "No conseguí información suficiente sobre $topic."
        return "No pude pedir la conclusión final a Gemini. Esto es lo que encontré sobre $topic: " +
            useful.joinToString(" ") { it.summary.trim().let { s -> if (s.endsWith('.')) s else "$s." } }
    }
}
