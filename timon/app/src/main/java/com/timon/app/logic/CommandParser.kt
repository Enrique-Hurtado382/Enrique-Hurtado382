package com.timon.app.logic

/** Órdenes que se resuelven sin IA, por palabras clave. Lo demás va a Gemini como [Complex]. */
sealed interface Command {
    data object Next : Command
    data object Previous : Command
    /** [app]: "busca gatos en TikTok" -> query "gatos", app "tiktok" (el router comprueba que exista). */
    data class Search(val query: String, val app: String? = null) : Command
    data class Open(val app: String) : Command
    data class Research(val topic: String) : Command
    data object Back : Command
    data object Home : Command
    data object Recents : Command
    data object Notifications : Command
    data object ScrollDown : Command
    data object ScrollUp : Command
    data object VolumeUp : Command
    data object VolumeDown : Command
    data object PlayPause : Command
    data object Like : Command
    data object Screenshot : Command
    data object GesturesOn : Command
    data object GesturesOff : Command
    data object Stop : Command
    data object Help : Command
    data class Complex(val text: String) : Command
    data object Empty : Command
}

object CommandParser {
    private val leadingFillers = listOf(
        "oye timon", "hola timon", "timon", "oye", "por favor", "porfa", "puedes", "podrias", "quiero que",
        "me puedes", "me podrias", "ayudame a", "necesito que", "quiero",
    )
    private val trailingFillers = listOf("por favor", "porfa", "porfavor", "gracias", "ya")

    private val next = setOf(
        "siguiente", "siguiente video", "el siguiente", "al siguiente", "proximo", "proximo video", "el proximo",
        "otro", "otro video", "pasa", "pasale", "pasa el video", "pasa al siguiente", "next", "desliza", "deslizar",
        "siguiente reel", "siguiente short", "cambia de video", "cambia el video",
    )
    private val previous = setOf(
        "anterior", "video anterior", "el anterior", "al anterior", "regresa el video", "vuelve al anterior",
        "volver al anterior", "regresa al anterior", "previo", "reel anterior",
    )
    private val back = setOf("atras", "volver", "vuelve", "regresa", "regresar", "ve atras", "ir atras")
    private val home = setOf("inicio", "pantalla de inicio", "ir a inicio", "ve a inicio", "home", "escritorio")
    private val recents = setOf("recientes", "apps recientes", "aplicaciones recientes", "multitarea")
    private val notifications = setOf("notificaciones", "abre las notificaciones", "ver notificaciones", "muestra las notificaciones")
    private val scrollDown = setOf("baja", "bajar", "abajo", "desliza abajo", "desplaza abajo", "mas abajo", "scroll abajo", "baja la pantalla")
    private val scrollUp = setOf("sube", "subir", "arriba", "desliza arriba", "desplaza arriba", "mas arriba", "scroll arriba", "sube la pantalla")
    private val volumeUp = setOf("sube el volumen", "subir volumen", "sube volumen", "mas volumen", "subir el volumen")
    private val volumeDown = setOf("baja el volumen", "bajar volumen", "baja volumen", "menos volumen", "bajar el volumen")
    private val playPause = setOf("pausa", "pausar", "pon pausa", "reproduce", "reproducir", "play", "continua", "dale play", "deten el video", "para el video")
    private val like = setOf("me gusta", "dale me gusta", "dale like", "like", "corazon", "dale corazon")
    private val screenshot = setOf("captura", "captura de pantalla", "haz una captura", "toma una captura", "saca una captura", "screenshot")
    private val gesturesOn = setOf("activa gestos", "activar gestos", "activa los gestos", "modo gestos", "enciende gestos", "control por gestos")
    private val gesturesOff = setOf("desactiva gestos", "desactivar gestos", "desactiva los gestos", "apaga gestos", "apaga los gestos", "quita gestos")
    private val stop = setOf("detente", "detener", "para", "parar", "cancela", "cancelar", "alto", "stop", "basta", "deja de hacerlo", "olvidalo")
    private val help = setOf("ayuda", "que puedes hacer", "comandos", "que comandos hay", "lista de comandos")

    private val searchPrefixes = listOf("buscame", "busca", "buscar", "busques", "encuentra", "encuentrame")
    private val openPrefixes = listOf("abreme", "abre", "abrir", "inicia", "lanza", "ejecuta", "entra a", "entra en", "ir a", "ve a", "vete a")
    private val researchPrefixes = listOf(
        "investiga sobre", "investiga acerca de", "investigar sobre", "investigar acerca de", "investiga", "investigar",
        "investigame", "haz una investigacion sobre", "haz una investigacion de",
    )
    private val appArticles = listOf("la aplicacion de", "la aplicacion", "la app de", "la app", "aplicacion", "app", "el", "la", "los", "las")

