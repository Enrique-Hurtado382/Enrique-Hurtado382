package com.timon.app.logic

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive

enum class Direction { UP, DOWN, LEFT, RIGHT }

/** Lo que Gemini decide hacer en cada paso. */
sealed interface AgentAction {
    val reason: String

    data class Tap(val id: Int, override val reason: String = "") : AgentAction
    /** Toca un punto de la captura (coordenadas 0..1000 del ancho y alto). */
    data class TapPoint(val x: Int, val y: Int, override val reason: String = "") : AgentAction
    data class LongPress(val id: Int, override val reason: String = "") : AgentAction
    data class Type(val id: Int, val text: String, val enter: Boolean, override val reason: String = "") : AgentAction
    data class Swipe(val direction: Direction, override val reason: String = "") : AgentAction
    data class Scroll(val id: Int?, val direction: Direction, override val reason: String = "") : AgentAction
    /** Desliza una lista o página hasta el final y guarda todo su texto. */
    data class ReadAll(val id: Int?, override val reason: String = "") : AgentAction
    data class OpenApp(val app: String, override val reason: String = "") : AgentAction
    data class OpenUrl(val url: String, override val reason: String = "") : AgentAction
    data class Back(override val reason: String = "") : AgentAction
    data class Home(override val reason: String = "") : AgentAction
    data class Wait(val seconds: Int = 2, override val reason: String = "") : AgentAction
    /** Guarda un dato para usarlo más adelante (precio, nombre, resultado...). */
    data class Note(val text: String, override val reason: String = "") : AgentAction
    /** Pregunta abierta al dueño (falta información para seguir). */
    data class Ask(val question: String, override val reason: String = "") : AgentAction
    data class NeedUnlock(override val reason: String = "") : AgentAction
    data class Confirm(val question: String, override val reason: String = "") : AgentAction
    data class Done(val message: String, override val reason: String = "") : AgentAction
    data class Fail(val message: String, override val reason: String = "") : AgentAction
    data class Invalid(val raw: String, override val reason: String = "") : AgentAction
}

/** Respuesta completa de un paso: la acción y, si lo manda, el plan actualizado. */
data class AgentStep(val action: AgentAction, val plan: List<String>?)

/** Estado de la tarea que se le enseña a Gemini en cada paso. */
data class AgentMemory(
    val goal: String,
    val step: Int,
    val maxSteps: Int,
    val plan: List<String> = emptyList(),
    val notes: List<String> = emptyList(),
    val history: List<String> = emptyList(),
    val hasImage: Boolean = false,
)

data class PageSummary(val relevant: Boolean, val summary: String, val points: List<String>)

data class Conclusion(val text: String, val points: List<String>, val disagreements: String?)

object AgentProtocol {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /** Prefijo de las notas con el texto de "leer_todo". */
    const val READ_PREFIX = "TEXTO LEÍDO"

