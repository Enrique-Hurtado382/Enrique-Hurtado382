package com.timon.app.logic

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Respuesta HTTP mínima (para poder probar el cliente sin red). */
data class HttpResponse(val code: Int, val body: String)

fun interface HttpTransport {
    /** POST con cuerpo JSON. Lanza IOException si no hay conexión. */
    fun post(url: String, headers: Map<String, String>, body: String): HttpResponse
}

sealed interface GeminiResult {
    data class Ok(val text: String) : GeminiResult
    /** Se acabó el límite diario del nivel gratis; vuelve a estar disponible en [resetAt] (ms). */
    data class DailyQuota(val resetAt: Long) : GeminiResult
    /** Límite por minuto: hay que esperar [retryAfterMs]. */
    data class RateLimited(val retryAfterMs: Long) : GeminiResult
    data object NoKey : GeminiResult
    data class InvalidKey(val message: String) : GeminiResult
    data class Failure(val message: String) : GeminiResult
}

object GeminiErrors {
    val pacific: ZoneId = ZoneId.of("America/Los_Angeles")
    private val json = Json { ignoreUnknownKeys = true }

    /** Las cuotas diarias (RPD) de Gemini se reinician a medianoche, hora del Pacífico. */
    fun nextPacificMidnight(now: Long): Long =
        Instant.ofEpochMilli(now).atZone(pacific).toLocalDate().plusDays(1).atStartOfDay(pacific).toInstant().toEpochMilli()

    fun pacificDay(now: Long): LocalDate = Instant.ofEpochMilli(now).atZone(pacific).toLocalDate()

    fun classify(code: Int, body: String, now: Long): GeminiResult {
        val error = runCatching { json.parseToJsonElement(body).jsonObject["error"]?.jsonObject }.getOrNull()
        val message = error?.get("message")?.jsonPrimitive?.contentOrNull.orEmpty()
        val status = error?.get("status")?.jsonPrimitive?.contentOrNull.orEmpty()
        val details = runCatching { error?.get("details")?.jsonArray }.getOrNull() ?: JsonArray(emptyList())

        if (code == 429 || status == "RESOURCE_EXHAUSTED") {
            val quotaIds = mutableListOf<String>()
            var retryMs: Long? = null
            for (d in details) {
                val o = d as? JsonObject ?: continue
                o["violations"]?.let { v ->
                    runCatching { v.jsonArray }.getOrNull()?.forEach { viol ->
                        (viol as? JsonObject)?.get("quotaId")?.jsonPrimitive?.contentOrNull?.let(quotaIds::add)
                    }
                }
                o["retryDelay"]?.jsonPrimitive?.contentOrNull?.let { retryMs = parseDelay(it) }
            }
            val lower = message.lowercase()
            val daily = quotaIds.any { it.contains("PerDay", ignoreCase = true) } ||
                lower.contains("per day") || lower.contains("daily") || lower.contains("perday")
            val perMinute = quotaIds.any { it.contains("PerMinute", ignoreCase = true) } || lower.contains("per minute")
            val retry = retryMs
            return when {
                daily -> GeminiResult.DailyQuota(nextPacificMidnight(now))
                perMinute -> GeminiResult.RateLimited(retry ?: 30_000)
                retry != null && retry > 6 * 3_600_000L -> GeminiResult.DailyQuota(now + retry)
                // Sin detalles: lo tratamos como límite por minuto para no bloquear Gemini todo el día.
                else -> GeminiResult.RateLimited(retry ?: 60_000)
            }
        }
        val lower = message.lowercase()
        if (code == 401 || code == 403 || lower.contains("api key not valid") || lower.contains("api_key_invalid") || status == "PERMISSION_DENIED") {
            return GeminiResult.InvalidKey(message.ifBlank { "La clave no es válida." })
        }
        if (code == 404) return GeminiResult.Failure("No existe el modelo configurado. Revísalo en Ajustes. ($message)")
        if (code >= 500) return GeminiResult.Failure("Gemini no responde ahora mismo (error $code). Inténtalo en un momento.")
        return GeminiResult.Failure(message.ifBlank { "Error $code de Gemini." })
    }

    /** "37s", "1.5s" -> milisegundos. */
    fun parseDelay(s: String): Long? = s.trim().removeSuffix("s").toDoubleOrNull()?.let { (it * 1000).toLong() }
}

/** Cuánto "piensa" el modelo antes de responder. Más pensamiento = mejores planes, algo más lento. */
enum class Thinking(val level: String, val budget25: Int) {
    MINIMAL("minimal", 0),
    LOW("low", 0),
    MEDIUM("medium", 2048),
    HIGH("high", 8192),
}

