package com.enriquehurtado.lienzoia.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.BuildConfig
import com.enriquehurtado.lienzoia.data.ModelCatalog
import com.enriquehurtado.lienzoia.data.Prompts
import com.enriquehurtado.lienzoia.engine.CpuInfo
import com.enriquehurtado.lienzoia.engine.SdNative
import com.enriquehurtado.lienzoia.work.DiagLog
import com.enriquehurtado.lienzoia.work.Job
import com.enriquehurtado.lienzoia.work.JobKind
import com.enriquehurtado.lienzoia.work.JobPhase
import com.enriquehurtado.lienzoia.work.JobRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(onRedownload: () -> Unit) {
    val context = LocalContext.current
    val settings by AppGraph.settings.flow.collectAsStateWithLifecycle()
    var confirmClear by remember { mutableStateOf(false) }
    var confirmRedownload by remember { mutableStateOf(false) }
    var showLog by remember { mutableStateOf(false) }
    val maxThreads = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
    val scope = rememberCoroutineScope()
    var devicesRefresh by remember { mutableIntStateOf(0) }
    var gpuMessage by remember { mutableStateOf<String?>(null) }
    val devices by produceState("", devicesRefresh) {
        value = withContext(Dispatchers.Default) {
            runCatching { AppGraph.engine.loadLibrary(); SdNative.devices }.getOrDefault("")
        }
    }

    Scaffold(
        contentWindowInsets = WindowInsets(0),
        topBar = { TopAppBar(title = { Text("Ajustes") }) },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (AppGraph.settings.gpuCrashNotice) {
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)) {
                    Column(Modifier.padding(14.dp)) {
                        Text("La GPU cerró la app la última vez, así que se volvió a la CPU.")
                        TextButton(onClick = { AppGraph.settings.gpuCrashNotice = false }) { Text("Entendido") }
                    }
                }
            }

            SectionLabel("Rendimiento")
            val autoThreads = remember { CpuInfo.performanceCores() }
            Text(
                if (settings.threads <= 0) "Núcleos de CPU: automático ($autoThreads rápidos de $maxThreads)"
                else "Núcleos de CPU: ${settings.threads} de $maxThreads",
            )
            Slider(
                value = settings.threads.coerceAtLeast(0).toFloat(),
                onValueChange = { v -> AppGraph.settings.update { it.copy(threads = v.roundToInt().coerceIn(0, maxThreads)) } },
                valueRange = 0f..maxThreads.toFloat(),
                steps = (maxThreads - 1).coerceAtLeast(0),
            )
            Hint(
                "Todo a la izquierda = automático (recomendado): usa solo los núcleos rápidos. Usar todos suele ser " +
                    "MUCHO más lento porque los hilos se esperan unos a otros. ${CpuInfo.describe()}.",
            )
            val job by JobRepository.state.collectAsStateWithLifecycle()
            if (job.kind == JobKind.BENCHMARK && job.phase != JobPhase.IDLE) {
                JobCard(job, onOpenResult = {}, onCancel = { JobRepository.cancelAll() }, onDismiss = { JobRepository.dismiss() })
            } else {
                OutlinedButton(onClick = { JobRepository.enqueue(context, Job.Benchmark) }, enabled = !job.running) {
                    Text("Prueba de velocidad (elige los núcleos más rápidos)")
                }
                Hint("Tarda 1–3 minutos. Hazla con la pantalla encendida y sin otras apps abiertas.")
            }

            SwitchRow(
                title = "Usar la GPU (Vulkan) — experimental",
                subtitle = gpuMessage ?: if (BuildConfig.HAS_VULKAN) {
                    "Puede ser más rápido, pero en algunas GPU Mali da errores o imágenes raras. " +
                        "Si la app se cierra, vuelve sola a la CPU."
                } else {
                    "Esta versión usa solo la CPU, optimizada para tu procesador (lo más estable)."
                },
                checked = settings.useGpu && BuildConfig.HAS_VULKAN,
                enabled = BuildConfig.HAS_VULKAN && !JobRepository.state.value.running,
                onChange = { v ->
                    if (!v) {
                        AppGraph.settings.update { it.copy(useGpu = false) }
                    } else {
                        gpuMessage = "Comprobando la GPU…"
                        scope.launch {
                            val ok = withContext(Dispatchers.Default) {
                                AppGraph.settings.gpuRunInProgress = true
                                try {
                                    runCatching { AppGraph.engine.loadGpu() }.getOrDefault(false)
                                } finally {
                                    AppGraph.settings.gpuRunInProgress = false
                                }
                            }
                            gpuMessage = if (ok) "GPU lista. Compara el tiempo con la CPU: si no mejora, desactívala." else
                                "Tu GPU no ofrece Vulkan compatible; se seguirá usando la CPU."
                            AppGraph.settings.update { it.copy(useGpu = ok) }
                            devicesRefresh++
                        }
                    }
                },
            )
            SwitchRow(
                title = "Modo ahorro de memoria",
                subtitle = "Usa menos RAM (algo más lento). Actívalo si la app se cierra al generar.",
                checked = settings.memorySaver,
                onChange = { v -> AppGraph.settings.update { it.copy(memorySaver = v) } },
            )
            SwitchRow(
                title = "Mantener la pantalla encendida mientras trabaja",
                subtitle = "Solo con la app abierta. Úsalo si el teléfono pausa la generación al bloquear la pantalla.",
                checked = settings.keepScreenOn,
                onChange = { v -> AppGraph.settings.update { it.copy(keepScreenOn = v) } },
            )
            SwitchRow(
                title = "Vista previa mientras pinta",
                subtitle = "Muestra cómo va quedando la imagen en cada paso.",
                checked = settings.previewEnabled,
                onChange = { v -> AppGraph.settings.update { it.copy(previewEnabled = v) } },
            )

            Text("Tamaño de los bloques al mejorar resolución")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(96 to "Pequeño", 128 to "Normal", 192 to "Grande").forEach { (tile, label) ->
                    FilterChip(
                        selected = settings.upscaleTile == tile,
                        onClick = { AppGraph.settings.update { it.copy(upscaleTile = tile) } },
                        label = { Text(label) },
                    )
                }
            }
            Hint("Bloques grandes = algo más rápido pero más memoria.")

            HorizontalDivider()
            SectionLabel("Texto")
            SwitchRow(
                title = "Traducir del español al inglés",
                subtitle = "El modelo entiende mejor el inglés. Se traduce en el teléfono, sin internet.",
                checked = settings.translate,
                onChange = { v -> AppGraph.settings.update { it.copy(translate = v) } },
            )
            var negativeDraft by remember { mutableStateOf(settings.defaultNegative) }
            OutlinedTextField(
                value = negativeDraft,
                onValueChange = { v ->
                    negativeDraft = v
                    AppGraph.settings.update { it.copy(defaultNegative = v) }
                },
                label = { Text("Texto negativo por defecto (en inglés)") },
                minLines = 3,
                maxLines = 8,
                modifier = Modifier.fillMaxWidth(),
            )
            TextButton(onClick = {
                negativeDraft = Prompts.DEFAULT_NEGATIVE
                AppGraph.settings.update { it.copy(defaultNegative = Prompts.DEFAULT_NEGATIVE) }
            }) { Text("Restablecer el texto original") }

            HorizontalDivider()
            SectionLabel("Trabajar con la pantalla bloqueada")
            BatteryHint()

            HorizontalDivider()
            SectionLabel("Almacenamiento")
            val entries by AppGraph.history.entries.collectAsStateWithLifecycle()
            Text("Modelos: ${sizeLabel(AppGraph.models.bytesOnDisk())} · Historial: ${entries.size} imágenes")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { confirmClear = true }, enabled = entries.isNotEmpty()) { Text("Borrar historial") }
                OutlinedButton(onClick = { confirmRedownload = true }) { Text("Volver a descargar") }
            }

            HorizontalDivider()
            SectionLabel("Acerca de")
            Text(
                "Lienzo IA ${BuildConfig.VERSION_NAME}\n" +
                    "• Modelo: ${ModelCatalog.imageModel.title} de SG161222 (CreativeML Open RAIL-M), cuantizado a GGUF por Second State.\n" +
                    "• Mejora: Real-ESRGAN x4plus de Xintao Wang et al. (BSD-3).\n" +
                    "• Motor: stable-diffusion.cpp y ggml (MIT).\n" +
                    "• Traducción: ML Kit de Google, en el dispositivo.\n" +
                    "• Fuentes: Google Fonts (SIL OFL 1.1 / Apache 2.0).",
                style = MaterialTheme.typography.bodySmall,
            )
            if (devices.isNotBlank()) {
                Hint("Dispositivos de cálculo:\n" + devices.trim())
            }
            TextButton(onClick = { showLog = true }) { Text("Ver registro técnico") }
            Spacer(Modifier.height(24.dp))
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("¿Borrar todo el historial?") },
            text = { Text("Se eliminarán las imágenes guardadas dentro de la app. Las que guardaste en la galería se conservan.") },
            confirmButton = {
                TextButton(onClick = { confirmClear = false; AppGraph.history.clear() }) { Text("Borrar") }
            },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Cancelar") } },
        )
    }
    if (confirmRedownload) {
        AlertDialog(
            onDismissRequest = { confirmRedownload = false },
            title = { Text("¿Volver a descargar los modelos?") },
            text = { Text("Útil si algo falla o falta el traductor. Se borrarán y descargarán de nuevo (≈1,9 GB).") },
            confirmButton = {
                TextButton(onClick = {
                    confirmRedownload = false
                    if (!JobRepository.state.value.running) {
                        AppGraph.engine.releaseIfIdle()
                        ModelCatalog.all.forEach { AppGraph.models.delete(it) }
                        AppGraph.settings.update { it.copy(setupDone = false) }
                        onRedownload()
                    }
                }) { Text("Descargar de nuevo") }
            },
            dismissButton = { TextButton(onClick = { confirmRedownload = false }) { Text("Cancelar") } },
        )
    }
    if (showLog) {
        val log = remember {
            "Lienzo IA ${BuildConfig.VERSION_NAME} · ${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL} · Android ${android.os.Build.VERSION.RELEASE}\n" +
                CpuInfo.describe() + " · permitidos ahora: " + CpuInfo.allowedCpuList() + "\n\n" +
                "== App ==\n" + DiagLog.text().ifBlank { "(sin datos todavía)" } + "\n\n" +
                "== Motor ==\n" + runCatching { SdNative.systemInfo() + "\n" + SdNative.recentLog() }.getOrDefault("(motor sin cargar)")
        }
        AlertDialog(
            onDismissRequest = { showLog = false },
            confirmButton = { TextButton(onClick = { showLog = false }) { Text("Cerrar") } },
            dismissButton = {
                TextButton(onClick = {
                    val cm = context.getSystemService(android.content.ClipboardManager::class.java)
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("Registro Lienzo IA", log))
                    android.widget.Toast.makeText(context, "Registro copiado: pégalo en el chat", android.widget.Toast.LENGTH_SHORT).show()
                }) { Text("Copiar") }
            },
            title = { Text("Registro técnico") },
            text = {
                Box(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                    Text(log, fontFamily = FontFamily.Monospace, fontSize = 10.sp, lineHeight = 12.sp)
                }
            },
        )
    }
}