    val systemInstruction: String = """
Eres Timón, un asistente experto que controla un teléfono Android en nombre de su dueño usando el servicio de accesibilidad.
En cada turno recibes el OBJETIVO, tu PLAN, tus NOTAS, el HISTORIAL de lo que ya hiciste y la PANTALLA actual: una lista de elementos con un número entre corchetes, su tipo, su texto, propiedades y posición. A menudo recibes también una CAPTURA de la pantalla con esos mismos números dibujados en recuadros.
Piensa con cuidado, elige UNA sola acción que acerque al objetivo y responde SOLO con un objeto JSON con esta forma:
{"razon": "qué ves y por qué haces esto (breve)", "plan": ["paso pendiente 1", "paso pendiente 2"], "accion": "...", ...campos de la acción}
"plan" es opcional: mándalo en el primer paso y cada vez que cambie.

Acciones posibles:
- {"accion":"tocar","id":N}
- {"accion":"tocar_punto","x":X,"y":Y}   (para algo que se ve en la CAPTURA pero no está en la lista; x e y de 0 a 1000 sobre el ancho y alto de la captura)
- {"accion":"pulsacion_larga","id":N}
- {"accion":"escribir","id":N,"texto":"...","enter":true}   (escribe en un campo de texto; enter=true para enviar o buscar)
- {"accion":"deslizar","direccion":"arriba|abajo|izquierda|derecha"}   ("arriba" pasa al siguiente vídeo o baja en la página)
- {"accion":"desplazar","id":N,"direccion":"abajo|arriba"}   (desplaza una lista; id opcional)
- {"accion":"leer_todo","id":N}   (desliza la lista o página hasta el final y te devuelve TODO su texto; úsalo para leer artículos, chats, resultados o listas largas; id opcional)
- {"accion":"anotar","texto":"..."}   (guarda un dato que necesitarás después: precios, nombres, horarios, respuestas…)
- {"accion":"abrir_app","app":"nombre"}
- {"accion":"abrir_url","url":"https://..."}   (abre una web en el navegador)
- {"accion":"atras"} | {"accion":"inicio"} | {"accion":"esperar","segundos":2}
- {"accion":"preguntar","pregunta":"..."}   (si te falta información que solo sabe el dueño; la respuesta llegará en el HISTORIAL)
- {"accion":"confirmar","pregunta":"..."}   (pide un sí o no antes de algo irreversible)
- {"accion":"desbloqueo"}   (si la pantalla pide PIN, contraseña, patrón o huella)
- {"accion":"hecho","mensaje":"..."}   (objetivo cumplido; responde con la información que te pidieron, completa pero clara)
- {"accion":"fallo","mensaje":"..."}   (no se puede hacer; explica por qué en 1 frase)

Reglas:
1. Usa solo números de elementos que aparezcan en la PANTALLA actual. Si algo solo se ve en la CAPTURA, usa "tocar_punto".
2. NUNCA escribas contraseñas, PIN ni códigos de seguridad, y no intentes adivinarlos. Si hacen falta, usa "desbloqueo": el dueño los pondrá a mano.
3. Antes de pagar, comprar, borrar datos, enviar dinero o publicar algo en nombre del dueño, usa "confirmar", salvo que el objetivo lo pida de forma explícita y concreta.
4. Para tareas de información (comparar, resumir, buscar datos), usa "leer_todo" en lugar de deslizar a ciegas y "anotar" lo importante; al final responde con "hecho" usando tus NOTAS.
5. Si una acción no cambió la pantalla (ver HISTORIAL), prueba otra distinta: otro elemento, "tocar_punto", desplazar, atrás o abrir la app de otra forma.
6. Si aparece un anuncio, una ventana de permisos, cookies o un aviso que estorba, ciérralo o recházalo si no es necesario para el objetivo.
7. Si el objetivo es ambiguo (por ejemplo, hay dos contactos con el mismo nombre), usa "preguntar" en vez de adivinar.
8. Escribe "razon", "plan" y "mensaje" en español. El "mensaje" se dice en voz alta: sin markdown.
""".trim()

    fun userPrompt(m: AgentMemory, screen: ScreenSnapshot): String = buildString {
        append("OBJETIVO: ").append(m.goal).append('\n')
        append("PASO: ").append(m.step).append(" de ").append(m.maxSteps).append('\n')
        append("PLAN: ")
        if (m.plan.isEmpty()) append("(todavía no hay; propón uno en \"plan\")\n") else {
            append('\n'); m.plan.forEachIndexed { i, p -> append("  ").append(i + 1).append(". ").append(p).append('\n') }
        }
        if (m.notes.isNotEmpty()) {
            append("NOTAS:\n")
            // El último texto leído entero ("leer_todo") va completo; lo demás, resumido.
            val lastRead = m.notes.indexOfLast { it.startsWith(READ_PREFIX) }
            m.notes.withIndex().toList().takeLast(30).forEach { (i, n) ->
                val limit = if (i == lastRead) 20_000 else if (n.startsWith(READ_PREFIX)) 3_000 else 1_500
                append("  - ").append(Text.truncate(n, limit)).append('\n')
            }
        }
        append("HISTORIAL:\n")
        if (m.history.isEmpty()) append("(ninguno todavía)\n") else {
            val shown = m.history.takeLast(14)
            if (m.history.size > shown.size) append("(… ${m.history.size - shown.size} pasos anteriores)\n")
            shown.forEachIndexed { i, h -> append(m.history.size - shown.size + i + 1).append(". ").append(h).append('\n') }
        }
        if (m.hasImage) append("CAPTURA: adjunta, con los números de los elementos tocables dibujados.\n")
        append("PANTALLA:\n").append(screen.describe(12_000))
    }

