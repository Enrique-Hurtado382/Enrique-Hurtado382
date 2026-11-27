package com.timon.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val Light = lightColorScheme(
    primary = Color(0xFF2B5F8E), onPrimary = Color.White, primaryContainer = Color(0xFFD0E4FF), onPrimaryContainer = Color(0xFF001D35),
    secondary = Color(0xFF8B5000), onSecondary = Color.White, secondaryContainer = Color(0xFFFFDCBE), onSecondaryContainer = Color(0xFF2D1600),
    tertiary = Color(0xFF006A60), onTertiary = Color.White, tertiaryContainer = Color(0xFF9EF2E4), onTertiaryContainer = Color(0xFF00201C),
    error = Color(0xFFBA1A1A), onError = Color.White, errorContainer = Color(0xFFFFDAD6), onErrorContainer = Color(0xFF410002),
    background = Color(0xFFF8F9FF), onBackground = Color(0xFF191C20), surface = Color(0xFFF8F9FF), onSurface = Color(0xFF191C20),
    surfaceVariant = Color(0xFFDEE3EB), onSurfaceVariant = Color(0xFF42474E), outline = Color(0xFF73777F), outlineVariant = Color(0xFFC2C7CF),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF2F3F9), surfaceContainer = Color(0xFFECEEF4),
    surfaceContainerHigh = Color(0xFFE6E8EE), surfaceContainerHighest = Color(0xFFE1E2E8),
    inverseSurface = Color(0xFF2E3135), inverseOnSurface = Color(0xFFEFF0F7), inversePrimary = Color(0xFF9CCAFF),
)

private val Dark = darkColorScheme(
    primary = Color(0xFF9CCAFF), onPrimary = Color(0xFF003256), primaryContainer = Color(0xFF0C4A78), onPrimaryContainer = Color(0xFFD0E4FF),
    secondary = Color(0xFFFFB870), onSecondary = Color(0xFF4A2800), secondaryContainer = Color(0xFF6A3B00), onSecondaryContainer = Color(0xFFFFDCBE),
    tertiary = Color(0xFF82D5C8), onTertiary = Color(0xFF003731), tertiaryContainer = Color(0xFF005048), onTertiaryContainer = Color(0xFF9EF2E4),
    error = Color(0xFFFFB4AB), onError = Color(0xFF690005), errorContainer = Color(0xFF93000A), onErrorContainer = Color(0xFFFFDAD6),
    background = Color(0xFF111418), onBackground = Color(0xFFE1E2E8), surface = Color(0xFF111418), onSurface = Color(0xFFE1E2E8),
    surfaceVariant = Color(0xFF42474E), onSurfaceVariant = Color(0xFFC2C7CF), outline = Color(0xFF8C9199), outlineVariant = Color(0xFF42474E),
    surfaceContainerLowest = Color(0xFF0B0E12), surfaceContainerLow = Color(0xFF191C20), surfaceContainer = Color(0xFF1D2024),
    surfaceContainerHigh = Color(0xFF272A2F), surfaceContainerHighest = Color(0xFF32353A),
    inverseSurface = Color(0xFFE1E2E8), inverseOnSurface = Color(0xFF2E3135), inversePrimary = Color(0xFF2B5F8E),
)

object StatusColors {
    val okLight = Color(0xFF1E7A34); val okDark = Color(0xFF81C995)
    val warnLight = Color(0xFFB26A00); val warnDark = Color(0xFFFFB870)
}

@Composable
fun okColor() = if (isSystemInDarkTheme()) StatusColors.okDark else StatusColors.okLight

@Composable
fun warnColor() = if (isSystemInDarkTheme()) StatusColors.warnDark else StatusColors.warnLight

@Composable
fun TimonTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (dark) Dark else Light, content = content)
}
