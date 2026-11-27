package com.timon.app.service

import com.timon.app.logic.Command
import com.timon.app.logic.CommandParser
import com.timon.app.logic.Direction
import com.timon.app.logic.ScreenSnapshot
import com.timon.app.logic.Text
import com.timon.app.logic.UiElement
import kotlinx.coroutines.delay

/** Ejecuta los comandos básicos (sin IA) y manda el resto a Gemini. */
class CommandRouter(
    private val host: AgentHost,
    private val tasks: TaskRunner,
    private val research: ResearchRunner,
    private val gestures: (on: Boolean?) -> Unit,
    private val stopTask: () -> Unit,
) {
    private val shortVideoApps = setOf(
        "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.instagram.android", "com.google.android.youtube",
        "com.facebook.katana", "com.snapchat.android", "in.mohalla.video", "com.kwai.video",
    )

    suspend fun handle(spoken: String) {
        val cmd = CommandParser.parse(spoken)
        val a = host.actions
        when (cmd) {
            Command.Empty -> host.status(FloatingMenu.Mode.IDLE, "No te escuché", 2500)
            Command.Stop -> stopTask()
            Command.Next -> { if (unlocked()) { a.swipe(Direction.UP); flash("⏭ Siguiente") } }
            Command.Previous -> { if (unlocked()) { a.swipe(Direction.DOWN); flash("⏮ Anterior") } }
            Command.Back -> { a.back(); flash("← Atrás") }
            Command.Home -> { a.home(); flash("Inicio") }
            Command.Recents -> a.recents()
            Command.Notifications -> a.notifications()
            Command.ScrollDown -> { if (unlocked()) a.scroll(null, Direction.DOWN) }
            Command.ScrollUp -> { if (unlocked()) a.scroll(null, Direction.UP) }
            Command.VolumeUp -> a.volume(up = true)
            Command.VolumeDown -> a.volume(up = false)
            Command.PlayPause -> {
                if (!unlocked()) return
                if (host.reader.activePackage() in shortVideoApps) a.tapCenter() else a.mediaPlayPause()
                flash("⏯")
            }
            Command.Like -> { if (unlocked()) { a.doubleTapCenter(); flash("❤️") } }
            Command.Screenshot -> { delay(400); if (!a.screenshot()) say("Tu Android no permite capturas desde el asistente.") }
            Command.GesturesOn -> gestures(true)
            Command.GesturesOff -> gestures(false)
            Command.Help -> say(
                "Puedes decir: siguiente, anterior, buscar y lo que quieras, abrir y el nombre de una app, " +
                    "investiga y un tema, atrás, inicio, me gusta o pausa. Con tu clave de Gemini también entiendo órdenes más complejas.",
            )
            is Command.Open -> open(cmd.app, spoken)
            is Command.Search -> search(cmd, spoken)
            is Command.Research -> {
                val topic = cmd.topic.ifBlank { ask("¿Qué quieres que investigue?") ?: return }
                research.run(topic)
            }
            is Command.Complex -> complex(cmd.text)
        }
    }

    private suspend fun unlocked(): Boolean = host.guard.waitIfNeeded { null }

    private fun flash(text: String) = host.status(FloatingMenu.Mode.IDLE, text, 1200)

    private suspend fun say(text: String) {
        host.status(FloatingMenu.Mode.IDLE, text, 5000)
        host.speaker.sayAndWait(text)
    }

    private suspend fun ask(question: String): String? {
        host.status(FloatingMenu.Mode.LISTENING, question)
        host.speaker.sayAndWait(question, force = true)
        return host.listenOnce()?.takeIf { it.isNotBlank() }
    }

    private suspend fun open(name: String, spoken: String) {
        if (!unlocked()) return
        val app = host.actions.findApp(name)
        if (app != null) {
            if (host.actions.launch(app)) flash("Abriendo ${app.label}") else say("No pude abrir ${app.label}.")
            return
        }
        // "abre el chat de Ana" no es una app: si hay Gemini, que lo resuelva.
        if (host.settings.current.geminiReady()) complex(spoken) else say("No encontré ninguna app llamada $name.")
    }

    private suspend fun search(cmd: Command.Search, spoken: String) {
        if (!unlocked()) return
        var query = cmd.query
        if (cmd.app != null) {
            val app = host.actions.findApp(cmd.app)
            if (app != null) {
                host.actions.launch(app)
                delay(1800)
                host.awaitIdle(600, 4000)
            } else {
                query = "${cmd.query} en ${cmd.app}"
            }
        }
        if (query.isBlank()) query = ask("¿Qué quieres buscar?") ?: return
        host.status(FloatingMenu.Mode.WORKING, "🔍 Buscando «$query»…")
        if (searchInCurrentApp(query)) {
            flash("🔍 $query")
            return
        }
        if (host.settings.current.geminiReady()) {
            tasks.run("Abre el buscador de la app que está en pantalla y busca: $query")
        } else {
            say("No encontré el buscador en esta app.")
        }
    }

    /** Sin IA: encuentra la lupa o el campo de búsqueda, escribe y pulsa buscar. */
    private suspend fun searchInCurrentApp(query: String): Boolean {
        var capture = host.reader.capture()
        var field = searchField(capture.snapshot)
        if (field == null) {
            val button = searchButton(capture.snapshot) ?: return false
            host.actions.tap(capture.nodes[button.id] ?: return false)
            delay(700)
            host.awaitIdle(400, 2500)
            capture = host.reader.capture()
            field = searchField(capture.snapshot) ?: capture.snapshot.elements.firstOrNull { it.editable && !it.password }
        }
        val f = field ?: return false
        val node = capture.nodes[f.id] ?: return false
        if (host.actions.type(node, query, enter = false) != Actions.TypeResult.Ok) return false
        delay(300)
        if (host.actions.pressEnter(node)) return true
        // Sin "Enter" del teclado: tocamos un botón "Buscar" o la primera sugerencia.
        val after = host.reader.capture()
        val submit = after.snapshot.elements.firstOrNull { it.clickable && !it.editable && isSearchWord(it) && it.id != f.id }
            ?: after.snapshot.elements.firstOrNull { it.clickable && Text.normalize(it.label).contains(Text.normalize(query)) && !it.editable }
        submit?.let { e -> after.nodes[e.id]?.let { host.actions.tap(it); return true } }
        return true // el texto está escrito; el usuario puede pulsar buscar en el teclado
    }

    private val searchWords = listOf("buscar", "busqueda", "search", "lupa", "busca")

    private fun isSearchWord(e: UiElement): Boolean {
        val hay = Text.normalize("${e.label} ${e.description.orEmpty()} ${e.hint.orEmpty()} ${e.viewId.orEmpty().substringAfterLast('/').replace('_', ' ')}")
        return searchWords.any { hay.contains(it) }
    }

    private fun searchField(s: ScreenSnapshot): UiElement? =
        s.elements.filter { it.editable && !it.password }.let { edits ->
            edits.firstOrNull { it.focused && isSearchWord(it) } ?: edits.firstOrNull { isSearchWord(it) }
        }

    private fun searchButton(s: ScreenSnapshot): UiElement? =
        s.elements.filter { (it.clickable || it.className.contains("Image")) && !it.editable && isSearchWord(it) }
            .minByOrNull { it.bounds.top }

    private suspend fun complex(text: String) {
        val s = host.settings.current
        when {
            !s.hasApiKey -> say("No conozco ese comando. Para órdenes más complejas, añade tu clave de Gemini en los ajustes de Timón.")
            s.geminiBlocked() -> say("Se acabó el límite diario de Gemini. Hasta que se reinicie, solo entiendo comandos básicos como siguiente, buscar o abrir.")
            else -> tasks.run(text)
        }
    }
}
