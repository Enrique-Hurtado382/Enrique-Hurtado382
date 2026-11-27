package com.enriquehurtado.lienzoia.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Casino
import androidx.compose.material.icons.outlined.Clear
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Translate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.data.Format
import com.enriquehurtado.lienzoia.data.Samplers
import com.enriquehurtado.lienzoia.data.Style
import com.enriquehurtado.lienzoia.work.JobKind
import com.enriquehurtado.lienzoia.work.JobPhase
import com.enriquehurtado.lienzoia.work.JobRepository
import com.enriquehurtado.lienzoia.work.formatDuration
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateScreen(vm: CreateViewModel, onOpenImage: (String) -> Unit) {
    val context = LocalContext.current
    val settings by AppGraph.settings.flow.collectAsStateWithLifecycle()
    val job by JobRepository.state.collectAsStateWithLifecycle()
    var showAdvanced by rememberSaveable { mutableStateOf(false) }
    var showNegativeInfo by remember { mutableStateOf(false) }
    val busy = job.running

    Scaffold(
        contentWindowInsets = WindowInsets(0),
        topBar = { TopAppBar(title = { Text("Lienzo IA", fontWeight = FontWeight.Bold) }) },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val showCard = job.phase != JobPhase.IDLE &&
                (job.kind == JobKind.GENERATE || (job.kind == JobKind.UPSCALE && job.running))
            if (showCard) {
                JobCard(
                    state = job,
                    onOpenResult = { id ->
                        JobRepository.dismiss()
                        onOpenImage(id)
                    },
                    onCancel = { JobRepository.cancelAll() },
                    onDismiss = { JobRepository.dismiss() },
                )
            }

            OutlinedTextField(
                value = vm.prompt,
                onValueChange = vm::onPromptChange,
                label = { Text("¿Qué quieres crear?") },
                placeholder = { Text("Ej.: una gata astronauta flotando sobre la Tierra, luz de atardecer") },
                minLines = 3,
                maxLines = 8,
                modifier = Modifier.fillMaxWidth(),
                trailingIcon = {
                    if (vm.prompt.isNotEmpty()) {
                        IconButton(onClick = { vm.onPromptChange("") }) { Icon(Icons.Outlined.Clear, "Borrar") }
                    }
                },
            )
            if (settings.translate && !vm.translation.isNullOrBlank() && vm.translation != vm.prompt.trim()) {
                Row(verticalAlignment = Alignment.Top) {
                    Icon(Icons.Outlined.Translate, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        vm.translation.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            OutlinedTextField(
                value = vm.negative,
                onValueChange = vm::onNegativeChange,
                label = { Text("Lo que NO quieres en la imagen (opcional)") },
                placeholder = { Text("Ej.: gafas, texto, gente al fondo") },
                minLines = 1,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth(),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Evitar manos y dedos deformes", style = MaterialTheme.typography.bodyLarge)
                    TextButton(onClick = { showNegativeInfo = true }, contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp)) {
                        Text("Ver el texto negativo que se añade")
                    }
                }
                Switch(
                    checked = settings.useDefaultNegative,
                    onCheckedChange = { v -> AppGraph.settings.update { it.copy(useDefaultNegative = v) } },
                )
            }

            SectionLabel("Estilo")
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(Style.entries) { style ->
                    FilterChip(
                        selected = settings.style == style,
                        onClick = { AppGraph.settings.update { it.copy(style = style) } },
                        label = { Text(style.label) },
                    )
                }
            }

            SectionLabel("Formato")
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                Format.entries.forEachIndexed { i, f ->
                    SegmentedButton(
                        selected = settings.format == f,
                        onClick = { AppGraph.settings.update { it.copy(format = f) } },
                        shape = SegmentedButtonDefaults.itemShape(i, Format.entries.size),
                        label = { Text(f.label) },
                    )
                }
            }
            Text(
                "${settings.format.width} × ${settings.format.height} px · luego puedes mejorarla ×2 o ×4",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            SectionLabel("Pasos: ${settings.steps} · " + stepsLabel(settings.steps))
            Slider(
                value = settings.steps.toFloat(),
                onValueChange = { v -> AppGraph.settings.update { it.copy(steps = v.roundToInt()) } },
                valueRange = 8f..40f,
                steps = 31,
            )
            Row {
                Text("Más rápido", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                Text("Más calidad", style = MaterialTheme.typography.bodySmall)
            }
            val estimate = vm.estimateSeconds()
            Text(
                if (estimate != null) "Tiempo estimado en tu teléfono: ~${formatDuration(estimate)}"
                else "La primera imagen tarda más (carga el modelo). Después verás aquí una estimación.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            TextButton(onClick = { showAdvanced = !showAdvanced }) {
                Icon(if (showAdvanced) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, null)
                Spacer(Modifier.width(4.dp))
                Text("Opciones avanzadas")
            }
            if (showAdvanced) AdvancedOptions(vm)

            Button(
                onClick = { vm.generate(context) },
                enabled = vm.prompt.isNotBlank(),
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Outlined.AutoAwesome, null)
                Spacer(Modifier.width(8.dp))
                Text(if (busy) "Añadir a la cola" else "Generar imagen", style = MaterialTheme.typography.titleMedium)
            }
            Spacer(Modifier.height(16.dp))
        }
    }

    if (showNegativeInfo) {
        AlertDialog(
            onDismissRequest = { showNegativeInfo = false },
            confirmButton = { TextButton(onClick = { showNegativeInfo = false }) { Text("Entendido") } },
            title = { Text("Texto negativo por defecto") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text("Se añade en inglés para que el modelo evite estos fallos. Puedes cambiarlo en Ajustes.")
                    Spacer(Modifier.height(8.dp))
                    Text(settings.defaultNegative, style = MaterialTheme.typography.bodySmall)
                }
            },
        )
    }
}

private fun stepsLabel(steps: Int) = when {
    steps <= 12 -> "boceto rápido"
    steps <= 18 -> "rápido"
    steps <= 25 -> "equilibrado"
    steps <= 32 -> "detallado"
    else -> "máxima calidad"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AdvancedOptions(vm: CreateViewModel) {
    val settings by AppGraph.settings.flow.collectAsStateWithLifecycle()
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionLabel("Fidelidad al texto (CFG): ${"%.1f".format(settings.cfg)}")
        Slider(
            value = settings.cfg,
            onValueChange = { v -> AppGraph.settings.update { it.copy(cfg = (v * 2).roundToInt() / 2f) } },
            valueRange = 2f..12f,
            steps = 19,
        )
        Text(
            "Más bajo = más libre y natural · más alto = sigue el texto al pie de la letra (recomendado 5–7)",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        SectionLabel("Muestreador")
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(Samplers.all) { opt ->
                FilterChip(
                    selected = settings.samplerMethod == opt.method && settings.scheduler == opt.scheduler,
                    onClick = { AppGraph.settings.update { it.copy(samplerMethod = opt.method, scheduler = opt.scheduler) } },
                    label = { Text(opt.label) },
                )
            }
        }

        SectionLabel("Semilla")
        OutlinedTextField(
            value = vm.seedText,
            onValueChange = { v -> vm.seedText = v.filter { it.isDigit() }.take(10) },
            placeholder = { Text("Aleatoria") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth(),
            trailingIcon = {
                IconButton(onClick = { vm.seedText = "" }) { Icon(Icons.Outlined.Casino, "Aleatoria") }
            },
            supportingText = { Text("La misma semilla con el mismo texto repite la imagen") },
        )
    }
}
