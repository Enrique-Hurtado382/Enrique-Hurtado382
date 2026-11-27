package com.timon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.BackHand
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.TouchApp
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.timon.app.core.AppSettings
import java.text.DateFormat
import java.util.Date

data class HomeState(
    val assistantOn: Boolean,
    val pendingSteps: Int,
    val settings: AppSettings,
    val gesturesOn: Boolean,
    val reports: Int,
    val busy: String?,
    val device: String,
)

@Composable
fun HomeScreen(
    state: HomeState,
    onSetup: () -> Unit,
    onSettings: () -> Unit,
    onCommands: () -> Unit,
    onResearch: () -> Unit,
    onGestures: (Boolean) -> Unit,
    onBubble: (Boolean) -> Unit,
    now: Long = System.currentTimeMillis(),
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.padding(top = 8.dp, bottom = 4.dp)) {
            Text("Timón", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
            Text("Tu asistente de voz que controla la pantalla", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        // Estado principal
        val ready = state.assistantOn && state.pendingSteps == 0
        Card(
            colors = CardDefaults.cardColors(
                containerColor = if (ready) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.secondaryContainer,
            ),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (ready) Icons.Filled.CheckCircle else Icons.Filled.Warning, null, tint = if (ready) okColor() else warnColor())
                    Spacer(Modifier.width(10.dp))
                    Text(
                        when {
                            ready -> "Asistente listo"
                            state.assistantOn -> "Funciona, pero faltan ajustes"
                            else -> "El asistente está apagado"
                        },
                        style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold,
                    )
                }
                Text(
                    when {
                        state.busy != null -> "Ahora mismo: ${state.busy}"
                        ready -> "Toca la burbuja del micrófono encima de cualquier app y di, por ejemplo, «abre TikTok» o «siguiente»."
                        else -> "Quedan ${state.pendingSteps} pasos de la guía para que funcione bien en tu ${state.device}."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                )
                if (!ready) {
                    Button(onClick = onSetup) {
                        Text("Completar la guía")
                        Spacer(Modifier.width(6.dp))
                        Icon(Icons.AutoMirrored.Filled.ArrowForward, null)
                    }
                }
            }
        }

        // Gemini
        val s = state.settings
        val geminiText = when {
            !s.hasApiKey -> "Sin clave: solo comandos básicos. Añádela en Ajustes para órdenes complejas e investigación."
            s.geminiBlocked(now) -> "Límite diario agotado hasta las ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(s.geminiBlockedUntil))}. Mientras, comandos básicos."
            else -> "Lista · ${s.model} · ${s.geminiCallsToday} peticiones hoy"
        }
        InfoCard(
            icon = Icons.Filled.AutoAwesome, title = "Gemini", subtitle = geminiText, onClick = onSettings,
            iconTint = if (s.geminiReady(now)) okColor() else MaterialTheme.colorScheme.onSecondaryContainer,
            iconBackground = MaterialTheme.colorScheme.secondaryContainer,
        )

        InfoCard(
            icon = Icons.Filled.BackHand,
            title = "Control por gestos",
            subtitle = if (state.gesturesOn) "Cámara frontal encendida · mano arriba: siguiente · abajo: anterior" else "Apagado. La cámara solo se enciende cuando lo activas.",
            iconTint = if (state.gesturesOn) okColor() else MaterialTheme.colorScheme.onSurfaceVariant,
            iconBackground = MaterialTheme.colorScheme.surfaceContainerHighest,
            trailing = { Switch(checked = state.gesturesOn, onCheckedChange = onGestures, enabled = state.assistantOn) },
        )

        InfoCard(
            icon = Icons.Filled.Mic,
            title = "Burbuja flotante",
            subtitle = if (state.settings.bubbleVisible) "Visible encima de las apps. Arrástrala para moverla; mantenla pulsada para abrir Timón." else "Oculta",
            trailing = { Switch(checked = state.settings.bubbleVisible, onCheckedChange = onBubble) },
        )

        SectionTitle("Más")
        InfoCard(Icons.Filled.TouchApp, "Guía de configuración", "Accesibilidad, permisos e inicio automático", onClick = onSetup)
        InfoCard(Icons.AutoMirrored.Filled.List, "Comandos de voz", "Todo lo que puedes decir", onClick = onCommands)
        InfoCard(Icons.Filled.Search, "Investigaciones", if (state.reports == 0) "Di «investiga» y un tema" else "${state.reports} guardadas", onClick = onResearch)
        InfoCard(Icons.Filled.Settings, "Ajustes", "Clave de Gemini, páginas a revisar, voz y gestos", onClick = onSettings)
        Spacer(Modifier.height(24.dp))
    }
}