class GeminiClient(
    private val transport: HttpTransport,
    private val apiKey: () -> String?,
    private val model: () -> String,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val json = Json { ignoreUnknownKeys = true }

    /**
     * No todos los modelos aceptan todos los niveles de pensamiento. Si uno falla bajamos a "low"
     * y, si tampoco, dejamos de mandar thinkingConfig.
     */
    private enum class ThinkingSupport { FULL, LOW_ONLY, OFF }
    @Volatile private var thinkingSupport = ThinkingSupport.FULL

    fun buildBody(system: String?, prompt: String, jsonOutput: Boolean, thinking: Thinking?, image: ByteArray? = null): String = buildJsonObject {
        if (system != null) putJsonObject("systemInstruction") { putJsonArray("parts") { add(buildJsonObject { put("text", system) }) } }
        putJsonArray("contents") {
            add(buildJsonObject {
                put("role", "user")
                put("parts", buildJsonArray {
                    if (image != null) {
                        add(buildJsonObject {
                            putJsonObject("inlineData") {
                                put("mimeType", "image/jpeg")
                                put("data", java.util.Base64.getEncoder().encodeToString(image))
                            }
                        })
                    }
                    add(buildJsonObject { put("text", prompt) })
                })
            })
        }
        putJsonObject("generationConfig") {
            put("temperature", 0.2)
            // Incluye el margen para el "pensamiento" del modelo.
            put("maxOutputTokens", if (jsonOutput) 4096 else 8192)
            if (jsonOutput) put("responseMimeType", "application/json")
            if (thinking != null) putJsonObject("thinkingConfig") {
                if (model().contains("2.5")) put("thinkingBudget", thinking.budget25) else put("thinkingLevel", thinking.level)
            }
        }
    }.toString()

    private fun effectiveThinking(requested: Thinking): Thinking? = when (thinkingSupport) {
        ThinkingSupport.FULL -> requested
        ThinkingSupport.LOW_ONLY -> Thinking.LOW
        ThinkingSupport.OFF -> null
    }

    suspend fun generate(
        prompt: String,
        system: String? = null,
        jsonOutput: Boolean = false,
        image: ByteArray? = null,
        thinking: Thinking = Thinking.LOW,
    ): GeminiResult {
        val key = apiKey()?.trim()
        if (key.isNullOrEmpty()) return GeminiResult.NoKey
        val url = "https://generativelanguage.googleapis.com/v1beta/models/${model().trim()}:generateContent"
        val headers = mapOf("Content-Type" to "application/json; charset=utf-8", "x-goog-api-key" to key)

        var attempt = 0
        while (true) {
            attempt++
            val level = effectiveThinking(thinking)
            val response = try {
                val body = buildBody(system, prompt, jsonOutput, level, image)
                withContext(Dispatchers.IO) { transport.post(url, headers, body) }
            } catch (e: java.io.IOException) {
                if (attempt < 2) { delay(1500); continue }
                return GeminiResult.Failure("Sin conexión con Gemini. Revisa tu internet.")
            }
            if (response.code == 200) return parseOk(response.body)
            if (response.code == 400 && level != null && response.body.contains("thinking", ignoreCase = true)) {
                thinkingSupport = if (level != Thinking.LOW && thinkingSupport == ThinkingSupport.FULL) ThinkingSupport.LOW_ONLY else ThinkingSupport.OFF
                continue
            }
            val result = GeminiErrors.classify(response.code, response.body, clock())
            if (result is GeminiResult.Failure && response.code >= 500 && attempt < 3) { delay(2000L * attempt); continue }
            return result
        }
    }

    private fun parseOk(body: String): GeminiResult {
        val root = runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull()
            ?: return GeminiResult.Failure("Respuesta de Gemini ilegible.")
        val candidate = root["candidates"]?.jsonArray?.firstOrNull()?.jsonObject
        if (candidate == null) {
            val block = root["promptFeedback"]?.jsonObject?.get("blockReason")?.jsonPrimitive?.contentOrNull
            return GeminiResult.Failure(if (block != null) "Gemini bloqueó la petición ($block)." else "Gemini no devolvió respuesta.")
        }
        val parts = candidate["content"]?.jsonObject?.get("parts")?.jsonArray.orEmpty()
        val text = parts.mapNotNull { p ->
            val o = p.jsonObject
            if (o["thought"]?.jsonPrimitive?.booleanOrNull == true) null else o["text"]?.jsonPrimitive?.contentOrNull
        }.joinToString("")
        if (text.isBlank()) {
            val reason = candidate["finishReason"]?.jsonPrimitive?.contentOrNull
            return GeminiResult.Failure("Gemini no dio texto${reason?.let { " ($it)" } ?: ""}.")
        }
        return GeminiResult.Ok(text.trim())
    }
}
