package com.enriquehurtado.lienzoia.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class AppSettings(
    /** 0 = automático (solo núcleos rápidos). */
    val threads: Int = 0,
    val useGpu: Boolean = false,
    val memorySaver: Boolean = false,
    val translate: Boolean = true,
    val useDefaultNegative: Boolean = true,
    val defaultNegative: String = Prompts.DEFAULT_NEGATIVE,
    val steps: Int = 20,
    val cfg: Float = 6f,
    val samplerMethod: String = "dpm++2m",
    val scheduler: String = "karras",
    val format: Format = Format.SQUARE,
    val style: Style = Style.NONE,
    val upscaleTile: Int = 128,
    val previewEnabled: Boolean = true,
    val keepScreenOn: Boolean = false,
    /** Variante del motor de CPU elegida por la prueba de velocidad ("" = automática). */
    val cpuVariant: String = "",
    val setupDone: Boolean = false,
)

/** Ajustes persistentes + estadísticas de tiempo para estimar cuánto tardará cada imagen. */
class SettingsStore(context: Context) {
    private val prefs = context.getSharedPreferences("lienzo", Context.MODE_PRIVATE)

    init {
        // 1.0 guardaba por defecto todos los núcleos; desde 1.1 el valor por defecto es "automático".
        if (prefs.getInt("settingsVersion", 1) < 2) {
            val oldDefault = Runtime.getRuntime().availableProcessors().coerceIn(1, 8)
            if (prefs.getInt("threads", oldDefault) == oldDefault) prefs.edit().putInt("threads", 0).apply()
            prefs.edit().putInt("settingsVersion", 2).apply()
        }
    }

    private val _flow = MutableStateFlow(read())
    val flow: StateFlow<AppSettings> = _flow.asStateFlow()
    val current: AppSettings get() = _flow.value

    private fun read() = AppSettings(
        threads = prefs.getInt("threads", 0),
        useGpu = prefs.getBoolean("useGpu", false),
        memorySaver = prefs.getBoolean("memorySaver", false),
        translate = prefs.getBoolean("translate", true),
        useDefaultNegative = prefs.getBoolean("useDefaultNegative", true),
        defaultNegative = prefs.getString("defaultNegative", null) ?: Prompts.DEFAULT_NEGATIVE,
        steps = prefs.getInt("steps", 20),
        cfg = prefs.getFloat("cfg", 6f),
        samplerMethod = prefs.getString("samplerMethod", null) ?: "dpm++2m",
        scheduler = prefs.getString("scheduler", null) ?: "karras",
        format = runCatching { Format.valueOf(prefs.getString("format", null) ?: "") }.getOrDefault(Format.SQUARE),
        style = runCatching { Style.valueOf(prefs.getString("style", null) ?: "") }.getOrDefault(Style.NONE),
        upscaleTile = prefs.getInt("upscaleTile", 128),
        previewEnabled = prefs.getBoolean("previewEnabled", true),
        keepScreenOn = prefs.getBoolean("keepScreenOn", false),
        cpuVariant = prefs.getString("cpuVariant", null) ?: "",
        setupDone = prefs.getBoolean("setupDone", false),
    )

    @Synchronized
    fun update(transform: (AppSettings) -> AppSettings) {
        val s = transform(_flow.value)
        prefs.edit()
            .putInt("threads", s.threads)
            .putBoolean("useGpu", s.useGpu)
            .putBoolean("memorySaver", s.memorySaver)
            .putBoolean("translate", s.translate)
            .putBoolean("useDefaultNegative", s.useDefaultNegative)
            .putString("defaultNegative", s.defaultNegative)
            .putInt("steps", s.steps)
            .putFloat("cfg", s.cfg)
            .putString("samplerMethod", s.samplerMethod)
            .putString("scheduler", s.scheduler)
            .putString("format", s.format.name)
            .putString("style", s.style.name)
            .putInt("upscaleTile", s.upscaleTile)
            .putBoolean("previewEnabled", s.previewEnabled)
            .putBoolean("keepScreenOn", s.keepScreenOn)
            .putString("cpuVariant", s.cpuVariant)
            .putBoolean("setupDone", s.setupDone)
            .apply()
        _flow.value = s
    }

    // --- Borradores del formulario ---
    var draftPrompt: String
        get() = prefs.getString("draftPrompt", "") ?: ""
        set(v) = prefs.edit().putString("draftPrompt", v).apply()
    var draftNegative: String
        get() = prefs.getString("draftNegative", "") ?: ""
        set(v) = prefs.edit().putString("draftNegative", v).apply()

    // --- Protección contra cierres de la GPU ---
    /** Se marca justo antes de usar la GPU; si la app muere a mitad, al volver se desactiva la GPU. */
    var gpuRunInProgress: Boolean
        get() = prefs.getBoolean("gpuRunInProgress", false)
        set(v) {
            prefs.edit().putBoolean("gpuRunInProgress", v).commit()
        }
    var gpuCrashNotice: Boolean
        get() = prefs.getBoolean("gpuCrashNotice", false)
        set(v) = prefs.edit().putBoolean("gpuCrashNotice", v).apply()

    // --- Estadísticas de tiempo (por megapíxel) ---
    private fun key(kind: String, backend: String) = "t_${kind}_$backend"

    fun recordSeconds(kind: String, backend: String, megapixels: Float, seconds: Float) {
        if (seconds <= 0f || megapixels <= 0f) return
        val perMp = seconds / megapixels
        val old = prefs.getFloat(key(kind, backend), -1f)
        val v = if (old <= 0f) perMp else old * 0.6f + perMp * 0.4f
        prefs.edit().putFloat(key(kind, backend), v).apply()
    }

    /** Segundos estimados, o null si aún no hay datos. */
    fun estimateSeconds(kind: String, backend: String, megapixels: Float): Float? {
        val v = prefs.getFloat(key(kind, backend), -1f)
        return if (v > 0f) v * megapixels else null
    }
}
