package com.timon.app.gestures

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.timon.app.core.Assistant

/**
 * Android solo deja encender la cámara en un servicio si se arranca desde primer plano.
 * La burbuja abre esta actividad invisible un instante, arranca el servicio y se cierra
 * en cuanto la cámara está encendida (como mucho 1,5 s).
 */
class GestureStarterActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private var waited = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        GestureService.start(this, fromForeground = true)
        handler.post(object : Runnable {
            override fun run() {
                if (Assistant.gesturesActive.value || waited >= 1500) close() else { waited += 100; handler.postDelayed(this, 100) }
            }
        })
    }

    private fun close() {
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
