package com.timon.app.logic

data class Box(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val centerX: Int get() = (left + right) / 2
    val centerY: Int get() = (top + bottom) / 2
    val width: Int get() = right - left
    val height: Int get() = bottom - top
}

/**
 * Elemento visible de la pantalla, copiado del árbol de accesibilidad.
 * Si [password] es true, [text] siempre es null: nunca guardamos ni enviamos su contenido.
 */
data class UiElement(
    val id: Int,
    val className: String,
    val text: String?,
    val description: String?,
    val hint: String?,
    val viewId: String?,
    val clickable: Boolean,
    val longClickable: Boolean,
    val editable: Boolean,
    val scrollable: Boolean,
    val checkable: Boolean,
    val checked: Boolean,
    val focused: Boolean,
    val selected: Boolean,
    val password: Boolean,
    val bounds: Box,
    val packageName: String?,
) {
    /** Texto que la persona ve, sin incluir nunca el contenido de un campo de contraseña. */
    val label: String
        get() = when {
            password -> ""
            !text.isNullOrBlank() -> text
            !description.isNullOrBlank() -> description
            !hint.isNullOrBlank() -> hint
            else -> ""
        }

    val role: String
        get() {
            val c = className.substringAfterLast('.')
            return when {
                password -> "campo de contraseña"
                editable -> "campo de texto"
                checkable && c.contains("Switch", true) -> "interruptor"
                checkable -> "casilla"
                c.contains("Button", true) -> "botón"
                c.contains("Image", true) && clickable -> "botón con imagen"
                c.contains("Image", true) -> "imagen"
                c.contains("Tab", true) -> "pestaña"
                scrollable -> "lista desplazable"
                clickable -> "elemento tocable"
                else -> "texto"
            }
        }
}

data class ScreenSnapshot(
    val packageName: String?,
    val appLabel: String?,
    val width: Int,
    val height: Int,
    val elements: List<UiElement>,
) {
    fun byId(id: Int): UiElement? = elements.firstOrNull { it.id == id }

    /**
     * Descripción compacta para Gemini. Los campos de contraseña aparecen solo como
     * "campo de contraseña (contenido oculto)".
     */
    fun describe(maxChars: Int = 9000): String {
        val sb = StringBuilder()
        sb.append("Pantalla ${width}x$height. App: ${appLabel ?: "?"} (${packageName ?: "?"})\n")
        for (e in elements) {
            val line = buildString {
                append('[').append(e.id).append("] ").append(e.role)
                val label = Text.truncate(e.label.replace('\n', ' '), 90)
                if (label.isNotEmpty()) append(" \"").append(label).append('"')
                if (e.password) append(" (contenido oculto)")
                if (e.editable && !e.password && !e.hint.isNullOrBlank() && e.hint != e.text) {
                    append(" pista=\"").append(Text.truncate(e.hint, 40)).append('"')
                }
                e.viewId?.substringAfterLast('/')?.takeIf { it.isNotBlank() && label.isEmpty() }?.let { append(" id=").append(it) }
                val flags = buildList {
                    if (e.clickable) add("tocable")
                    if (e.longClickable) add("pulsación larga")
                    if (e.scrollable) add("desplazable")
                    if (e.checkable) add(if (e.checked) "activado" else "desactivado")
                    if (e.focused) add("con foco")
                    if (e.selected) add("seleccionado")
                }
                if (flags.isNotEmpty()) append(" {").append(flags.joinToString(", ")).append('}')
                append(" @").append(e.bounds.centerX).append(',').append(e.bounds.centerY)
            }
            if (sb.length + line.length + 1 > maxChars) {
                sb.append("… (${elements.size - elements.indexOf(e)} elementos más no mostrados)\n")
                break
            }
            sb.append(line).append('\n')
        }
        return sb.toString()
    }

    /** Todo el texto visible (para leer páginas web), sin contraseñas. */
    fun allText(): String = elements.asSequence()
        .filter { !it.password }
        .map { it.label.trim() }
        .filter { it.isNotEmpty() }
        .distinct()
        .joinToString("\n")
}

/** Detecta pantallas que piden PIN, contraseña, patrón o huella. */
object CredentialDetector {
    private val systemUi = setOf("com.android.systemui", "com.android.keyguard")
    private val promptPatterns = listOf(
        "introduce tu pin", "introduce el pin", "introducir pin", "ingresa tu pin", "ingresa el pin", "escribe tu pin",
        "introduce tu contrasena", "ingresa tu contrasena", "escribe tu contrasena", "introduce la contrasena",
        "dibuja tu patron", "dibuja el patron", "introduce tu patron", "usa tu huella", "usa la huella", "coloca tu dedo",
        "toca el sensor", "sensor de huellas", "verifica tu identidad", "confirma tu identidad", "desbloqueo facial",
        "usa el desbloqueo", "autenticacion biometrica", "huella digital", "enter your pin", "enter pin", "enter your password",
        "draw your pattern", "use fingerprint", "use your fingerprint", "touch the fingerprint", "verify it s you",
        "confirm your pin", "biometric", "face unlock", "codigo de acceso", "clave de acceso", "introduce el codigo",
    )

    fun needsCredential(s: ScreenSnapshot): Boolean {
        if (s.elements.any { it.password && it.bounds.width > 0 }) return true
        val texts = s.elements.map { Text.normalize(it.label) }.filter { it.isNotEmpty() }
        val fromSystem = s.packageName in systemUi || s.elements.any { it.packageName in systemUi && it.bounds.height > 0 }
        val prompt = texts.any { t -> promptPatterns.any { t.contains(it) } }
        if (prompt && (fromSystem || texts.size <= 25)) return true
        // Teclado numérico del sistema (pantalla de bloqueo / PIN de la app de seguridad).
        if (fromSystem) {
            val digits = s.elements.count { e -> e.packageName in systemUi && e.label.trim().matches(Regex("[0-9]")) }
            if (digits >= 9) return true
        }
        return false
    }
}
