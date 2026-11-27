package com.timon.app.logic

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive

enum class Direction { UP, DOWN, LEFT, RIGHT }

/** Lo que Gemini decide hacer en cada paso. */
sealed interface AgentAction {
    val reason: String

    data class Tap(val id: Int, override val reason: String = "") : AgentAction
    data class LongPress(val id: Int, override val reason: String = "") : AgentAction
    data class Type(val id: Int, val text: String, val enter: Boolean, override val reason: String = "") : AgentAction
    data class Swipe(val direction: Direction, override val reason: String = "") : AgentAction
    data class Scroll(val id: Int?, val direction: Direction, override val reason: String = "") : AgentAction
    data class OpenApp(val app: String, override val reason: String = "") : AgentAction
    data class Back(override val reason: String = "") : AgentAction
    data class Home(override val reason: String = "") : AgentAction
    data class Wait(override val reason: String = "") : AgentAction
    data class NeedUnlock(override val reason: String = "") : AgentAction
    data class Confirm(val question: String, override val reason: String = "") : AgentAction
    data class Done(val message: String, override val reason: String = "") : AgentAction
    data class Fail(val message: String, override val reason: String = "") : AgentAction
    data class Invalid(val raw: String, override val reason: String = "") : AgentAction
}

object AgentProtocol {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    val systemInstruction: String = """
Eres Timón, un asistente que controla un teléfono Android en nombre de su dueño usando el servicio de accesibilidad.
En cada turno recibes el OBJETIVO, el HISTORIAL de lo que ya hiciste y la PANTALLA actual: una lista de elementos con un número entre corchetes, su tipo, su texto y sus propiedades.
Elige UNA sola acción para acercarte al objetivo y responde SOLO con un objeto JSON, sin texto alrededor, con esta forma:
{"razon": "por qué (breve)", "accion": "...", ...campos de la acción}

Acciones posibles:
- {"accion":"tocar","id":N}
- {"accion":"pulsacion_larga","id":N}
- {"accion":"escribir","id":N,"texto":"...","enter":true}   (escribe en un campo de texto; enter=true para enviar o buscar)
- {"accion":"deslizar","direccion":"arriba|abajo|izquierda|derecha"}   ("arriba" pasa al siguiente vídeo o baja en la página)
- {"accion":"desplazar","id":N,"direccion":"abajo|arriba"}   (desplaza una lista; id opcional)
- {"accion":"abrir_app","app":"nombre"}
- {"accion":"atras"} | {"accion":"inicio"} | {"accion":"esperar"}
- {"accion":"confirmar","pregunta":"..."}   (pregunta al usuario antes de algo irreversible)
- {"accion":"desbloqueo"}   (si la pantalla pide PIN, contraseña, patrón o huella)
- {"accion":"hecho","mensaje":"..."}   (objetivo cumplido; el mensaje se dice en voz alta, máximo 2 frases)
- {"accion":"fallo","mensaje":"..."}   (no se puede hacer; explica por qué en 1 frase)

Reglas:
1. Usa solo números de elementos que aparezcan en la PANTALLA actual.
2. NUNCA escribas contraseñas, PIN ni códigos de seguridad, y no intentes adivinarlos. Si hacen falta, usa "desbloqueo": el dueño los pondrá a mano.
3. Antes de pagar, comprar, borrar datos, enviar dinero o publicar algo en nombre del dueño, usa "confirmar", salvo que el objetivo lo pida de forma explícita y concreta.
4. Si el objetivo es una pregunta que se responde con lo que hay en pantalla, responde con "hecho" y la respuesta.
5. Si una acción no cambió nada (ver HISTORIAL), prueba otra distinta en lugar de repetirla.
6. Si aparece un anuncio, una ventana de permisos o un aviso que estorba, ciérralo o recházalo si no es necesario para el objetivo.
7. Escribe "razon" y "mensaje" en español, breves.
""".trim()

    fun userPrompt(goal: String, step: Int, maxSteps: Int, history: List<String>, screen: ScreenSnapshot): String = buildString {
        append("OBJETIVO: ").append(goal).append('\n')
        append("PASO: ").append(step).append(" de ").append(maxSteps).append('\n')
        append("HISTORIAL:\n")
        if (history.isEmpty()) append("(ninguno todavía)\n") else history.takeLast(10).forEachIndexed { i, h -> append(i + 1).append(". ").append(h).append('\n') }
        append("PANTALLA:\n").append(screen.describe())
    }

