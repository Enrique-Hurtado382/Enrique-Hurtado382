package com.timon.app.service

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.content.pm.PackageManager
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.speech.SpeechRecognizer
import android.view.accessibility.AccessibilityEvent
import androidx.core.content.ContextCompat
import com.timon.app.MainActivity
import com.timon.app.TimonApp
import com.timon.app.core.Assistant
import com.timon.app.core.Notifier
import com.timon.app.core.SettingsStore
import com.timon.app.gestures.GestureService
import com.timon.app.logic.Direction
import com.timon.app.logic.GeminiClient
import com.timon.app.logic.HandGesture
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import java.text.DateFormat
import java.util.Date
import kotlin.coroutines.resume

/**
 * El corazón de Timón: servicio de accesibilidad que muestra la burbuja, escucha, entiende la orden
 * y la ejecuta en la app que esté en pantalla.
 */
class AssistantService : AccessibilityService(), AgentHost, FloatingMenu.Listener {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val app get() = application as TimonApp

    override val settings: SettingsStore get() = app.settings
    override val gemini: GeminiClient get() = app.gemini
    override val notifier: Notifier get() = app.notifier

    override lateinit var reader: ScreenReader
    override lateinit var actions: Actions
    override lateinit var guard: UnlockGuard
    override lateinit var speaker: Speaker
    override lateinit var camera: ScreenCamera
    override lateinit var scrollReader: ScrollReader
    override val reports get() = app.reports
    private lateinit var voice: VoiceInput
    private lateinit var menu: FloatingMenu
    private lateinit var router: CommandRouter

    private var job: Job? = null
    @Volatile private var lastEventAt = 0L
    private var listenFallbackTried = false

    override fun onServiceConnected() {
        super.onServiceConnected()
        speaker = Speaker(this, { settings.current.language }, { settings.current.speak })
        voice = VoiceInput(this) { settings.current.language }
        reader = ScreenReader(this) { pkg -> actions.labelOf(pkg) }
        menu = FloatingMenu(this, this)
        actions = Actions(this, reader) { menu.passThrough(it) }
        guard = UnlockGuard(this, speaker, notifier) { mode, text -> status(mode, text) }
        camera = ScreenCamera(this)
        scrollReader = ScrollReader(reader, actions)
        val tasks = TaskRunner(this)
        val research = ResearchRunner(this) { id -> openReport(id) }
        router = CommandRouter(this, tasks, research, gestures = { on -> setGestures(on) }, stopTask = { cancelTask(spoken = true) })

        settings.bubblePosition()?.let { (x, y) -> menu.setPosition(x, y) }
        if (settings.current.bubbleVisible) menu.show()

        Assistant.service = this
        Assistant.connected.value = true

        scope.launch {
            Assistant.gesturesActive.collectLatest { active ->
                menu.setGestures(active)
                // Vigilancia: si el proceso de la cámara se cerró por un error, lo decimos y apagamos el botón.
                while (active) {
                    delay(4000)
                    if (!GestureService.isProcessAlive(this@AssistantService)) {
                        Assistant.gesturesActive.value = false
                        menu.banner("✋ La cámara de gestos se cerró por un error. Puedes volver a activarla con ✋.", 5000)
                        break
                    }
                }
            }
        }
        scope.launch {
            var last = settings.current.gestureMode to settings.current.gestureSensitivity
            settings.state.collect { s ->
                val now = s.gestureMode to s.gestureSensitivity
                if (now != last) { last = now; GestureService.updateSettings(this@AssistantService) }
            }
        }
        scope.launch {
            settings.state.collectLatest { s -> if (s.bubbleVisible) menu.show() else if (job?.isActive != true) menu.hide() }
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.packageName?.toString() != packageName) lastEventAt = SystemClock.uptimeMillis()
    }

    override fun onInterrupt() {
        speaker.stop()
    }

    override fun onUnbind(intent: Intent?): Boolean {
        shutdown()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        shutdown()
        super.onDestroy()
    }

    private fun shutdown() {
        if (Assistant.service !== this) return
        Assistant.service = null
        Assistant.connected.value = false
        Assistant.busy.value = null
        job?.cancel()
        runCatching { voice.stop() }
        runCatching { speaker.shutdown() }
        runCatching { menu.destroy() }
        GestureService.stop(this)
        scope.cancel()
    }

