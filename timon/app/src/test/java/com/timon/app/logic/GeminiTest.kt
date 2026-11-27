package com.timon.app.logic

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZonedDateTime

class GeminiTest {
    private val now = ZonedDateTime.parse("2026-11-27T10:00:00-08:00[America/Los_Angeles]").toInstant().toEpochMilli()

    private val dailyBody = """
        {"error":{"code":429,"message":"You exceeded your current quota.","status":"RESOURCE_EXHAUSTED",
        "details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaMetric":"generativelanguage.googleapis.com/generate_content_free_tier_requests",
        "quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"500"}]},
        {"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"43s"}]}}
    """.trimIndent()

    private val minuteBody = """
        {"error":{"code":429,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED",
        "details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]},
        {"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"12.5s"}]}}
    """.trimIndent()

    @Test fun limiteDiarioSeReiniciaAMedianochePacifico() {
        val r = GeminiErrors.classify(429, dailyBody, now)
        assertTrue(r is GeminiResult.DailyQuota)
        val reset = Instant.ofEpochMilli((r as GeminiResult.DailyQuota).resetAt)
        assertEquals(ZonedDateTime.parse("2026-11-28T00:00:00-08:00[America/Los_Angeles]").toInstant(), reset)
    }

    @Test fun limitePorMinutoEsperaElRetraso() {
        assertEquals(GeminiResult.RateLimited(12_500), GeminiErrors.classify(429, minuteBody, now))
        assertEquals(GeminiResult.RateLimited(60_000), GeminiErrors.classify(429, "{}", now))
    }

    @Test fun claveInvalida() {
        val body = """{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}"""
        assertTrue(GeminiErrors.classify(400, body, now) is GeminiResult.InvalidKey)
    }

    @Test fun clienteEnviaClaveEnCabeceraYLeeTexto() = runTest {
        var seenUrl = ""
        var seenHeaders = emptyMap<String, String>()
        var seenBody = ""
        val client = GeminiClient(
            transport = { url, headers, body ->
                seenUrl = url; seenHeaders = headers; seenBody = body
                HttpResponse(200, """{"candidates":[{"content":{"parts":[{"text":"pensando","thought":true},{"text":"{\"accion\":\"atras\"}"}]}}]}""")
            },
            apiKey = { " clave-de-prueba " },
            model = { "gemini-3.5-flash-lite" },
        )
        val r = client.generate("hola", system = "sistema", jsonOutput = true)
        assertEquals(GeminiResult.Ok("{\"accion\":\"atras\"}"), r)
        assertEquals("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", seenUrl)
        assertEquals("clave-de-prueba", seenHeaders["x-goog-api-key"])
        assertTrue(!seenUrl.contains("clave"))
        assertTrue(seenBody.contains("\"responseMimeType\":\"application/json\""))
        assertTrue(seenBody.contains("systemInstruction"))
    }

    @Test fun sinClaveNoLlamaAGemini() = runTest {
        val client = GeminiClient({ _, _, _ -> error("no debería llamar") }, { "" }, { "m" })
        assertEquals(GeminiResult.NoKey, client.generate("hola"))
    }

    @Test fun enviaCapturaYNivelDePensamiento() = runTest {
        var body = ""
        val client = GeminiClient(
            transport = { _, _, b -> body = b; HttpResponse(200, """{"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}""") },
            apiKey = { "k" }, model = { "gemini-3.5-flash-lite" },
        )
        client.generate("mira", image = byteArrayOf(1, 2, 3), thinking = Thinking.HIGH)
        assertTrue(body.contains("\"inlineData\":{\"mimeType\":\"image/jpeg\",\"data\":\"AQID\"}"))
        assertTrue(body.contains("\"thinkingLevel\":\"high\""))
        // La imagen va antes del texto.
        assertTrue(body.indexOf("inlineData") < body.indexOf("\"text\":\"mira\""))
    }

    @Test fun nivelDePensamientoNoAdmitidoBajaALowYLuegoSeQuita() = runTest {
        val bodies = mutableListOf<String>()
        val client = GeminiClient(
            transport = { _, _, body ->
                bodies += body
                when {
                    body.contains("\"medium\"") || body.contains("\"low\"") -> HttpResponse(400, """{"error":{"code":400,"message":"Unsupported thinking level"}}""")
                    else -> HttpResponse(200, """{"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}""")
                }
            },
            apiKey = { "k" }, model = { "gemini-3.5-flash-lite" },
        )
        assertEquals(GeminiResult.Ok("ok"), client.generate("hola", thinking = Thinking.MEDIUM))
        assertEquals(3, bodies.size) // medium -> low -> sin thinkingConfig
        assertFalse(bodies.last().contains("thinkingConfig"))
    }

    @Test fun reintentaSinThinkingConfigSiElModeloNoLoAcepta() = runTest {
        val bodies = mutableListOf<String>()
        val client = GeminiClient(
            transport = { _, _, body ->
                bodies += body
                if (body.contains("thinkingConfig")) HttpResponse(400, """{"error":{"code":400,"message":"thinking is not supported by this model"}}""")
                else HttpResponse(200, """{"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}""")
            },
            apiKey = { "k" }, model = { "otro-modelo" },
        )
        assertEquals(GeminiResult.Ok("ok"), client.generate("hola"))
        assertEquals(2, bodies.size)
        assertEquals(GeminiResult.Ok("ok"), client.generate("otra"))
        assertEquals(3, bodies.size) // ya no vuelve a intentarlo con thinkingConfig
    }
}
