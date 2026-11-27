package com.timon.app.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.timon.app.gestures.GestureService
import com.timon.app.service.AssistantService
import kotlinx.coroutines.flow.MutableStateFlow

/** Punto de encuentro entre el servicio de accesibilidad, el de gestos y las pantallas de la app. */
object Assistant {
    @Volatile var service: AssistantService? = null

    val connected = MutableStateFlow(false)
    val gesturesActive = MutableStateFlow(false)
    /** Descripción de la tarea en curso, o null. */
    val busy = MutableStateFlow<String?>(null)

    /** La actividad de respaldo entrega aquí lo que escuchó. */
    @Volatile var voiceCallback: ((text: String?, error: Int?) -> Unit)? = null
}

class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            CONTINUE -> Assistant.service?.continueAfterUnlock()
            CANCEL -> Assistant.service?.cancelTask(spoken = true)
            STOP_GESTURES -> GestureService.stop(context)
        }
    }

    companion object {
        const val CONTINUE = "com.timon.app.CONTINUE"
        const val CANCEL = "com.timon.app.CANCEL"
        const val STOP_GESTURES = "com.timon.app.STOP_GESTURES"
    }
}
