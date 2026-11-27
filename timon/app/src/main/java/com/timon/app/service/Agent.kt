package com.timon.app.service

import com.timon.app.core.Notifier
import com.timon.app.core.ReportStore
import com.timon.app.core.SettingsStore
import com.timon.app.logic.AgentAction
import com.timon.app.logic.AgentMemory
import com.timon.app.logic.AgentProtocol
import com.timon.app.logic.CredentialDetector
import com.timon.app.logic.GeminiClient
import com.timon.app.logic.GeminiResult
import com.timon.app.logic.ResearchReport
import com.timon.app.logic.Text
import com.timon.app.logic.Thinking
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.util.UUID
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
    val camera: ScreenCamera
    val scrollReader: ScrollReader
    val reports: ReportStore
    fun status(mode: FloatingMenu.Mode, text: String, durationMs: Long = 0)
    suspend fun awaitIdle(quietMs: Long = 450, maxMs: Long = 3000)
    /** Escucha una respuesta corta del usuario (por ejemplo "sí" o "no"). */
    suspend fun listenOnce(): String?
    fun onDailyQuota(resetAt: Long)
    /** Abre en Timón un informe guardado (investigación o resultado largo). */
    fun openReport(id: String)
}

sealed interface GateResult {
    data class Ok(val text: String) : GateResult
    /** Se acabó el límite diario: el servicio ya avisó al usuario. */
    data object Quota : GateResult
    data class Error(val message: String) : GateResult
}

