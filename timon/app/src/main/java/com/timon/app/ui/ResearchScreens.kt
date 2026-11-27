package com.timon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.timon.app.logic.ResearchReport
import com.timon.app.logic.WebSearch
import java.text.DateFormat
import java.util.Date

@Composable
fun ResearchListScreen(reports: List<ResearchReport>, onOpen: (String) -> Unit) {
    if (reports.isEmpty()) {
        Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                IconBadge(Icons.Filled.Search, MaterialTheme.colorScheme.onPrimaryContainer, MaterialTheme.colorScheme.primaryContainer, 64)
                Text("Aún no hay investigaciones", style = MaterialTheme.typography.titleMedium)
                Text(
                    "Toca la burbuja y di, por ejemplo, «investiga los beneficios del café». Timón abrirá el navegador, leerá varias páginas y te dará una conclusión.",
                    textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        return
    }
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items(reports, key = { it.id }) { r ->
            InfoCard(
                icon = Icons.Filled.Search, title = r.topic,
                subtitle = "${DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(r.createdAt))} · ${r.sources.count { it.read }} páginas",
                onClick = { onOpen(r.id) },
            )
        }
    }
}

@Composable
fun ReportScreen(report: ResearchReport, onSpeak: () -> Unit, onOpenUrl: (String) -> Unit, onDelete: () -> Unit) {
    val isTask = report.kind == "tarea"
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Text(report.topic, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                DateFormat.getDateTimeInstance(DateFormat.LONG, DateFormat.SHORT).format(Date(report.createdAt)) +
                    if (!isTask) " · ${report.sources.count { it.read }} fuentes útiles" else "",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(if (isTask) "Resultado" else "Conclusión", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(report.conclusion, style = MaterialTheme.typography.bodyLarge)
                    report.note?.let { Text("⚠️ $it", style = MaterialTheme.typography.bodySmall) }
                    Row {
                        FilledTonalButton(onClick = onSpeak) {
                            Icon(Icons.AutoMirrored.Filled.VolumeUp, null)
                            Spacer(Modifier.width(8.dp))
                            Text("Escuchar")
                        }
                    }
                }
            }
        }
        if (report.keyPoints.isNotEmpty()) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(if (isTask) "Lo que anoté" else "Puntos clave", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        report.keyPoints.forEach { p ->
                            Row {
                                Text("•", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(end = 8.dp))
                                Text(p, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
        }
        report.disagreements?.let { d ->
            item {
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Dónde no coinciden las fuentes", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Text(d, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
        if (report.queries.size > 1) {
            item {
                Text(
                    "Búsquedas: " + report.queries.joinToString(" · ") { "«$it»" },
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (report.sources.isNotEmpty()) {
            item { SectionTitle("Fuentes revisadas (${report.sources.size})", Modifier.padding(top = 4.dp)) }
        }
        items(report.sources) { src ->
            Card(
                onClick = { if (src.url.isNotBlank()) onOpenUrl(src.url) },
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(src.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    val meta = listOfNotNull(
                        src.url.takeIf { it.isNotBlank() }?.let { WebSearch.host(it) ?: it },
                        src.chars.takeIf { it > 0 }?.let { "${(it + 999) / 1000} mil caracteres leídos" },
                    ).joinToString(" · ")
                    if (meta.isNotEmpty()) Text(meta, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    Text(
                        src.summary, style = MaterialTheme.typography.bodyMedium,
                        color = if (src.read) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    src.points.take(5).forEach { p ->
                        Text("– $p", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        item {
            TextButton(onClick = onDelete) {
                Icon(Icons.Filled.Delete, null); Spacer(Modifier.width(6.dp)); Text("Borrar")
            }
        }
    }
}
