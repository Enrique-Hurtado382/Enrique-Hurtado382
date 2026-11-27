package com.timon.app.service

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.os.SystemClock
import android.view.Display
import androidx.annotation.RequiresApi
import com.timon.app.logic.Box
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume

/**
 * Captura de la app activa para Gemini, con el número de cada elemento tocable dibujado encima
 * ("set of marks"): así Gemini relaciona lo que ve con la lista de elementos.
 * Android 11+ (en Android 14+ se captura solo la ventana de la app, sin la burbuja).
 */
class ScreenCamera(private val service: AccessibilityService) {

    /** [frame]: zona de la pantalla que cubre la imagen (para convertir "tocar_punto" en coordenadas). */
    class Shot(val jpeg: ByteArray, val frame: Box)

    private var lastAt = 0L

    val supported: Boolean get() = Build.VERSION.SDK_INT >= 30

    suspend fun take(capture: Capture): Shot? {
        if (Build.VERSION.SDK_INT < 30) return null
        // Android limita a una captura por segundo.
        val wait = 1100 - (SystemClock.uptimeMillis() - lastAt)
        if (wait > 0) delay(wait)
        var frame = capture.frame
        var bitmap: Bitmap? = null
        if (Build.VERSION.SDK_INT >= 34 && capture.windowId != null) bitmap = windowShot(capture.windowId)
        if (bitmap == null) {
            bitmap = fullShot()
            val (w, h) = capture.snapshot.width to capture.snapshot.height
            frame = Box(0, 0, w, h)
        }
        lastAt = SystemClock.uptimeMillis()
        val bmp = bitmap ?: return null
        return withContext(Dispatchers.Default) { render(bmp, capture, frame) }
    }

    @RequiresApi(30)
    private suspend fun fullShot(): Bitmap? = withTimeoutOrNull(4000) {
        suspendCancellableCoroutine { cont ->
            service.takeScreenshot(Display.DEFAULT_DISPLAY, service.mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
                override fun onSuccess(result: AccessibilityService.ScreenshotResult) {
                    val buffer = result.hardwareBuffer
                    val b = runCatching { Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false) }.getOrNull()
                    buffer.close()
                    if (cont.isActive) cont.resume(b)
                }
                override fun onFailure(errorCode: Int) { if (cont.isActive) cont.resume(null) }
            })
        }
    }

    @RequiresApi(34)
    private suspend fun windowShot(windowId: Int): Bitmap? = withTimeoutOrNull(4000) {
        suspendCancellableCoroutine { cont ->
            runCatching {
                service.takeScreenshotOfWindow(windowId, service.mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(result: AccessibilityService.ScreenshotResult) {
                        val buffer = result.hardwareBuffer
                        val b = runCatching { Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false) }.getOrNull()
                        buffer.close()
                        if (cont.isActive) cont.resume(b)
                    }
                    override fun onFailure(errorCode: Int) { if (cont.isActive) cont.resume(null) }
                })
            }.onFailure { if (cont.isActive) cont.resume(null) }
        }
    }

    private fun render(src: Bitmap, capture: Capture, frame: Box): Shot {
        val scale = TARGET_WIDTH.toFloat() / src.width
        val w = TARGET_WIDTH
        val h = (src.height * scale).toInt().coerceAtLeast(1)
        val scaled = Bitmap.createScaledBitmap(src, w, h, true)
        val out = if (scaled.isMutable) scaled else scaled.copy(Bitmap.Config.ARGB_8888, true)
        if (scaled !== out && scaled !== src) scaled.recycle()
        if (src !== out) src.recycle()
        val canvas = Canvas(out)
        // La captura cubre [frame]; los elementos vienen en coordenadas de pantalla.
        val sx = w.toFloat() / frame.width.coerceAtLeast(1)
        val sy = h.toFloat() / frame.height.coerceAtLeast(1)
        val box = Paint().apply { style = Paint.Style.STROKE; strokeWidth = 2.5f; isAntiAlias = true }
        val tagBg = Paint().apply { style = Paint.Style.FILL; isAntiAlias = true }
        val tagText = Paint().apply { color = Color.WHITE; textSize = 15f; isFakeBoldText = true; isAntiAlias = true }
        for (e in capture.snapshot.elements) {
            if (!(e.clickable || e.editable || e.checkable || e.longClickable)) continue
            val r = RectF(
                (e.bounds.left - frame.left) * sx, (e.bounds.top - frame.top) * sy,
                (e.bounds.right - frame.left) * sx, (e.bounds.bottom - frame.top) * sy,
            )
            if (r.right <= 0 || r.bottom <= 0 || r.left >= w || r.top >= h || r.width() < 4 || r.height() < 4) continue
            val color = if (e.editable) Color.rgb(0, 150, 255) else Color.rgb(255, 64, 129)
            box.color = color
            tagBg.color = color
            canvas.drawRect(r, box)
            val label = e.id.toString()
            val tw = tagText.measureText(label) + 8f
            val tx = r.left.coerceIn(0f, w - tw)
            val ty = r.top.coerceIn(0f, h - 19f)
            canvas.drawRect(tx, ty, tx + tw, ty + 19f, tagBg)
            canvas.drawText(label, tx + 4f, ty + 15f, tagText)
        }
        val bytes = ByteArrayOutputStream().use { os ->
            out.compress(Bitmap.CompressFormat.JPEG, 72, os)
            os.toByteArray()
        }
        out.recycle()
        return Shot(bytes, frame)
    }

    companion object {
        /** Ancho de la imagen que se envía (suficiente para leer, pocas "fichas" de Gemini). */
        const val TARGET_WIDTH = 640
    }
}
