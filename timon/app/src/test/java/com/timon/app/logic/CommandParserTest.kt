package com.timon.app.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CommandParserTest {
    private fun p(s: String) = CommandParser.parse(s)

    @Test fun siguienteDeslizaAlSiguienteVideo() {
        assertEquals(Command.Next, p("siguiente"))
        assertEquals(Command.Next, p("Siguiente vídeo."))
        assertEquals(Command.Next, p("oye, siguiente por favor"))
        assertEquals(Command.Next, p("próximo"))
        assertEquals(Command.Previous, p("anterior"))
    }

    @Test fun buscarConservaMayusculasYTildes() {
        assertEquals(Command.Search("recetas de pasta"), p("buscar recetas de pasta"))
        assertEquals(Command.Search("canciones de Shakira"), p("Busca canciones de Shakira"))
        assertEquals(Command.Search("música relajante"), p("búscame música relajante, por favor"))
        assertEquals(Command.Search(""), p("buscar"))
        assertEquals(Command.Search(""), p("abre el buscador"))
    }

    @Test fun buscarEnUnaAppConcreta() {
        assertEquals(Command.Search("gatos graciosos", "tiktok"), p("busca gatos graciosos en TikTok"))
        assertEquals(Command.Search("tenis", "mercado libre"), p("buscar tenis en la app de Mercado Libre"))
    }

    @Test fun abrirApp() {
        assertEquals(Command.Open("whatsapp"), p("abre WhatsApp"))
        assertEquals(Command.Open("tiktok"), p("Abrir la app de TikTok"))
        assertEquals(Command.Open("youtube"), p("ábreme el YouTube"))
        assertEquals(Command.Open("ajustes"), p("ve a ajustes"))
    }

    @Test fun investigar() {
        assertEquals(Command.Research("los beneficios del café"), p("investiga los beneficios del café"))
        assertEquals(Command.Research("energía solar en México"), p("Investiga sobre energía solar en México"))
    }

    @Test fun comandosDeSistema() {
        assertEquals(Command.Back, p("atrás"))
        assertEquals(Command.Home, p("inicio"))
        assertEquals(Command.Stop, p("cancela"))
        assertEquals(Command.Stop, p("para"))
        assertEquals(Command.VolumeUp, p("sube el volumen"))
        assertEquals(Command.ScrollDown, p("baja"))
        assertEquals(Command.Like, p("dale me gusta"))
        assertEquals(Command.GesturesOn, p("activa gestos"))
        assertEquals(Command.Empty, p("   "))
        assertEquals(Command.Empty, p("oye"))
    }

    @Test fun loDemasVaAGemini() {
        val c = p("Mándale a Juan por WhatsApp que llego tarde")
        assertTrue(c is Command.Complex)
        assertEquals("Mándale a Juan por WhatsApp que llego tarde", (c as Command.Complex).text)
        assertTrue(p("pon el volumen al máximo y abre Spotify") is Command.Complex)
    }
}
