package com.timon.app.ui

import android.Manifest
import android.app.Application
import android.content.Context
import android.view.View
import android.view.ViewGroup
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.timon.app.core.AppSettings
import com.timon.app.core.Setup
import com.timon.app.logic.ResearchReport
import com.timon.app.logic.ResearchSource
import com.timon.app.service.FloatingMenu
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h890dp-xxhdpi")
class ScreenshotTest {
    @get:Rule val rule = createComposeRule()

    private val now = 1_795_000_000_000L
    private val settings = AppSettings(hasApiKey = true, geminiCallsToday = 37, language = "es-MX")

    private fun shot(name: String, dark: Boolean = false, content: @Composable () -> Unit) {
        rule.setContent { TimonTheme(dark = dark) { Surface(color = MaterialTheme.colorScheme.background) { content() } } }
        rule.onRoot().captureRoboImage("../docs/capturas/$name.png")
    }

    @Test fun inicio() = shot("1-inicio") {
        HomeScreen(
            HomeState(assistantOn = true, pendingSteps = 0, settings = settings, gesturesOn = true, reports = 3, busy = null, device = "POCO X8 Pro"),
            {}, {}, {}, {}, {}, {}, now = now,
        )
    }

    @Test fun guiaPoco() {
        val app = ApplicationProvider.getApplicationContext<Application>()
        shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA)
        val steps = Setup.steps(app, AppSettings(confirmedSteps = setOf("AUTOSTART")), xiaomi = true)
        shot("2-guia-poco") { SetupScreen(steps, "POCO X8 Pro", {}, {}, { _, _ -> }) }
    }

    @Test fun ajustes() = shot("3-ajustes") {
        SettingsScreen(settings, SettingsActions({ true }, {}, { "" }, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}), now = now)
    }

    @Test fun comandos() = shot("4-comandos", dark = true) { CommandsScreen() }

    @Test fun investigacion() = shot("5-investigacion") {
        ReportScreen(
            ResearchReport(
                id = "1", topic = "beneficios del café", createdAt = now,
                conclusion = "Las fuentes coinciden en que un consumo moderado de café, de tres a cuatro tazas al día, se asocia con menor riesgo de diabetes tipo 2 y de algunas enfermedades del hígado, gracias a sus antioxidantes. También mejora la concentración por la cafeína. Difieren en el efecto sobre la presión arterial, que puede subir en personas sensibles. En resumen: con moderación, el café es más beneficioso que perjudicial para la mayoría de adultos.",
                sources = listOf(
                    ResearchSource("Café y salud: lo que dice la ciencia", "https://www.ejemplo-salud.org/cafe", "Revisión de estudios que asocia 3–4 tazas diarias con menor mortalidad y menor riesgo de diabetes tipo 2.", points = listOf("Revisión de 201 estudios", "Hasta un 17 % menos de mortalidad"), chars = 18_400),
                    ResearchSource("¿Cuánto café es demasiado?", "https://clinica.ejemplo.com/cafeina", "Recomienda no superar 400 mg de cafeína al día y advierte del efecto en el sueño y la presión arterial.", points = listOf("Límite: 400 mg de cafeína al día"), chars = 9_100),
                    ResearchSource("Antioxidantes del café", "https://nutricion.ejemplo.mx/cafe", "Explica los polifenoles del café y su efecto antiinflamatorio en el hígado.", chars = 12_700),
                ),
                keyPoints = listOf(
                    "3–4 tazas al día se asocian con menor riesgo de diabetes tipo 2.",
                    "El límite seguro para adultos es de unos 400 mg de cafeína al día.",
                    "Sus polifenoles tienen efecto antioxidante y protegen el hígado.",
                    "Tomarlo tarde empeora el sueño.",
                ),
                disagreements = "Una fuente dice que sube la presión arterial; otra, que el efecto desaparece con el consumo habitual.",
                queries = listOf("beneficios del café para la salud", "café presión arterial estudios"),
            ),
            {}, {}, {},
        )
    }

    /** La burbuja flotante encima de una app de vídeos. */
    @Test fun burbuja() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val listener = object : FloatingMenu.Listener {
            override fun onMicTap() {}
            override fun onGestureTap() {}
            override fun onStopTap() {}
            override fun onMicLongPress() {}
            override fun onMoved(x: Int, y: Int) {}
        }
        val idle = FloatingMenu(ctx, listener).apply { setGestures(true) }
        val working = FloatingMenu(ctx, listener).apply { setMode(FloatingMenu.Mode.WORKING); setBusy(true) }
        val paused = FloatingMenu(ctx, listener).apply { setMode(FloatingMenu.Mode.PAUSED); setBusy(true); banner("🔒 Desbloquea para continuar"); hideBanner() }
        working.banner("Paso 3/15 · toco «Enviar» · el mensaje ya está escrito")
        working.hideBanner() // en la prueba lo dibujamos dentro de la pantalla, no como ventana

        fun View.detach(): View = also { (parent as? ViewGroup)?.removeView(it) }

        rule.setContent {
            TimonTheme(dark = true) {
                Box(
                    Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0xFF3A1C71), Color(0xFFD76D77), Color(0xFFFFAF7B)))),
                ) {
                    Column(Modifier.align(Alignment.BottomStart).padding(20.dp, 40.dp)) {
                        Text("@cocina_rapida", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        Text("Pasta en 10 minutos 🍝 #recetas", color = Color.White, fontSize = 15.sp)
                    }
                    Column(Modifier.align(Alignment.TopCenter).padding(top = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        AndroidView(factory = { working.previewViews().second.detach() })
                    }
                    Column(Modifier.align(Alignment.CenterStart).padding(start = 0.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                        AndroidView(factory = { idle.previewViews().first.detach() })
                        AndroidView(factory = { working.previewViews().first.detach() })
                    }
                    Column(Modifier.align(Alignment.CenterEnd), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        AndroidView(factory = { paused.previewViews().first.detach() })
                    }
                    Column(Modifier.align(Alignment.Center).padding(top = 260.dp)) {
                        AndroidView(factory = { paused.previewViews().second.detach() })
                    }
                }
            }
        }
        rule.onRoot().captureRoboImage("../docs/capturas/0-burbuja.png")
    }
}