    // ----- AgentHost -----

    override fun status(mode: FloatingMenu.Mode, text: String, durationMs: Long) {
        scope.launch {
            menu.setMode(if (job?.isActive == true && mode == FloatingMenu.Mode.IDLE && durationMs == 0L) FloatingMenu.Mode.WORKING else mode)
            menu.banner(text, durationMs)
        }
    }

    override suspend fun awaitIdle(quietMs: Long, maxMs: Long) {
        val start = SystemClock.uptimeMillis()
        delay(150)
        while (SystemClock.uptimeMillis() - start < maxMs) {
            if (SystemClock.uptimeMillis() - lastEventAt >= quietMs) return
            delay(100)
        }
    }

    override suspend fun listenOnce(): String? {
        if (!micGranted()) return null
        menu.setMode(FloatingMenu.Mode.LISTENING)
        return suspendCancellableCoroutine { cont ->
            voice.start(object : VoiceInput.Listener {
                override fun onPartial(text: String) = menu.banner("🎙 $text", 0)
                override fun onResult(text: String?) { menu.setMode(FloatingMenu.Mode.WORKING); if (cont.isActive) cont.resume(text) }
                override fun onError(code: Int) { menu.setMode(FloatingMenu.Mode.WORKING); if (cont.isActive) cont.resume(null) }
            })
            cont.invokeOnCancellation { scope.launch { voice.stop() } }
        }
    }

