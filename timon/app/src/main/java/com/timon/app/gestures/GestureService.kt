package com.timon.app.gestures

import android.Manifest
import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.gesturerecognizer.GestureRecognizer
import com.google.mediapipe.tasks.vision.gesturerecognizer.GestureRecognizerResult
import com.timon.app.core.Assistant
import com.timon.app.core.Notifier
import com.timon.app.logic.GestureMode
import com.timon.app.logic.HandSample
import com.timon.app.logic.SwipeDetector
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Control por gestos: la cámara frontal + MediaPipe (en el teléfono, sin internet ni Gemini).
 *
 * Corre en su propio proceso (":gestos"): si la cámara o MediaPipe fallaran, solo se cierra este
 * proceso y la burbuja y el asistente siguen funcionando. Se comunica con el proceso principal
 * mediante difusiones internas de la app ([GestureBridge]).
 *
 * Es un servicio en primer plano con notificación visible mientras la cámara está encendida.
 * Con la pantalla apagada suelta la cámara para no gastar batería.
 */
class GestureService : LifecycleService() {

    private val main = Handler(Looper.getMainLooper())
    private var recognizer: GestureRecognizer? = null
    private var provider: ProcessCameraProvider? = null
    private var executor: ExecutorService? = null
    private val detector = SwipeDetector()
    @Volatile private var lastFrameAt = 0L
    @Volatile private var lastTimestamp = 0L
    @Volatile private var running = false

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> { detector.reset(); unbindCamera() }
                Intent.ACTION_SCREEN_ON -> if (running && recognizer != null) bindCamera()
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        when (intent?.action) {
            ACTION_STOP -> { stopEverything(null); return START_NOT_STICKY }
            ACTION_UPDATE -> { applySettings(intent); return START_NOT_STICKY }
        }
        // Primero startForeground: Android exige llamarlo siempre tras startForegroundService.
        try {
            val type = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA else 0
            ServiceCompat.startForeground(this, Notifier.ID_GESTURES, Notifier(this).gestureNotification(), type)
        } catch (t: Throwable) {
            stopEverything("Android no dejó encender la cámara (${t.javaClass.simpleName}). Abre Timón y vuelve a intentarlo.")
            return START_NOT_STICKY
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            stopEverything("Falta el permiso de cámara.")
            return START_NOT_STICKY
        }
        if (intent != null) applySettings(intent)
        if (!running) {
            running = true
            GestureBridge.sendState(this, active = true)
            ContextCompat.registerReceiver(
                this, screenReceiver,
                IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON) },
                ContextCompat.RECEIVER_NOT_EXPORTED,
            )
            executor = Executors.newSingleThreadExecutor().also { it.execute { setupRecognizer() } }
        }
        return START_NOT_STICKY
    }

    private fun applySettings(intent: Intent) {
        intent.getStringExtra(EXTRA_MODE)?.let { m -> runCatching { detector.mode = GestureMode.valueOf(m) } }
        if (intent.hasExtra(EXTRA_SENSITIVITY)) detector.minTravel = SwipeDetector.travelFor(intent.getFloatExtra(EXTRA_SENSITIVITY, 0.5f))
    }

    private fun setupRecognizer() {
        try {
            val options = GestureRecognizer.GestureRecognizerOptions.builder()
                .setBaseOptions(BaseOptions.builder().setModelAssetPath(MODEL).setDelegate(Delegate.CPU).build())
                .setRunningMode(RunningMode.LIVE_STREAM)
                .setNumHands(1)
                .setMinHandDetectionConfidence(0.6f)
                .setMinHandPresenceConfidence(0.6f)
                .setMinTrackingConfidence(0.5f)
                .setResultListener { result: GestureRecognizerResult, _ -> safely { onResult(result) } }
                .setErrorListener { e -> main.post { stopEverything("Error del detector de manos: ${e.message}") } }
                .build()
            recognizer = GestureRecognizer.createFromOptions(this, options)
            main.post { if (running) bindCamera() }
        } catch (t: Throwable) {
            // Throwable (no solo Exception): un fallo al cargar MediaPipe no debe cerrar nada más.
            main.post { stopEverything("No se pudo cargar el detector de manos (${t.javaClass.simpleName}).") }
        }
    }

    private fun bindCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            if (!running) return@addListener
            try {
                val p = future.get()
                provider = p
                val a = ImageAnalysis.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setResolutionStrategy(ResolutionStrategy(Size(480, 360), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
                            .build(),
                    )
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                    .build()
                a.setAnalyzer(executor ?: return@addListener) { frame -> analyze(frame) }
                p.unbindAll()
                p.bindToLifecycle(this, CameraSelector.DEFAULT_FRONT_CAMERA, a)
            } catch (t: Throwable) {
                stopEverything("No se pudo abrir la cámara frontal (${t.javaClass.simpleName}).")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun unbindCamera() {
        runCatching { provider?.unbindAll() }
    }

    private fun analyze(frame: ImageProxy) {
        val now = SystemClock.uptimeMillis()
        // ~12 fotogramas por segundo bastan y ahorran batería.
        if (now - lastFrameAt < 80 || recognizer == null || !running) { frame.close(); return }
        lastFrameAt = now
        try {
            val bitmap = frame.toBitmap()
            val rotation = frame.imageInfo.rotationDegrees
            frame.close()
            val upright = if (rotation != 0) {
                Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(rotation.toFloat()) }, false)
            } else bitmap
            val ts = maxOf(now, lastTimestamp + 1)
            lastTimestamp = ts
            recognizer?.recognizeAsync(BitmapImageBuilder(upright).build(), ts)
        } catch (t: Throwable) {
            runCatching { frame.close() }
        }
    }

    private fun onResult(result: GestureRecognizerResult) {
        val hands = result.landmarks()
        val sample = if (hands.isEmpty()) null else {
            val lm = hands[0]
            // Centro de la palma: muñeca y nudillos.
            val idx = intArrayOf(0, 5, 9, 13, 17)
            val x = idx.map { lm[it].x() }.average().toFloat()
            val y = idx.map { lm[it].y() }.average().toFloat()
            val top = result.gestures().firstOrNull()?.firstOrNull()
            HandSample(x, y, top?.categoryName(), top?.score() ?: 0f)
        }
        val gesture = detector.onFrame(result.timestampMs(), sample) ?: return
        GestureBridge.sendGesture(this, gesture)
    }

    private inline fun safely(block: () -> Unit) {
        try { block() } catch (_: Throwable) { }
    }

    private fun stopEverything(error: String?) {
        if (running) runCatching { unregisterReceiver(screenReceiver) }
        running = false
        unbindCamera()
        runCatching { recognizer?.close() }
        recognizer = null
        executor?.shutdown()
        executor = null
        GestureBridge.sendState(this, active = false, error = error)
        runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
        stopSelf()
    }

    override fun onDestroy() {
        if (running) stopEverything(null)
        super.onDestroy()
    }

    companion object {
        private const val MODEL = "gesture_recognizer.task"
        const val PROCESS_SUFFIX = ":gestos"
        const val ACTION_START = "com.timon.app.GESTURES_START"
        const val ACTION_STOP = "com.timon.app.GESTURES_STOP"
        const val ACTION_UPDATE = "com.timon.app.GESTURES_UPDATE"
        const val EXTRA_MODE = "mode"
        const val EXTRA_SENSITIVITY = "sensitivity"

        private fun settingsIntent(context: Context, action: String): Intent {
            val s = com.timon.app.TimonApp.instance.settings.current
            return Intent(context, GestureService::class.java).setAction(action)
                .putExtra(EXTRA_MODE, s.gestureMode.name)
                .putExtra(EXTRA_SENSITIVITY, s.gestureSensitivity)
        }

        /**
         * Android solo deja usar la cámara en un servicio arrancado desde primer plano. Desde la
         * burbuja (segundo plano) pasamos por una actividad invisible de un instante.
         */
        fun start(context: Context, fromForeground: Boolean = false) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                Assistant.service?.onGestureError("Falta el permiso de cámara. Abre Timón y dalo en la guía.")
                return
            }
            if (!fromForeground) {
                context.startActivity(
                    Intent(context, GestureStarterActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
                )
                return
            }
            try {
                ContextCompat.startForegroundService(context, settingsIntent(context, ACTION_START))
            } catch (e: Exception) {
                Assistant.service?.onGestureError("Android no dejó encender la cámara.")
            }
        }

        fun stop(context: Context) {
            if (!Assistant.gesturesActive.value && !isProcessAlive(context)) return
            runCatching { context.startService(Intent(context, GestureService::class.java).setAction(ACTION_STOP)) }
            Assistant.gesturesActive.value = false
        }

        /** Avisa al servicio de que cambiaron el modo o la sensibilidad en Ajustes. */
        fun updateSettings(context: Context) {
            if (!Assistant.gesturesActive.value) return
            runCatching { context.startService(settingsIntent(context, ACTION_UPDATE)) }
        }

        /** ¿Sigue vivo el proceso de gestos? (por si se cerró por un error). */
        fun isProcessAlive(context: Context): Boolean {
            val am = context.getSystemService(ActivityManager::class.java) ?: return false
            val name = context.packageName + PROCESS_SUFFIX
            return am.runningAppProcesses.orEmpty().any { it.processName == name && it.uid == Process.myUid() }
        }
    }
}
