package com.enriquehurtado.lienzoia.engine

/** Recibe el progreso desde C++ (sd_jni.cpp). Los nombres y firmas no se pueden cambiar. */
interface NativeListener {
    fun onStage(stage: String, completed: Long, total: Long)
    fun onStep(step: Int, steps: Int, seconds: Float)
    fun onPreview(rgb: ByteArray, width: Int, height: Int, channels: Int)
}

/** Funciones nativas de liblienzo.so (stable-diffusion.cpp + ggml). */
object SdNative {
    const val STATUS_OK = 0
    const val STATUS_OUT_OF_MEMORY = 6
    const val STATUS_CANCELLED = 10

    @Volatile
    var devices: String = ""
        private set

    @Volatile
    private var loaded = false

    @Volatile
    var gpuLoaded = false
        private set

    /** Carga la biblioteca y elige la variante de CPU más rápida para este procesador. */
    @Synchronized
    fun ensureLoaded(nativeLibDir: String, preferredCpuVariant: String = "") {
        if (loaded) return
        System.loadLibrary("lienzo")
        devices = initBackends(nativeLibDir, false, preferredCpuVariant)
        loaded = true
    }

    /** Carga el backend Vulkan (solo si el usuario activa la GPU). */
    @Synchronized
    fun ensureGpuLoaded(nativeLibDir: String) {
        ensureLoaded(nativeLibDir)
        if (gpuLoaded) return
        devices = initBackends(nativeLibDir, true, "")
        gpuLoaded = true
    }

    fun hasVulkanDevice(): Boolean = devices.lineSequence().any { it.startsWith("Vulkan", ignoreCase = true) }

    @JvmStatic external fun initBackends(libDir: String, gpu: Boolean, preferredCpuVariant: String): String

    /** "archivo\tpuntuación" por línea; puntuación 0 = no soportada por este procesador. */
    @JvmStatic external fun cpuVariants(libDir: String): String
    @JvmStatic external fun currentCpuVariant(): String
    @JvmStatic external fun switchCpuVariant(libDir: String, file: String): Boolean
    @JvmStatic external fun systemInfo(): String
    @JvmStatic external fun recentLog(): String
    @JvmStatic external fun lastError(): String

    @JvmStatic external fun createEngine(
        modelPath: String,
        threads: Int,
        backend: String,
        flashAttn: Boolean,
        mmap: Boolean,
        batchedCfg: Boolean,
    ): Long

    @JvmStatic external fun destroyEngine(handle: Long)
    @JvmStatic external fun cancel(handle: Long)

    /** Devuelve RGB empaquetado; info = [ancho, alto, canales, estado]. */
    @JvmStatic external fun generate(
        handle: Long,
        prompt: String,
        negative: String,
        width: Int,
        height: Int,
        steps: Int,
        cfg: Float,
        seed: Long,
        sampler: String,
        scheduler: String,
        clipSkip: Int,
        vaeTiling: Boolean,
        vaeTileSize: Int,
        vaeTileOverlap: Float,
        preview: Boolean,
        listener: NativeListener?,
        info: IntArray,
    ): ByteArray?

    @JvmStatic external fun cancelUpscale()

    /** Devuelve RGB empaquetado; info = [ancho, alto, escala, estado]. */
    @JvmStatic external fun upscale(
        modelPath: String,
        threads: Int,
        backend: String,
        rgb: ByteArray,
        width: Int,
        height: Int,
        tile: Int,
        overlap: Int,
        listener: NativeListener?,
        info: IntArray,
    ): ByteArray?
}
