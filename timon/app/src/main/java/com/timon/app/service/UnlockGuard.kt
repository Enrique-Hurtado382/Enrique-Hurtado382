package com.timon.app.service

import android.app.KeyguardManager
import android.content.Context
import android.os.PowerManager
import com.timon.app.core.Notifier
import com.timon.app.logic.CredentialDetector
import com.timon.app.logic.ScreenSnapshot
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Pausa las tareas cuando el teléfono está bloqueado o una app pide PIN, contraseña, patrón o huella.
 * Timón nunca escribe ni guarda esas credenciales: espera a que el dueño las ponga a mano.
 */
class UnlockGuard(
    context: Context,
    private val speaker: Speaker,
    private val notifier: Notifier,
    private val ui: (mode: FloatingMenu.Mode, text: String) -> Unit,
) {
    enum class Reason { LOCKED, CREDENTIAL }

    private val keyguard = context.getSystemService(KeyguardManager::class.java)
    private val power = context.getSystemService(PowerManager::class.java)
    private val manualContinue = AtomicBoolean(false)

    @Volatile var waiting = false
        private set

    fun locked(): Boolean = keyguard.isKeyguardLocked || !power.isInteractive

    /** Pantalla de credenciales que el dueño ya revisó y nos dijo "continuar" (no volvemos a pausar en ella). */
    @Volatile private var acknowledged: String? = null

    private fun signature(s: ScreenSnapshot): String =
        s.packageName + "|" + s.elements.filter { it.password }.joinToString { "${it.bounds.left},${it.bounds.top}" }

    fun reason(snapshot: ScreenSnapshot?): Reason? = when {
        locked() -> Reason.LOCKED
        snapshot != null && CredentialDetector.needsCredential(snapshot) && signature(snapshot) != acknowledged -> Reason.CREDENTIAL
        else -> null
    }

    /** El usuario pulsó "Ya está, continuar" en la notificación. */
    fun continueNow() = manualContinue.set(true)

    /**
     * Si hace falta desbloquear, avisa y espera hasta 2 minutos.
     * Devuelve true si se puede seguir con la tarea y false si hay que cancelarla.
     */
    suspend fun waitIfNeeded(force: Reason? = null, snapshot: () -> ScreenSnapshot?): Boolean {
        val first = force ?: reason(snapshot()) ?: return true
        waiting = true
        manualContinue.set(false)
        val message = when (first) {
            Reason.LOCKED -> "El teléfono está bloqueado. Desbloquéalo y seguiré con la tarea donde la dejé."
            Reason.CREDENTIAL -> "Esta pantalla pide tu PIN, contraseña o huella. Ponla tú; yo no la veo ni la guardo."
        }
        ui(FloatingMenu.Mode.PAUSED, "🔒 Desbloquea para continuar")
        notifier.showUnlock(message)
        speaker.sayAndWait("Desbloquea para continuar", force = true)

        val ok = withTimeoutOrNull(TIMEOUT_MS) {
            var clearSince = 0L
            while (true) {
                if (manualContinue.getAndSet(false)) {
                    if (!locked()) snapshot()?.let { acknowledged = signature(it) }
                    break
                }
                delay(700)
                val blocked = reason(snapshot()) != null
                if (!blocked) {
                    acknowledged = null
                    if (clearSince == 0L) clearSince = System.currentTimeMillis()
                    // Esperamos un poco para que la app termine de cargar tras el desbloqueo.
                    if (System.currentTimeMillis() - clearSince >= 1200) break
                } else {
                    clearSince = 0L
                }
            }
            true
        } ?: false

        notifier.cancelUnlock()
        waiting = false
        if (!ok) {
            ui(FloatingMenu.Mode.IDLE, "Tarea cancelada: no se desbloqueó en 2 minutos")
            notifier.info(Notifier.ID_TASK, "Tarea cancelada", "No desbloqueaste el teléfono en 2 minutos, así que cancelé la tarea.")
            speaker.sayAndWait("Cancelé la tarea porque no desbloqueaste el teléfono en dos minutos.", force = true)
            return false
        }
        ui(FloatingMenu.Mode.WORKING, "Desbloqueado. Continúo…")
        speaker.say("Gracias, continúo.", force = true)
        return true
    }

    companion object {
        const val TIMEOUT_MS = 120_000L
    }
}
