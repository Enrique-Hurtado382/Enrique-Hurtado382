package com.timon.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private data class CommandGroup(val title: String, val note: String, val items: List<Pair<String, String>>)

private val groups = listOf(
    CommandGroup(
        "Básicos (sin IA, siempre funcionan)", "Se entienden al instante, sin internet para Gemini y sin gastar límite.",
        listOf(
            "«siguiente»" to "Desliza al siguiente vídeo (TikTok, Reels, Shorts…)",
            "«anterior»" to "Vuelve al vídeo anterior",
            "«buscar gatos graciosos»" to "Abre el buscador de la app que tienes abierta y lo escribe",
            "«busca tenis en Mercado Libre»" to "Abre esa app y busca ahí",
            "«abre WhatsApp»" to "Abre cualquier app instalada por su nombre",
            "«atrás» · «inicio» · «recientes»" to "Botones del sistema",
            "«baja» · «sube»" to "Desplaza la pantalla",
            "«pausa» · «me gusta»" to "En vídeos: pausa/reanuda o da me gusta (doble toque)",
            "«sube el volumen» · «baja el volumen»" to "Volumen multimedia",
            "«captura de pantalla»" to "Hace una captura",
            "«activa gestos» · «desactiva gestos»" to "Enciende o apaga la cámara de gestos",
            "«detente» · «cancela»" to "Para la tarea en curso",
        ),
    ),
    CommandGroup(
        "Con Gemini (necesitan tu clave)", "Timón ve la pantalla (texto y captura), hace un plan, anota lo que encuentra y repite paso a paso hasta terminar.",
        listOf(
            "«mándale a Ana por WhatsApp que llego en 10 minutos»" to "Tarea de varios pasos en cualquier app (si hay dos Anas, te pregunta)",
            "«compara el precio de unos audífonos en Mercado Libre y Amazon»" to "Abre varias apps, anota precios y te da el resultado en pantalla",
            "«resume este chat» · «lee este artículo y dime lo importante»" to "Desliza hasta el final leyendo todo y te lo resume",
            "«pon una alarma a las 7»" to "Navega por la app del reloj",
            "«¿qué dice este mensaje?»" to "Responde con lo que hay en pantalla (también mira las imágenes)",
            "«investiga los beneficios del café»" to "Modo investigación: varias búsquedas, lee cada página completa y te da conclusión y puntos clave",
        ),
    ),
    CommandGroup(
        "Gestos con la mano (cámara frontal)", "Actívalos con el botón ✋ de la burbuja. Funciona sin internet.",
        listOf(
            "Mano hacia arriba ✋⬆️" to "Siguiente vídeo",
            "Mano hacia abajo ✋⬇️" to "Vídeo anterior",
            "Pulgar arriba / abajo 👍👎" to "Lo mismo, si eliges ese modo en Ajustes",
        ),
    ),
)

@Composable
fun CommandsScreen() {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Text(
                "Toca la burbuja del micrófono y habla con naturalidad. Puedes empezar con «oye» o terminar con «por favor».",
                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        items(groups) { g ->
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(g.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(g.note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    g.items.forEach { (say, does) ->
                        Column {
                            Text(say, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Medium)
                            Text(does, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
    }
}
