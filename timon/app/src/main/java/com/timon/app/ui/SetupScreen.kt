package com.timon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.CameraFront
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.SettingsAccessibility
import androidx.compose.material.icons.filled.Web
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.timon.app.core.SetupStep
import com.timon.app.core.StepId
import com.timon.app.core.StepState

private fun iconFor(id: StepId): ImageVector = when (id) {
    StepId.MIC -> Icons.Filled.Mic
    StepId.CAMERA -> Icons.Filled.CameraFront
    StepId.NOTIFICATIONS -> Icons.Filled.Notifications
    StepId.OVERLAY -> Icons.Filled.Layers
    StepId.ACCESSIBILITY -> Icons.Filled.SettingsAccessibility
    StepId.AUTOSTART -> Icons.Filled.PowerSettingsNew
    StepId.BATTERY -> Icons.Filled.BatteryChargingFull
    StepId.POPUPS -> Icons.Filled.Web
    StepId.RECENTS -> Icons.Filled.Lock
    StepId.GEMINI -> Icons.Filled.AutoAwesome
}

@Composable
fun SetupScreen(
    steps: List<SetupStep>,
    device: String,
    onAction: (SetupStep) -> Unit,
    onSecondary: (SetupStep) -> Unit,
    onConfirm: (SetupStep, Boolean) -> Unit,
) {
    val required = steps.filter { it.required }
    val done = required.count { it.state == StepState.DONE }
    LazyColumn(
        Modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Vamos a preparar tu $device", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    "Sigue los pasos en orden. Cada botón te lleva a la pantalla exacta de ajustes; al volver, Timón comprueba si quedó activado.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                LinearProgressIndicator(progress = { if (required.isEmpty()) 1f else done / required.size.toFloat() }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp))
                Text("$done de ${required.size} pasos imprescindibles", style = MaterialTheme.typography.labelLarge)
            }
        }
        items(steps, key = { it.id }) { step -> StepCard(step, onAction, onSecondary, onConfirm) }
        item {
            Text(
                "Privacidad: Timón no guarda tus PIN ni contraseñas y nunca envía a Gemini el contenido de los campos de contraseña. " +
                    "La cámara de gestos se procesa solo en el teléfono.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(vertical = 8.dp),
            )
        }
    }
}

@Composable
private fun StepCard(step: SetupStep, onAction: (SetupStep) -> Unit, onSecondary: (SetupStep) -> Unit, onConfirm: (SetupStep, Boolean) -> Unit) {
    val done = step.state == StepState.DONE
    Card(
        colors = CardDefaults.cardColors(containerColor = if (done) MaterialTheme.colorScheme.surfaceContainerLow else MaterialTheme.colorScheme.surfaceContainerHigh),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconBadge(iconFor(step.id), MaterialTheme.colorScheme.onPrimaryContainer, MaterialTheme.colorScheme.primaryContainer, 40)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(step.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(
                        when (step.state) {
                            StepState.DONE -> "Listo"
                            StepState.TODO -> if (step.required) "Pendiente" else "Opcional"
                            StepState.MANUAL -> "Android no deja comprobarlo: márcalo al terminar"
                        },
                        style = MaterialTheme.typography.labelMedium,
                        color = if (done) okColor() else if (step.required) warnColor() else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Icon(
                    if (done) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked, null,
                    tint = if (done) okColor() else MaterialTheme.colorScheme.outline, modifier = Modifier.size(28.dp),
                )
            }
            if (!done || step.manual) {
                Text(step.why, style = MaterialTheme.typography.bodyMedium)
                step.how?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (step.id == StepId.RECENTS) {
                        // Solo se puede marcar a mano.
                    } else if (!done) {
                        Button(onClick = { onAction(step) }) {
                            Text(step.actionLabel)
                            if (step.id !in setOf(StepId.MIC, StepId.CAMERA, StepId.NOTIFICATIONS)) {
                                Spacer(Modifier.width(6.dp)); Icon(Icons.AutoMirrored.Filled.OpenInNew, null, Modifier.size(18.dp))
                            }
                        }
                    } else {
                        OutlinedButton(onClick = { onAction(step) }) { Text("Revisar") }
                    }
                    step.secondaryLabel?.let { FilledTonalButton(onClick = { onSecondary(step) }) { Text(it) } }
                }
                if (step.manual) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = done, onCheckedChange = { onConfirm(step, it) })
                        Text("Ya lo activé", style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}
