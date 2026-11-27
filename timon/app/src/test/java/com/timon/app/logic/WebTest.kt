package com.timon.app.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebTest {
    private val ddg = """
        <div class="result results_links results_links_deep result--ad">
          <h2 class="result__title"><a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad_domain=tienda.com&amp;u3=x">Compra café</a></h2>
        </div>
        <div class="result results_links results_links_deep web-result ">
          <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ejemplo.com%2Fcafe%3Fa%3D1&amp;rut=abc">Beneficios del <b>café</b> &amp; salud</a></h2>
        </div>
        <div class="result results_links results_links_deep web-result ">
          <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D1&amp;rut=abc">Vídeo</a></h2>
        </div>
        <div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fsalud.org%2Fcafe&amp;rut=x">Café y corazón</a></div>
        <div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ejemplo.com%2Fotra&amp;rut=x">Otra del mismo sitio</a></div>
    """.trimIndent()

    @Test fun leeResultadosDeDuckDuckGoSinAnuncios() {
        val hits = WebSearch.parseDuckDuckGo(ddg)
        assertEquals(4, hits.size)
        assertEquals(SearchHit("Beneficios del café & salud", "https://www.ejemplo.com/cafe?a=1"), hits[0])
        val picked = WebSearch.pick(hits, 5)
        assertEquals(listOf("https://www.ejemplo.com/cafe?a=1", "https://salud.org/cafe"), picked.map { it.url })
    }

    @Test fun filtraSitiosSinTexto() {
        assertFalse(WebSearch.isUseful("https://www.google.com/search?q=x"))
        assertFalse(WebSearch.isUseful("https://m.youtube.com/watch?v=1"))
        assertFalse(WebSearch.isUseful("https://ejemplo.com/doc.pdf"))
        assertFalse(WebSearch.isUseful("javascript:void(0)"))
        assertTrue(WebSearch.isUseful("https://es.wikipedia.org/wiki/Caf%C3%A9"))
    }

    @Test fun extraeTextoDeHtml() {
        val html = """
            <html><head><title>El café &amp; tú</title><style>p{}</style></head>
            <body><nav>Inicio Menú Contacto Blog</nav>
            <script>var x = "no debería salir en el texto";</script>
            <h1>Beneficios del café para la salud</h1>
            <p>El café contiene antioxidantes&nbsp;y cafeína que mejoran la concentración.</p>
            <p>Corto</p>
            <footer>Todos los derechos reservados 2026 empresa</footer></body></html>
        """.trimIndent()
        assertEquals("El café & tú", HtmlText.title(html))
        val text = HtmlText.extract(html)
        assertTrue(text.contains("Beneficios del café para la salud"))
        assertTrue(text.contains("antioxidantes y cafeína"))
        assertFalse(text.contains("no debería salir"))
        assertFalse(text.contains("derechos reservados"))
        assertFalse(text.contains("Corto"))
    }

    @Test fun titulosDeResultados() {
        assertTrue(WebSearch.looksLikeResultTitle("Beneficios del café: lo que dice la ciencia"))
        assertFalse(WebSearch.looksLikeResultTitle("Imágenes"))
        assertFalse(WebSearch.looksLikeResultTitle("Iniciar sesión"))
        assertFalse(WebSearch.looksLikeResultTitle("https://www.ejemplo.com › cafe"))
    }

    @Test fun conclusionDeEmergencia() {
        val s = listOf(ResearchSource("A", "u", "El café tiene antioxidantes"), ResearchSource("B", "u", "Sin información útil."))
        val c = ResearchMath.fallbackConclusion("café", s)
        assertTrue(c.contains("El café tiene antioxidantes."))
        assertFalse(c.contains("Sin información"))
        assertEquals(7, ResearchMath.requestsNeeded(5))
    }

    @Test fun botonesDeCookies() {
        assertEquals(3, WebSearch.consentScore("Rechazar todo"))
        assertEquals(2, WebSearch.consentScore("Aceptar todas"))
        assertEquals(2, WebSearch.consentScore("ACEPTAR"))
        assertEquals(0, WebSearch.consentScore("Aceptar los términos y condiciones del servicio de la tienda"))
        assertEquals(0, WebSearch.consentScore("Comprar ahora"))
    }

    @Test fun mezclaResultadosDeVariasBusquedas() {
        val a = listOf(SearchHit("a1", "https://a.com/1"), SearchHit("a2", "https://a2.com/2"))
        val b = listOf(SearchHit("b1", "https://b.com/1"))
        assertEquals(listOf("a1", "b1", "a2"), ResearchMath.interleave(listOf(a, b)).map { it.title })
        assertEquals(1, ResearchMath.queryCount(2))
        assertEquals(2, ResearchMath.queryCount(5))
        assertEquals(3, ResearchMath.queryCount(10))
    }
}
