package com.timon.app.service

import com.timon.app.core.Http
import com.timon.app.core.Notifier
import com.timon.app.logic.AgentProtocol
import com.timon.app.logic.Direction
import com.timon.app.logic.HtmlText
import com.timon.app.logic.ResearchMath
import com.timon.app.logic.ResearchReport
import com.timon.app.logic.ResearchSource
import com.timon.app.logic.SearchHit
import com.timon.app.logic.Thinking
import com.timon.app.logic.WebSearch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.util.UUID
import kotlin.coroutines.coroutineContext

/**
 * "investiga [tema]":
 * 1. Gemini propone varias búsquedas complementarias.
 * 2. El navegador busca el tema (se ve en pantalla) y se reúnen resultados de todas las búsquedas.
 * 3. Entra a cada resultado, cierra avisos de cookies y lee la página COMPLETA deslizando hasta el final.
 * 4. Gemini extrae de cada página un resumen y los datos concretos.
 * 5. Conclusión final con puntos clave y discrepancias, en pantalla y en voz alta.
 */
class ResearchRunner(
    private val host: AgentHost,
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
        val fullPages = s.readFullPages
        host.status(FloatingMenu.Mode.WORKING, "🔎 Investigando: $topic")
        host.speaker.say("Investigo $topic. Revisaré hasta $pages páginas${if (fullPages) " y las leeré completas" else ""}.")

        // 1. Búsquedas complementarias.
        val wanted = ResearchMath.queryCount(pages)
        val queries = if (wanted <= 1) listOf(topic) else {
            host.status(FloatingMenu.Mode.WORKING, "🧠 Pensando qué buscar…")
            when (val r = gate.ask(AgentProtocol.queriesPrompt(topic, wanted), json = true, thinking = Thinking.LOW)) {
                is GateResult.Ok -> AgentProtocol.parseQueries(r.text, topic, wanted)
                GateResult.Quota -> return
                is GateResult.Error -> listOf(topic)
            }
        }

        // 2. El navegador busca (lo ves) y reunimos resultados de todas las búsquedas.
        if (!host.actions.openUrl(WebSearch.googleUrl(queries.first()))) {
            say("No encontré un navegador para buscar.", ok = false)
            return
        }
        delay(1500)
        if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return
        waitForText(minChars = 300, timeoutMs = 10_000)
        val fromBrowser = host.reader.links()
        val perQuery = queries.mapIndexed { i, q ->
            val ddg = withContext(Dispatchers.IO) { Http.getText(WebSearch.duckUrl(q)) }?.let { WebSearch.parseDuckDuckGo(it) }.orEmpty()
            if (i == 0) fromBrowser + ddg else ddg
        }
        val hits = WebSearch.pick(ResearchMath.interleave(perQuery), pages)

        val sources = mutableListOf<ResearchSource>()
        var note: String? = null
        val stop: Boolean = if (hits.isNotEmpty()) {
            visitByUrl(topic, hits, fullPages, sources) { note = it }
        } else {
            visitByTapping(topic, pages, fullPages, sources) { note = it }
        }
        if (stop) return

        // 3. Conclusión final.
        val useful = sources.filter { it.read }
        var keyPoints = emptyList<String>()
        var disagreements: String? = null
        val conclusion = when {
            useful.isEmpty() -> "No conseguí leer ninguna página útil sobre $topic."
            note != null -> ResearchMath.fallbackConclusion(topic, sources)
            else -> {
                host.status(FloatingMenu.Mode.WORKING, "🧠 Comparando ${useful.size} fuentes y sacando conclusiones…")
                val input = useful.map { Triple(it.title.ifBlank { WebSearch.host(it.url) ?: "Página" }, it.summary, it.points) }
                when (val r = gate.ask(AgentProtocol.conclusionPrompt(topic, input), json = true, thinking = Thinking.HIGH)) {
                    is GateResult.Ok -> {
                        val c = AgentProtocol.parseConclusion(r.text)
                        keyPoints = c.points
                        disagreements = c.disagreements
                        c.text
                    }
                    GateResult.Quota -> { note = "Se acabó el límite diario de Gemini antes de la conclusión."; ResearchMath.fallbackConclusion(topic, sources) }
                    is GateResult.Error -> { note = r.message; ResearchMath.fallbackConclusion(topic, sources) }
                }
            }
        }

        val report = ResearchReport(
            id = UUID.randomUUID().toString(), topic = topic, createdAt = System.currentTimeMillis(),
            conclusion = conclusion, sources = sources, note = note, keyPoints = keyPoints,
            disagreements = disagreements, queries = queries,
        )
        withContext(Dispatchers.IO) { host.reports.save(report) }
        host.status(FloatingMenu.Mode.IDLE, "✅ Investigación lista: $topic", 5000)
        host.notifier.info(Notifier.ID_RESEARCH, "Investigación lista: $topic", conclusion, EXTRA_REPORT, report.id)
        showReport(report.id)
        delay(700)
        host.speaker.sayAndWait(conclusion, force = true)
    }

    /** Devuelve true si hay que abandonar (tarea cancelada por no desbloquear). */
    private suspend fun visitByUrl(topic: String, hits: List<SearchHit>, full: Boolean, sources: MutableList<ResearchSource>, setNote: (String) -> Unit): Boolean {
        for ((i, hit) in hits.withIndex()) {
            coroutineContext.ensureActive()
            val site = WebSearch.host(hit.url) ?: hit.url
            host.status(FloatingMenu.Mode.WORKING, "📄 Página ${i + 1}/${hits.size}: $site")
            host.actions.openUrl(hit.url)
            delay(1200)
            if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return true
            val text = readPage(hit.url, full, "${i + 1}/${hits.size} $site")
            if (!summarize(topic, hit.title, hit.url, text, sources, setNote)) break
        }
        return false
    }

    /** Respaldo sin URLs: toca los títulos de los resultados en la página del buscador. */
    private suspend fun visitByTapping(topic: String, pages: Int, full: Boolean, sources: MutableList<ResearchSource>, setNote: (String) -> Unit): Boolean {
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
            val text = readPage(null, full, "${i + 1}/$pages")
            if (!summarize(topic, target.label, "", text, sources, setNote)) break
        }
        return false
    }

    /** Devuelve false si hay que dejar de revisar páginas (límite diario o error grave). */
    private suspend fun summarize(topic: String, title: String, url: String, text: String, sources: MutableList<ResearchSource>, setNote: (String) -> Unit): Boolean {
        if (text.length < 300) {
            sources += ResearchSource(title, url, "No se pudo leer el texto de esta página.", read = false, chars = text.length)
            return true
        }
        host.status(FloatingMenu.Mode.WORKING, "🧠 Analizando «${title.take(40)}» (${text.length / 1000} mil caracteres)…")
        return when (val r = gate.ask(AgentProtocol.summaryPrompt(topic, title, url, text.take(MAX_PAGE_CHARS)), json = true, thinking = Thinking.LOW)) {
            is GateResult.Ok -> {
                val p = AgentProtocol.parseSummary(r.text)
                sources += ResearchSource(title, url, p.summary, read = p.relevant, points = p.points, chars = text.length)
                true
            }
            GateResult.Quota -> {
                setNote("Se acabó el límite diario de Gemini después de ${sources.count { it.read }} páginas.")
                false
            }
            is GateResult.Error -> {
                sources += ResearchSource(title, url, "No se pudo resumir: ${r.message}", read = false, chars = text.length)
                !r.message.contains("clave", ignoreCase = true)
            }
        }
    }

    /**
     * Espera a que cargue la página, cierra avisos de cookies y la lee. Con [full] desliza hasta el
     * final juntando todo el texto; si el navegador no expone el texto, la descarga directamente.
     */
    private suspend fun readPage(url: String?, full: Boolean, label: String): String {
        var text = waitForText(minChars = 400, timeoutMs = 12_000)
        if (dismissConsent()) {
            delay(800)
            text = host.reader.pageText(80_000)
        }
        if (full) {
            val all = host.scrollReader.readAll(null, web = true, maxScrolls = MAX_SCROLLS, maxChars = MAX_PAGE_CHARS) { n, chars ->
                host.status(FloatingMenu.Mode.WORKING, "📜 Leyendo $label · ${n} desplazamientos · ${chars / 1000} mil caracteres")
            }
            if (all.length > text.length) text = all
        } else {
            repeat(2) {
                host.actions.scrollForward(null, web = true)
                delay(800)
                val more = host.reader.pageText(80_000)
                if (more.length > text.length) text = more
            }
        }
        if (url != null && text.length < 1500) {
            // El navegador no expuso (todo) el texto: lo descargamos directamente.
            val html = withContext(Dispatchers.IO) { Http.getText(url) }
            val downloaded = html?.let { HtmlText.extract(it, MAX_PAGE_CHARS) }.orEmpty()
            if (downloaded.length > text.length) text = downloaded
        }
        return text.take(MAX_PAGE_CHARS)
    }

    /** Pulsa "Rechazar"/"Aceptar" en avisos de cookies para poder leer la página. */
    private suspend fun dismissConsent(): Boolean {
        val capture = host.reader.capture()
        val best = capture.snapshot.elements
            .filter { it.clickable && !it.editable }
            .map { it to WebSearch.consentScore(it.label) }
            .filter { it.second > 0 }
            .maxByOrNull { it.second } ?: return false
        val node = capture.nodes[best.first.id] ?: return false
        return host.actions.tap(node)
    }

    private suspend fun waitForText(minChars: Int, timeoutMs: Long): String {
        val start = System.currentTimeMillis()
        var last = ""
        var stable = 0
        while (System.currentTimeMillis() - start < timeoutMs) {
            coroutineContext.ensureActive()
            delay(700)
            val t = host.reader.pageText(80_000)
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
        /** Texto máximo por página que se manda a Gemini (~10 000 tokens). */
        const val MAX_PAGE_CHARS = 40_000
        const val MAX_SCROLLS = 40
    }
}