    fun parseStep(raw: String): AgentStep {
        val obj = extractJson(raw) ?: return AgentStep(AgentAction.Invalid(raw), null)
        val plan = (obj["plan"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { s -> s.isNotEmpty() } }
            ?.take(12)
        return AgentStep(parse(obj, raw), plan)
    }

    fun parse(raw: String): AgentAction = extractJson(raw)?.let { parse(it, raw) } ?: AgentAction.Invalid(raw)

    private fun parse(obj: JsonObject, raw: String): AgentAction {
        fun str(vararg keys: String): String? = keys.firstNotNullOfOrNull { k -> obj[k]?.let { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() } }
        fun num(vararg keys: String): Double? = keys.firstNotNullOfOrNull { k ->
            obj[k]?.let { el -> runCatching { el.jsonPrimitive.doubleOrNull ?: el.jsonPrimitive.contentOrNull?.trim()?.removePrefix("[")?.removeSuffix("]")?.toDoubleOrNull() }.getOrNull() }
        }
        fun int(vararg keys: String): Int? = num(*keys)?.toInt()
        fun bool(key: String): Boolean? = obj[key]?.let { runCatching { it.jsonPrimitive.booleanOrNull }.getOrNull() }

        val reason = str("razon", "reason").orEmpty()
        val action = Text.normalize(str("accion", "action").orEmpty()).replace(' ', '_')
        val id = int("id", "elemento", "element")
        val dir = parseDirection(str("direccion", "direction"))

        return when (action) {
            "tocar", "tap", "click", "pulsar" -> id?.let { AgentAction.Tap(it, reason) }
            "tocar_punto", "tap_point", "tocar_coordenadas" -> {
                val x = int("x"); val y = int("y")
                if (x != null && y != null) AgentAction.TapPoint(x.coerceIn(0, 1000), y.coerceIn(0, 1000), reason) else null
            }
            "pulsacion_larga", "long_press", "mantener" -> id?.let { AgentAction.LongPress(it, reason) }
            "escribir", "type", "write" -> {
                val text = str("texto", "text")
                if (id != null && text != null) AgentAction.Type(id, text, bool("enter") ?: false, reason) else null
            }
            "deslizar", "swipe" -> AgentAction.Swipe(dir ?: Direction.UP, reason)
            "desplazar", "scroll" -> AgentAction.Scroll(id, dir ?: Direction.DOWN, reason)
            "leer_todo", "read_all", "leer" -> AgentAction.ReadAll(id, reason)
            "anotar", "note", "apuntar", "guardar" -> str("texto", "text", "nota")?.takeIf { it.isNotBlank() }?.let { AgentAction.Note(it, reason) }
            "abrir_app", "open_app", "abrir" -> str("app", "nombre")?.let { AgentAction.OpenApp(it, reason) }
            "abrir_url", "open_url", "abrir_web" -> str("url")?.takeIf { it.startsWith("http") }?.let { AgentAction.OpenUrl(it, reason) }
            "atras", "back" -> AgentAction.Back(reason)
            "inicio", "home" -> AgentAction.Home(reason)
            "esperar", "wait" -> AgentAction.Wait((int("segundos", "seconds") ?: 2).coerceIn(1, 10), reason)
            "preguntar", "ask" -> str("pregunta", "question", "mensaje")?.let { AgentAction.Ask(it, reason) }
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
            is AgentAction.TapPoint -> "tocar el punto (${a.x}, ${a.y})"
            is AgentAction.LongPress -> "pulsación larga en ${el(a.id)}"
            is AgentAction.Type -> "escribir \"${Text.truncate(a.text, 60)}\" en ${el(a.id)}${if (a.enter) " + enter" else ""}"
            is AgentAction.Swipe -> "deslizar ${a.direction.name.lowercase()}"
            is AgentAction.Scroll -> "desplazar ${a.direction.name.lowercase()}${a.id?.let { " en ${el(it)}" } ?: ""}"
            is AgentAction.ReadAll -> "leer todo${a.id?.let { " en ${el(it)}" } ?: ""}"
            is AgentAction.Note -> "anotar"
            is AgentAction.OpenApp -> "abrir app ${a.app}"
            is AgentAction.OpenUrl -> "abrir ${Text.truncate(a.url, 80)}"
            is AgentAction.Back -> "atrás"
            is AgentAction.Home -> "inicio"
            is AgentAction.Wait -> "esperar ${a.seconds} s"
            is AgentAction.Ask -> "preguntar: ${a.question}"
            is AgentAction.NeedUnlock -> "pedir desbloqueo"
            is AgentAction.Confirm -> "preguntar: ${a.question}"
            is AgentAction.Done -> "terminar"
            is AgentAction.Fail -> "rendirse"
            is AgentAction.Invalid -> "respuesta no válida"
        }
        return "$what → $outcome (app: ${screen.appLabel ?: screen.packageName ?: "?"})"
    }

    // ----- Investigación -----

    fun queriesPrompt(topic: String, count: Int): String = """
Tema a investigar: $topic

Propón $count búsquedas web distintas y complementarias (en el idioma más útil para el tema, normalmente español) que juntas cubran bien el tema: una general y otras sobre aspectos concretos, datos recientes o puntos de vista distintos.
Responde solo con JSON: {"busquedas": ["...", "..."]}
""".trim()

    fun parseQueries(raw: String, topic: String, count: Int): List<String> {
        val list = (extractJson(raw)?.get("busquedas") as? JsonArray)
            ?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { s -> s.length in 3..150 } }
            .orEmpty()
        return if (list.isEmpty()) listOf(topic) else list.distinctBy { Text.normalize(it) }.take(count.coerceAtLeast(1))
    }

