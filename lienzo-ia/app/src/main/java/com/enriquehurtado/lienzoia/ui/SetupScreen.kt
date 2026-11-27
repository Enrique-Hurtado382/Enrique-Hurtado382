package com.enriquehurtado.lienzoia.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudDownload
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.data.ModelCatalog
import com.enriquehurtado.lienzoia.work.Job
import com.enriquehurtado.lienzoia.work.JobKind
import com.enriquehurtado.lienzoia.work.JobPhase
import com.enriquehurtado.lienzoia.work.JobRepository
import com.enriquehurtado.lienzoia.work.formatDuration

@Composable
fun SetupScreen(onDone: () -> Unit) {
    val context = LocalContext.current
    val job by JobRepository.state.collectAsStateWithLifecycle()
    val settings by AppGraph.settings.flow.collectAsStateWithLifecycle()
    val downloading = job.running && job.kind == JobKind.DOWNLOAD
    val ready = settings.setupDone && AppGraph.models.allReady()

    // La primera vez que se abre la app, la descarga empieza sola.
    LaunchedEffect(Unit) {
        if (!ready && !(job.running && job.kind == JobKind.DOWNLOAD)) {
            JobRepository.enqueue(context, Job.Download)
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("Bienvenido a Lienzo IA", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        Text(
            "Crea imágenes a partir de texto directamente en tu teléfono: gratis, sin límites y sin internet. " +
                "Solo la primera vez hay que descargar los modelos (unos 1,9 GB).",
            style = MaterialTheme.typography.bodyLarge,
        )

        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                ModelCatalog.all.forEach { m ->
                    ItemRow(m.title, m.description, sizeLabel(m.sizeBytes), AppGraph.models.isReady(m))
                }
                ItemRow("Traductor ML Kit", "Español → inglés sin conexión", "≈30 MB", settings.setupDone)
            }
        }

        if (downloading) {
            val p = job.progress
            Text(job.title, style = MaterialTheme.typography.titleMedium)
            if (p != null) {
                androidx.compose.material3.LinearProgressIndicator(progress = { p }, modifier = Modifier.fillMaxWidth().height(8.dp))
            } else {
                androidx.compose.material3.LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(8.dp))
            }
            Row {
                Text(job.detail, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                if (p != null) Text("${(p * 100).toInt()} %", style = MaterialTheme.typography.bodyMedium)
            }
            job.etaSeconds?.takeIf { it > 0 }?.let {
                Text("Quedan unos ${formatDuration(it)}", style = MaterialTheme.typography.bodySmall)
            }
            Text(
                "Puedes bloquear la pantalla o salir de la app: la descarga continúa y se reanuda si se corta la conexión.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedButton(onClick = { JobRepository.cancelAll() }) { Text("Pausar descarga") }
        } else if (ready) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.WifiOff, null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("Todo listo. A partir de ahora no necesitas internet.", style = MaterialTheme.typography.titleMedium)
            }
            Button(onClick = {
                JobRepository.dismiss()
                onDone()
            }, modifier = Modifier.fillMaxWidth().height(56.dp)) { Text("Empezar a crear") }
        } else {
            if (job.phase == JobPhase.FAILED && job.kind == JobKind.DOWNLOAD) {
                Text(job.error ?: "La descarga se detuvo.", color = MaterialTheme.colorScheme.error)
            } else if (job.phase == JobPhase.CANCELLED) {
                Text("Descarga en pausa. Lo ya descargado se conserva.")
            }
            Button(
                onClick = { JobRepository.enqueue(context, Job.Download) },
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Outlined.CloudDownload, null)
                Spacer(Modifier.width(8.dp))
                Text("Descargar / continuar")
            }
            Text(
                "Recomendado: conéctate a una red Wi-Fi. Se comprueba la integridad de cada archivo al terminar.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        BatteryHint()
    }
}

@Composable
private fun ItemRow(title: String, subtitle: String, size: String, done: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            if (done) Icons.Outlined.CheckCircle else Icons.Outlined.CloudDownload,
            null,
            tint = if (done) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
            modifier = Modifier.size(28.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(size, style = MaterialTheme.typography.bodySmall)
    }
}

fun sizeLabel(bytes: Long): String =
    if (bytes >= 1L shl 30) "%.2f GB".format(bytes / 1_073_741_824.0) else "${bytes / 1_048_576} MB"
