package com.timon.app.gestures

import android.Manifest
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
import com.timon.app.TimonApp
import com.timon.app.core.Assistant
import com.timon.app.core.Notifier
import com.timon.app.logic.HandSample
import com.timon.app.logic.SwipeDetector
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Control por gestos: la cámara frontal + MediaPipe (en el teléfono, sin internet ni Gemini).
 * Es un servicio en primer plano con notificación visible mientras la cámara está encendida.
 * Con la pantalla apagada suelta la cámara para no gastar batería.
 */
class GestureService : LifecycleService() {

    private val main = Handler(Looper.getMainLooper())
    private var recognizer: GestureRecognizer? = null
    private var provider: ProcessCameraProvider? = null
    private var analysis: ImageAnalysis? = null
    private var executor: ExecutorService? = null
    private val detector = SwipeDetector()
    @Volatile private var lastFrameAt = 0L
    @Volatile private var lastTimestamp = 0L
    @Volatile private var running = false

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> { detector.reset(); unbindCamera() }
                Intent.ACTION_SCREEN_ON -> if (running) bindCamera()
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent?.action == ACTION_STOP) {
            stopEverything()
            return START_NOT_STICKY
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            fail("Falta el permiso de cámara.")
            return START_NOT_STICKY
        }
        try {
            val notification = (application as TimonApp).notifier.gestureNotification()
            val type = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA else 0
            ServiceCompat.startForeground(this, Notifier.ID_GESTURES, notification, type)
        } catch (e: Exception) {
            fail("Android no dejó encender la cámara (${e.javaClass.simpleName}).")
            return START_NOT_STICKY
        }
        if (!running) {
            running = true
            Assistant.gesturesActive.value = true
            main.post { Assistant.service?.onGesturesStarted() }
            ContextCompat.registerReceiver(
                this, screenReceiver,
                IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON) },
                ContextCompat.RECEIVER_NOT_EXPORTED,
            )
            executor = Executors.newSingleThreadExecutor()
            executor?.execute { setupRecognizer() }
        }
        return START_NOT_STICKY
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
                .setResultListener { result: GestureRecognizerResult, _ -> onResult(result) }
                .setErrorListener { e -> main.post { fail("Error del detector de manos: ${e.message}") } }
                .build()
            recognizer = GestureRecognizer.createFromOptions(this, options)
            main.post { if (running) bindCamera() }
        } catch (e: Exception) {
            main.post { fail("No se pudo cargar el detector de manos: ${e.message}") }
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
                analysis = a
                p.unbindAll()
                p.bindToLifecycle(this, CameraSelector.DEFAULT_FRONT_CAMERA, a)
            } catch (e: Exception) {
                fail("No se pudo abrir la cámara frontal: ${e.message}")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun unbindCamera() {
        runCatching { provider?.unbindAll() }
    }

    private fun analyze(frame: ImageProxy) {
        val now = SystemClock.uptimeMillis()
        // ~12 fotogramas por segundo bastan y ahorran batería.
        if (now - lastFrameAt < 80 || recognizer == null) { frame.close(); return }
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
        } catch (e: Exception) {
            runCatching { frame.close() }
        }
    }

    private fun onResult(result: GestureRecognizerResult) {
        val s = (application as TimonApp).settings.current
        detector.mode = s.gestureMode
        detector.minTravel = SwipeDetector.travelFor(s.gestureSensitivity)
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
        main.post { Assistant.service?.onHandGesture(gesture) }
    }

    private fun fail(message: String) {
        Assistant.service?.onGestureError(message)
        stopEverything()
    }

    private fun stopEverything() {
        if (running) runCatching { unregisterReceiver(screenReceiver) }
        running = false
        unbindCamera()
        runCatching { recognizer?.close() }
        recognizer = null
        executor?.shutdown()
        executor = null
        Assistant.gesturesActive.value = false
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        if (running) stopEverything()
        Assistant.gesturesActive.value = false
        super.onDestroy()
    }

    companion object {
        private const val MODEL = "gesture_recognizer.task"
        const val ACTION_START = "com.timon.app.GESTURES_START"
        const val ACTION_STOP = "com.timon.app.GESTURES_STOP"
        private const val EXTRA_FOREGROUND = "from_foreground"

        /**
         * Android solo deja usar la cámara en un servicio arrancado desde primer plano. Desde la
         * burbuja (segundo plano) pasamos por una actividad invisible de un instante.
         */
        fun start(context: Context, fromForeground: Boolean = false) {
            if (!fromForeground) {
                context.startActivity(
                    Intent(context, GestureStarterActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
                )
                return
            }
            val i = Intent(context, GestureService::class.java).setAction(ACTION_START).putExtra(EXTRA_FOREGROUND, true)
            try {
                ContextCompat.startForegroundService(context, i)
            } catch (e: Exception) {
                Assistant.service?.onGestureError("Android no dejó encender la cámara.")
            }
        }

        fun stop(context: Context) {
            if (!Assistant.gesturesActive.value) return
            runCatching { context.startService(Intent(context, GestureService::class.java).setAction(ACTION_STOP)) }
                .onFailure { Assistant.gesturesActive.value = false }
        }
    }
}
