package com.timon.app.service

import com.timon.app.core.Notifier
import com.timon.app.core.SettingsStore
import com.timon.app.logic.AgentAction
import com.timon.app.logic.AgentProtocol
import com.timon.app.logic.GeminiClient
import com.timon.app.logic.GeminiResult
import com.timon.app.logic.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext

/** Lo que el agente y el modo investigación necesitan del servicio de accesibilidad. */
interface AgentHost {
    val reader: ScreenReader
    val actions: Actions
    val guard: UnlockGuard
    val speaker: Speaker
    val settings: SettingsStore
    val gemini: GeminiClient
    val notifier: Notifier
    fun status(mode: FloatingMenu.Mode, text: String, durationMs: Long = 0)
    suspend fun awaitIdle(quietMs: Long = 450, maxMs: Long = 3000)
    /** Escucha una respuesta corta del usuario (por ejemplo "sí" o "no"). */
    suspend fun listenOnce(): String?
    fun onDailyQuota(resetAt: Long)
}

sealed interface GateResult {
    data class Ok(val text: String) : GateResult
    /** Se acabó el límite diario: el servicio ya avisó al usuario. */
    data object Quota : GateResult
    data class Error(val message: String) : GateResult
}

/** Llamadas a Gemini con el manejo de límites: espera los límites por minuto y corta con el diario. */
class GeminiGate(private val host: AgentHost) {
    suspend fun ask(prompt: String, system: String? = null, json: Boolean = false): GateResult {
        if (host.settings.current.geminiBlocked()) return GateResult.Quota
        var waits = 0
        while (true) {
            coroutineContext.ensureActive()
            when (val r = host.gemini.generate(prompt, system, json)) {
                is GeminiResult.Ok -> { host.settings.recordGeminiCall(); return GateResult.Ok(r.text) }
                is GeminiResult.DailyQuota -> { host.onDailyQuota(r.resetAt); return GateResult.Quota }
                is GeminiResult.RateLimited -> {
                    if (waits >= 3) return GateResult.Error("Gemini sigue saturado. Inténtalo en unos minutos.")
                    waits++
                    val secs = (r.retryAfterMs.coerceIn(3_000, 65_000) / 1000).toInt()
                    host.status(FloatingMenu.Mode.WORKING, "Límite por minuto de Gemini: espero $secs s…")
                    delay(secs * 1000L)
                }
                GeminiResult.NoKey -> return GateResult.Error("Para eso necesito tu clave de Gemini. Pégala en los ajustes de Timón.")
                is GeminiResult.InvalidKey -> return GateResult.Error("La clave de Gemini no es válida. Revísala en los ajustes de Timón.")
                is GeminiResult.Failure -> return GateResult.Error(r.message)
            }
        }
    }
}

/**
 * Tareas de varios pasos con Gemini: lee la pantalla, decide una acción, la ejecuta y repite.
 * Antes de cada paso comprueba si hay que desbloquear el teléfono o poner una credencial.
 */
class TaskRunner(private val host: AgentHost) {
    private val gate = GeminiGate(host)

    suspend fun run(goal: String) {
        val max = host.settings.current.maxSteps
        val history = mutableListOf<String>()
        var lastSignature = ""
        var sameCount = 0
        var invalid = 0
        host.status(FloatingMenu.Mode.WORKING, "🧠 $goal")

        var step = 1
        while (step <= max) {
            coroutineContext.ensureActive()
            host.awaitIdle()
            if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return
            val capture = host.reader.capture()
            host.status(FloatingMenu.Mode.WORKING, "Paso $step/$max · pensando…")

            val prompt = AgentProtocol.userPrompt(goal, step, max, history, capture.snapshot)
            val text = when (val r = gate.ask(prompt, AgentProtocol.systemInstruction, json = true)) {
                is GateResult.Ok -> r.text
                GateResult.Quota -> return
                is GateResult.Error -> { finish(r.message, ok = false); return }
            }
            val action = AgentProtocol.parse(text)
            val reason = action.reason.takeIf { it.isNotBlank() }?.let { " · ${Text.truncate(it, 70)}" }.orEmpty()

            when (action) {
                is AgentAction.Done -> { finish(action.message, ok = true); return }
                is AgentAction.Fail -> { finish("No pude hacerlo: ${action.message}", ok = false); return }
                is AgentAction.Invalid -> {
                    invalid++
                    if (invalid >= 3) { finish("Gemini no me dio instrucciones claras. Prueba a decirlo de otra forma.", ok = false); return }
                    history += "Tu respuesta anterior no era un JSON válido con una acción. Responde solo con el JSON."
                    continue
                }
                is AgentAction.NeedUnlock -> {
                    if (!host.guard.waitIfNeeded(UnlockGuard.Reason.CREDENTIAL) { host.reader.capture().snapshot }) return
                    history += "Pediste al dueño que se identificara y ya lo hizo."
                }
                is AgentAction.Confirm -> {
                    host.status(FloatingMenu.Mode.WORKING, "❓ ${action.question}")
                    host.speaker.sayAndWait(action.question, force = true)
                    val answer = host.listenOnce()
                    val yes = answer != null && isYes(answer)
                    history += "Preguntaste \"${action.question}\" y el dueño respondió \"${answer ?: "(nada)"}\" → ${if (yes) "SÍ, continúa" else "NO, no lo hagas"}."
                    if (!yes) { finish("De acuerdo, no lo hago.", ok = true); return }
                }
                else -> {
                    host.status(FloatingMenu.Mode.WORKING, "Paso $step/$max · ${describe(action, capture)}$reason")
                    val outcome = execute(action, capture)
                    history += AgentProtocol.historyLine(action, capture.snapshot, outcome)
                    val signature = "${action::class.simpleName}:${(action as? AgentAction.Tap)?.id}:${capture.snapshot.describe(2000).hashCode()}"
                    if (signature == lastSignature) {
                        sameCount++
                        if (sameCount >= 2) history += "AVISO: repetiste la misma acción y la pantalla no cambió. Prueba otra cosa."
                    } else {
                        sameCount = 0
                    }
                    lastSignature = signature
                }
            }
            step++
        }
        finish("No terminé la tarea en $max pasos. Puedes subir el límite de pasos en Ajustes.", ok = false)
    }