@Composable
private fun SwitchRow(title: String, subtitle: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled)
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** Pide al sistema que no duerma la app (importante en Xiaomi/HyperOS para trabajar con la pantalla apagada). */
@SuppressLint("BatteryLife")
@Composable
fun BatteryHint() {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var ignoring by remember { mutableStateOf(true) }
    var refresh by remember { mutableIntStateOf(0) }
    LaunchedEffect(lifecycleOwner, refresh) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            val pm = context.getSystemService(PowerManager::class.java)
            ignoring = pm.isIgnoringBatteryOptimizations(context.packageName)
        }
    }
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                if (ignoring) "✓ La app puede trabajar con la pantalla bloqueada."
                else "Para que no se detenga con la pantalla bloqueada, quita la optimización de batería.",
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                "En Xiaomi/POCO (HyperOS) revisa también: Ajustes › Apps › Lienzo IA › Ahorro de batería › «Sin restricciones» " +
                    "e «Inicio automático» activado.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!ignoring) {
                    OutlinedButton(onClick = {
                        runCatching {
                            context.startActivity(
                                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + context.packageName)),
                            )
                        }
                        refresh++
                    }) { Text("Permitir") }
                }
                OutlinedButton(onClick = {
                    runCatching {
                        context.startActivity(
                            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.packageName)),
                        )
                    }
                }) { Text("Ajustes de la app") }
            }
        }
    }
}
