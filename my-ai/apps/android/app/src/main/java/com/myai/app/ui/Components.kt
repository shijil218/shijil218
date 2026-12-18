package com.myai.app.ui

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Soft, breathing gradient orb — the assistant's "presence". */
@Composable
fun AiOrb(size: Dp = 120.dp, modifier: Modifier = Modifier) {
    val t = rememberInfiniteTransition(label = "orb")
    val pulse by t.animateFloat(0.94f, 1.06f, infiniteRepeatable(tween(2400, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "pulse")
    val drift by t.animateFloat(0f, 1f, infiniteRepeatable(tween(5000, easing = LinearEasing), RepeatMode.Reverse), label = "drift")
    Box(modifier.size(size * 1.6f), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size * 1.6f).scale(pulse)) {
            drawCircle(Brush.radialGradient(listOf(Fuchsia.copy(alpha = .35f), Color.Transparent)), radius = this.size.minDimension / 2)
        }
        Canvas(Modifier.size(size).scale(pulse)) {
            val r = this.size.minDimension / 2
            drawCircle(Brush.radialGradient(listOf(VioletLight, Violet, Color(0xFF3B1D8F)), center = Offset(r * (0.7f + drift * .5f), r * 0.6f), radius = r * 1.5f), radius = r)
            drawCircle(Brush.radialGradient(listOf(Color.White.copy(alpha = .35f), Color.Transparent), center = Offset(r * .7f, r * .55f), radius = r * .7f), radius = r)
        }
    }
}

@Composable
fun LogoBadge(size: Dp = 32.dp) {
    Box(Modifier.size(size).clip(CircleShape).background(BrandBrush), contentAlignment = Alignment.Center) {
        Text("AI", color = Color.White, fontWeight = FontWeight.Bold, fontSize = (size.value * 0.4f).sp)
    }
}

@Composable
fun AuroraBackground(modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val bg = MaterialTheme.colorScheme.background
    Box(modifier.fillMaxSize().background(bg)) {
        Canvas(Modifier.fillMaxSize()) {
            drawCircle(Brush.radialGradient(listOf(Violet.copy(alpha = .30f), Color.Transparent), center = Offset(size.width * .2f, 0f), radius = size.width * .9f), radius = size.width * .9f, center = Offset(size.width * .2f, 0f))
            drawCircle(Brush.radialGradient(listOf(Fuchsia.copy(alpha = .16f), Color.Transparent), center = Offset(size.width, size.height * .85f), radius = size.width * .8f), radius = size.width * .8f, center = Offset(size.width, size.height * .85f))
        }
        content()
    }
}
