package com.enriquehurtado.lienzoia.work

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.BuildConfig
import com.enriquehurtado.lienzoia.data.EntryKind
import com.enriquehurtado.lienzoia.data.HistoryEntry
import com.enriquehurtado.lienzoia.data.ModelCatalog
import com.enriquehurtado.lienzoia.engine.CpuInfo
import com.enriquehurtado.lienzoia.engine.EngineConfig
import com.enriquehurtado.lienzoia.engine.EngineException
import com.enriquehurtado.lienzoia.engine.NativeListener
import com.enriquehurtado.lienzoia.engine.RgbImage
import com.enriquehurtado.lienzoia.engine.SdNative
import kotlinx.coroutines.runBlocking
import java.util.concurrent.CancellationException
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.roundToLong
import kotlin.random.Random

/**
 * Servicio en primer plano que ejecuta descargas, generaciones y mejoras de resolución.
 * Mantiene la CPU despierta (wake lock parcial) para que el trabajo siga con la pantalla bloqueada
 * y muestra el progreso en una notificación con botón de cancelar.
 */
class WorkService : Service() {
    companion object {
        const val ACTION_CANCEL = "com.enriquehurtado.lienzoia.action.CANCEL"
        private const val TAG = "LienzoWork"
    }

    private val executor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "lienzo-trabajo").apply { priority = Thread.MAX_PRIORITY }
    }
    private val lock = Any()
    private var draining = false
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var lastNotify = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            JobRepository.cancelAll()
            synchronized(lock) { if (!draining) stopSelf() }
            return START_NOT_STICKY
        }
        goForeground(JobRepository.peek()?.kind ?: JobKind.GENERATE)
        synchronized(lock) {
            if (!draining) {
                draining = true
                executor.execute { drain() }
            }
        }
        return START_NOT_STICKY
    }

    /** Android 15+: límite de tiempo de los servicios de sincronización (solo afecta a descargas muy largas). */
    override fun onTimeout(startId: Int, fgsType: Int) {
        Log.w(TAG, "Tiempo máximo del servicio alcanzado; se pausa el trabajo")
        JobRepository.cancelAll()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        releaseLocks()
        executor.shutdown()
        super.onDestroy()
    }

    private fun goForeground(kind: JobKind) {
        val type = when {
            kind == JobKind.DOWNLOAD -> ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            Build.VERSION.SDK_INT >= 34 -> ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            else -> 0
        }
        val state = JobRepository.state.value.let { if (it.running) it else it.copy(title = "Preparando…", detail = "") }
        ServiceCompat.startForeground(this, Notifications.ID_PROGRESS, Notifications.progress(this, state), type)
    }

    private fun drain() {
        acquireWakeLock()
        try {
            while (true) {
                val job = JobRepository.poll() ?: break
                JobRepository.cancelRequested.set(false)
                runCatching { goForeground(job.kind) }
                try {
                    when (job) {
                        is Job.Download -> runDownload()
                        is Job.Generate -> runGenerate(job.request)
                        is Job.Upscale -> runUpscale(job.sourceId, job.factor)
                        is Job.Benchmark -> runBenchmark()
                    }
                } catch (t: Throwable) {
                    handleFailure(job, t)
                }
            }
        } finally {
            releaseLocks()
            val restart = synchronized(lock) {
                if (JobRepository.hasPending()) {
                    true
                } else {
                    draining = false
                    false
                }
            }
            if (restart) {
                executor.execute { drain() }
            } else {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    // ---------------------------------------------------------------- estado y notificación

    private fun publish(force: Boolean = false, transform: (JobState) -> JobState) {
        JobRepository.update(transform)
        val now = System.currentTimeMillis()
        if (force || now - lastNotify > 1000) {
            lastNotify = now
            val s = JobRepository.state.value
            if (s.running) {
                runCatching {
                    NotificationManagerCompat.from(this)
                        .notify(Notifications.ID_PROGRESS, Notifications.progress(this, s))
                }
            }
        }
    }

    private fun begin(kind: JobKind, title: String, sourceId: String? = null) {
        publish(force = true) {
            JobState(
                phase = JobPhase.RUNNING, kind = kind, title = title, sourceId = sourceId,
                startedAt = System.currentTimeMillis(), pending = it.pending,
            )
        }
    }

    private fun handleFailure(job: Job, t: Throwable) {
        val cancelled = t is CancellationException ||
            (t is EngineException && t.status == SdNative.STATUS_CANCELLED) ||
            JobRepository.cancelRequested.get()
        if (cancelled) {
            DiagLog.add("Cancelado (${job.kind})")
            publish(force = true) { it.copy(phase = JobPhase.CANCELLED, title = "Cancelado", detail = "", progress = null, etaSeconds = null) }
            return
        }
        Log.e(TAG, "Fallo en ${job.kind}", t)
        DiagLog.add("ERROR en ${job.kind}: ${t.message ?: t.javaClass.simpleName}")
        val message = when {
            t is EngineException && t.status == SdNative.STATUS_OUT_OF_MEMORY ->
                "No hubo memoria suficiente. Cierra otras apps, activa el modo ahorro de memoria en Ajustes o usa el formato cuadrado."
            t is OutOfMemoryError -> "La imagen es demasiado grande para la memoria disponible."
            t is EngineException -> "Error del motor: ${t.message}"
            else -> t.message ?: t.javaClass.simpleName
        }
        val details = runCatching { SdNative.recentLog().takeLast(4000) }.getOrDefault("")
        publish(force = true) {
            it.copy(phase = JobPhase.FAILED, title = "Algo salió mal", error = message, errorDetails = details, progress = null, etaSeconds = null)
        }
        val title = when (job.kind) {
            JobKind.DOWNLOAD -> "La descarga se detuvo"
            JobKind.GENERATE -> "No se pudo crear la imagen"
            JobKind.UPSCALE -> "No se pudo mejorar la imagen"
            JobKind.BENCHMARK -> "La prueba de velocidad falló"
        }
        Notifications.result(this, title, message, null, null)
    }

    // ---------------------------------------------------------------- descarga inicial

    private fun runDownload() {
        val store = AppGraph.models
        val downloader = ModelDownloader(store)
        val translatorBytes = ModelCatalog.TRANSLATOR_APPROX_BYTES
        val total = ModelCatalog.all.sumOf { it.sizeBytes } + translatorBytes
        begin(JobKind.DOWNLOAD, "Descargando modelos")
        acquireWifiLock()
        var completedBytes = ModelCatalog.all.filter { store.isReady(it) }.sumOf { it.sizeBytes }
        val isCancelled = { JobRepository.cancelRequested.get() }

        for (model in ModelCatalog.all) {
            if (store.isReady(model)) continue
            downloader.download(model, isCancelled) { phase, done, size, speed ->
                val overall = completedBytes + done
                val eta = if (speed > 0 && phase == ModelDownloader.Phase.DOWNLOADING) {
                    ((total - overall) / speed).roundToLong()
                } else {
                    null
                }
                publish {
                    it.copy(
                        title = if (phase == ModelDownloader.Phase.VERIFYING) "Comprobando ${model.title}" else "Descargando ${model.title}",
                        detail = when (phase) {
                            ModelDownloader.Phase.DOWNLOADING ->
                                "${mb(done)} de ${mb(size)} MB · ${"%.1f".format(speed / 1_048_576.0)} MB/s"
                            ModelDownloader.Phase.VERIFYING -> "Verificando integridad… ${(done * 100 / max(1, size))} %"
                        },
                        progress = overall.toFloat() / total,
                        etaSeconds = eta,
                    )
                }
            }
            completedBytes += model.sizeBytes
        }

        publish(force = true) {
            it.copy(title = "Descargando el traductor", detail = "Español → inglés (sin conexión)", progress = completedBytes.toFloat() / total, etaSeconds = null)
        }
        val translatorOk = runCatching { runBlocking { AppGraph.translator.downloadModel() } }
            .onFailure { Log.w(TAG, "Traductor no disponible", it) }
            .isSuccess
        AppGraph.settings.update { it.copy(setupDone = true) }
        publish(force = true) {
            it.copy(
                phase = JobPhase.DONE,
                title = "Todo listo",
                detail = if (translatorOk) "Ya puedes crear imágenes sin internet" else
                    "Modelos listos. El traductor no se pudo descargar: escribe en inglés o reinténtalo en Ajustes.",
                progress = 1f,
                etaSeconds = null,
            )
        }
        Notifications.result(this, "Lienzo IA está listo", "Los modelos se descargaron. Ya funciona sin internet.", null, null)
    }

    // ---------------------------------------------------------------- generación

    private fun backendFor(useGpu: Boolean): String {
        if (!useGpu || !BuildConfig.HAS_VULKAN) return "CPU"
        val ok = runCatching { withGpuGuard("Vulkan0") { AppGraph.engine.loadGpu() } }.getOrDefault(false)
        return if (ok) "Vulkan0" else "CPU"
    }

    private fun runGenerate(r: GenerationRequest) {
        val settings = AppGraph.settings
        val s = settings.current
        begin(JobKind.GENERATE, "Preparando…")
        AppGraph.engine.loadLibrary()

        // 1) Traducción al inglés (sin conexión)
        var promptEn = r.prompt.trim()
        var negativeEn = r.negative.trim()
        var note = ""
        if (r.translate) {
            publish(force = true) { it.copy(title = "Traduciendo al inglés…", detail = "") }
            try {
                runBlocking {
                    promptEn = AppGraph.translator.toEnglish(r.prompt)
                    negativeEn = AppGraph.translator.toEnglish(r.negative)
                }
            } catch (t: Throwable) {
                Log.w(TAG, "Sin traducción", t)
                note = " (sin traducir: el traductor no está disponible)"
            }
        }
        if (JobRepository.cancelRequested.get()) throw CancellationException()
        val fullPrompt = (r.style.prefix + promptEn + r.style.suffix).trim()
        val fullNegative = listOf(if (r.useDefaultNegative) r.defaultNegative else "", negativeEn)
            .filter { it.isNotBlank() }.joinToString(", ")
        val seed = if (r.seed >= 0) r.seed else Random.nextLong(0, 4_294_967_295L)
        publish(force = true) { it.copy(translatedPrompt = promptEn + note) }

        // 2) Generación nativa
        val backend = backendFor(s.useGpu)
        val megapixels = r.width * r.height / 1_000_000f
        val listener = GenerationListener(r.steps, megapixels, backend)
        val threads = CpuInfo.effectiveThreads(s.threads)
        DiagLog.add(
            "Generar ${r.width}x${r.height}, ${r.steps} pasos, $backend (${AppGraph.engine.currentCpuVariant()}), $threads hilos " +
                "(ajuste: ${if (s.threads <= 0) "automático" else s.threads}, ${CpuInfo.describe()})",
        )
        DiagLog.add("Inicio: " + DiagLog.deviceState(this))
        var config = EngineConfig(
            modelPath = AppGraph.models.file(ModelCatalog.imageModel).absolutePath,
            threads = threads,
            backend = backend,
            batchedCfg = !s.memorySaver,
        )
        val started = System.currentTimeMillis()
        val image: RgbImage = try {
            withGpuGuard(backend) {
                generateOnce(config, r, fullPrompt, fullNegative, seed, s.memorySaver, listener)
            }
        } catch (e: EngineException) {
            if (e.status != SdNative.STATUS_OUT_OF_MEMORY || !config.batchedCfg) throw e
            // Reintento automático con el modo de menor consumo de memoria.
            Log.w(TAG, "Sin memoria; reintentando en modo ahorro")
            AppGraph.engine.reset()
            config = config.copy(batchedCfg = false)
            publish(force = true) { it.copy(title = "Reintentando con menos memoria…", detail = "", progress = null) }
            withGpuGuard(backend) { generateOnce(config, r, fullPrompt, fullNegative, seed, true, listener) }
        }
        val duration = System.currentTimeMillis() - started
        listener.recordStats()
        DiagLog.add("Imagen terminada en ${formatDuration(duration / 1000)} · " + DiagLog.deviceState(this))

        // 3) Guardar en el historial
        publish(force = true) { it.copy(title = "Guardando…", detail = "", progress = 1f, etaSeconds = null) }
        val bitmap = ImageUtils.rgbToBitmap(image)
        val entry = AppGraph.history.add(
            bitmap,
            HistoryEntry(
                id = "", kind = EntryKind.GENERATED, createdAt = 0, width = image.width, height = image.height,
                prompt = r.prompt.trim(), promptEn = promptEn, negative = r.negative.trim(), negativeEn = negativeEn,
                fullPrompt = fullPrompt, fullNegative = fullNegative, style = r.style.name,
                steps = r.steps, cfg = r.cfg, seed = seed, sampler = r.samplerMethod, scheduler = r.scheduler,
                durationMs = duration,
            ),
        )
        publish(force = true) {
            it.copy(
                phase = JobPhase.DONE, title = "¡Imagen lista!", detail = "Tardó " + formatDuration(duration / 1000),
                progress = 1f, etaSeconds = null, resultId = entry.id, preview = null,
            )
        }
        Notifications.result(this, "¡Tu imagen está lista!", r.prompt.take(80), entry.id, AppGraph.history.loadThumb(entry))
    }

    private fun generateOnce(
        config: EngineConfig,
        r: GenerationRequest,
        prompt: String,
        negative: String,
        seed: Long,
        lowMemory: Boolean,
        listener: GenerationListener,
    ): RgbImage = AppGraph.engine.generate(
        cfg = config,
        prompt = prompt,
        negative = negative,
        width = r.width,
        height = r.height,
        steps = r.steps,
        cfgScale = r.cfg,
        seed = seed,
        sampler = r.samplerMethod,
        scheduler = r.scheduler,
        vaeTiling = Tuning.vaeTiling(r.width, r.height, lowMemory),
        vaeTileSize = Tuning.vaeTileSize(lowMemory),
        vaeTileOverlap = Tuning.vaeTileOverlap(lowMemory),
        preview = AppGraph.settings.current.previewEnabled,
        listener = listener,
    )

    private fun <T> withGpuGuard(backend: String, block: () -> T): T {
        val gpu = backend != "CPU"
        if (gpu) AppGraph.settings.gpuRunInProgress = true
        try {
            return block()
        } finally {
            if (gpu) AppGraph.settings.gpuRunInProgress = false
        }
    }

    /** Traduce los eventos del motor a textos y porcentajes para la interfaz. */
    private inner class GenerationListener(
        private val steps: Int,
        private val megapixels: Float,
        private val backend: String,
    ) : NativeListener {
        private var stage = ""
        private var samplingStart = 0L
        private var samplingEnd = 0L
        private var decodeStart = 0L
        private var decodeEnd = 0L
        private var lastStep = 0
        private var lastStepAt = 0L
        private var lastPreview = 0L

        private fun decodeEstimate(): Float =
            AppGraph.settings.estimateSeconds("decode", backend, megapixels) ?: 30f

        private fun onSampling(step: Int) {
            val now = System.currentTimeMillis()
            if (samplingStart == 0L) samplingStart = now
            if (step <= lastStep && step != 0) return
            lastStep = step
            var stepSeconds = 0f
            if (step > 0) {
                stepSeconds = (now - (if (lastStepAt > 0) lastStepAt else samplingStart)) / 1000f
                DiagLog.add("paso $step/$steps: ${"%.1f".format(stepSeconds)} s · " + DiagLog.deviceState(this@WorkService))
            }
            lastStepAt = now
            val perStep = if (step > 0) (now - samplingStart) / 1000f / step else
                AppGraph.settings.estimateSeconds("step", backend, megapixels)
            val eta = perStep?.let { ((steps - step) * it + decodeEstimate()).roundToLong() }
            if (step >= steps && samplingEnd == 0L) samplingEnd = now
            publish {
                it.copy(
                    title = "Pintando…",
                    detail = if (step > 0) "Paso $step de $steps · ${"%.1f".format(stepSeconds)} s/paso" else "Paso $step de $steps",
                    progress = 0.05f + 0.85f * step / steps,
                    etaSeconds = eta,
                )
            }
        }

        override fun onStage(stage: String, completed: Long, total: Long) {
            this.stage = stage
            when (stage) {
                // La VAE se carga después de muestrear: en ese caso no se retrocede la barra.
                "loading" -> if (samplingStart != 0L) {
                    publish { it.copy(title = "Revelando la imagen…", detail = "", progress = 0.9f) }
                } else {
                    publish {
                        it.copy(
                            title = "Cargando el modelo…",
                            detail = if (total > 0) "${completed * 100 / total} %" else "",
                            progress = if (total > 0) 0.05f * completed / total else null,
                        )
                    }
                }
                "sampling" -> onSampling(completed.toInt())
                "vae_decode" -> {
                    if (samplingEnd == 0L && samplingStart != 0L) samplingEnd = System.currentTimeMillis()
                    if (decodeStart == 0L) decodeStart = System.currentTimeMillis()
                    publish(force = true) {
                        it.copy(title = "Revelando la imagen…", detail = "", progress = 0.9f, etaSeconds = decodeEstimate().roundToLong())
                    }
                }
                "preparing" -> if (samplingStart == 0L) publish { it.copy(title = "Preparando…", detail = "") }
            }
        }

        override fun onStep(step: Int, steps: Int, seconds: Float) {
            when (stage) {
                "vae_decode" -> {
                    if (decodeStart == 0L) decodeStart = System.currentTimeMillis()
                    if (step >= steps) decodeEnd = System.currentTimeMillis()
                    val elapsed = (System.currentTimeMillis() - decodeStart) / 1000f
                    val eta = if (step > 0) ((steps - step) * elapsed / step).roundToLong() else null
                    publish {
                        it.copy(
                            title = "Revelando la imagen…",
                            detail = "Parte $step de $steps",
                            progress = 0.9f + 0.1f * step / max(1, steps),
                            etaSeconds = eta,
                        )
                    }
                }
                "", "preparing", "sampling" -> if (steps == this.steps) onSampling(step)
            }
        }

        override fun onPreview(rgb: ByteArray, width: Int, height: Int, channels: Int) {
            val now = System.currentTimeMillis()
            if (now - lastPreview < 700 || channels < 3) return
            lastPreview = now
            val bmp = runCatching { ImageUtils.rgbToBitmap(rgb, width, height, channels) }.getOrNull() ?: return
            publish { it.copy(preview = bmp) }
        }

        fun recordStats() {
            if (samplingStart > 0 && samplingEnd > samplingStart) {
                AppGraph.settings.recordSeconds("step", backend, megapixels, (samplingEnd - samplingStart) / 1000f / steps)
            }
            val end = if (decodeEnd > 0) decodeEnd else System.currentTimeMillis()
            if (decodeStart > 0 && end > decodeStart) {
                AppGraph.settings.recordSeconds("decode", backend, megapixels, (end - decodeStart) / 1000f)
            }
        }
    }

    // ---------------------------------------------------------------- prueba de velocidad

    /**
     * Genera una imagen pequeña con distintos números de hilos y se queda con el más rápido.
     * Lo ideal varía según el teléfono, su temperatura y lo que deje usar el sistema.
     */
    private fun runBenchmark() {
        begin(JobKind.BENCHMARK, "Prueba de velocidad")
        AppGraph.engine.loadLibrary()
        val cores = Runtime.getRuntime().availableProcessors()
        val auto = CpuInfo.performanceCores()
        val candidates = listOf(2, 3, 4, auto, 6, cores).filter { it in 1..cores }.distinct().sorted()
        val modelPath = AppGraph.models.file(ModelCatalog.imageModel).absolutePath
        val steps = 3
        val size = 384
        DiagLog.add("Prueba de velocidad con $candidates hilos · ${CpuInfo.describe()}")
        DiagLog.add("Inicio: " + DiagLog.deviceState(this))
        val results = ArrayList<Pair<Int, Float>>()
        for ((i, n) in candidates.withIndex()) {
            if (JobRepository.cancelRequested.get()) throw CancellationException()
            publish(force = true) {
                it.copy(
                    title = "Prueba de velocidad",
                    detail = "Probando con $n núcleos (${i + 1} de ${candidates.size})",
                    progress = i.toFloat() / candidates.size,
                    etaSeconds = null,
                )
            }
            val perStep = measureStep(modelPath, n, size, steps)
            results += n to perStep
            DiagLog.add("  $n hilos: ${"%.2f".format(perStep)} s/paso a ${size}x$size · " + DiagLog.deviceState(this))
        }
        val valid = results.filter { !it.second.isNaN() }
        val best = valid.minByOrNull { it.second } ?: error("No se pudo medir la velocidad")
        AppGraph.settings.update { it.copy(threads = best.first) }
        DiagLog.add("Mejor: ${best.first} hilos")
        var summary = valid.joinToString("\n") { (n, t) ->
            "$n núcleos: ${"%.1f".format(t)} s/paso" + if (n == best.first) "  ← el más rápido" else ""
        }

        // Segunda parte: ¿va más rápido la variante NEON + i8mm que la elegida automáticamente (SVE)?
        val engine = AppGraph.engine
        val variants = engine.cpuVariants().filter { it.score > 0 }
        val current = engine.currentCpuVariant()
        val currentInfo = variants.firstOrNull { it.file == current }
        val alternative = variants.filter { it.file != current && !it.file.contains("armv9") }.maxByOrNull { it.score }
        if (currentInfo != null && alternative != null && !JobRepository.cancelRequested.get()) {
            publish(force = true) {
                it.copy(detail = "Comparando el motor ${alternative.label} con ${currentInfo.label}…", progress = 0.9f)
            }
            var altTime = Float.NaN
            if (engine.switchCpuVariant(alternative.file)) {
                altTime = runCatching { measureStep(modelPath, best.first, size, steps) }.getOrDefault(Float.NaN)
            }
            DiagLog.add("  motor ${alternative.file}: ${"%.2f".format(altTime)} s/paso con ${best.first} hilos")
            val keepAlternative = !altTime.isNaN() && altTime < best.second * 0.9f
            if (keepAlternative) {
                AppGraph.settings.update { it.copy(cpuVariant = alternative.file) }
            } else {
                engine.switchCpuVariant(current)
            }
            summary += "\n\nMotor ${currentInfo.label}: ${"%.1f".format(best.second)} s/paso" +
                (if (!keepAlternative) "  ← el más rápido" else "") +
                "\nMotor ${alternative.label}: " + (if (altTime.isNaN()) "no se pudo medir" else "${"%.1f".format(altTime)} s/paso") +
                (if (keepAlternative) "  ← el más rápido" else "")
            DiagLog.add("Motor elegido: ${engine.currentCpuVariant()}")
        }
        publish(force = true) {
            it.copy(
                phase = JobPhase.DONE,
                title = "Prueba terminada: se usarán ${best.first} núcleos",
                detail = summary + "\n(medido con imágenes pequeñas; una de 512×768 tarda unas 3–4 veces más por paso)",
                progress = 1f,
                etaSeconds = null,
            )
        }
    }

    /** Segundos por paso de una generación corta (se descarta el primer paso, de calentamiento). */
    private fun measureStep(modelPath: String, threads: Int, size: Int, steps: Int): Float {
        val times = LongArray(steps + 1)
        val listener = object : NativeListener {
            private fun mark(step: Int) {
                if (step in 1..steps && times[step] == 0L) times[step] = System.currentTimeMillis()
            }
            override fun onStage(stage: String, completed: Long, total: Long) {
                if (stage == "sampling") mark(completed.toInt())
            }
            override fun onStep(step: Int, steps: Int, seconds: Float) {
                if (steps == times.size - 1) mark(step)
            }
            override fun onPreview(rgb: ByteArray, width: Int, height: Int, channels: Int) {}
        }
        AppGraph.engine.generate(
            cfg = EngineConfig(modelPath = modelPath, threads = threads, backend = "CPU"),
            prompt = "a photo of a cat", negative = "", width = size, height = size, steps = steps,
            cfgScale = 6f, seed = 1, sampler = "euler", scheduler = "discrete",
            vaeTiling = false, vaeTileSize = 256, vaeTileOverlap = 0.25f, preview = false, listener = listener,
        )
        return if (times[1] > 0 && times[steps] > times[1]) (times[steps] - times[1]) / 1000f / (steps - 1) else Float.NaN
    }

    // ---------------------------------------------------------------- mejora de resolución

    private fun runUpscale(sourceId: String, factor: Int) {
        val history = AppGraph.history
        val source = history.get(sourceId) ?: error("La imagen ya no existe")
        begin(JobKind.UPSCALE, "Mejorando resolución ×$factor", sourceId)
        AppGraph.engine.loadLibrary()
        val s = AppGraph.settings.current
        val backend = backendFor(s.useGpu)
        val input = BitmapFactory.decodeFile(history.imageFile(source).absolutePath, BitmapFactory.Options().apply {
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }) ?: error("No se pudo leer la imagen")
        val inputMp = input.width * input.height / 1_000_000f
        val upscaleThreads = CpuInfo.effectiveThreads(s.threads)
        DiagLog.add("Mejorar ×$factor ${input.width}x${input.height}, $upscaleThreads hilos · " + DiagLog.deviceState(this))
        val rgb = ImageUtils.bitmapToRgb(input)
        input.recycle()
        val started = System.currentTimeMillis()

        val listener = object : NativeListener {
            override fun onStage(stage: String, completed: Long, total: Long) {}
            override fun onStep(step: Int, steps: Int, seconds: Float) {
                val eta = if (step > 0) ((steps - step) * seconds / step).roundToLong() else
                    AppGraph.settings.estimateSeconds("upscale", backend, inputMp)?.roundToLong()
                publish {
                    it.copy(
                        title = "Mejorando resolución ×$factor",
                        detail = "Parte $step de $steps",
                        progress = 0.95f * step / max(1, steps),
                        etaSeconds = eta,
                    )
                }
            }
            override fun onPreview(rgb: ByteArray, width: Int, height: Int, channels: Int) {}
        }
        val modelPath = AppGraph.models.file(ModelCatalog.upscaler).absolutePath
        val (out, scale) = withGpuGuard(backend) {
            AppGraph.engine.upscale(modelPath, upscaleThreads, backend, rgb, s.upscaleTile, 16, listener)
        }
        AppGraph.settings.recordSeconds("upscale", backend, inputMp, (System.currentTimeMillis() - started) / 1000f)

        publish(force = true) { it.copy(title = "Guardando…", detail = "", progress = 0.97f, etaSeconds = null) }
        var bitmap = ImageUtils.rgbToBitmap(out)
        if (factor != scale) {
            // El modelo siempre amplía ×4; para ×2 se reduce a la mitad con filtrado (promedia 2×2 píxeles).
            val scaled = Bitmap.createScaledBitmap(bitmap, source.width * factor, source.height * factor, true)
            bitmap.recycle()
            bitmap = scaled
        }
        val entry = history.add(
            bitmap,
            source.copy(id = "", kind = EntryKind.UPSCALED, parentId = source.id, scale = source.scale * factor,
                durationMs = System.currentTimeMillis() - started),
        )
        bitmap.recycle()
        publish(force = true) {
            it.copy(phase = JobPhase.DONE, title = "Resolución mejorada", detail = "${entry.width} × ${entry.height} px",
                progress = 1f, etaSeconds = null, resultId = entry.id)
        }
        Notifications.result(this, "Imagen mejorada ×$factor", "${entry.width} × ${entry.height} px", entry.id, history.loadThumb(entry))
    }

    // ---------------------------------------------------------------- bloqueos de energía

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java)
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LienzoIA:trabajo").apply {
            setReferenceCounted(false)
            acquire(6 * 60 * 60 * 1000L)
        }
    }

    @Suppress("DEPRECATION")
    private fun acquireWifiLock() {
        if (wifiLock?.isHeld == true) return
        val wm = applicationContext.getSystemService(WifiManager::class.java) ?: return
        wifiLock = runCatching {
            wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "LienzoIA:descarga").apply {
                setReferenceCounted(false)
                acquire()
            }
        }.getOrNull()
    }

    private fun releaseLocks() {
        runCatching { if (wakeLock?.isHeld == true) wakeLock?.release() }
        runCatching { if (wifiLock?.isHeld == true) wifiLock?.release() }
        wakeLock = null
        wifiLock = null
    }

    private fun mb(bytes: Long) = bytes / 1_048_576
}