    fun parse(raw: String): Command {
        val text = clean(raw)
        if (text.isEmpty()) return Command.Empty

        when (text) {
            in stop -> return Command.Stop
            in next -> return Command.Next
            in previous -> return Command.Previous
            in back -> return Command.Back
            in home -> return Command.Home
            in recents -> return Command.Recents
            in notifications -> return Command.Notifications
            in volumeUp -> return Command.VolumeUp
            in volumeDown -> return Command.VolumeDown
            in scrollDown -> return Command.ScrollDown
            in scrollUp -> return Command.ScrollUp
            in playPause -> return Command.PlayPause
            in like -> return Command.Like
            in screenshot -> return Command.Screenshot
            in gesturesOn -> return Command.GesturesOn
            in gesturesOff -> return Command.GesturesOff
            in help -> return Command.Help
        }

        rest(text, researchPrefixes)?.let {
            val topic = stripArticles(it, listOf("el tema de", "el tema", "sobre", "acerca de"))
            return Command.Research(original(raw, topic))
        }
        rest(text, searchPrefixes)?.let {
            val q = stripArticles(it, listOf("en esta app", "en esta aplicacion", "aqui"), trailing = true)
            val idx = q.lastIndexOf(" en ")
            if (idx > 0) {
                val app = stripArticles(q.substring(idx + 4), appArticles)
                if (app.isNotEmpty() && app.split(" ").size <= 3) {
                    return Command.Search(original(raw, q.substring(0, idx)), app)
                }
            }
            return Command.Search(original(raw, q))
        }
        rest(text, openPrefixes)?.let { app ->
            val name = stripArticles(app, appArticles)
            // "abre el buscador" no es una app: se trata como búsqueda vacía.
            if (name == "buscador" || name == "busqueda") return Command.Search("")
            if (name.isNotEmpty() && name.split(" ").size <= 4) return Command.Open(name)
        }
        return Command.Complex(raw.trim())
    }

    /** Quita muletillas al principio y al final ("oye, por favor abre TikTok gracias" -> "abre tiktok"). */
    fun clean(raw: String): String {
        var t = Text.normalize(raw)
        var changed = true
        while (changed) {
            changed = false
            for (f in leadingFillers) if (t == f) return "" else if (t.startsWith("$f ")) { t = t.removePrefix("$f ").trim(); changed = true }
            for (f in trailingFillers) if (t.endsWith(" $f")) { t = t.removeSuffix(" $f").trim(); changed = true }
        }
        return t
    }

    /**
     * Recupera del texto original (con mayúsculas y tildes) el fragmento que corresponde a
     * [normalizedPart]. Si no se puede alinear, devuelve [normalizedPart] tal cual.
     */
    fun original(raw: String, normalizedPart: String): String {
        if (normalizedPart.isEmpty()) return ""
        val rawWords = raw.trim().split(Regex("\\s+")).filter { Text.normalize(it).isNotEmpty() }
        val normWords = rawWords.map { Text.normalize(it) }
        val part = normalizedPart.split(" ")
        if (normWords.any { it.contains(' ') }) return normalizedPart
        for (i in normWords.size - part.size downTo 0) {
            if (normWords.subList(i, i + part.size) == part) {
                return rawWords.subList(i, i + part.size).joinToString(" ").trim { it in ".,;:!?¡¿\"'«»" }
            }
        }
        return normalizedPart
    }

    /** Si [text] empieza por un prefijo, devuelve lo que viene después (puede estar vacío). */
    private fun rest(text: String, prefixes: List<String>): String? {
        for (p in prefixes.sortedByDescending { it.length }) {
            if (text == p) return ""
            if (text.startsWith("$p ")) return text.removePrefix("$p ").trim()
        }
        return null
    }

    private fun stripArticles(s: String, words: List<String>, trailing: Boolean = false): String {
        var t = s.trim()
        val sorted = words.sortedByDescending { it.length }
        var changed = true
        while (changed) {
            changed = false
            for (w in sorted) {
                if (!trailing && t.startsWith("$w ")) { t = t.removePrefix("$w ").trim(); changed = true }
                if (trailing && t.endsWith(" $w")) { t = t.removeSuffix(" $w").trim(); changed = true }
            }
        }
        return t
    }
}
