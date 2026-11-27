package com.timon.app.logic

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

fun el(
    id: Int, text: String? = null, cls: String = "android.widget.TextView", clickable: Boolean = false,
    editable: Boolean = false, password: Boolean = false, desc: String? = null, pkg: String = "com.app",
    hint: String? = null,
) = UiElement(
    id = id, className = cls, text = text, description = desc, hint = hint, viewId = null, clickable = clickable,
    longClickable = false, editable = editable, scrollable = false, checkable = false, checked = false, focused = false,
    selected = false, password = password, bounds = Box(0, id * 100, 500, id * 100 + 80), packageName = pkg,
)

class ScreenTest {
    @Test fun lasContrasenasNuncaSeEnvianAGemini() {
        // Aunque el árbol de accesibilidad trajera texto, el elemento de contraseña no lo expone.
        val pass = el(2, text = "MiClave123", cls = "android.widget.EditText", editable = true, password = true)
        val screen = ScreenSnapshot("com.banco", "Banco", 1080, 2400, listOf(el(1, "Usuario"), pass))
        val described = screen.describe()
        assertFalse(described.contains("MiClave123"))
        assertTrue(described.contains("campo de contraseña"))
        assertFalse(screen.allText().contains("MiClave123"))
        assertTrue(pass.label.isEmpty())
    }

    @Test fun describeIncluyeIdsYPropiedades() {
        val screen = ScreenSnapshot(
            "com.zhiliaoapp.musically", "TikTok", 1080, 2400,
            listOf(el(1, desc = "Buscar", cls = "android.widget.ImageView", clickable = true), el(2, "Para ti")),
        )
        val d = screen.describe()
        assertTrue(d, d.contains("[1] botón con imagen \"Buscar\" {tocable}"))
        assertTrue(d.contains("[2] texto \"Para ti\""))
        assertTrue(d.contains("TikTok"))
    }

    @Test fun detectaPantallasQuePidenCredenciales() {
        val pin = ScreenSnapshot("com.banco", "Banco", 1080, 2400, listOf(el(1, "Introduce tu PIN"), el(2, "Olvidé mi PIN", clickable = true)))
        assertTrue(CredentialDetector.needsCredential(pin))

        val pass = ScreenSnapshot("com.app", "App", 1080, 2400, listOf(el(1, cls = "android.widget.EditText", editable = true, password = true)))
        assertTrue(CredentialDetector.needsCredential(pass))

        val keypad = ScreenSnapshot("com.android.systemui", "IU del sistema", 1080, 2400, (0..9).map { el(it + 1, "$it", pkg = "com.android.systemui") })
        assertTrue(CredentialDetector.needsCredential(keypad))

        val huella = ScreenSnapshot("com.android.systemui", null, 1080, 2400, listOf(el(1, "Usa tu huella digital para continuar", pkg = "com.android.systemui")))
        assertTrue(CredentialDetector.needsCredential(huella))

        val normal = ScreenSnapshot("com.zhiliaoapp.musically", "TikTok", 1080, 2400, listOf(el(1, "Para ti"), el(2, "Siguiendo")))
        assertFalse(CredentialDetector.needsCredential(normal))
    }
}
