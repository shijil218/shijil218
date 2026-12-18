package com.myai.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.graphics.Color

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScreenScaffold(title: String, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    AuroraBackground {
        Column(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
            TopAppBar(title = { Text(title) }, navigationIcon = { IconButton(onBack) { Icon(Icons.Default.ArrowBack, "Back") } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent))
            Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 16.dp), content = content)
        }
    }
}

@Composable
fun ErrorText(text: String?) { if (text != null) Text(text, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(vertical = 6.dp)) }

@Composable
fun InfoText(text: String?) { if (text != null) Text(text, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(vertical = 6.dp)) }

/** A simple dropdown picker (label + current value). */
@Composable
fun Picker(label: String, value: String, options: List<Pair<String, String>>, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        OutlinedButton({ open = true }, Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
            Column(Modifier.weight(1f)) { Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant); Text(value.ifBlank { "—" }, maxLines = 1) }
            Icon(Icons.Default.ArrowDropDown, null)
        }
        DropdownMenu(open, { open = false }) { options.forEach { (v, l) -> DropdownMenuItem(text = { Text(l) }, onClick = { onPick(v); open = false }) } }
    }
}

@Composable
fun Card(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .85f)).padding(14.dp), content = content)
}

/** Bars from recent mic levels (0..1) — the live recording waveform. */
@Composable
fun LevelWaveform(levels: List<Float>, modifier: Modifier = Modifier, active: Boolean) {
    Canvas(modifier.fillMaxWidth().height(56.dp)) {
        val n = 40; val bw = size.width / n
        for (i in 0 until n) {
            val l = levels.getOrNull(levels.size - n + i)?.coerceIn(0f, 1f) ?: 0f
            val h = maxOf(4f, (if (active) l else 0.05f) * size.height * 2.2f).coerceAtMost(size.height)
            drawRoundRect(BrandBrush, Offset(i * bw + bw * 0.2f, (size.height - h) / 2), Size(bw * 0.6f, h), CornerRadius(bw * 0.3f))
        }
    }
}

/** Renders text with ``` fenced code blocks in a monospace box; everything else is selectable plain text. */
@Composable
fun RichText(text: String, modifier: Modifier = Modifier) {
    val parts = text.split("```")
    Column(modifier) {
        parts.forEachIndexed { i, part ->
            if (i % 2 == 1) {
                val code = part.substringAfter('\n', part).trimEnd()
                Text(code, fontFamily = FontFamily.Monospace, color = Color(0xFFE5E5F0),
                    modifier = Modifier.padding(vertical = 6.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFF0B0B12)).padding(12.dp),
                    style = MaterialTheme.typography.bodySmall)
            } else if (part.isNotBlank()) SelectionContainer { Text(part.trim('\n')) }
        }
    }
}