    fun summaryPrompt(topic: String, title: String, url: String, text: String): String = """
Tema investigado: $topic
Página: $title
URL: $url

Lee el texto completo de la página y extrae lo que aporta sobre el tema. Responde solo con JSON:
{"relevante": true|false, "resumen": "3 a 5 frases con lo esencial", "puntos": ["dato concreto 1 (cifras, fechas, nombres)", "dato 2", "..."]}
Si la página no trata del tema o no tiene información útil, responde {"relevante": false, "resumen": "Sin información útil.", "puntos": []}.
No inventes nada que no esté en el texto.

TEXTO DE LA PÁGINA:
$text
""".trim()

    fun parseSummary(raw: String): PageSummary {
        val obj = extractJson(raw) ?: return PageSummary(!raw.trim().startsWith("Sin información útil"), raw.trim(), emptyList())
        val summary = runCatching { obj["resumen"]?.jsonPrimitive?.contentOrNull }.getOrNull()?.trim().orEmpty()
        val relevant = runCatching { obj["relevante"]?.jsonPrimitive?.booleanOrNull }.getOrNull() ?: summary.isNotEmpty()
        val points = (obj["puntos"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { s -> s.isNotEmpty() } }.orEmpty()
        return PageSummary(relevant && summary.isNotEmpty(), summary.ifEmpty { "Sin información útil." }, points.take(8))
    }

    fun conclusionPrompt(topic: String, summaries: List<Triple<String, String, List<String>>>): String = buildString {
        append("Tema investigado: ").append(topic).append("\n\n")
        append("Fuentes revisadas:\n")
        summaries.forEachIndexed { i, (source, summary, points) ->
            append(i + 1).append(". ").append(source).append(": ").append(summary).append('\n')
            points.forEach { append("   - ").append(it).append('\n') }
        }
        append(
            "\nCompara las fuentes y responde solo con JSON:\n" +
                "{\"conclusion\": \"4 a 6 frases claras que respondan al tema; termina con una frase que empiece por 'En resumen:'\", " +
                "\"puntos\": [\"5 a 8 puntos clave con datos concretos\"], " +
                "\"discrepancias\": \"en qué no coinciden las fuentes, o cadena vacía\"}\n" +
                "La conclusión se leerá en voz alta: sin markdown ni listas dentro de ella. Indica si la información es incierta.",
        )
    }

    fun parseConclusion(raw: String): Conclusion {
        val obj = extractJson(raw) ?: return Conclusion(raw.trim(), emptyList(), null)
        val text = runCatching { obj["conclusion"]?.jsonPrimitive?.contentOrNull }.getOrNull()?.trim().orEmpty()
        val points = (obj["puntos"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { s -> s.isNotEmpty() } }.orEmpty()
        val dis = runCatching { obj["discrepancias"]?.jsonPrimitive?.contentOrNull }.getOrNull()?.trim()?.takeIf { it.isNotEmpty() }
        return Conclusion(text.ifEmpty { raw.trim() }, points, dis)
    }
}
