package com.enriquehurtado.lienzoia.ui

import android.content.Intent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.HighQuality
import androidx.compose.material.icons.outlined.Replay
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.TextFields
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.data.EntryKind
import com.enriquehurtado.lienzoia.data.GallerySaver
import com.enriquehurtado.lienzoia.data.HistoryEntry
import com.enriquehurtado.lienzoia.data.Samplers
import com.enriquehurtado.lienzoia.data.Style
import com.enriquehurtado.lienzoia.work.Job
import com.enriquehurtado.lienzoia.work.JobKind
import com.enriquehurtado.lienzoia.work.JobPhase
import com.enriquehurtado.lienzoia.work.JobRepository
import com.enriquehurtado.lienzoia.work.formatDuration
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val MAX_UPSCALED_SIDE = 4096

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun DetailScreen(
    id: String,
    onBack: () -> Unit,
    onOpenImage: (String) -> Unit,
    onEdit: (String) -> Unit,
    onReuse: (HistoryEntry) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val entries by AppGraph.history.entries.collectAsStateWithLifecycle()
    val entry = entries.firstOrNull { it.id == id }
    val job by JobRepository.state.collectAsStateWithLifecycle()
    var confirmDelete by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }

    Scaffold(
        contentWindowInsets = WindowInsets(0),
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                title = { Text(entry?.let { kindTitle(it) } ?: "Imagen") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Atrás") } },
                actions = {
                    if (entry != null) {
                        IconButton(onClick = {
                            val intent = GallerySaver.shareIntent(context, AppGraph.history.imageFile(entry))
                            context.startActivity(Intent.createChooser(intent, "Compartir imagen"))
                        }) { Icon(Icons.Outlined.Share, "Compartir") }
                        IconButton(onClick = { confirmDelete = true }) { Icon(Icons.Outlined.Delete, "Eliminar") }
                    }
                },
            )
        },
    ) { padding ->
        if (entry == null) {
            Box(Modifier.fillMaxSize().padding(padding).padding(24.dp)) { Text("Esta imagen ya no existe.") }
            return@Scaffold
        }
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            ZoomableImage(entry)
            Text(
                "${entry.width} × ${entry.height} px",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            val relevantJob = job.phase != JobPhase.IDLE && job.kind == JobKind.UPSCALE && job.sourceId == entry.id
            if (relevantJob) {
                JobCard(
                    state = job,
                    onOpenResult = { rid ->
                        JobRepository.dismiss()
                        onOpenImage(rid)
                    },
                    onCancel = { JobRepository.cancelAll() },
                    onDismiss = { JobRepository.dismiss() },
                )
            }

            Button(
                onClick = {
                    saving = true
                    scope.launch {
                        val result = withContext(Dispatchers.IO) {
                            runCatching {
                                GallerySaver.save(context, AppGraph.history.imageFile(entry), "LienzoIA_${entry.id}.png")
                            }
                        }
                        saving = false
                        snackbar.showSnackbar(
                            result.fold({ "Guardada en Imágenes › Lienzo IA" }, { "No se pudo guardar: ${it.message}" }),
                        )
                    }
                },
                enabled = !saving,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(Icons.Outlined.Download, null)
                Spacer(Modifier.width(8.dp))
                Text(if (saving) "Guardando…" else "Guardar en la galería")
            }

            Text("Mejorar resolución (Real-ESRGAN)", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(2, 4).forEach { factor ->
                    val fits = maxOf(entry.width, entry.height) * factor <= MAX_UPSCALED_SIDE
                    FilledTonalButton(
                        onClick = { JobRepository.enqueue(context, Job.Upscale(entry.id, factor)) },
                        enabled = fits,
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Outlined.HighQuality, null)
                        Spacer(Modifier.width(6.dp))
                        Text("×$factor")
                    }
                }
            }
            Text(
                if (maxOf(entry.width, entry.height) * 2 > MAX_UPSCALED_SIDE) "Esta imagen ya tiene la resolución máxima."
                else "Tarda unos minutos; puedes bloquear la pantalla mientras tanto.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onEdit(entry.id) }) {
                    Icon(Icons.Outlined.TextFields, null)
                    Spacer(Modifier.width(6.dp))
                    Text("Añadir texto")
                }
                if (entry.prompt.isNotBlank()) {
                    OutlinedButton(onClick = { onReuse(entry) }) {
                        Icon(Icons.Outlined.Replay, null)
                        Spacer(Modifier.width(6.dp))
                        Text("Reutilizar ajustes")
                    }
                }
            }

            InfoCard(entry, onOpenImage)
            Spacer(Modifier.height(16.dp))
        }
    }

    if (confirmDelete && entry != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("¿Eliminar esta imagen?") },
            text = { Text("Se borrará del historial de la app. Las copias guardadas en la galería no se tocan.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    AppGraph.history.delete(entry.id)
                    onBack()
                }) { Text("Eliminar") }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancelar") } },
        )
    }
}

private fun kindTitle(e: HistoryEntry) = when (e.kind) {
    EntryKind.GENERATED -> "Imagen"
    EntryKind.UPSCALED -> "Mejorada ×${e.scale}"
    EntryKind.EDITED -> "Con texto"
}

@Composable
private fun ZoomableImage(entry: HistoryEntry) {
    val bitmap = rememberEntryBitmap(entry, 2048)
    var scale by remember(entry.id) { mutableFloatStateOf(1f) }
    var offset by remember(entry.id) { mutableStateOf(Offset.Zero) }
    val state = rememberTransformableState { zoomChange, panChange, _ ->
        scale = (scale * zoomChange).coerceIn(1f, 8f)
        offset = if (scale == 1f) Offset.Zero else offset + panChange
    }
    Box(
        Modifier
            .fillMaxWidth()
            .aspectRatio(entry.width.toFloat() / entry.height)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            .pointerInput(entry.id) {
                detectTapGestures(onDoubleTap = {
                    if (scale > 1f) {
                        scale = 1f; offset = Offset.Zero
                    } else {
                        scale = 2.5f
                    }
                })
            }
            .transformable(state),
    ) {
        if (bitmap != null) {
            Image(
                bitmap.asImageBitmap(),
                contentDescription = entry.prompt,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        scaleX = scale; scaleY = scale
                        translationX = offset.x; translationY = offset.y
                    },
            )
        }
    }
}

@Composable
private fun InfoCard(e: HistoryEntry, onOpenImage: (String) -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (e.prompt.isNotBlank()) InfoRow("Tu texto", e.prompt)
            if (e.promptEn.isNotBlank() && e.promptEn != e.prompt) InfoRow("En inglés", e.promptEn)
            if (e.negative.isNotBlank()) InfoRow("Sin", e.negative)
            if (e.style.isNotBlank()) {
                runCatching { Style.valueOf(e.style) }.getOrNull()?.takeIf { it != Style.NONE }?.let { InfoRow("Estilo", it.label) }
            }
            if (e.steps > 0) {
                InfoRow(
                    "Ajustes",
                    "${e.steps} pasos · CFG ${"%.1f".format(e.cfg)} · ${Samplers.find(e.sampler, e.scheduler).label.substringBefore(" (")}",
                )
                InfoRow("Semilla", e.seed.toString())
            }
            if (e.durationMs > 0) InfoRow("Tiempo", formatDuration(e.durationMs / 1000))
            InfoRow("Creada", DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(e.createdAt)))
            val parent = e.parentId?.let { AppGraph.history.get(it) }
            if (parent != null) {
                TextButton(onClick = { onOpenImage(parent.id) }) { Text("Ver la imagen original") }
            }
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}
