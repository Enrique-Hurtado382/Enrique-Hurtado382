package com.timon.app.core

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import com.timon.app.logic.GeminiErrors
import com.timon.app.logic.GestureMode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.security.KeyStore
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class AppSettings(
    val hasApiKey: Boolean = false,
    val model: String = SettingsStore.DEFAULT_MODEL,
    val researchPages: Int = 5,
    /** Leer cada página completa deslizando hasta el final (más lento, más información). */
    val readFullPages: Boolean = true,
    val maxSteps: Int = 25,
    /** Enviar a Gemini una captura de la pantalla (nunca si hay un campo de contraseña). */
    val screenshots: Boolean = true,
    val speak: Boolean = true,
    val language: String = "es-MX",
    val gestureMode: GestureMode = GestureMode.BOTH,
    val gestureSensitivity: Float = 0.5f,
    val bubbleVisible: Boolean = true,
    /** Gemini no se usa hasta esta hora (límite diario agotado). */
    val geminiBlockedUntil: Long = 0L,
    val geminiCallsToday: Int = 0,
    /** Pasos de la guía que no se pueden comprobar y el usuario marcó como hechos. */
    val confirmedSteps: Set<String> = emptySet(),
    val onboardingSeen: Boolean = false,
) {
    fun geminiBlocked(now: Long = System.currentTimeMillis()): Boolean = geminiBlockedUntil > now
    fun geminiReady(now: Long = System.currentTimeMillis()): Boolean = hasApiKey && !geminiBlocked(now)
}

/** Ajustes guardados solo en el teléfono. La clave de Gemini se guarda cifrada con el almacén de claves de Android. */
class SettingsStore(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("timon", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(read())
    val state: StateFlow<AppSettings> = _state.asStateFlow()
    val current: AppSettings get() = _state.value

    private fun read(): AppSettings {
        val now = System.currentTimeMillis()
        val today = GeminiErrors.pacificDay(now).toString()
        return AppSettings(
            hasApiKey = prefs.contains(KEY_API),
            model = prefs.getString("model", null)?.takeIf { it.isNotBlank() } ?: DEFAULT_MODEL,
            researchPages = prefs.getInt("research_pages", 5),
            readFullPages = prefs.getBoolean("full_pages", true),
            maxSteps = prefs.getInt("max_steps", 25),
            screenshots = prefs.getBoolean("screenshots", true),
            speak = prefs.getBoolean("speak", true),
            language = prefs.getString("language", null) ?: defaultLanguage(),
            gestureMode = runCatching { GestureMode.valueOf(prefs.getString("gesture_mode", null) ?: "BOTH") }.getOrDefault(GestureMode.BOTH),
            gestureSensitivity = prefs.getFloat("gesture_sensitivity", 0.5f),
            bubbleVisible = prefs.getBoolean("bubble", true),
            geminiBlockedUntil = prefs.getLong("gemini_blocked_until", 0L),
            geminiCallsToday = if (prefs.getString("calls_day", "") == today) prefs.getInt("calls_count", 0) else 0,
            confirmedSteps = prefs.getStringSet("confirmed_steps", emptySet()).orEmpty().toSet(),
            onboardingSeen = prefs.getBoolean("onboarding_seen", false),
        )
    }

    private fun edit(block: SharedPreferences.Editor.() -> Unit) {
        prefs.edit(commit = true, action = block)
        _state.value = read()
    }

    fun refresh() { _state.value = read() }

    fun setModel(v: String) = edit { putString("model", v.trim()) }
    fun setResearchPages(v: Int) = edit { putInt("research_pages", v.coerceIn(1, 10)) }
    fun setMaxSteps(v: Int) = edit { putInt("max_steps", v.coerceIn(5, 50)) }
    fun setReadFullPages(v: Boolean) = edit { putBoolean("full_pages", v) }
    fun setScreenshots(v: Boolean) = edit { putBoolean("screenshots", v) }
    fun setSpeak(v: Boolean) = edit { putBoolean("speak", v) }
    fun setLanguage(v: String) = edit { putString("language", v) }
    fun setGestureMode(v: GestureMode) = edit { putString("gesture_mode", v.name) }
    fun setGestureSensitivity(v: Float) = edit { putFloat("gesture_sensitivity", v.coerceIn(0f, 1f)) }
    fun setBubbleVisible(v: Boolean) = edit { putBoolean("bubble", v) }
    fun setOnboardingSeen() = edit { putBoolean("onboarding_seen", true) }
    fun setStepConfirmed(id: String, done: Boolean) = edit {
        val set = current.confirmedSteps.toMutableSet().apply { if (done) add(id) else remove(id) }
        putStringSet("confirmed_steps", set)
    }

    fun bubblePosition(): Pair<Int, Int>? =
        if (prefs.contains("bubble_x")) prefs.getInt("bubble_x", 0) to prefs.getInt("bubble_y", 0) else null

    fun setBubblePosition(x: Int, y: Int) = prefs.edit { putInt("bubble_x", x); putInt("bubble_y", y) }

    // ----- Cuota de Gemini -----

    fun recordGeminiCall(now: Long = System.currentTimeMillis()) {
        val today = GeminiErrors.pacificDay(now).toString()
        val count = if (prefs.getString("calls_day", "") == today) prefs.getInt("calls_count", 0) else 0
        edit { putString("calls_day", today); putInt("calls_count", count + 1) }
    }

    fun markDailyQuota(resetAt: Long) = edit { putLong("gemini_blocked_until", resetAt) }

    fun clearQuotaBlock() = edit { putLong("gemini_blocked_until", 0L) }

    // ----- Clave de Google AI Studio (cifrada) -----

    fun apiKey(): String? {
        val stored = prefs.getString(KEY_API, null) ?: return null
        return runCatching {
            val bytes = Base64.decode(stored, Base64.NO_WRAP)
            val iv = bytes.copyOfRange(0, 12)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
        }.getOrNull()
    }

    /** Guarda la clave cifrada; con null o vacío la borra. Devuelve false si no se pudo cifrar. */
    fun setApiKey(key: String?): Boolean {
        val clean = key?.trim().orEmpty()
        if (clean.isEmpty()) {
            edit { remove(KEY_API); putLong("gemini_blocked_until", 0L) }
            return true
        }
        return runCatching {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey())
            val out = cipher.iv + cipher.doFinal(clean.toByteArray(Charsets.UTF_8))
            edit { putString(KEY_API, Base64.encodeToString(out, Base64.NO_WRAP)); putLong("gemini_blocked_until", 0L) }
        }.isSuccess
    }

    private fun secretKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    companion object {
        const val DEFAULT_MODEL = "gemini-3.5-flash-lite"
        val SUGGESTED_MODELS = listOf("gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite")
        val LANGUAGES = listOf("es-MX" to "Español (México)", "es-US" to "Español (Latinoamérica / EE. UU.)", "es-ES" to "Español (España)", "es-CO" to "Español (Colombia)", "es-AR" to "Español (Argentina)")
        private const val KEY_API = "api_key_enc"
        private const val KEY_ALIAS = "timon_gemini_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"

        fun defaultLanguage(): String {
            val l = Locale.getDefault()
            return if (l.language == "es" && l.country.isNotEmpty()) "es-${l.country}" else "es-MX"
        }
    }
}
