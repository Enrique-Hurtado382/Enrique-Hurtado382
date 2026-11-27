package com.timon.app

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.speech.tts.TextToSpeech
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.timon.app.core.Assistant
import com.timon.app.core.Setup
import com.timon.app.core.SetupStep
import com.timon.app.core.StepId
import com.timon.app.gestures.GestureService
import com.timon.app.logic.GeminiResult
import com.timon.app.service.ResearchRunner
import com.timon.app.ui.CommandsScreen
import com.timon.app.ui.HomeScreen
import com.timon.app.ui.HomeState
import com.timon.app.ui.ReportScreen
import com.timon.app.ui.ResearchListScreen
import com.timon.app.ui.SettingsActions
import com.timon.app.ui.SettingsScreen
import com.timon.app.ui.SetupScreen
import com.timon.app.ui.TimonTheme
import java.util.Locale

class MainActivity : ComponentActivity() {
    private val app get() = application as TimonApp
    private var tts: TextToSpeech? = null
    private var pendingReport by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        pendingReport = intent?.getStringExtra(ResearchRunner.EXTRA_REPORT)
        setContent { TimonTheme { AppRoot() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(ResearchRunner.EXTRA_REPORT)?.let { pendingReport = it }
    }

    override fun onDestroy() {
        tts?.shutdown()
        super.onDestroy()
    }

    private fun speak(text: String) {
        Assistant.service?.let { it.speaker.say(text, force = true); return }
        val existing = tts
        if (existing != null) { existing.speak(text, TextToSpeech.QUEUE_FLUSH, null, "report"); return }
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.forLanguageTag(app.settings.current.language)
                tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "report")
            }
        }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun AppRoot() {
        val nav = rememberNavController()
        val settings by app.settings.state.collectAsStateWithLifecycle()
        val connected by Assistant.connected.collectAsStateWithLifecycle()
        val gestures by Assistant.gesturesActive.collectAsStateWithLifecycle()
        val busy by Assistant.busy.collectAsStateWithLifecycle()
        val reports by app.reports.reports.collectAsStateWithLifecycle()
        var tick by remember { mutableIntStateOf(0) }
        LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { app.settings.refresh(); tick++ }

        val steps = remember(settings, connected, tick) { Setup.steps(this, settings) }
        val pending = Setup.requiredPending(steps)

        // Al abrir la app por primera vez (o si falta algo imprescindible) se muestra la guía.
        LaunchedEffect(Unit) {
            if (!settings.onboardingSeen || pending > 0 && !connected) {
                nav.navigate("setup")
                app.settings.setOnboardingSeen()
            }
        }
        LaunchedEffect(pendingReport) {
            pendingReport?.let { nav.navigate("report/$it"); pendingReport = null }
        }

        val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            tick++
            if (!granted) Setup.launch(this, Setup.appDetails(this))
        }

        val backStack by nav.currentBackStackEntryAsState()
        val route = backStack?.destination?.route ?: "home"
        val title = when {
            route == "setup" -> "Guía de configuración"
            route == "settings" -> "Ajustes"
            route == "commands" -> "Comandos de voz"
            route == "research" -> "Investigaciones"
            route.startsWith("report") -> "Resultado"
            else -> ""
        }

        Scaffold(
            topBar = {
                if (route != "home") {
                    TopAppBar(
                        title = { Text(title) },
                        navigationIcon = { IconButton(onClick = { nav.popBackStack() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Volver") } },
                        colors = TopAppBarDefaults.topAppBarColors(),
                    )
                }
            },
        ) { padding ->
            NavHost(nav, startDestination = "home", modifier = Modifier.padding(padding)) {
                composable("home") {
                    HomeScreen(
                        state = HomeState(connected, pending, settings, gestures, reports.size, busy, Setup.deviceName),
                        onSetup = { nav.navigate("setup") },
                        onSettings = { nav.navigate("settings") },
                        onCommands = { nav.navigate("commands") },
                        onResearch = { nav.navigate("research") },
                        onGestures = { on ->
                            when {
                                !on -> GestureService.stop(this@MainActivity)
                                Setup.runtimePermissionGranted(this@MainActivity, Manifest.permission.CAMERA) ->
                                    GestureService.start(this@MainActivity, fromForeground = true)
                                else -> nav.navigate("setup")
                            }
                        },
                        onBubble = { app.settings.setBubbleVisible(it) },
                    )
                }
                composable("setup") {
                    SetupScreen(
                        steps = steps, device = Setup.deviceName,
                        onAction = { step -> runStep(step, nav) { permissionLauncher.launch(it) } },
                        onSecondary = { step -> secondary(step) },
                        onConfirm = { step, done -> app.settings.setStepConfirmed(step.id.name, done) },
                    )
                }
                composable("settings") { SettingsScreen(settings, settingsActions()) }
                composable("commands") { CommandsScreen() }
                composable("research") { ResearchListScreen(reports) { nav.navigate("report/$it") } }
                composable("report/{id}") { entry ->
                    val report = reports.firstOrNull { it.id == entry.arguments?.getString("id") }
                    if (report != null) {
                        ReportScreen(
                            report,
                            onSpeak = { speak(report.conclusion) },
                            onOpenUrl = { Setup.launch(this@MainActivity, Intent(Intent.ACTION_VIEW, Uri.parse(it))) },
                            onDelete = { app.reports.delete(report.id); nav.popBackStack() },
                        )
                    }
                }
            }
        }
    }

    private fun runStep(step: SetupStep, nav: NavHostController, request: (String) -> Unit) {
        when (step.id) {
            StepId.MIC -> request(Manifest.permission.RECORD_AUDIO)
            StepId.CAMERA -> request(Manifest.permission.CAMERA)
            StepId.NOTIFICATIONS -> request(Manifest.permission.POST_NOTIFICATIONS)
            StepId.OVERLAY -> Setup.openOverlay(this)
            StepId.ACCESSIBILITY -> Setup.openAccessibility(this)
            StepId.AUTOSTART -> Setup.openAutostart(this)
            StepId.BATTERY -> Setup.requestBattery(this)
            StepId.POPUPS -> Setup.openMiuiOtherPermissions(this)
            StepId.RECENTS -> app.settings.setStepConfirmed(step.id.name, true)
            StepId.GEMINI -> nav.navigate("settings")
        }
    }

    private fun secondary(step: SetupStep) {
        when (step.id) {
            StepId.BATTERY -> Setup.openMiuiBatterySaver(this)
            else -> Setup.launch(this, Setup.appDetails(this))
        }
    }

    private fun settingsActions() = SettingsActions(
        saveKey = { app.settings.setApiKey(it) },
        clearKey = { app.settings.setApiKey(null) },
        testKey = {
            when (val r = app.gemini.generate("Responde solo con la palabra: listo")) {
                is GeminiResult.Ok -> { app.settings.recordGeminiCall(); "✅ Funciona. Gemini respondió: «${r.text.take(40)}»" }
                is GeminiResult.DailyQuota -> { app.settings.markDailyQuota(r.resetAt); "La clave funciona, pero hoy ya se acabó el límite diario." }
                is GeminiResult.RateLimited -> "La clave funciona, pero hay que esperar un momento (límite por minuto)."
                GeminiResult.NoKey -> "No hay clave guardada."
                is GeminiResult.InvalidKey -> "❌ La clave no es válida: ${r.message}"
                is GeminiResult.Failure -> "❌ ${r.message}"
            }
        },
        getKey = { Setup.openAiStudio(this) },
        setModel = { app.settings.setModel(it) },
        setPages = { app.settings.setResearchPages(it) },
        setSteps = { app.settings.setMaxSteps(it) },
        setFullPages = { app.settings.setReadFullPages(it) },
        setScreenshots = { app.settings.setScreenshots(it) },
        setLanguage = { app.settings.setLanguage(it) },
        setSpeak = { app.settings.setSpeak(it) },
        setGestureMode = { app.settings.setGestureMode(it) },
        setSensitivity = { app.settings.setGestureSensitivity(it) },
        clearQuota = { app.settings.clearQuotaBlock() },
    )
}
