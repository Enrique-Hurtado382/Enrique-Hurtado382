package com.enriquehurtado.lienzoia.ui

import android.graphics.Bitmap
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.data.HistoryEntry
import com.enriquehurtado.lienzoia.work.JobKind
import com.enriquehurtado.lienzoia.work.JobPhase
import com.enriquehurtado.lienzoia.work.JobState
import com.enriquehurtado.lienzoia.work.formatDuration
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Carga una imagen del historial en segundo plano, reducida a [maxSide] píxeles. */
@Composable
fun rememberEntryBitmap(entry: HistoryEntry?, maxSide: Int, thumb: Boolean = false): Bitmap? {
    val state by produceState<Bitmap?>(null, entry?.id, maxSide, thumb) {
        value = if (entry == null) null else withContext(Dispatchers.IO) {
            if (thumb) AppGraph.history.loadThumb(entry) else AppGraph.history.loadBitmap(entry, maxSide)
        }
    }
    return state
}

@Composable
fun JobCard(
    state: JobState,
    onOpenResult: (String) -> Unit,
    onCancel: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Card(
        modifier = modifier.fillMaxWidth().animateContentSize(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            when (state.phase) {
                JobPhase.RUNNING -> RunningContent(state, onCancel)
                JobPhase.DONE -> DoneContent(state, onOpenResult, onDismiss)
                JobPhase.FAILED -> FailedContent(state, onDismiss)
                JobPhase.CANCELLED -> {
                    Text("Trabajo cancelado", style = MaterialTheme.typography.titleMedium)
                    TextButton(onClick = onDismiss) { Text("Cerrar") }
                }
                JobPhase.IDLE -> Unit
            }
        }
    }
}

@Composable
private fun RunningContent(state: JobState, onCancel: () -> Unit) {
    val preview = state.preview
    if (state.kind == JobKind.GENERATE && preview != null) {
        Image(
            bitmap = preview.asImageBitmap(),
            contentDescription = "Vista previa",
            contentScale = ContentScale.Fit,
            filterQuality = FilterQuality.High,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(preview.width.toFloat() / preview.height)
                .heightIn(max = 420.dp)
                .clip(RoundedCornerShape(12.dp)),
        )
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (state.progress == null) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            Spacer(Modifier.width(10.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(state.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            if (state.detail.isNotBlank()) {
                Text(state.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        state.progress?.let {
            Text("${(it * 100).toInt()} %", style = MaterialTheme.typography.titleMedium)
        }
    }
    val p = state.progress
    if (p != null) {
        LinearProgressIndicator(progress = { p }, modifier = Modifier.fillMaxWidth())
    } else {
        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
    }
    val eta = state.etaSeconds
    if (eta != null && eta > 0) {
        Text("Quedan unos ${formatDuration(eta)}", style = MaterialTheme.typography.bodySmall)
    }
    if (!state.translatedPrompt.isNullOrBlank()) {
        Text("En inglés: ${state.translatedPrompt}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3)
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Lock, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(6.dp))
        Text(
            "Puedes bloquear la pantalla: seguirá trabajando.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        OutlinedButton(onClick = onCancel) { Text("Cancelar") }
    }
    if (state.pending > 0) {
        Text("${state.pending} trabajo(s) en cola", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun DoneContent(state: JobState, onOpenResult: (String) -> Unit, onDismiss: () -> Unit) {
    val entry = state.resultId?.let { AppGraph.history.get(it) }
    val bitmap = rememberEntryBitmap(entry, 1024)
    Text(state.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    if (state.detail.isNotBlank()) Text(state.detail, style = MaterialTheme.typography.bodyMedium)
    if (bitmap != null && state.kind == JobKind.GENERATE) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = "Imagen generada",
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(bitmap.width.toFloat() / bitmap.height)
                .clip(RoundedCornerShape(12.dp)),
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (entry != null) Button(onClick = { onOpenResult(entry.id) }) { Text("Abrir") }
        TextButton(onClick = onDismiss) { Text("Cerrar") }
    }
}

@Composable
private fun FailedContent(state: JobState, onDismiss: () -> Unit) {
    var showDetails by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.ErrorOutline, null, tint = MaterialTheme.colorScheme.error)
        Spacer(Modifier.width(8.dp))
        Text(state.title, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
    }
    Text(state.error ?: "Error desconocido", style = MaterialTheme.typography.bodyMedium)
    if (showDetails && !state.errorDetails.isNullOrBlank()) {
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(max = 240.dp)
                .verticalScroll(rememberScrollState())
                .horizontalScroll(rememberScrollState()),
        ) {
            Text(state.errorDetails, fontFamily = FontFamily.Monospace, fontSize = 10.sp, lineHeight = 12.sp)
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!state.errorDetails.isNullOrBlank()) {
            TextButton(onClick = { showDetails = !showDetails }) { Text(if (showDetails) "Ocultar detalles" else "Ver detalles") }
        }
        TextButton(onClick = onDismiss) { Text("Cerrar") }
    }
}

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.primary,
        modifier = modifier.padding(top = 4.dp),
    )
}
