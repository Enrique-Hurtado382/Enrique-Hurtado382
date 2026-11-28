package com.enriquehurtado.lienzoia.engine

import android.content.ComponentCallbacks2
import android.content.Context
import android.util.Log
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

data class EngineConfig(
    val modelPath: String,
    val threads: Int,
    val backend: String,
    val flashAttn: Boolean = true,
    val mmap: Boolean = true,
    val batchedCfg: Boolean = true,
)

class EngineException(val status: Int, message: String) : Exception(message)

class RgbImage(val width: Int, val height: Int, val rgb: ByteArray)

/**
 * Dueño del contexto nativo. Todas las operaciones pesadas pasan por aquí, una cada vez.
 * El modelo se carga de forma diferida en la primera generación y se mantiene en memoria
 * (respaldado por el archivo gracias a mmap) mientras la app se usa.
 */
class EngineManager(private val context: Context) {
    private val lock = ReentrantLock()
    private var handle = 0L
    private var config: EngineConfig? = null

    @Volatile
    private var busy = false

    @Volatile
    private var cancelRequested = false

    fun loadLibrary() {
        SdNative.ensureLoaded(context.applicationInfo.nativeLibraryDir, com.enriquehurtado.lienzoia.AppGraph.settings.current.cpuVariant)
    }

    data class CpuVariant(val file: String, val score: Int) {
        /** Nombre legible, p. ej. "ARMv8.6 (NEON + i8mm)". */
        val label: String
            get() {
                val arch = Regex("armv[0-9.]+").find(file)?.value?.replace("armv", "ARMv") ?: file
                val extra = when {
                    file.contains("armv9.2") -> "SVE + SME"
                    file.contains("armv9") -> "SVE2 + i8mm"
                    file.contains("armv8.6") -> "NEON + i8mm"
                    file.contains("armv8.2_2") -> "NEON + dotprod + fp16"
                    file.contains("armv8.2") -> "NEON + dotprod"
                    else -> "NEON"
                }
                return "$arch ($extra)"
            }
    }

    fun cpuVariants(): List<CpuVariant> {
        loadLibrary()
        return SdNative.cpuVariants(context.applicationInfo.nativeLibraryDir).lines().mapNotNull { line ->
            val parts = line.split('\t')
            if (parts.size == 2) parts[1].toIntOrNull()?.let { CpuVariant(parts[0], it) } else null
        }
    }

    fun currentCpuVariant(): String {
        loadLibrary()
        return SdNative.currentCpuVariant()
    }

    /** Cambia la variante de CPU; libera antes el modelo (no puede haber contextos vivos). */
    fun switchCpuVariant(file: String): Boolean = lock.withLock {
        loadLibrary()
        if (handle != 0L) {
            SdNative.destroyEngine(handle)
            handle = 0L
            config = null
        }
        SdNative.switchCpuVariant(context.applicationInfo.nativeLibraryDir, file)
    }

    /** Devuelve true si hay una GPU Vulkan utilizable. Llamar con la protección contra cierres activa. */
    fun loadGpu(): Boolean {
        SdNative.ensureGpuLoaded(context.applicationInfo.nativeLibraryDir)
        return SdNative.hasVulkanDevice()
    }

    private fun ensureContext(cfg: EngineConfig) {
        loadLibrary()
        if (handle != 0L && config == cfg) return
        if (handle != 0L) {
            SdNative.destroyEngine(handle)
            handle = 0L
        }
        val h = SdNative.createEngine(cfg.modelPath, cfg.threads, cfg.backend, cfg.flashAttn, cfg.mmap, cfg.batchedCfg)
        if (h == 0L) throw EngineException(1, "No se pudo preparar el modelo: " + SdNative.lastError())
        handle = h
        config = cfg
    }

    fun generate(
        cfg: EngineConfig,
        prompt: String,
        negative: String,
        width: Int,
        height: Int,
        steps: Int,
        cfgScale: Float,
        seed: Long,
        sampler: String,
        scheduler: String,
        vaeTiling: Boolean,
        vaeTileSize: Int,
        vaeTileOverlap: Float,
        preview: Boolean,
        listener: NativeListener,
    ): RgbImage = lock.withLock {
        busy = true
        cancelRequested = false
        try {
            ensureContext(cfg)
            val info = IntArray(4)
            val rgb = SdNative.generate(
                handle, prompt, negative, width, height, steps, cfgScale, seed, sampler, scheduler,
                0, vaeTiling, vaeTileSize, vaeTileOverlap, preview, listener, info,
            )
            if (rgb == null || info[3] != SdNative.STATUS_OK) {
                val status = if (info[3] != 0) info[3] else 1
                if (status == SdNative.STATUS_CANCELLED || cancelRequested) {
                    throw EngineException(SdNative.STATUS_CANCELLED, "Cancelado")
                }
                throw EngineException(status, SdNative.lastError())
            }
            if (info[2] != 3) throw EngineException(1, "Formato de imagen inesperado (${info[2]} canales)")
            RgbImage(info[0], info[1], rgb)
        } finally {
            busy = false
        }
    }

    fun upscale(
        modelPath: String,
        threads: Int,
        backend: String,
        input: RgbImage,
        tile: Int,
        overlap: Int,
        listener: NativeListener,
    ): Pair<RgbImage, Int> = lock.withLock {
        busy = true
        cancelRequested = false
        try {
            loadLibrary()
            val info = IntArray(4)
            val rgb = SdNative.upscale(
                modelPath, threads, backend, input.rgb, input.width, input.height, tile, overlap, listener, info,
            )
            if (rgb == null || info[3] != SdNative.STATUS_OK) {
                if (info[3] == SdNative.STATUS_CANCELLED || cancelRequested) {
                    throw EngineException(SdNative.STATUS_CANCELLED, "Cancelado")
                }
                throw EngineException(if (info[3] != 0) info[3] else 1, SdNative.lastError())
            }
            RgbImage(info[0], info[1], rgb) to info[2]
        } finally {
            busy = false
        }
    }

    /** Se puede llamar desde cualquier hilo. */
    fun cancel() {
        cancelRequested = true
        val h = handle
        if (h != 0L) SdNative.cancel(h)
        runCatching { SdNative.cancelUpscale() }
    }

    /** Libera el modelo si no se está usando (p. ej. al salir de la app). */
    fun releaseIfIdle(): Boolean {
        if (busy || !lock.tryLock()) return false
        try {
            if (handle != 0L) {
                Log.i("Lienzo", "Liberando el modelo de la memoria")
                SdNative.destroyEngine(handle)
                handle = 0L
                config = null
            }
            return true
        } finally {
            lock.unlock()
        }
    }

    /** Fuerza recrear el contexto en la próxima generación (p. ej. tras un error de memoria). */
    fun reset() = lock.withLock {
        if (handle != 0L) {
            SdNative.destroyEngine(handle)
            handle = 0L
            config = null
        }
    }

    fun onTrimMemory(level: Int) {
        // La interfaz ya no se ve y no hay trabajo en curso: soltamos el modelo para que
        // el sistema no tenga que cerrar la app. Volver a cargarlo tarda solo unos segundos.
        if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN && !busy) {
            releaseIfIdle()
        }
    }

    val isBusy: Boolean get() = busy
}
