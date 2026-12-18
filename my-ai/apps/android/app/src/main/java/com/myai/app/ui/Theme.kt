package com.myai.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

val Violet = Color(0xFF7C3AED)
val VioletLight = Color(0xFFA78BFA)
val Fuchsia = Color(0xFFD946EF)
val BrandBrush = Brush.linearGradient(listOf(Violet, Fuchsia))

private val Dark = darkColorScheme(
    primary = VioletLight, onPrimary = Color.White, background = Color(0xFF0B0B12), onBackground = Color(0xFFF4F4F8),
    surface = Color(0xFF14141F), onSurface = Color(0xFFF4F4F8), surfaceVariant = Color(0xFF1C1C2B), onSurfaceVariant = Color(0xFFA1A1B5),
    outline = Color(0x33FFFFFF), error = Color(0xFFF87171),
)
private val Light = lightColorScheme(
    primary = Violet, onPrimary = Color.White, background = Color(0xFFFAF9FF), onBackground = Color(0xFF16161D),
    surface = Color.White, onSurface = Color(0xFF16161D), surfaceVariant = Color(0xFFEFEDFA), onSurfaceVariant = Color(0xFF62627A),
    outline = Color(0x22000000), error = Color(0xFFDC2626),
)

@Composable
/** @param mode the account's theme setting: "system" | "light" | "dark" */
fun MyAITheme(mode: String = "system", content: @Composable () -> Unit) {
    val dark = when (mode) { "dark" -> true; "light" -> false; else -> isSystemInDarkTheme() }
    MaterialTheme(colorScheme = if (dark) Dark else Light, content = content)
}
