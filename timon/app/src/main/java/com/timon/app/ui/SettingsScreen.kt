package com.timon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.timon.app.core.AppSettings
import com.timon.app.core.SettingsStore
import com.timon.app.logic.GestureMode
import com.timon.app.logic.ResearchMath
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date
import kotlin.math.roundToInt

class SettingsActions(
    val saveKey: (String) -> Boolean,
    val clearKey: () -> Unit,
    val testKey: suspend () -> String,
    val getKey: () -> Unit,
    val setModel: (String) -> Unit,
    val setPages: (Int) -> Unit,
    val setSteps: (Int) -> Unit,
    val setFullPages: (Boolean) -> Unit,
    val setScreenshots: (Boolean) -> Unit,
    val setLanguage: (String) -> Unit,
    val setSpeak: (Boolean) -> Unit,
    val setGestureMode: (GestureMode) -> Unit,
    val setSensitivity: (Float) -> Unit,
    val clearQuota: () -> Unit,
)

@Composable
private fun SettingsCard(content: @Composable () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) { content() }
    }
}

@Composable
private fun ToggleRow(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
fun SettingsScreen(s: AppSettings, actions: SettingsActions, now: Long = System.currentTimeMillis()) {
    val scope = rememberCoroutineScope()
    var keyDraft by remember { mutableStateOf("") }
    var showKey by remember { mutableStateOf(false) }
    var keyMessage by remember { mutableStateOf<String?>(null) }
    var testing by remember { mutableStateOf(false) }
    var modelDraft by remember(s.model) { mutableStateOf(s.model) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        SectionTitle("Gemini (órdenes complejas e investigación)", Modifier.padding(top = 0.dp))
        SettingsCard {
            Text(
                if (s.hasApiKey) "Clave guardada y cifrada en este teléfono." else "Pega aquí tu clave de Google AI Studio. Es gratis y se guarda cifrada solo en tu teléfono.",
                style = MaterialTheme.typography.bodyMedium,
            )
            OutlinedTextField(
                value = keyDraft,
                onValueChange = { keyDraft = it.trim() },
                label = { Text(if (s.hasApiKey) "Cambiar clave" else "Clave de API de Gemini") },
                placeholder = { Text("AIza…") },
                singleLine = true,
                visualTransformation = if (showKey) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                trailingIcon = {
                    IconButton(onClick = { showKey = !showKey }) {
                        Icon(if (showKey) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, if (showKey) "Ocultar" else "Mostrar")
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(enabled = keyDraft.length >= 20, onClick = {
                    keyMessage = if (actions.saveKey(keyDraft)) { keyDraft = ""; "Clave guardada." } else "No se pudo guardar la clave."
                }) { Text("Guardar") }
                OutlinedButton(enabled = s.hasApiKey && !testing, onClick = {
                    testing = true; keyMessage = "Probando…"
                    scope.launch { keyMessage = actions.testKey(); testing = false }
                }) { Text("Probar") }
                if (s.hasApiKey) TextButton(onClick = { actions.clearKey(); keyMessage = "Clave borrada." }) { Text("Borrar") }
            }
            TextButton(onClick = actions.getKey, modifier = Modifier.padding(0.dp)) { Text("Conseguir una clave gratis en aistudio.google.com →") }
            keyMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }

            Text("Modelo", style = MaterialTheme.typography.labelLarge)
            OutlinedTextField(
                value = modelDraft, onValueChange = { modelDraft = it },
                singleLine = true, modifier = Modifier.fillMaxWidth(),
                supportingText = { Text("Flash-Lite del nivel gratis. Cámbialo solo si Google retira este modelo.") },
                trailingIcon = { if (modelDraft != s.model && modelDraft.isNotBlank()) TextButton(onClick = { actions.setModel(modelDraft) }) { Text("Usar") } },
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SettingsStore.SUGGESTED_MODELS.forEach { m ->
                    FilterChip(selected = s.model == m, onClick = { modelDraft = m; actions.setModel(m) }, label = { Text(m) })
                }
            }
            val quota = when {
                s.geminiBlocked(now) -> "Límite diario agotado hasta las ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(s.geminiBlockedUntil))} (se reinicia a medianoche, hora del Pacífico)."
                else -> "Peticiones hoy: ${s.geminiCallsToday}. Si se acaba el límite diario, Timón te avisa y sigue con los comandos básicos."
            }
            Text(quota, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (s.geminiBlocked(now)) TextButton(onClick = actions.clearQuota) { Text("Volver a intentarlo ya") }
        }

        SectionTitle("Modo investigación")
        SettingsCard {
            Text("Páginas a revisar: ${s.researchPages}", style = MaterialTheme.typography.titleSmall)
            Slider(
                value = s.researchPages.toFloat(), onValueChange = { actions.setPages(it.roundToInt()) },
                valueRange = 1f..10f, steps = 8,
            )
            Text(
                "Cada investigación gasta unas ${ResearchMath.requestsNeeded(s.researchPages)} peticiones de Gemini (las búsquedas, una por página y la conclusión).",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            ToggleRow(
                "Leer las páginas completas",
                "Desliza cada página hasta el final para no perderse nada. Tarda más, pero las conclusiones son mejores.",
                s.readFullPages, actions.setFullPages,
            )
        }

        SectionTitle("Tareas de varios pasos")
        SettingsCard {
            Text("Pasos máximos por tarea: ${s.maxSteps}", style = MaterialTheme.typography.titleSmall)
            Slider(value = s.maxSteps.toFloat(), onValueChange = { actions.setSteps(it.roundToInt()) }, valueRange = 5f..50f, steps = 44)
            Text("Cada paso es una petición a Gemini. Si el teléfono se bloquea o una app pide PIN o huella, la tarea se pausa 2 minutos.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            ToggleRow(
                "Que Gemini vea la pantalla",
                "Envía también una captura con los botones numerados: entiende mejor imágenes, vídeos y apps difíciles. " +
                    "Nunca se envía si hay un campo de contraseña o una petición de PIN o huella.",
                s.screenshots, actions.setScreenshots,
            )
        }

        SectionTitle("Voz")
        SettingsCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Respuestas habladas", style = MaterialTheme.typography.titleSmall)
                    Text("Los avisos de desbloqueo y las conclusiones se dicen siempre.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Switch(checked = s.speak, onCheckedChange = actions.setSpeak)
            }
            Text("Idioma del reconocimiento", style = MaterialTheme.typography.titleSmall)
            SettingsStore.LANGUAGES.forEach { (tag, label) ->
                Row(
                    Modifier.fillMaxWidth().selectable(selected = s.language == tag, onClick = { actions.setLanguage(tag) }, role = Role.RadioButton),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = s.language == tag, onClick = null)
                    Spacer(Modifier.width(8.dp))
                    Text(label)
                }
            }
        }

        SectionTitle("Control por gestos")
        SettingsCard {
            GestureMode.entries.forEach { m ->
                Row(
                    Modifier.fillMaxWidth().selectable(selected = s.gestureMode == m, onClick = { actions.setGestureMode(m) }, role = Role.RadioButton),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = s.gestureMode == m, onClick = null)
                    Spacer(Modifier.width(8.dp))
                    Text(m.label)
                }
            }
            Text("Sensibilidad", style = MaterialTheme.typography.titleSmall)
            Slider(value = s.gestureSensitivity, onValueChange = actions.setSensitivity)
            Text(
                "Más sensible = basta un movimiento más corto. La cámara se procesa en el teléfono, sin internet, y se apaga sola con la pantalla.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        SectionTitle("Privacidad")
        SettingsCard {
            Text(
                "• Timón nunca guarda tus PIN ni contraseñas.\n" +
                    "• El contenido de los campos de contraseña no se envía a Gemini.\n" +
                    "• Si una tarea necesita desbloquear o identificarte, se pausa y te avisa; tú lo haces a mano.\n" +
                    "• A Gemini solo se envía la pantalla (texto y, si lo permites, una captura) durante una orden compleja o una investigación.\n" +
                    "• Nunca se envía una captura si hay un campo de contraseña o una petición de PIN o huella.",
                style = MaterialTheme.typography.bodyMedium,
            )
        }
        Spacer(Modifier.height(32.dp))
        Text("Timón 1.1.0", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline, fontWeight = FontWeight.Normal)
    }
}
