package com.timon.app.gestures

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import com.timon.app.core.Assistant
import com.timon.app.logic.HandGesture

/**
 * Comunicación entre el proceso de la cámara de gestos (":gestos") y el proceso principal,
 * con difusiones que solo puede recibir la propia app.
 */
object GestureBridge {
    private const val ACTION_STATE = "com.timon.app.GESTURE_STATE"
    private const val ACTION_EVENT = "com.timon.app.GESTURE_EVENT"
    private const val EXTRA_ACTIVE = "active"
    private const val EXTRA_ERROR = "error"
    private const val EXTRA_NEXT = "next"

    // ----- Desde el proceso de gestos -----

    fun sendState(context: Context, active: Boolean, error: String? = null) {
        context.sendBroadcast(
            Intent(ACTION_STATE).setPackage(context.packageName).putExtra(EXTRA_ACTIVE, active).putExtra(EXTRA_ERROR, error),
        )
    }

    fun sendGesture(context: Context, gesture: HandGesture) {
        context.sendBroadcast(Intent(ACTION_EVENT).setPackage(context.packageName).putExtra(EXTRA_NEXT, gesture == HandGesture.NEXT))
    }

    // ----- En el proceso principal -----

    fun register(context: Context) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) {
                when (intent.action) {
                    ACTION_STATE -> {
                        val active = intent.getBooleanExtra(EXTRA_ACTIVE, false)
                        val wasActive = Assistant.gesturesActive.value
                        Assistant.gesturesActive.value = active
                        val error = intent.getStringExtra(EXTRA_ERROR)
                        when {
                            error != null -> Assistant.service?.onGestureError(error)
                            active && !wasActive -> Assistant.service?.onGesturesStarted()
                        }
                    }
                    ACTION_EVENT -> {
                        val next = intent.getBooleanExtra(EXTRA_NEXT, true)
                        Assistant.service?.onHandGesture(if (next) HandGesture.NEXT else HandGesture.PREVIOUS)
                    }
                }
            }
        }
        ContextCompat.registerReceiver(
            context.applicationContext, receiver,
            IntentFilter().apply { addAction(ACTION_STATE); addAction(ACTION_EVENT) },
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
    }
}