    override fun onDailyQuota(resetAt: Long) {
        val already = settings.current.geminiBlockedUntil >= resetAt
        settings.markDailyQuota(resetAt)
        val hour = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(resetAt))
        val msg = "Se acabó el límite diario gratis de Gemini. Hasta las $hour solo funcionarán los comandos básicos: siguiente, buscar, abrir y los gestos."
        status(FloatingMenu.Mode.IDLE, "⚠️ $msg", 8000)
        if (!already) notifier.info(Notifier.ID_QUOTA, "Límite diario de Gemini agotado", msg)
        speaker.say(msg, force = true)
    }

    // ----- Burbuja -----

    override fun onMicTap() {
        if (voice.listening) { voice.stop(); menu.setMode(if (job?.isActive == true) FloatingMenu.Mode.WORKING else FloatingMenu.Mode.IDLE); menu.hideBanner(); return }
        if (guard.waiting) { guard.continueNow(); return }
        startListening()
    }

    override fun onMicLongPress() {
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    override fun onGestureTap() = setGestures(null)

    override fun onStopTap() = cancelTask(spoken = true)

    override fun onMoved(x: Int, y: Int) = settings.setBubblePosition(x, y)

    private fun micGranted() = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun startListening() {
        if (!micGranted()) {
            status(FloatingMenu.Mode.IDLE, "Falta el permiso de micrófono. Abre Timón para darlo.", 5000)
            onMicLongPress()
            return
        }
        if (!voice.available()) {
            status(FloatingMenu.Mode.IDLE, "Este teléfono no tiene reconocimiento de voz. Instala o actualiza la app de Google.", 6000)
            return
        }
        speaker.stop()
        vibrate(20)
        menu.setMode(FloatingMenu.Mode.LISTENING)
        menu.banner("🎙 Te escucho…", 0)
        val startedAt = SystemClock.uptimeMillis()
        voice.start(object : VoiceInput.Listener {
            override fun onPartial(text: String) = menu.banner("🎙 $text", 0)
            override fun onResult(text: String?) {
                listenFallbackTried = false
                onHeard(text)
            }
            override fun onError(code: Int) {
                val fast = SystemClock.uptimeMillis() - startedAt < 1500
                // Algunos sistemas no dejan usar el micrófono en segundo plano: escuchamos desde una actividad.
                if (!listenFallbackTried && (code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS || (fast && code == SpeechRecognizer.ERROR_AUDIO) || (fast && code == SpeechRecognizer.ERROR_CLIENT))) {
                    listenFallbackTried = true
                    listenViaActivity()
                    return
                }
                menu.setMode(if (job?.isActive == true) FloatingMenu.Mode.WORKING else FloatingMenu.Mode.IDLE)
                menu.banner(VoiceInput.errorText(code), 3000)
            }
        })
    }

    private fun listenViaActivity() {
        Assistant.voiceCallback = { text, error ->
            scope.launch {
                if (text != null) onHeard(text)
                else { menu.setMode(FloatingMenu.Mode.IDLE); menu.banner(VoiceInput.errorText(error ?: SpeechRecognizer.ERROR_NO_MATCH), 3000) }
            }
        }
        startActivity(Intent(this, VoiceCaptureActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
    }

    private fun onHeard(text: String?) {
        if (text.isNullOrBlank()) {
            menu.setMode(if (job?.isActive == true) FloatingMenu.Mode.WORKING else FloatingMenu.Mode.IDLE)
            menu.banner("No te escuché", 2500)
            return
        }
        menu.banner("«$text»", 2500)
        runTask(text) { router.handle(text) }
    }

    /** Solo hay una tarea a la vez: una orden nueva sustituye a la anterior (salvo "detener"). */
    private fun runTask(name: String, block: suspend () -> Unit) {
        val previous = job
        job = scope.launch {
            previous?.cancel()
            previous?.join()
            Assistant.busy.value = name
            menu.setBusy(true)
            menu.setMode(FloatingMenu.Mode.WORKING)
            try {
                block()
            } catch (_: CancellationException) {
            } catch (e: Exception) {
                menu.banner("⚠️ Algo falló: ${e.message ?: e.javaClass.simpleName}", 5000)
            } finally {
                if (job === coroutineContext[Job]) {
                    Assistant.busy.value = null
                    menu.setBusy(false)
                    menu.setMode(FloatingMenu.Mode.IDLE)
                    menu.settleBanner()
                    notifier.cancelUnlock()
                }
            }
        }
    }

    fun cancelTask(spoken: Boolean) {
        val running = job?.isActive == true
        job?.cancel()
        voice.stop()
        speaker.stop()
        notifier.cancelUnlock()
        menu.setBusy(false)
        menu.setMode(FloatingMenu.Mode.IDLE)
        if (running) {
            menu.banner("⏹ Tarea detenida", 2500)
            if (spoken) speaker.say("Detenido.")
        } else {
            menu.hideBanner()
        }
    }

    fun continueAfterUnlock() = guard.continueNow()

    // ----- Gestos con la cámara -----

    /** on = null: alternar. */
    fun setGestures(on: Boolean?) {
        val target = on ?: !Assistant.gesturesActive.value
        if (!target) {
            GestureService.stop(this)
            menu.banner("✋ Gestos desactivados · cámara apagada", 2000)
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            menu.banner("Falta el permiso de cámara. Abre Timón para darlo.", 4000)
            onMicLongPress()
            return
        }
        GestureService.start(this)
        menu.banner("✋ Encendiendo la cámara…", 2500)
        scope.launch {
            // HyperOS puede bloquear en silencio que abramos la cámara desde segundo plano.
            repeat(30) { if (Assistant.gesturesActive.value) return@launch; delay(100) }
            if (!Assistant.gesturesActive.value) {
                menu.banner("✋ No se pudo encender la cámara. En la guía de Timón activa «Ventanas emergentes en segundo plano».", 6000)
            }
        }
    }

    fun onGesturesStarted() {
        menu.banner("✋ Gestos activados: mano arriba = siguiente · abajo = anterior", 3500)
    }

    fun onHandGesture(g: HandGesture) {
        if (guard.locked()) return
        scope.launch {
            vibrate(15)
            actions.swipe(if (g == HandGesture.NEXT) Direction.UP else Direction.DOWN)
            menu.banner(if (g == HandGesture.NEXT) "✋ ⏭ Siguiente" else "✋ ⏮ Anterior", 900)
        }
    }

    fun onGestureError(message: String) {
        menu.banner("✋ $message", 5000)
    }

    override fun openReport(id: String) {
        startActivity(
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(ResearchRunner.EXTRA_REPORT, id),
        )
    }

    private fun vibrate(ms: Long) {
        val v = getSystemService(Vibrator::class.java) ?: return
        runCatching { v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)) }
    }
}
