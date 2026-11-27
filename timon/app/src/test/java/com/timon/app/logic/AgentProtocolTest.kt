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
        val prompt = AgentProtocol.userPrompt(AgentMemory("entra a mi cuenta", 1, 15), screen)
        assertFalse(prompt.contains("secreta"))
        assertTrue(prompt.contains("OBJETIVO: entra a mi cuenta"))
        assertTrue(AgentProtocol.systemInstruction.contains("NUNCA escribas contraseñas"))
    }

    @Test fun accionesNuevasYPlan() {
        val step = AgentProtocol.parseStep("""{"razon":"hay que comparar","plan":["abrir Amazon","buscar audífonos","anotar precio"],"accion":"abrir_app","app":"Amazon"}""")
        assertEquals(listOf("abrir Amazon", "buscar audífonos", "anotar precio"), step.plan)
        assertEquals(AgentAction.OpenApp("Amazon", "hay que comparar"), step.action)
        assertEquals(AgentAction.TapPoint(500, 1000, ""), AgentProtocol.parse("""{"accion":"tocar_punto","x":500.4,"y":1200}"""))
        assertEquals(AgentAction.ReadAll(7, ""), AgentProtocol.parse("""{"accion":"leer_todo","id":7}"""))
        assertEquals(AgentAction.ReadAll(null, ""), AgentProtocol.parse("""{"accion":"leer_todo"}"""))
        assertEquals(AgentAction.Note("Amazon: 899 pesos", ""), AgentProtocol.parse("""{"accion":"anotar","texto":"Amazon: 899 pesos"}"""))
        assertEquals(AgentAction.Ask("¿A qué Ana?", ""), AgentProtocol.parse("""{"accion":"preguntar","pregunta":"¿A qué Ana?"}"""))
        assertEquals(AgentAction.OpenUrl("https://ejemplo.com", ""), AgentProtocol.parse("""{"accion":"abrir_url","url":"https://ejemplo.com"}"""))
        assertTrue(AgentProtocol.parse("""{"accion":"abrir_url","url":"javascript:alert(1)"}""") is AgentAction.Invalid)
        assertEquals(AgentAction.Wait(10, ""), AgentProtocol.parse("""{"accion":"esperar","segundos":60}"""))
        assertEquals(null, AgentProtocol.parseStep("""{"accion":"atras"}""").plan)
    }

    @Test fun elPromptLlevaPlanNotasYCaptura() {
        val screen = ScreenSnapshot("com.app", "App", 1080, 2400, listOf(el(1, "Hola")))
        val m = AgentMemory(
            goal = "compara precios", step = 3, maxSteps = 25, plan = listOf("abrir Amazon", "anotar precio"),
            notes = listOf("Mercado Libre: 950 pesos"), history = listOf("abrir app Mercado Libre → hecho"), hasImage = true,
        )
        val p = AgentProtocol.userPrompt(m, screen)
        assertTrue(p.contains("PASO: 3 de 25"))
        assertTrue(p.contains("1. abrir Amazon"))
        assertTrue(p.contains("- Mercado Libre: 950 pesos"))
        assertTrue(p.contains("CAPTURA: adjunta"))
        assertTrue(p.contains("[1] texto \"Hola\""))
    }

    @Test fun resumenesYConclusionesConDatos() {
        val sum = AgentProtocol.parseSummary("""{"relevante":true,"resumen":"El café reduce el riesgo de diabetes.","puntos":["3-4 tazas al día","estudio de 2023"]}""")
        assertTrue(sum.relevant)
        assertEquals(listOf("3-4 tazas al día", "estudio de 2023"), sum.points)
        val none = AgentProtocol.parseSummary("""{"relevante":false,"resumen":"Sin información útil.","puntos":[]}""")
        assertFalse(none.relevant)
        assertEquals("texto libre", AgentProtocol.parseSummary("texto libre").summary)

        val c = AgentProtocol.parseConclusion("""{"conclusion":"En resumen: con moderación es bueno.","puntos":["a","b"],"discrepancias":""}""")
        assertEquals("En resumen: con moderación es bueno.", c.text)
        assertEquals(listOf("a", "b"), c.points)
        assertEquals(null, c.disagreements)

        assertEquals(listOf("beneficios café salud", "café y presión arterial"), AgentProtocol.parseQueries("""{"busquedas":["beneficios café salud","café y presión arterial","x"]}""", "café", 2))
        assertEquals(listOf("café"), AgentProtocol.parseQueries("no es json", "café", 2))
    }

    @Test fun elTextoLeidoCompletoLlegaEnteroAGemini() {
        val long = "línea de un artículo largo. ".repeat(600) // ~17 000 caracteres
        val m = AgentMemory("resume el artículo", 2, 25, notes = listOf("dato corto", AgentProtocol.READ_PREFIX + ":\n" + long))
        val p = AgentProtocol.userPrompt(m, ScreenSnapshot("com.app", "App", 1080, 2400, emptyList()))
        assertTrue(p.length > 16_000)
        assertTrue(p.contains("dato corto"))
    }
}
