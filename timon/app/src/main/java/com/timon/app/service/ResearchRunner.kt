package com.timon.app.service

import com.timon.app.core.Http
import com.timon.app.core.Notifier
import com.timon.app.core.ReportStore
import com.timon.app.logic.AgentProtocol
import com.timon.app.logic.Direction
import com.timon.app.logic.HtmlText
import com.timon.app.logic.ResearchMath
import com.timon.app.logic.ResearchReport
import com.timon.app.logic.ResearchSource
import com.timon.app.logic.SearchHit
import com.timon.app.logic.WebSearch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.util.UUID
import kotlin.coroutines.coroutineContext

/**
 * "investiga [tema]": abre el navegador, busca, entra a los resultados uno por uno, lee el texto,
 * pide a Gemini un resumen de cada página y al final una conclusión (en pantalla y en voz alta).
 */
class ResearchRunner(
    private val host: AgentHost,
    private val reports: ReportStore,
    private val showReport: (String) -> Unit,
) {
    private val gate = GeminiGate(host)

    suspend fun run(topic: String) {
        val s = host.settings.current
        if (!s.hasApiKey) {
            say("Para investigar necesito tu clave de Gemini. Pégala en los ajustes de Timón.", ok = false)
            return
        }
        if (s.geminiBlocked()) { host.onDailyQuota(s.geminiBlockedUntil); return }

        val pages = s.researchPages
        host.status(FloatingMenu.Mode.WORKING, "🔎 Investigando: $topic")
        host.speaker.say("Investigo $topic. Revisaré hasta $pages páginas.")

        // 1. El navegador busca el tema (lo ves en pantalla).
        if (!host.actions.openUrl(WebSearch.googleUrl(topic))) {
            say("No encontré un navegador para buscar.", ok = false)
            return
        }
        delay(1500)
        if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return
        waitForText(minChars = 300, timeoutMs = 10_000)

        // 2. Lista de resultados: enlaces de la página; si el navegador no los da, DuckDuckGo.
        var hits = WebSearch.pick(host.reader.links(), pages)
        if (hits.size < pages) {
            val ddg = withContext(Dispatchers.IO) { Http.getText(WebSearch.duckUrl(topic)) }
                ?.let { WebSearch.parseDuckDuckGo(it) }.orEmpty()
            hits = WebSearch.pick(hits + ddg, pages)
        }

        val sources = mutableListOf<ResearchSource>()
        var note: String? = null
        val stop: Boolean = if (hits.isNotEmpty()) {
            visitByUrl(topic, hits, sources) { note = it }
        } else {
            visitByTapping(topic, pages, sources) { note = it }
        }
        if (stop) return

        // 3. Conclusión final.
        val useful = sources.filter { it.read }
        val conclusion = when {
            useful.isEmpty() -> "No conseguí leer ninguna página sobre $topic."
            note != null -> ResearchMath.fallbackConclusion(topic, sources)
            else -> {
                host.status(FloatingMenu.Mode.WORKING, "🧠 Sacando conclusiones de ${useful.size} páginas…")
                when (val r = gate.ask(AgentProtocol.conclusionPrompt(topic, useful.map { (it.title.ifBlank { WebSearch.host(it.url) ?: "Página" }) to it.summary }))) {
                    is GateResult.Ok -> r.text.trim()
                    GateResult.Quota -> { note = "Se acabó el límite diario de Gemini antes de la conclusión."; ResearchMath.fallbackConclusion(topic, sources) }
                    is GateResult.Error -> { note = r.message; ResearchMath.fallbackConclusion(topic, sources) }
                }
            }
        }

        val report = ResearchReport(UUID.randomUUID().toString(), topic, System.currentTimeMillis(), conclusion, sources, note)
        withContext(Dispatchers.IO) { reports.save(report) }
        host.status(FloatingMenu.Mode.IDLE, "✅ Investigación lista: $topic", 5000)
        host.notifier.info(Notifier.ID_RESEARCH, "Investigación lista: $topic", conclusion, EXTRA_REPORT, report.id)
        showReport(report.id)
        delay(700)
        host.speaker.sayAndWait(conclusion, force = true)
    }

    /** Devuelve true si hay que abandonar (tarea cancelada por no desbloquear). */
    private suspend fun visitByUrl(topic: String, hits: List<SearchHit>, sources: MutableList<ResearchSource>, setNote: (String) -> Unit): Boolean {
        for ((i, hit) in hits.withIndex()) {
            coroutineContext.ensureActive()
            val site = WebSearch.host(hit.url) ?: hit.url
            host.status(FloatingMenu.Mode.WORKING, "📄 Página ${i + 1}/${hits.size}: $site")
            host.actions.openUrl(hit.url)
            delay(1200)
            if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return true
            val text = readPage(hit.url)
            if (!summarize(topic, hit.title, hit.url, text, sources, setNote)) break
        }
        return false
    }

    /** Respaldo sin URLs: toca los títulos de los resultados en la página del buscador. */
    private suspend fun visitByTapping(topic: String, pages: Int, sources: MutableList<ResearchSource>, setNote: (String) -> Unit): Boolean {
        val visited = mutableSetOf<String>()
        for (i in 0 until pages) {
            coroutineContext.ensureActive()
            if (i > 0) { host.actions.back(); host.awaitIdle(); delay(1200) }
            var capture = host.reader.capture()
            var target = capture.snapshot.elements.firstOrNull { it.clickable && WebSearch.looksLikeResultTitle(it.label) && it.label !in visited }
            if (target == null) {
                host.actions.scroll(null, Direction.DOWN)
                delay(900)
                capture = host.reader.capture()
                target = capture.snapshot.elements.firstOrNull { it.clickable && WebSearch.looksLikeResultTitle(it.label) && it.label !in visited }
            }
            val node = target?.let { capture.nodes[it.id] } ?: break
            visited += target.label
            host.status(FloatingMenu.Mode.WORKING, "📄 Página ${i + 1}/$pages: ${target.label.take(40)}")
            host.actions.tap(node)
            delay(1500)
            if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return true
            val text = readPage(null)
            if (!summarize(topic, target.label, "", text, sources, setNote)) break
        }
        return false
    }

    /** Devuelve false si hay que dejar de revisar páginas (límite diario o error grave). */
    private suspend fun summarize(topic: String, title: String, url: String, text: String, sources: MutableList<ResearchSource>, setNote: (String) -> Unit): Boolean {
        if (text.length < 300) {
            sources += ResearchSource(title, url, "No se pudo leer el texto de esta página.", read = false)
            return true
        }
        host.status(FloatingMenu.Mode.WORKING, "🧠 Resumiendo «${title.take(40)}»…")
        return when (val r = gate.ask(AgentProtocol.summaryPrompt(topic, title, url, text.take(12_000)))) {
            is GateResult.Ok -> {
                val useful = !r.text.trim().startsWith("Sin información útil")
                sources += ResearchSource(title, url, r.text.trim(), read = useful)
                true
            }
            GateResult.Quota -> {
                setNote("Se acabó el límite diario de Gemini después de ${sources.count { it.read }} páginas.")
                false
            }
            is GateResult.Error -> {
                sources += ResearchSource(title, url, "No se pudo resumir: ${r.message}", read = false)
                !r.message.contains("clave", ignoreCase = true)
            }
        }
    }

    /** Espera a que cargue la página y lee su texto; baja un poco para cargar más. */
    private suspend fun readPage(url: String?): String {
        var text = waitForText(minChars = 600, timeoutMs = 12_000)
        if (text.length in 1..20_000) {
            repeat(2) {
                host.actions.scroll(null, Direction.DOWN)
                delay(900)
                val more = host.reader.pageText()
                if (more.length > text.length) text = merge(text, more)
            }
        }
        if (text.length < 400 && url != null) {
            // El navegador no expuso el texto: lo descargamos directamente.
            val html = withContext(Dispatchers.IO) { Http.getText(url) }
            if (html != null) text = HtmlText.extract(html)
        }
        return text.take(14_000)
    }

    private fun merge(a: String, b: String): String {
        val lines = LinkedHashSet<String>()
        a.lines().forEach { lines += it }
        b.lines().forEach { lines += it }
        return lines.joinToString("\n")
    }

    private suspend fun waitForText(minChars: Int, timeoutMs: Long): String {
        val start = System.currentTimeMillis()
        var last = ""
        var stable = 0
        while (System.currentTimeMillis() - start < timeoutMs) {
            coroutineContext.ensureActive()
            delay(700)
            val t = host.reader.pageText()
            if (t.length >= minChars && t.length == last.length) { stable++; if (stable >= 2) return t } else stable = 0
            last = t
        }
        return last
    }

    private suspend fun say(text: String, ok: Boolean) {
        host.status(FloatingMenu.Mode.IDLE, (if (ok) "" else "⚠️ ") + text, 6000)
        host.speaker.sayAndWait(text, force = !ok)
    }

    companion object {
        const val EXTRA_REPORT = "report_id"
    }
}
