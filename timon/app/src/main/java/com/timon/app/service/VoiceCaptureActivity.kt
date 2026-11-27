package com.timon.app.service

import android.app.Activity
import android.os.Bundle
import com.timon.app.TimonApp
import com.timon.app.core.Assistant

/**
 * Respaldo: si el sistema no deja usar el micrófono desde segundo plano, escuchamos desde esta
 * actividad invisible (al estar en primer plano, Android lo permite) y devolvemos el texto al servicio.
 */
class VoiceCaptureActivity : Activity() {
    private var voice: VoiceInput? = null
    private var delivered = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val settings = (application as TimonApp).settings
        voice = VoiceInput(this) { settings.current.language }.also { v ->
            v.start(object : VoiceInput.Listener {
                override fun onPartial(text: String) {}
                override fun onResult(text: String?) = deliver(text, null)
                override fun onError(code: Int) = deliver(null, code)
            })
        }
    }

    private fun deliver(text: String?, error: Int?) {
        if (delivered) return
        delivered = true
        Assistant.voiceCallback?.invoke(text, error)
        Assistant.voiceCallback = null
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
    }

    override fun onDestroy() {
        voice?.stop()
        if (!delivered) deliver(null, android.speech.SpeechRecognizer.ERROR_CLIENT)
        super.onDestroy()
    }
}