    private fun describe(a: AgentAction, c: Capture): String {
        fun label(id: Int) = c.snapshot.byId(id)?.label?.takeIf { it.isNotBlank() }?.let { "«${Text.truncate(it, 30)}»" } ?: "elemento $id"
        return when (a) {
            is AgentAction.Tap -> "toco ${label(a.id)}"
            is AgentAction.LongPress -> "mantengo ${label(a.id)}"
            is AgentAction.Type -> "escribo «${Text.truncate(a.text, 30)}»"
            is AgentAction.Swipe -> "deslizo"
            is AgentAction.Scroll -> "desplazo"
            is AgentAction.OpenApp -> "abro ${a.app}"
            is AgentAction.Back -> "atrás"
            is AgentAction.Home -> "inicio"
            is AgentAction.Wait -> "espero"
            else -> ""
        }
    }

    private suspend fun execute(a: AgentAction, c: Capture): String {
        val actions = host.actions
        return when (a) {
            is AgentAction.Tap -> c.nodes[a.id]?.let { if (actions.tap(it)) "hecho" else "no respondió" } ?: "ese número no existe en la pantalla"
            is AgentAction.LongPress -> c.nodes[a.id]?.let { if (actions.longPress(it)) "hecho" else "no respondió" } ?: "ese número no existe"
            is AgentAction.Type -> {
                val node = c.nodes[a.id] ?: return "ese número no existe"
                when (actions.type(node, a.text, a.enter)) {
                    Actions.TypeResult.Ok -> "hecho"
                    Actions.TypeResult.NotEditable -> "no es un campo de texto"
                    Actions.TypeResult.Password -> {
                        // Nunca escribimos contraseñas: el dueño la pone y seguimos.
                        if (!host.guard.waitIfNeeded(UnlockGuard.Reason.CREDENTIAL) { host.reader.capture().snapshot }) throw kotlinx.coroutines.CancellationException()
                        "era un campo de contraseña: no escribí nada y el dueño la puso a mano"
                    }
                }
            }
            is AgentAction.Swipe -> if (actions.swipe(a.direction)) "hecho" else "no se pudo"
            is AgentAction.Scroll -> if (actions.scroll(a.id?.let { c.nodes[it] }, a.direction)) "hecho" else "no se pudo"
            is AgentAction.OpenApp -> {
                val app = actions.findApp(a.app) ?: return "no encontré esa app instalada"
                if (actions.launch(app)) { delay(1200); "abierta ${app.label}" } else "no se pudo abrir"
            }
            is AgentAction.Back -> { actions.back(); "hecho" }
            is AgentAction.Home -> { actions.home(); "hecho" }
            is AgentAction.Wait -> { delay(1500); "esperé" }
            else -> "nada"
        }
    }

    private suspend fun finish(message: String, ok: Boolean) {
        host.status(FloatingMenu.Mode.IDLE, (if (ok) "✅ " else "⚠️ ") + message, 6000)
        host.speaker.sayAndWait(message, force = !ok)
    }

    companion object {
        private val yesWords = setOf("si", "claro", "dale", "adelante", "hazlo", "confirmo", "ok", "okay", "de acuerdo", "vale", "correcto", "por supuesto", "afirmativo", "sip")

        fun isYes(answer: String): Boolean {
            val n = Text.normalize(answer)
            if (n.startsWith("no")) return false
            return yesWords.any { n == it || n.startsWith("$it ") || n.endsWith(" $it") }
        }
    }
}
