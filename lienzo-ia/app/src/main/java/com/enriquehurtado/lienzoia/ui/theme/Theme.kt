package com.enriquehurtado.lienzoia.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val Light = lightColorScheme(
    primary = Color(0xFF5B3FC4),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE6DEFF),
    onPrimaryContainer = Color(0xFF1C0062),
    secondary = Color(0xFFB5451B),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFFFDBCF),
    onSecondaryContainer = Color(0xFF3A0B00),
    tertiary = Color(0xFF7A5900),
    tertiaryContainer = Color(0xFFFFDF9E),
    background = Color(0xFFFBF8FF),
    surface = Color(0xFFFBF8FF),
    surfaceVariant = Color(0xFFE5E0EC),
    surfaceContainer = Color(0xFFF1ECF7),
    surfaceContainerHigh = Color(0xFFEBE6F1),
    surfaceContainerHighest = Color(0xFFE5E1EB),
    outline = Color(0xFF79757F),
    error = Color(0xFFBA1A1A),
)

private val Dark = darkColorScheme(
    primary = Color(0xFFCABEFF),
    onPrimary = Color(0xFF2F009B),
    primaryContainer = Color(0xFF4325AB),
    onPrimaryContainer = Color(0xFFE6DEFF),
    secondary = Color(0xFFFFB59C),
    onSecondary = Color(0xFF5C1900),
    secondaryContainer = Color(0xFF822E05),
    onSecondaryContainer = Color(0xFFFFDBCF),
    tertiary = Color(0xFFF2C048),
    tertiaryContainer = Color(0xFF5C4200),
    background = Color(0xFF14111C),
    surface = Color(0xFF14111C),
    surfaceVariant = Color(0xFF48454E),
    surfaceContainer = Color(0xFF211D29),
    surfaceContainerHigh = Color(0xFF2B2734),
    surfaceContainerHighest = Color(0xFF36323F),
    outline = Color(0xFF938F99),
    error = Color(0xFFFFB4AB),
)

@Composable
fun LienzoTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)
}
