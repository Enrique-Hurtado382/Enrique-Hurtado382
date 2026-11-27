package com.enriquehurtado.lienzoia

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.enriquehurtado.lienzoia.data.EntryKind
import com.enriquehurtado.lienzoia.data.HistoryEntry
import com.enriquehurtado.lienzoia.ui.CreateScreen
import com.enriquehurtado.lienzoia.ui.CreateViewModel
import com.enriquehurtado.lienzoia.ui.DetailScreen
import com.enriquehurtado.lienzoia.ui.HistoryScreen
import com.enriquehurtado.lienzoia.ui.JobCard
import com.enriquehurtado.lienzoia.ui.LienzoNavHost
import com.enriquehurtado.lienzoia.ui.SettingsScreen
import com.enriquehurtado.lienzoia.ui.SetupScreen
import com.enriquehurtado.lienzoia.ui.editor.EditorFonts
import com.enriquehurtado.lienzoia.ui.editor.TextEditorScreen
import com.enriquehurtado.lienzoia.ui.editor.TextLayer
import com.enriquehurtado.lienzoia.ui.editor.TextRenderer
import com.enriquehurtado.lienzoia.ui.theme.LienzoTheme
import com.enriquehurtado.lienzoia.work.JobKind
import com.enriquehurtado.lienzoia.work.JobPhase
import com.enriquehurtado.lienzoia.work.JobState
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Dibuja cada pantalla en la JVM para detectar cierres en tiempo de ejecución sin un teléfono. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ScreensSmokeTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun setupScreen() {
        compose.setContent { LienzoTheme { SetupScreen(onDone = {}) } }
        compose.onNodeWithText("Bienvenido a Lienzo IA").assertExists()
        compose.onNodeWithText("Realistic Vision V6.0 B1").assertExists()
    }

    @Test
    fun createScreen() {
        val vm = CreateViewModel()
        compose.setContent { LienzoTheme { CreateScreen(vm, onOpenImage = {}) } }
        compose.onNodeWithText("Generar imagen").assertExists()
        compose.onNodeWithText("Vertical").performScrollTo().performClick()
        compose.onNodeWithText("Opciones avanzadas").performScrollTo().performClick()
        compose.onNodeWithText("Semilla").assertExists()
        compose.onNodeWithText("Ver el texto negativo que se añade").performScrollTo().performClick()
        compose.onNodeWithText("Texto negativo por defecto").assertExists()
    }

    @Test
    fun historyAndSettingsScreens() {
        compose.setContent { LienzoTheme { HistoryScreen(onOpen = {}) } }
        compose.onAllNodesWithText("Historial", substring = true)[0].assertExists()
    }

    @Test
    fun settingsScreen() {
        compose.setContent { LienzoTheme { SettingsScreen(onRedownload = {}) } }
        compose.onNodeWithText("Modo ahorro de memoria").assertExists()
        compose.onNodeWithText("Traducir del español al inglés").assertExists()
    }

    @Test
    fun jobCardStates() {
        val states = listOf(
            JobState(phase = JobPhase.RUNNING, kind = JobKind.GENERATE, title = "Pintando…", detail = "Paso 3 de 20", progress = 0.3f, etaSeconds = 95,
                preview = Bitmap.createBitmap(64, 96, Bitmap.Config.ARGB_8888), translatedPrompt = "a cat"),
            JobState(phase = JobPhase.RUNNING, kind = JobKind.DOWNLOAD, title = "Descargando", progress = null),
            JobState(phase = JobPhase.FAILED, kind = JobKind.GENERATE, title = "Algo salió mal", error = "Error del motor", errorDetails = "log"),
            JobState(phase = JobPhase.CANCELLED, kind = JobKind.UPSCALE),
            JobState(phase = JobPhase.DONE, kind = JobKind.GENERATE, title = "¡Imagen lista!", resultId = "no-existe"),
        )
        val current = MutableStateFlow(states.first())
        compose.setContent {
            LienzoTheme {
                val s = androidx.compose.runtime.produceState(states.first()) { current.collect { value = it } }.value
                JobCard(s, onOpenResult = {}, onCancel = {}, onDismiss = {})
            }
        }
        compose.onNodeWithText("Paso 3 de 20").assertExists()
        for (s in states.drop(1)) {
            current.value = s
            compose.waitForIdle()
        }
        compose.onNodeWithText("¡Imagen lista!").assertExists()
    }

    @Test
    fun detailAndEditorWithAnImage() {
        val bmp = Bitmap.createBitmap(128, 192, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.rgb(40, 90, 160)) }
        val entry = AppGraph.history.add(
            bmp,
            HistoryEntry(id = "", kind = EntryKind.GENERATED, createdAt = 0, width = 0, height = 0, prompt = "un gato", promptEn = "a cat",
                steps = 20, cfg = 6f, seed = 42, sampler = "dpm++2m", scheduler = "karras"),
        )
        var showEditor by androidx.compose.runtime.mutableStateOf(false)
        compose.setContent {
            LienzoTheme {
                if (showEditor) {
                    TextEditorScreen(entry.id, onBack = {}, onSaved = {})
                } else {
                    DetailScreen(entry.id, onBack = {}, onOpenImage = {}, onEdit = { showEditor = true }, onReuse = {})
                }
            }
        }
        compose.onNodeWithText("Guardar en la galería").assertExists()
        compose.onNodeWithText("×2").assertExists()
        compose.onNodeWithText("Añadir texto").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Nuevo texto").assertExists()
        for (tab in listOf("Fuente", "Color", "Borde", "Sombra", "Girar", "Texto")) {
            compose.onNodeWithText(tab).performClick()
            compose.waitForIdle()
        }
        compose.onNodeWithText("Nuevo texto").performClick()
        compose.waitForIdle()
    }

    @Test
    fun navHostStarts() {
        compose.setContent { LienzoTheme { LienzoNavHost(MutableStateFlow(null)) } }
        compose.waitForIdle()
        compose.onNodeWithText("Bienvenido a Lienzo IA").assertExists()
    }

    @Test
    fun textRendererDrawsFillAndOutline() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val bmp = Bitmap.createBitmap(400, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.rgb(128, 128, 128)) }
        val layer = TextLayer(id = 1, text = "Hola ñ", sizeFrac = 0.2f, cy = 0.5f, rotation = 10f, shadowEnabled = true)
        for (i in EditorFonts.all.indices) {
            TextRenderer.draw(Canvas(bmp), layer.copy(fontIndex = i), bmp.width, bmp.height, EditorFonts.typeface(context, i))
        }
        var white = 0
        var black = 0
        for (y in 0 until bmp.height) for (x in 0 until bmp.width) {
            val p = bmp.getPixel(x, y)
            if (Color.red(p) > 240 && Color.green(p) > 240) white++
            if (Color.red(p) < 20 && Color.green(p) < 20) black++
        }
        assertTrue("debería haber texto blanco ($white)", white > 200)
        assertTrue("debería haber borde negro ($black)", black > 200)
        assertTrue(TextRenderer.hitTest(layer, bmp.width, bmp.height, EditorFonts.typeface(context, 1), 200f, 100f))
    }
}
