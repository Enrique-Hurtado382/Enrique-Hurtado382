package com.timon.app.core

import com.timon.app.logic.HttpResponse
import com.timon.app.logic.HttpTransport
import java.net.HttpURLConnection
import java.net.URL

/** HTTP sencillo con HttpURLConnection (sin librerías extra). */
object Http : HttpTransport {
    const val BROWSER_UA = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"

    override fun post(url: String, headers: Map<String, String>, body: String): HttpResponse {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 20_000
            c.readTimeout = 60_000
            c.doOutput = true
            headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
            c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            return HttpResponse(code, text)
        } finally {
            c.disconnect()
        }
    }

    /** GET de una página (solo texto, como mucho [maxBytes]). Devuelve null si falla. */
    fun getText(url: String, maxBytes: Int = 1_500_000): String? = try {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000
            c.readTimeout = 20_000
            c.instanceFollowRedirects = true
            c.setRequestProperty("User-Agent", BROWSER_UA)
            c.setRequestProperty("Accept-Language", "es,en;q=0.6")
            c.setRequestProperty("Accept", "text/html,application/xhtml+xml")
            if (c.responseCode !in 200..299) null
            else if (c.contentType?.contains("html", ignoreCase = true) == false) null
            else c.inputStream.use { input ->
                val buf = ByteArray(maxBytes)
                var total = 0
                while (total < maxBytes) {
                    val n = input.read(buf, total, maxBytes - total)
                    if (n < 0) break
                    total += n
                }
                val charset = Regex("charset=([\\w-]+)").find(c.contentType.orEmpty())?.groupValues?.get(1)
                String(buf, 0, total, runCatching { charset(charset ?: "UTF-8") }.getOrDefault(Charsets.UTF_8))
            }
        } finally {
            c.disconnect()
        }
    } catch (e: Exception) {
        null
    }
}
