package com.timon.app.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AgentProtocolTest {
    @Test fun parseaAccionesEnEspanol() {
        assertEquals(AgentAction.Tap(12, "abrir buscador"), AgentProtocol.parse("""{"razon":"abrir buscador","accion":"tocar","id":12}"""))
        assertEquals(AgentAction.Type(3, "gatos", true, ""), AgentProtocol.parse("""{"accion":"escribir","id":"3","texto":"gatos","enter":true}"""))
        assertEquals(AgentAction.Swipe(Direction.UP, ""), AgentProtocol.parse("""{"accion":"deslizar","direccion":"arriba"}"""))
        assertEquals(AgentAction.Scroll(null, Direction.DOWN, ""), AgentProtocol.parse("""{"accion":"desplazar","direccion":"abajo"}"""))
        assertEquals(AgentAction.OpenApp("WhatsApp", ""), AgentProtocol.parse("""{"accion":"abrir_app","app":"WhatsApp"}"""))
        assertEquals(AgentAction.LongPress(4, ""), AgentProtocol.parse("""{"accion":"pulsacion_larga","id":4}"""))
        assertEquals(AgentAction.NeedUnlock(""), AgentProtocol.parse("""{"accion":"desbloqueo"}"""))
        assertEquals(AgentAction.Done("Mensaje enviado.", "ok"), AgentProtocol.parse("""{"razon":"ok","accion":"hecho","mensaje":"Mensaje enviado."}"""))
    }

    @Test fun aceptaJsonEnvueltoEnMarkdown() {
        val raw = "Claro:\n```json\n{\"accion\":\"atras\"}\n```"
        assertEquals(AgentAction.Back(""), AgentProtocol.parse(raw))
    }

    @Test fun respuestasRarasSonInvalidas() {
        assertTrue(AgentProtocol.parse("no sé") is AgentAction.Invalid)
        assertTrue(AgentProtocol.parse("""{"accion":"tocar"}""") is AgentAction.Invalid) // falta id
        assertTrue(AgentProtocol.parse("""{"accion":"volar"}""") is AgentAction.Invalid)
    }

    @Test fun elPromptNoIncluyeContrasenas() {
        val screen = ScreenSnapshot("com.app", "App", 1080, 2400, listOf(el(1, text = "secreta", cls = "android.widget.EditText", editable = true, password = true)))
        val prompt = AgentProtocol.userPrompt("entra a mi cuenta", 1, 15, emptyList(), screen)
        assertFalse(prompt.contains("secreta"))
        assertTrue(prompt.contains("OBJETIVO: entra a mi cuenta"))
        assertTrue(AgentProtocol.systemInstruction.contains("NUNCA escribas contraseñas"))
    }
}