    fun parse(raw: String): AgentAction {
        val obj = extractJson(raw) ?: return AgentAction.Invalid(raw)
        fun str(vararg keys: String): String? = keys.firstNotNullOfOrNull { k -> obj[k]?.let { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() } }
        fun int(vararg keys: String): Int? = keys.firstNotNullOfOrNull { k ->
            obj[k]?.let { el -> runCatching { el.jsonPrimitive.intOrNull ?: el.jsonPrimitive.contentOrNull?.trim()?.removePrefix("[")?.removeSuffix("]")?.toIntOrNull() }.getOrNull() }
        }
        fun bool(key: String): Boolean? = obj[key]?.let { runCatching { it.jsonPrimitive.booleanOrNull }.getOrNull() }

        val reason = str("razon", "reason").orEmpty()
        val action = Text.normalize(str("accion", "action").orEmpty()).replace(' ', '_')
        val id = int("id", "elemento", "element")
        val dir = parseDirection(str("direccion", "direction"))

        return when (action) {
            "tocar", "tap", "click", "pulsar" -> id?.let { AgentAction.Tap(it, reason) }
            "pulsacion_larga", "long_press", "mantener" -> id?.let { AgentAction.LongPress(it, reason) }
            "escribir", "type", "write" -> {
                val text = str("texto", "text")
                if (id != null && text != null) AgentAction.Type(id, text, bool("enter") ?: false, reason) else null
            }
            "deslizar", "swipe" -> AgentAction.Swipe(dir ?: Direction.UP, reason)
            "desplazar", "scroll" -> AgentAction.Scroll(id, dir ?: Direction.DOWN, reason)
            "abrir_app", "open_app", "abrir" -> str("app", "nombre")?.let { AgentAction.OpenApp(it, reason) }
            "atras", "back" -> AgentAction.Back(reason)
            "inicio", "home" -> AgentAction.Home(reason)
            "esperar", "wait" -> AgentAction.Wait(reason)
            "desbloqueo", "need_unlock", "desbloquear" -> AgentAction.NeedUnlock(reason)
            "confirmar", "confirm" -> AgentAction.Confirm(str("pregunta", "question", "mensaje") ?: "¿Continúo?", reason)
            "hecho", "done", "listo", "terminado" -> AgentAction.Done(str("mensaje", "message").orEmpty().ifBlank { "Listo." }, reason)
            "fallo", "fail", "error" -> AgentAction.Fail(str("mensaje", "message").orEmpty().ifBlank { "No pude hacerlo." }, reason)
            else -> null
        } ?: AgentAction.Invalid(raw, reason)
    }

    private fun parseDirection(s: String?): Direction? = when (Text.normalize(s.orEmpty())) {
        "arriba", "up" -> Direction.UP
        "abajo", "down" -> Direction.DOWN
        "izquierda", "left" -> Direction.LEFT
        "derecha", "right" -> Direction.RIGHT
        else -> null
    }

    /** Acepta JSON envuelto en ```json ... ``` o con texto alrededor. */
    fun extractJson(raw: String): JsonObject? {
        val start = raw.indexOf('{')
        val end = raw.lastIndexOf('}')
        if (start < 0 || end <= start) return null
        return runCatching { json.parseToJsonElement(raw.substring(start, end + 1)) as? JsonObject }.getOrNull()
    }

    /** Resumen de una acción para el historial (lo que Gemini verá en el siguiente paso). */
    fun historyLine(a: AgentAction, screen: ScreenSnapshot, outcome: String): String {
        fun el(id: Int) = screen.byId(id)?.let { "[$id] ${it.role} \"${Text.truncate(it.label, 40)}\"" } ?: "[$id]"
        val what = when (a) {
            is AgentAction.Tap -> "tocar ${el(a.id)}"
            is AgentAction.LongPress -> "pulsación larga en ${el(a.id)}"
            is AgentAction.Type -> "escribir \"${Text.truncate(a.text, 60)}\" en ${el(a.id)}${if (a.enter) " + enter" else ""}"
            is AgentAction.Swipe -> "deslizar ${a.direction.name.lowercase()}"
            is AgentAction.Scroll -> "desplazar ${a.direction.name.lowercase()}${a.id?.let { " en ${el(it)}" } ?: ""}"
            is AgentAction.OpenApp -> "abrir app ${a.app}"
            is AgentAction.Back -> "atrás"
            is AgentAction.Home -> "inicio"
            is AgentAction.Wait -> "esperar"
            is AgentAction.NeedUnlock -> "pedir desbloqueo"
            is AgentAction.Confirm -> "preguntar: ${a.question}"
            is AgentAction.Done -> "terminar"
            is AgentAction.Fail -> "rendirse"
            is AgentAction.Invalid -> "respuesta no válida"
        }
        return "$what → $outcome (app: ${screen.appLabel ?: screen.packageName ?: "?"})"
    }

    // ----- Investigación -----

    fun summaryPrompt(topic: String, title: String, url: String, text: String): String = """
Tema investigado: $topic
Página: $title
URL: $url

Resume en español, en 3 o 4 frases, lo que esta página aporta sobre el tema. Incluye datos concretos (cifras, fechas, nombres) si los hay.
Si la página no trata del tema o no tiene información útil, responde solo: "Sin información útil."
No uses markdown.

TEXTO DE LA PÁGINA:
$text
""".trim()

    fun conclusionPrompt(topic: String, summaries: List<Pair<String, String>>): String = buildString {
        append("Tema investigado: ").append(topic).append("\n\n")
        append("Resúmenes de las páginas revisadas:\n")
        summaries.forEachIndexed { i, (source, summary) -> append(i + 1).append(". ").append(source).append(": ").append(summary).append('\n') }
        append(
            "\nEscribe en español una conclusión clara de 4 a 6 frases que responda al tema, " +
                "señalando en qué coinciden las fuentes y si se contradicen. Termina con una frase que empiece por \"En resumen:\". " +
                "No uses markdown ni listas: el texto se leerá en voz alta.",
        )
    }
}
