package com.timon.app.service

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Reconocimiento de voz de Android. Debe usarse desde el hilo principal. */
class VoiceInput(private val context: Context, private val language: () -> String) {

    interface Listener {
        fun onReady() {}
        fun onPartial(text: String) {}
        fun onLevel(rmsDb: Float) {}
        fun onResult(text: String?)
        fun onError(code: Int)
    }

    private var recognizer: SpeechRecognizer? = null
    val listening: Boolean get() = recognizer != null

    fun available(): Boolean = SpeechRecognizer.isRecognitionAvailable(context) || fallbackComponent() != null

    /** Si no hay reconocedor por defecto (pasa en algunas ROM), usamos el primero instalado (normalmente Google). */
    private fun fallbackComponent(): ComponentName? {
        val services = context.packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
        val preferred = services.sortedByDescending { it.serviceInfo.packageName.startsWith("com.google") }
        return preferred.firstOrNull()?.serviceInfo?.let { ComponentName(it.packageName, it.name) }
    }

    fun start(listener: Listener) {
        stop()
        val sr = if (SpeechRecognizer.isRecognitionAvailable(context)) {
            SpeechRecognizer.createSpeechRecognizer(context)
        } else {
            val c = fallbackComponent() ?: run { listener.onError(SpeechRecognizer.ERROR_CLIENT); return }
            SpeechRecognizer.createSpeechRecognizer(context, c)
        }
        recognizer = sr
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) = listener.onReady()
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) = listener.onLevel(rmsdB)
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
            override fun onPartialResults(partialResults: Bundle?) {
                partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    ?.takeIf { it.isNotBlank() }?.let(listener::onPartial)
            }
            override fun onResults(results: Bundle?) {
                val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                release()
                listener.onResult(text?.takeIf { it.isNotBlank() })
            }
            override fun onError(error: Int) {
                release()
                listener.onError(error)
            }
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language())
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language())
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L)
        try {
            sr.startListening(intent)
        } catch (e: Exception) {
            release()
            listener.onError(SpeechRecognizer.ERROR_CLIENT)
        }
    }

    fun stop() {
        recognizer?.let { runCatching { it.cancel() } }
        release()
    }

    private fun release() {
        recognizer?.let { runCatching { it.destroy() } }
        recognizer = null
    }

    companion object {
        fun errorText(code: Int): String = when (code) {
            SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No te escuché. Toca la burbuja e inténtalo otra vez."
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Falta el permiso de micrófono. Ábreme y completa la guía."
            SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "El reconocimiento de voz necesita conexión ahora mismo."
            SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "El micrófono está ocupado. Inténtalo en un momento."
            SpeechRecognizer.ERROR_AUDIO -> "No pude usar el micrófono."
            else -> "No pude escuchar (error $code)."
        }
    }
}

/** Voz del asistente (texto a voz de Android). */
class Speaker(context: Context, private val language: () -> String, private val enabled: () -> Boolean) {
    private var ready = false
    private val pending = mutableListOf<String>()
    private val waits = ConcurrentHashMap<String, CompletableDeferred<Unit>>()
    private val tts: TextToSpeech = TextToSpeech(context.applicationContext) { status ->
        ready = status == TextToSpeech.SUCCESS
        if (ready) {
            applyLanguage()
            synchronized(pending) { pending.forEach { speakNow(it, null) }; pending.clear() }
        }
    }

    init {
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) { utteranceId?.let { waits.remove(it)?.complete(Unit) } }
            @Deprecated("Deprecated in Java", ReplaceWith("onError(utteranceId, errorCode)"))
            @Suppress("OVERRIDE_DEPRECATION")
            override fun onError(utteranceId: String?) { utteranceId?.let { waits.remove(it)?.complete(Unit) } }
            override fun onError(utteranceId: String?, errorCode: Int) { utteranceId?.let { waits.remove(it)?.complete(Unit) } }
        })
    }

    private fun applyLanguage() {
        val wanted = Locale.forLanguageTag(language())
        val r = tts.setLanguage(wanted)
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.forLanguageTag("es"))
    }

    private fun speakNow(text: String, id: String?) {
        applyLanguage()
        tts.speak(text, TextToSpeech.QUEUE_ADD, null, id ?: UUID.randomUUID().toString())
    }

    /** [force]: se dice aunque el usuario haya desactivado las respuestas habladas (avisos de seguridad). */
    fun say(text: String, force: Boolean = false) {
        if (text.isBlank() || (!force && !enabled())) return
        if (ready) speakNow(text, null) else synchronized(pending) { pending += text }
    }

    /** Habla y espera a que termine (máximo 20 s). */
    suspend fun sayAndWait(text: String, force: Boolean = false) {
        if (text.isBlank() || (!force && !enabled())) return
        if (!ready) { say(text, force); return }
        val id = UUID.randomUUID().toString()
        val done = CompletableDeferred<Unit>()
        waits[id] = done
        speakNow(text, id)
        withTimeoutOrNull(20_000) { done.await() }
        waits.remove(id)
    }

    fun stop() { runCatching { tts.stop() } }

    fun shutdown() { runCatching { tts.shutdown() } }
}
