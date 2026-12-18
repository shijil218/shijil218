package com.myai.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.myai.app.ChatViewModel
import com.myai.app.Screen
import com.myai.app.data.AiProviderInfo
import java.text.NumberFormat

@Composable
private fun ProviderCard(p: AiProviderInfo, storage: Boolean, vm: ChatViewModel) {
    var key by remember { mutableStateOf("") }
    var url by remember(p.baseUrl) { mutableStateOf(p.baseUrl.orEmpty()) }
    Card {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(p.label, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
            Text(if (p.configured) "Ready · ${if (p.source == "user") "your key ${p.keyHint.orEmpty()}" else "server key"}" else "Not configured",
                style = MaterialTheme.typography.labelSmall, color = if (p.configured) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (!storage) { Text("Per-user key storage is off on this server (AI_KEY_ENCRYPTION_SECRET). Keys come from server environment variables.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant); return@Card }
        if (p.id == "custom") OutlinedTextField(url, { url = it }, label = { Text("Base URL (https, OpenAI-compatible)") }, singleLine = true, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
        OutlinedTextField(key, { key = it }, label = { Text(if (p.keyHint != null) "Replace key (${p.keyHint})" else if (p.id == "custom") "API key (optional)" else "Paste API key") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Button({ vm.saveKey(p.id, key, if (p.id == "custom") url else null); key = "" }, enabled = if (p.id == "custom") url.isNotBlank() else key.isNotBlank()) { Text("Save") }
            if (p.source == "user") IconButton({ vm.removeKey(p.id) }) { Icon(Icons.Default.Delete, "Remove ${p.label} key", tint = MaterialTheme.colorScheme.error) }
        }
    }
}

@Composable
fun AiSettingsScreen(vm: ChatViewModel) {
    val ai by vm.ai.collectAsState()
    val s = ai.settings
    ScreenScaffold("AI models & keys", onBack = { vm.go(Screen.Chat) }) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Keys are encrypted on the server and never sent back to your device.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            ErrorText(ai.error); InfoText(ai.message)
            ai.providers.forEach { ProviderCard(it, ai.keyStorage, vm) }
            if (s != null) {
                val ready = ai.providers.filter { it.configured }
                Text("Defaults", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
                Picker("Provider", ready.firstOrNull { it.id == s.provider }?.label ?: "Auto (first configured)", listOf("" to "Auto (first configured)") + ready.map { it.id to it.label }, { vm.saveAi("provider" to it.ifBlank { null }, "model" to null) })
                if (s.provider != null) {
                    val models = ai.models[s.provider].orEmpty()
                    Picker("Model", s.model.orEmpty(), models.map { it to it }, { vm.saveAi("model" to it) })
                }
                var temp by remember(s.temperature) { mutableFloatStateOf(s.temperature.toFloat()) }
                var maxT by remember(s.maxTokens) { mutableFloatStateOf(s.maxTokens.toFloat()) }
                Text("Temperature %.1f".format(temp)); Slider(temp, { temp = it }, valueRange = 0f..2f, onValueChangeFinished = { vm.saveAi("temperature" to Math.round(temp * 10) / 10.0) })
                Text("Max response length ${maxT.toInt()} tokens"); Slider(maxT, { maxT = it }, valueRange = 256f..8192f, steps = 30, onValueChangeFinished = { vm.saveAi("max_tokens" to (Math.round(maxT / 256) * 256).coerceIn(256, 8192)) })
                Text("Automatic fallback", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
                Text("If the main model fails before it starts answering, MY AI tries these in order.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                s.fallback.forEachIndexed { i, f ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("${i + 1}. ${f.provider} · ${f.model}", Modifier.weight(1f))
                        IconButton({ vm.saveAi("fallback" to s.fallback.filterIndexed { j, _ -> j != i }.map { it.provider to it.model }) }) { Icon(Icons.Default.Delete, "Remove fallback ${i + 1}") }
                    }
                }
                if (s.fallback.size < 4) {
                    var fp by remember { mutableStateOf(ready.firstOrNull()?.id.orEmpty()) }
                    LaunchedEffect(ready.size) { if (fp.isBlank()) fp = ready.firstOrNull()?.id.orEmpty() }
                    if (ready.isNotEmpty()) {
                        Picker("Add fallback provider", ready.firstOrNull { it.id == fp }?.label.orEmpty(), ready.map { it.id to it.label }, { fp = it })
                        val models = ai.models[fp].orEmpty()
                        Picker("Model", "Choose to add", models.map { it to it }, { m -> vm.saveAi("fallback" to (s.fallback.map { it.provider to it.model } + (fp to m))) })
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
fun UsageScreen(vm: ChatViewModel) {
    val ai by vm.ai.collectAsState()
    val nf = remember { NumberFormat.getInstance() }
    ScreenScaffold("Usage", onBack = { vm.go(Screen.Chat) }) {
        ErrorText(ai.error)
        val u = ai.usage
        if (u == null) { CircularProgressIndicator(Modifier.padding(16.dp)); return@ScreenScaffold }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Last ${u.days} days", style = MaterialTheme.typography.labelMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("Requests" to u.totalRequests.toLong(), "Tokens in" to u.totalTokensIn, "Tokens out" to u.totalTokensOut, "Failed" to u.errors.toLong()).forEach { (l, v) ->
                    Card(Modifier.weight(1f)) { Text(l, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant); Text(nf.format(v), style = MaterialTheme.typography.titleMedium) }
                }
            }
            Text("Tokens per day", style = MaterialTheme.typography.titleSmall)
            val max = (u.daily.maxOfOrNull { it.tokens } ?: 1L).coerceAtLeast(1)
            Row(Modifier.fillMaxWidth().height(100.dp).clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .85f)).padding(10.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                if (u.daily.isEmpty()) Text("No usage yet.")
                u.daily.forEach { d -> Box(Modifier.weight(1f).fillMaxHeight(((d.tokens.toFloat() / max).coerceAtLeast(0.04f))).clip(RoundedCornerShape(4.dp)).background(BrandBrush)) }
            }
            Text("By model", style = MaterialTheme.typography.titleSmall)
            u.models.forEach { m -> Card { Text(m.model, style = MaterialTheme.typography.titleSmall); Text("${m.provider} · ${nf.format(m.requests)} requests · ${nf.format(m.tokensIn)} in · ${nf.format(m.tokensOut)} out", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) } }
            Text("Token counts are what the provider reported; estimated rows use ~4 characters per token.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