/** Llamadas a Gemini con el manejo de límites: espera los límites por minuto y corta con el diario. */
class GeminiGate(private val host: AgentHost) {
    suspend fun ask(
        prompt: String,
        system: String? = null,
        json: Boolean = false,
        image: ByteArray? = null,
        thinking: Thinking = Thinking.LOW,
    ): GateResult {
        if (host.settings.current.geminiBlocked()) return GateResult.Quota
        var waits = 0
        while (true) {
            coroutineContext.ensureActive()
            when (val r = host.gemini.generate(prompt, system, json, image, thinking)) {
                is GeminiResult.Ok -> { host.settings.recordGeminiCall(); return GateResult.Ok(r.text) }
                is GeminiResult.DailyQuota -> { host.onDailyQuota(r.resetAt); return GateResult.Quota }
                is GeminiResult.RateLimited -> {
                    if (waits >= 4) return GateResult.Error("Gemini sigue saturado. Inténtalo en unos minutos.")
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
 * Tareas de varios pasos con Gemini: lee la pantalla (texto + captura con números), mantiene un
 * plan y unas notas, decide una acción, la ejecuta y repite. Antes de cada paso comprueba si hay
 * que desbloquear el teléfono o poner una credencial.
 */
class TaskRunner(private val host: AgentHost) {
    private val gate = GeminiGate(host)

    suspend fun run(goal: String) {
        val max = host.settings.current.maxSteps
        val history = mutableListOf<String>()
        val notes = mutableListOf<String>()
        var plan = emptyList<String>()
        var lastScreen = ""
        var lastAction = ""
        var sameCount = 0
        var invalid = 0
        host.status(FloatingMenu.Mode.WORKING, "🧠 $goal")

        var step = 1
        while (step <= max) {
            coroutineContext.ensureActive()
            host.awaitIdle()
            if (!host.guard.waitIfNeeded { host.reader.capture().snapshot }) return
            val capture = host.reader.capture()
            val screenKey = capture.snapshot.describe(3000)
            if (lastAction.isNotEmpty() && history.isNotEmpty()) {
                history[history.lastIndex] = history.last() + if (screenKey == lastScreen) " · la pantalla NO cambió" else " · la pantalla cambió"
            }
            host.status(FloatingMenu.Mode.WORKING, "Paso $step/$max · mirando la pantalla…")

            // Captura con números, salvo que haya cualquier campo de contraseña o petición de credenciales.
            val safeToShoot = host.settings.current.screenshots && host.camera.supported &&
                capture.snapshot.elements.none { it.password } &&
                !CredentialDetector.needsCredential(capture.snapshot) && !host.guard.locked()
            val shot = if (safeToShoot) host.camera.take(capture) else null

            host.status(FloatingMenu.Mode.WORKING, "Paso $step/$max · pensando…")
            val memory = AgentMemory(goal, step, max, plan, notes, history, hasImage = shot != null)
            val prompt = AgentProtocol.userPrompt(memory, capture.snapshot)
            // En el primer paso piensa más (hace el plan); luego, más rápido.
            val thinking = if (step == 1 || sameCount >= 1) Thinking.MEDIUM else Thinking.LOW
            val text = when (val r = gate.ask(prompt, AgentProtocol.systemInstruction, json = true, image = shot?.jpeg, thinking = thinking)) {
                is GateResult.Ok -> r.text
                GateResult.Quota -> return
                is GateResult.Error -> { finish(goal, r.message, ok = false); return }
            }
            val parsed = AgentProtocol.parseStep(text)
            parsed.plan?.takeIf { it.isNotEmpty() }?.let { plan = it }
            val action = parsed.action
            val reason = action.reason.takeIf { it.isNotBlank() }?.let { " · ${Text.truncate(it, 70)}" }.orEmpty()

            when (action) {
                is AgentAction.Done -> { finish(goal, action.message, ok = true, notes = notes); return }
                is AgentAction.Fail -> { finish(goal, "No pude hacerlo: ${action.message}", ok = false); return }
                is AgentAction.Invalid -> {
                    invalid++
                    if (invalid >= 3) { finish(goal, "Gemini no me dio instrucciones claras. Prueba a decirlo de otra forma.", ok = false); return }
                    history += "Tu respuesta anterior no era un JSON válido con una acción conocida. Responde solo con el JSON."
                    lastAction = ""
                    continue
                }
                is AgentAction.NeedUnlock -> {
                    if (!host.guard.waitIfNeeded(UnlockGuard.Reason.CREDENTIAL) { host.reader.capture().snapshot }) return
                    history += "Pediste al dueño que se identificara y ya lo hizo."
                    lastAction = ""
                }
                is AgentAction.Confirm -> {
                    host.status(FloatingMenu.Mode.WORKING, "❓ ${action.question}")
                    host.speaker.sayAndWait(action.question, force = true)
                    val answer = host.listenOnce()
                    val yes = answer != null && isYes(answer)
                    history += "Preguntaste \"${action.question}\" y el dueño respondió \"${answer ?: "(nada)"}\" → ${if (yes) "SÍ, continúa" else "NO, no lo hagas"}."
                    if (!yes) { finish(goal, "De acuerdo, no lo hago.", ok = true); return }
                    lastAction = ""
                }
                is AgentAction.Ask -> {
                    host.status(FloatingMenu.Mode.WORKING, "❓ ${action.question}")
                    host.speaker.sayAndWait(action.question, force = true)
                    val answer = host.listenOnce()
                    history += "Preguntaste \"${action.question}\" y el dueño respondió: \"${answer ?: "(no respondió)"}\"."
                    if (answer == null) notes += "El dueño no respondió a: ${action.question}"
                    lastAction = ""
                }
                is AgentAction.Note -> {
                    notes += action.text
                    history += "Anotaste: ${Text.truncate(action.text, 120)}"
                    lastAction = ""
                }
                else -> {
                    host.status(FloatingMenu.Mode.WORKING, "Paso $step/$max · ${describe(action, capture)}$reason")
                    val outcome = execute(action, capture, shot, notes)
                    history += AgentProtocol.historyLine(action, capture.snapshot, outcome)
                    val signature = action.toString().substringBefore("reason=") + screenKey.hashCode()
                    if (signature == lastAction) {
                        sameCount++
                        if (sameCount >= 2) history += "AVISO: repetiste la misma acción y no funcionó. Cambia de estrategia."
                    } else {
                        sameCount = 0
                    }
                    lastAction = signature
                    lastScreen = screenKey
                }
            }
            step++
        }
        finish(goal, "No terminé la tarea en $max pasos. Puedes subir el límite de pasos en Ajustes.", ok = false, notes = notes)
    }

    private fun describe(a: AgentAction, c: Capture): String {
        fun label(id: Int) = c.snapshot.byId(id)?.label?.takeIf { it.isNotBlank() }?.let { "«${Text.truncate(it, 30)}»" } ?: "elemento $id"
        return when (a) {
            is AgentAction.Tap -> "toco ${label(a.id)}"
            is AgentAction.TapPoint -> "toco un punto de la pantalla"
            is AgentAction.LongPress -> "mantengo ${label(a.id)}"
            is AgentAction.Type -> "escribo «${Text.truncate(a.text, 30)}»"
            is AgentAction.Swipe -> "deslizo"
            is AgentAction.Scroll -> "desplazo"
            is AgentAction.ReadAll -> "leo todo deslizando…"
            is AgentAction.OpenApp -> "abro ${a.app}"
            is AgentAction.OpenUrl -> "abro una web"
            is AgentAction.Back -> "atrás"
            is AgentAction.Home -> "inicio"
            is AgentAction.Wait -> "espero ${a.seconds} s"
            else -> ""
        }
    }

    private suspend fun execute(a: AgentAction, c: Capture, shot: ScreenCamera.Shot?, notes: MutableList<String>): String {
        val actions = host.actions
        return when (a) {
            is AgentAction.Tap -> c.nodes[a.id]?.let { if (actions.tap(it)) "hecho" else "no respondió" } ?: "ese número no existe en la pantalla"
            is AgentAction.TapPoint -> if (actions.tapPoint(shot?.frame ?: c.frame, a.x, a.y)) "hecho" else "no se pudo"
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
            is AgentAction.ReadAll -> {
                val web = c.snapshot.elements.any { it.className == "android.webkit.WebView" } || isBrowser(c.snapshot.packageName)
                val text = host.scrollReader.readAll(a.id?.let { c.nodes[it] }, web, maxScrolls = 25, maxChars = 25_000) { n, chars ->
                    host.status(FloatingMenu.Mode.WORKING, "📜 Leyendo todo… ${n} desplazamientos · ${chars / 1000} mil caracteres")
                }
                if (text.isBlank()) "no había texto que leer" else {
                    notes += "${AgentProtocol.READ_PREFIX} (desplazando hasta el final, ${text.length} caracteres):\n" + text.take(20_000)
                    "leído completo (${text.length} caracteres); está en tus NOTAS"
                }
            }
            is AgentAction.OpenApp -> {
                val app = actions.findApp(a.app) ?: return "no encontré esa app instalada"
                if (actions.launch(app)) { delay(1200); "abierta ${app.label}" } else "no se pudo abrir"
            }
            is AgentAction.OpenUrl -> if (actions.openUrl(a.url)) { delay(1500); "abierta en el navegador" } else "no se pudo abrir"
            is AgentAction.Back -> { actions.back(); "hecho" }
            is AgentAction.Home -> { actions.home(); "hecho" }
            is AgentAction.Wait -> { delay(a.seconds * 1000L); "esperé ${a.seconds} s" }
            else -> "nada"
        }
    }

    private fun isBrowser(pkg: String?): Boolean = pkg != null && (
        pkg.contains("chrome") || pkg.contains("browser") || pkg.contains("firefox") || pkg.contains("opera") ||
            pkg.contains("brave") || pkg.contains("edge") || pkg.contains("samsung.android.app.sbrowser")
        )

    /** Respuestas largas se guardan como informe y se abren en Timón; las cortas solo se dicen. */
    private suspend fun finish(goal: String, message: String, ok: Boolean, notes: List<String> = emptyList()) {
        if (ok && message.length > 260) {
            val report = ResearchReport(
                id = UUID.randomUUID().toString(), topic = goal, createdAt = System.currentTimeMillis(),
                conclusion = message, sources = emptyList(),
                keyPoints = notes.filterNot { it.startsWith(AgentProtocol.READ_PREFIX) }.take(12), kind = "tarea",
            )
            withContext(Dispatchers.IO) { host.reports.save(report) }
            host.status(FloatingMenu.Mode.IDLE, "✅ Listo: te lo dejo en pantalla", 5000)
            host.openReport(report.id)
            delay(600)
        } else {
            host.status(FloatingMenu.Mode.IDLE, (if (ok) "✅ " else "⚠️ ") + message, 7000)
        }
        host.speaker.sayAndWait(message, force = !ok || message.length > 260)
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
