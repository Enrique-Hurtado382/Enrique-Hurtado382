package com.enriquehurtado.lienzoia.work

import android.os.StatFs
import com.enriquehurtado.lienzoia.data.ModelFile
import com.enriquehurtado.lienzoia.data.ModelStore
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CancellationException

class DownloadException(message: String) : Exception(message)

/**
 * Descarga con reanudación (cabecera Range), reintentos automáticos y verificación SHA-256.
 * Un corte de red no pierde lo ya descargado: el archivo .part se continúa donde se quedó.
 */
class ModelDownloader(private val store: ModelStore) {

    fun interface Progress {
        fun update(phase: Phase, done: Long, total: Long, bytesPerSecond: Double)
    }

    enum class Phase { DOWNLOADING, VERIFYING }

    fun download(model: ModelFile, isCancelled: () -> Boolean, progress: Progress) {
        if (store.isReady(model)) return
        val part = store.partFile(model)
        if (part.length() > model.sizeBytes) part.delete()

        val remaining = model.sizeBytes - part.length()
        val free = StatFs(store.dir.absolutePath).availableBytes
        if (free < remaining + 300L * 1024 * 1024) {
            throw DownloadException(
                "No hay espacio suficiente: hacen falta ${mb(remaining + 300L * 1024 * 1024)} MB y quedan ${mb(free)} MB libres.",
            )
        }

        var attempt = 0
        while (part.length() < model.sizeBytes) {
            if (isCancelled()) throw CancellationException()
            try {
                transfer(model, isCancelled, progress)
                attempt = 0
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                attempt++
                if (attempt > 8) throw DownloadException("La descarga falló varias veces: ${e.message}")
                val waitMs = (2_000L * attempt).coerceAtMost(30_000L)
                val until = System.currentTimeMillis() + waitMs
                while (System.currentTimeMillis() < until) {
                    if (isCancelled()) throw CancellationException()
                    Thread.sleep(250)
                }
            }
        }

        // Verificación de integridad.
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(1 shl 20)
        var done = 0L
        var lastReport = 0L
        part.inputStream().use { input ->
            while (true) {
                if (isCancelled()) throw CancellationException()
                val n = input.read(buf)
                if (n < 0) break
                digest.update(buf, 0, n)
                done += n
                val now = System.currentTimeMillis()
                if (now - lastReport > 300) {
                    lastReport = now
                    progress.update(Phase.VERIFYING, done, model.sizeBytes, 0.0)
                }
            }
        }
        val hash = digest.digest().joinToString("") { "%02x".format(it) }
        if (!hash.equals(model.sha256, ignoreCase = true)) {
            part.delete()
            throw DownloadException("El archivo descargado de ${model.title} está dañado. Vuelve a intentarlo.")
        }
        val target = store.file(model)
        target.delete()
        if (!part.renameTo(target)) throw DownloadException("No se pudo guardar ${model.fileName}")
        store.markReady(model)
    }

    private fun transfer(model: ModelFile, isCancelled: () -> Boolean, progress: Progress) {
        val part = store.partFile(model)
        val start = part.length()
        val conn = (URL(model.url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 30_000
            readTimeout = 60_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "LienzoIA-Android/1.0")
            if (start > 0) setRequestProperty("Range", "bytes=$start-")
        }
        try {
            val code = conn.responseCode
            val append = when (code) {
                HttpURLConnection.HTTP_PARTIAL -> true
                HttpURLConnection.HTTP_OK -> false
                416 -> if (start >= model.sizeBytes) return else {
                    part.delete(); throw IOException("Rango no válido, se reinicia la descarga")
                }
                else -> throw IOException("El servidor respondió $code")
            }
            var done = if (append) start else 0L
            FileOutputStream(part, append).use { out ->
                val input: InputStream = conn.inputStream
                val buf = ByteArray(256 * 1024)
                var lastReport = 0L
                var windowStart = System.currentTimeMillis()
                var windowBytes = 0L
                var speed = 0.0
                while (true) {
                    if (isCancelled()) throw CancellationException()
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    done += n
                    windowBytes += n
                    val now = System.currentTimeMillis()
                    if (now - windowStart >= 1000) {
                        val inst = windowBytes * 1000.0 / (now - windowStart)
                        speed = if (speed == 0.0) inst else speed * 0.7 + inst * 0.3
                        windowStart = now
                        windowBytes = 0
                    }
                    if (now - lastReport > 250) {
                        lastReport = now
                        progress.update(Phase.DOWNLOADING, done, model.sizeBytes, speed)
                    }
                    if (done > model.sizeBytes) throw IOException("El archivo es más grande de lo esperado")
                }
            }
            if (done < model.sizeBytes) throw IOException("Conexión interrumpida")
        } finally {
            conn.disconnect()
        }
    }

    private fun mb(bytes: Long) = bytes / (1024 * 1024)
}
