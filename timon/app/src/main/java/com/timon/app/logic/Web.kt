package com.timon.app.logic

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder

data class SearchHit(val title: String, val url: String)

object WebSearch {
    fun googleUrl(query: String): String = "https://www.google.com/search?q=" + URLEncoder.encode(query, "UTF-8")
    fun duckUrl(query: String): String = "https://html.duckduckgo.com/html/?q=" + URLEncoder.encode(query, "UTF-8")

    /** Sitios que no sirven para leer texto (vídeo, redes con muro de inicio de sesión, el propio buscador). */
    private val blockedHosts = listOf(
        "google.", "gstatic.com", "googleusercontent.com", "googleadservices.com", "doubleclick.net",
        "duckduckgo.com", "bing.com", "youtube.com", "youtu.be", "facebook.com", "instagram.com", "tiktok.com",
        "pinterest.", "x.com", "twitter.com", "linkedin.com", "threads.net",
    )
    private val blockedExtensions = listOf(".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".zip", ".mp4", ".mp3")

    fun host(url: String): String? = runCatching { URI(url).host?.lowercase()?.removePrefix("www.") }.getOrNull()

    fun isUseful(url: String): Boolean {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return false
        val h = host(url) ?: return false
        if (blockedHosts.any { b -> if (b.endsWith(".")) h.startsWith(b) || h.contains(".$b") else h == b || h.endsWith(".$b") }) return false
        val path = runCatching { URI(url).path.orEmpty().lowercase() }.getOrDefault("")
        return blockedExtensions.none { path.endsWith(it) }
    }

    /** Filtra, quita duplicados y deja como mucho una página por sitio. */
    fun pick(hits: List<SearchHit>, max: Int): List<SearchHit> {
        val seen = HashSet<String>()
        return hits.filter { isUseful(it.url) }.filter { seen.add(host(it.url) ?: it.url) }.take(max)
    }

    private val ddgLink = Regex("""<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>""", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
    private val ddgLinkAlt = Regex("""<a[^>]*href="([^"]+)"[^>]*class="result__a"[^>]*>(.*?)</a>""", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))

    /** Resultados de html.duckduckgo.com (sin anuncios). */
    fun parseDuckDuckGo(html: String): List<SearchHit> {
        val matches = ddgLink.findAll(html).toList().ifEmpty { ddgLinkAlt.findAll(html).toList() }
        return matches.mapNotNull { m ->
            val href = HtmlText.decodeEntities(m.groupValues[1])
            if (href.contains("y.js") || href.contains("ad_domain")) return@mapNotNull null
            val url = unwrapDuck(href) ?: return@mapNotNull null
            val title = HtmlText.decodeEntities(m.groupValues[2].replace(Regex("<[^>]+>"), "")).trim()
            SearchHit(title.ifEmpty { host(url) ?: url }, url)
        }
    }

    /** "//duckduckgo.com/l/?uddg=https%3A%2F%2Fejemplo.com&rut=..." -> "https://ejemplo.com" */
    fun unwrapDuck(href: String): String? {
        val idx = href.indexOf("uddg=")
        if (idx >= 0) {
            val value = href.substring(idx + 5).substringBefore('&')
            return runCatching { URLDecoder.decode(value, "UTF-8") }.getOrNull()
        }
        return when {
            href.startsWith("http") -> href
            href.startsWith("//") -> "https:$href"
            else -> null
        }
    }

    /** Palabras de la interfaz de Google que no son resultados (para el modo de tocar títulos). */
    val googleUiWords = setOf(
        "todo", "imagenes", "videos", "noticias", "maps", "shopping", "libros", "mas", "herramientas", "iniciar sesion",
        "configuracion", "privacidad", "condiciones", "ayuda", "enviar comentarios", "siguiente", "anterior", "patrocinado",
        "anuncio", "otras preguntas de los usuarios", "busquedas relacionadas", "ver mas", "mostrar mas", "acceder", "web",
        "all", "images", "news", "more", "tools", "sign in", "settings", "sponsored", "people also ask", "related searches",
    )

    private val consentReject = listOf(
        "rechazar todo", "rechazar todas", "rechazar", "reject all", "reject", "solo necesarias", "solo las necesarias",
        "only necessary", "necessary only", "no aceptar", "denegar",
    )
    private val consentAccept = listOf(
        "aceptar todo", "aceptar todas", "aceptar y cerrar", "aceptar", "acepto", "accept all", "accept", "i agree", "agree",
        "de acuerdo", "entendido", "permitir todas", "ok", "got it",
    )

    /**
     * ¿Es un botón de aviso de cookies o similar? Preferimos rechazar (mayor puntuación) y, si no hay,
     * aceptar para poder leer la página. 0 = no es un botón de ese tipo.
     */
    fun consentScore(label: String): Int {
        val n = Text.normalize(label)
        if (n.isEmpty() || n.length > 30) return 0
        if (consentReject.any { n == it }) return 3
        if (consentAccept.any { n == it }) return if (n == "ok") 1 else 2
        return 0
    }

    fun looksLikeResultTitle(label: String): Boolean {
        val n = Text.normalize(label)
        if (n.length < 18 || n.length > 160) return false
        if (googleUiWords.any { n == it || n.startsWith("$it ") && n.length < 30 }) return false
        if (n.startsWith("http") || n.contains("›")) return false
        return n.split(" ").size >= 3
    }
}

/** Extrae el texto legible de una página HTML (respaldo cuando el navegador no expone el texto). */
object HtmlText {
    private val dropBlocks = Regex(
        """<(script|style|noscript|svg|head|nav|footer|header|aside|form|iframe|template)\b[^>]*>.*?</\1\s*>""",
        setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE),
    )
    private val comments = Regex("<!--.*?-->", RegexOption.DOT_MATCHES_ALL)
    private val blockTags = Regex("""</?(p|div|br|li|ul|ol|h[1-6]|tr|td|th|section|article|blockquote|pre|table|dd|dt)\b[^>]*>""", RegexOption.IGNORE_CASE)
    private val tags = Regex("<[^>]+>")
    private val title = Regex("<title[^>]*>(.*?)</title>", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
    private val numericEntity = Regex("&#(x?)([0-9a-fA-F]+);")

    fun title(html: String): String? = title.find(html)?.groupValues?.get(1)?.let { decodeEntities(it).trim() }?.ifEmpty { null }

    fun extract(html: String, maxChars: Int = 12_000): String {
        var s = comments.replace(html, " ")
        s = dropBlocks.replace(s, " ")
        s = blockTags.replace(s, "\n")
        s = tags.replace(s, " ")
        s = decodeEntities(s)
        val lines = s.lines()
            .map { it.replace(Regex("[ \\t\\u00A0]+"), " ").trim() }
            .filter { it.split(' ').size >= 4 }
        val out = StringBuilder()
        for (l in lines) {
            if (out.length + l.length > maxChars) break
            out.append(l).append('\n')
        }
        return out.toString().trim()
    }

    fun decodeEntities(s: String): String {
        var r = numericEntity.replace(s) { m ->
            val code = if (m.groupValues[1].isNotEmpty()) m.groupValues[2].toIntOrNull(16) else m.groupValues[2].toIntOrNull()
            code?.let { runCatching { String(Character.toChars(it)) }.getOrNull() } ?: m.value
        }
        val named = mapOf(
            "&nbsp;" to " ", "&quot;" to "\"", "&apos;" to "'", "&lt;" to "<", "&gt;" to ">", "&aacute;" to "á",
            "&eacute;" to "é", "&iacute;" to "í", "&oacute;" to "ó", "&uacute;" to "ú", "&ntilde;" to "ñ", "&Ntilde;" to "Ñ",
            "&uuml;" to "ü", "&iexcl;" to "¡", "&iquest;" to "¿", "&laquo;" to "«", "&raquo;" to "»", "&hellip;" to "…",
            "&mdash;" to "—", "&ndash;" to "–", "&rsquo;" to "’", "&lsquo;" to "‘", "&rdquo;" to "”", "&ldquo;" to "“",
        )
        for ((k, v) in named) r = r.replace(k, v)
        return r.replace("&amp;", "&")
    }
}
