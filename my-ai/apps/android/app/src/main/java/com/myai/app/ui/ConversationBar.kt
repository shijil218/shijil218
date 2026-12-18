package com.myai.app.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.myai.app.ChatViewModel
import com.myai.app.Conv
import kotlinx.coroutines.delay

private fun label(s: Conv, ptt: Boolean) = when (s) {
    Conv.Off -> "Talk to MY AI"; Conv.Starting -> "Starting microphone…"
    Conv.Listening -> if (ptt) "Hold the mic to talk" else "Listening…"
    Conv.Hearing -> "Hearing you…"; Conv.Transcribing -> "Understanding…"; Conv.Thinking -> "Thinking…"
    Conv.Speaking -> if (ptt) "Speaking" else "Speaking — talk to interrupt"
    Conv.Denied -> "Microphone blocked"; Conv.Error -> "Voice unavailable"
}

@Composable
fun ConversationBar(vm: ChatViewModel) {
    val conv by vm.conv.collectAsState()
    val voice by vm.voice.collectAsState()
    val ctx = LocalContext.current
    val ptt = voice.prefs?.pushToTalk == true
    val unavailable = vm.conversationAvailable()
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) vm.startConversation() else vm.micDenied() }

    if (!conv.active) {
        Column(Modifier.fillMaxWidth().padding(bottom = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            OutlinedButton({
                if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) vm.startConversation()
                else permission.launch(Manifest.permission.RECORD_AUDIO)
            }, enabled = unavailable == null, shape = CircleShape) { Icon(Icons.Default.Mic, null, Modifier.size(16.dp)); Spacer(Modifier.width(6.dp)); Text("Talk to MY AI") }
            (unavailable ?: conv.error)?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = if (conv.error != null && unavailable == null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp, start = 20.dp, end = 20.dp)) }
        }
        return
    }

    var levels by remember { mutableStateOf(listOf<Float>()) }
    LaunchedEffect(conv.state) { while (true) { levels = (levels + vm.micLevel.value).takeLast(40); delay(60) } }
    val hearing = conv.state == Conv.Hearing
    Card(Modifier.padding(horizontal = 12.dp).padding(bottom = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val micMod = Modifier.size(52.dp).clip(CircleShape).background(if (hearing) Color(0xFFEF4444) else MaterialTheme.colorScheme.primary)
                .let { if (ptt) it.pointerInput(Unit) { detectTapGestures(onPress = { vm.holdMic(true); tryAwaitRelease(); vm.holdMic(false) }) } else it }
                .semantics { contentDescription = if (ptt) "Hold to talk" else "Microphone" }
            Box(micMod, contentAlignment = Alignment.Center) { Icon(Icons.Default.Mic, null, tint = Color.White) }
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(label(conv.state, ptt), style = MaterialTheme.typography.titleSmall)
                conv.heard?.let { Text("“$it”", maxLines = 1, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            IconButton({ vm.stopConversation() }) { Icon(Icons.Default.CallEnd, "End conversation", tint = MaterialTheme.colorScheme.error) }
        }
        LevelWaveform(if (hearing) levels else emptyList(), active = hearing)
        ErrorText(conv.error)
    }
}
