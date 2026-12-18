package com.myai.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.myai.app.ChatViewModel
import com.myai.app.Screen
import com.myai.app.data.*

private val LANGS = listOf("en" to "English", "ml" to "Malayalam (മലയാളം)", "hi" to "Hindi (हिन्दी)", "ta" to "Tamil (தமிழ்)")
private val TABS = listOf("Library", "Clone my voice", "My voices", "Settings")

@Composable
fun VoiceStudioScreen(vm: ChatViewModel) {
    val voice by vm.voice.collectAsState()
    var tab by remember { mutableIntStateOf(0) }
    ScreenScaffold("Voice Studio", onBack = { vm.go(Screen.Chat) }) {
        if (!voice.ready) { CircularProgressIndicator(Modifier.padding(24.dp)); return@ScreenScaffold }
        if (voice.disabled != null) { Card { Text("Voice engine unavailable: ${voice.disabled}") }; return@ScreenScaffold }
        ScrollableTabRow(tab, containerColor = Color.Transparent, edgePadding = 0.dp) { TABS.forEachIndexed { i, t -> Tab(tab == i, { tab = i }, text = { Text(t) }) } }
        ErrorText(voice.error)
        when (tab) { 0 -> LibraryTab(vm); 1 -> CloneTab(vm); 2 -> MyVoicesTab(vm); else -> SettingsTab(vm) }
    }
}

@Composable
private fun LibraryTab(vm: ChatViewModel) {
    val voice by vm.voice.collectAsState()
    var gender by remember { mutableStateOf("female") }
    var lang by remember { mutableStateOf("en") }
    LaunchedEffect(gender, lang) { vm.loadLibrary(gender, lang) }
    Column(Modifier.fillMaxSize().padding(top = 8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            FilterChip(gender == "female", { gender = "female" }, label = { Text("Female") }, leadingIcon = { Icon(Icons.Default.Face3, null, Modifier.size(16.dp)) })
            FilterChip(gender == "male", { gender = "male" }, label = { Text("Male") }, leadingIcon = { Icon(Icons.Default.Face, null, Modifier.size(16.dp)) })
            Picker("Language", LANGS.first { it.first == lang }.second, LANGS, { lang = it }, Modifier.weight(1f))
        }
        val weak = voice.library?.languageSupport?.filterValues { it != "native" }.orEmpty()
        if (weak.isNotEmpty()) Text("Natural ${LANGS.first { it.first == lang }.second} isn't guaranteed on: ${weak.keys.joinToString()} (unverified). Prefer a voice from a provider marked native.",
            color = MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 6.dp))
        voice.library?.errors?.forEach { ErrorText("${it.provider}: ${it.error}") }
        if (voice.libraryLoading) CircularProgressIndicator(Modifier.padding(16.dp))
        voice.library?.let { lib ->
            if (lib.voices.isEmpty()) Text("No $gender voices for this language from your configured providers.", Modifier.padding(8.dp))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp)) {
                items(lib.voices, key = { it.provider + it.id }) { v ->
                    val p = voice.prefs
                    val inUse = if (gender == "female") p?.femaleVoiceId == v.id && p.femaleProvider == v.provider else p?.maleVoiceId == v.id && p.maleProvider == v.provider
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically) { Text(v.name, Modifier.weight(1f), maxLines = 1); AssistChip({}, label = { Text(if (v.gender == "female") "Female" else if (v.gender == "male") "Male" else "Neutral") }) }
                        Text("${v.provider}${v.category?.let { " · $it" } ?: ""}${if (v.languages.isNotEmpty()) " · " + v.languages.joinToString() else ""}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton({ vm.preview(v.provider, v.id, lang) }, enabled = voice.previewing == null) {
                                if (voice.previewing == v.provider + v.id) CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp) else Icon(Icons.Default.PlayArrow, null, Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text("Preview")
                            }
                            Button({ vm.useLibraryVoice(v, gender) }) { if (inUse) { Icon(Icons.Default.Check, null, Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text("In use") } else Text("Use") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MyVoicesTab(vm: ChatViewModel) {
    val voice by vm.voice.collectAsState()
    var deleting by remember { mutableStateOf<VoiceProfile?>(null) }
    val clones = voice.profiles.filter { it.voiceType == "cloned" }
    if (clones.isEmpty()) { Text("No cloned voices yet. Create one in the “Clone my voice” tab.", Modifier.padding(top = 16.dp)); return }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
        items(clones, key = { it.id }) { p ->
            val active = voice.prefs?.clonedProfileId == p.id
            Card {
                Row(verticalAlignment = Alignment.CenterVertically) { Icon(Icons.Default.Mic, null); Spacer(Modifier.width(8.dp)); Text(p.name, Modifier.weight(1f)); if (active) AssistChip({}, label = { Text("Active") }) }
                Text("${p.provider} · ${p.language} · consent ${p.consentStatus}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedButton({ vm.preview(p.provider, p.providerVoiceId, p.language) }) { Icon(Icons.Default.PlayArrow, null, Modifier.size(16.dp)); Text("Preview") }
                    Button({ vm.setDefaultVoice(p.id) }, enabled = !active) { Text(if (active) "Default" else "Set as default") }
                    Spacer(Modifier.weight(1f))
                    IconButton({ deleting = p }) { Icon(Icons.Default.Delete, "Delete ${p.name}", tint = MaterialTheme.colorScheme.error) }
                }
            }
        }
    }
    deleting?.let { p ->
        AlertDialog({ deleting = null }, title = { Text("Delete voice?") }, text = { Text("“${p.name}” will also be deleted at ${p.provider}. This cannot be undone.") },
            confirmButton = { TextButton({ vm.deleteVoice(p.id); deleting = null }) { Text("Delete", color = MaterialTheme.colorScheme.error) } }, dismissButton = { TextButton({ deleting = null }) { Text("Cancel") } })
    }
}

private class Sample(val id: Long, val name: String, val mime: String, val bytes: ByteArray, val quality: Quality?, val note: String? = null)

@Composable
private fun CloneTab(vm: ChatViewModel) {
    val voice by vm.voice.collectAsState()
    val ctx = LocalContext.current
    val recorder = remember { WavRecorder() }
    val level by recorder.level.collectAsState()
    val seconds by recorder.seconds.collectAsState()
    var recording by remember { mutableStateOf(false) }
    var levels by remember { mutableStateOf(listOf<Float>()) }
    var samples by remember { mutableStateOf(listOf<Sample>()) }
    var name by remember { mutableStateOf("") }
    var lang by remember { mutableStateOf("en") }
    var own by remember { mutableStateOf(false) }
    var other by remember { mutableStateOf(false) }
    var subject by remember { mutableStateOf("") }
    var authNote by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf<String?>(null) }
    var micDenied by remember { mutableStateOf(false) }
    var nextId by remember { mutableLongStateOf(1) }

    LaunchedEffect(Unit) { vm.loadConsent() }
    LaunchedEffect(level, recording) { if (recording) levels = (levels + level).takeLast(60) else levels = emptyList() }
    DisposableEffect(Unit) { onDispose { if (recording) recorder.stop() } }

    fun startRec() { if (recorder.start()) { recording = true; localError = null } else localError = "Could not start the microphone." }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> if (granted) { micDenied = false; startRec() } else micDenied = true }
    fun toggleRecord() {
        if (recording) {
            recording = false
            val r = recorder.stop()
            if (r != null) {
                val q = AudioQuality.analyze(FloatArray(r.pcm.size) { r.pcm[it] / 32768f }, r.sampleRate)
                samples = samples + Sample(nextId++, "recording-${System.currentTimeMillis()}.wav", "audio/wav", AudioQuality.encodeWav(r.pcm, r.sampleRate), q)
            }
        } else if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) startRec()
        else permission.launch(Manifest.permission.RECORD_AUDIO)
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        localError = null
        uris.forEach { uri ->
            val name0 = ctx.contentResolver.query(uri, null, null, null, null)?.use { c -> val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (c.moveToFirst() && i >= 0) c.getString(i) else null } ?: "sample"
            val bytes = try { ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } } catch (_: Exception) { null }
            when {
                bytes == null -> localError = "Could not read \"$name0\"."
                bytes.size > 10 * 1024 * 1024 -> localError = "\"$name0\" is larger than 10 MB."
                else -> when (val kind = AudioQuality.sniff(bytes)) {
                    "wav" -> { val w = AudioQuality.parseWav(bytes); samples = samples + Sample(nextId++, name0, "audio/wav", bytes, w?.let { AudioQuality.analyze(it.first, it.second) },
                        if (w == null) "Quality check unavailable for this WAV encoding; format and size verified." else null) }
                    "mp3" -> samples = samples + Sample(nextId++, name0, "audio/mpeg", bytes, null, "Quality check isn't available for MP3 on Android; format and size verified.")
                    else -> localError = "\"$name0\" is not a valid WAV or MP3 file."
                }
            }
        }
    }

    val cloner = voice.providers.firstOrNull { it.configured && it.capabilities.clone }
    val blocking = samples.any { it.quality?.ok == false }
    val consentOk = own || (other && subject.isNotBlank() && authNote.isNotBlank())
    val canSubmit = cloner != null && name.isNotBlank() && samples.isNotEmpty() && !blocking && consentOk && voice.consent != null && !voice.cloneBusy

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (cloner == null) Card { Text("Voice cloning isn't available: no configured provider supports it. ElevenLabs does — set ELEVENLABS_API_KEY on the server. You can still use the professional female and male voices.") }
        Card {
            Text("1 · Record or upload samples", style = MaterialTheme.typography.titleMedium)
            Text("Aim for 1–3 minutes of clear speech in a quiet room. WAV or MP3, up to 10 MB each.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Column(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.size(88.dp).clip(CircleShape).background(if (recording) SolidRed else BrandSolid).clickable { toggleRecord() }, contentAlignment = Alignment.Center) {
                    Icon(if (recording) Icons.Default.Stop else Icons.Default.Mic, if (recording) "Stop recording" else "Start recording", tint = Color.White, modifier = Modifier.size(34.dp))
                }
                Text(if (recording) "● %d:%02d".format(seconds.toInt() / 60, seconds.toInt() % 60) else "Tap to record", Modifier.padding(top = 8.dp))
                LevelWaveform(levels, Modifier.padding(top = 4.dp), active = recording)
            }
            if (micDenied) Text("Microphone permission was denied. Allow it in Android Settings → Apps → MY AI → Permissions, then try again.", color = MaterialTheme.colorScheme.error)
            OutlinedButton({ picker.launch("audio/*") }) { Icon(Icons.Default.UploadFile, null, Modifier.size(18.dp)); Spacer(Modifier.width(6.dp)); Text("Upload WAV / MP3") }
            samples.forEach { s ->
                Column(Modifier.padding(top = 10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) { Text(s.name, Modifier.weight(1f), maxLines = 1); IconButton({ samples = samples.filter { it.id != s.id } }) { Icon(Icons.Default.Delete, "Remove ${s.name}") } }
                    val q = s.quality
                    if (q != null) {
                        Text("%d:%02d · SNR %.0f dB · noise floor %.0f dBFS · peak %.0f%%".format(q.durationSec.toInt() / 60, q.durationSec.toInt() % 60, q.snrDb, q.noiseFloorDb, q.peak * 100),
                            style = MaterialTheme.typography.labelSmall, color = if (q.ok) Color(0xFF22C55E) else MaterialTheme.colorScheme.error)
                        q.errors.forEach { Text("✗ $it", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                        q.warnings.forEach { Text("! $it", color = Color(0xFFF59E0B), style = MaterialTheme.typography.bodySmall) }
                    }
                    s.note?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
        }
        Card {
            Text("2 · Name your voice", style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(name, { name = it.take(80) }, label = { Text("Voice name") }, singleLine = true, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
            Picker("Primary language", LANGS.first { it.first == lang }.second, LANGS, { lang = it }, Modifier.padding(top = 8.dp))
        }
        Card {
            Text("3 · Consent", style = MaterialTheme.typography.titleMedium)
            Text(voice.consent?.text ?: "Loading…", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 8.dp))
            Row(verticalAlignment = Alignment.Top) { Checkbox(own, { own = it; if (it) other = false }); Text("This is my own voice, and I agree to the statement above.", Modifier.padding(top = 12.dp)) }
            Row(verticalAlignment = Alignment.Top) { Checkbox(other, { other = it; if (it) own = false }); Text("This is another person's voice and I have their explicit written permission.", Modifier.padding(top = 12.dp)) }
            if (other) {
                OutlinedTextField(subject, { subject = it.take(120) }, label = { Text("Speaker's full name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(authNote, { authNote = it.take(1000) }, label = { Text("How did they authorize this?") }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
            }
        }
        ErrorText(localError)
        voice.cloneDone?.let { InfoText("$it The provider confirmed creation — find it under My voices.") }
        Button({ vm.cloneVoice(name.trim(), lang, own, subject.trim().ifBlank { null }, authNote.trim().ifBlank { null }, samples.map { SampleFile(it.name, it.mime, it.bytes) }); samples = emptyList() },
            enabled = canSubmit, modifier = Modifier.fillMaxWidth().height(52.dp)) { if (voice.cloneBusy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Create voice profile") }
        Text("Your recordings are sent to ${cloner?.id ?: "the provider"} to create the voice and are not stored by MY AI.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(16.dp))
    }
}

private val SolidRed = androidx.compose.ui.graphics.SolidColor(Color(0xFFEF4444))
private val BrandSolid = BrandBrush

@Composable
private fun SettingsTab(vm: ChatViewModel) {
    val voice by vm.voice.collectAsState()
    val p = voice.prefs ?: return
    val pitchOk = voice.providers.any { it.configured && it.capabilities.pitch }
    var speed by remember(p.speed) { mutableFloatStateOf(p.speed.toFloat()) }
    var volume by remember(p.volume) { mutableFloatStateOf(p.volume.toFloat()) }
    var pitch by remember(p.pitch) { mutableFloatStateOf(p.pitch.toFloat()) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Picker("Voice mode", mapOf("cloned" to "My cloned voice", "female" to "Female AI voice", "male" to "Male AI voice")[p.mode].orEmpty(),
            listOf("cloned" to "My cloned voice", "female" to "Female AI voice", "male" to "Male AI voice"), { vm.setVoicePrefs("mode" to it) })
        Picker("Speaking language", if (p.language == "auto") "Auto-detect" else LANGS.firstOrNull { it.first == p.language }?.second.orEmpty(), listOf("auto" to "Auto-detect") + LANGS, { vm.setVoicePrefs("language" to it) })
        Text("Speaking speed %.2f×".format(speed)); Slider(speed, { speed = it }, valueRange = 0.7f..1.2f, onValueChangeFinished = { vm.setVoicePrefs("speed" to (Math.round(speed * 20) / 20.0)) })
        Text("Volume ${(volume * 100).toInt()}%"); Slider(volume, { volume = it }, valueRange = 0f..1f, onValueChangeFinished = { vm.setVoicePrefs("volume" to (Math.round(volume * 20) / 20.0)) })
        Text("Pitch ${pitch.toInt()}" + if (pitchOk) "  (Google voices only)" else "  (no configured provider supports pitch)")
        Slider(pitch, { pitch = it }, valueRange = -10f..10f, enabled = pitchOk, onValueChangeFinished = { vm.setVoicePrefs("pitch" to pitch.toInt().toDouble()) })
        listOf(Triple("Auto-play AI responses", p.autoPlay, "auto_play"), Triple("Hands-free conversation", p.handsFree, "hands_free"), Triple("Push-to-talk", p.pushToTalk, "push_to_talk")).forEach { (l, v, k) ->
            Row(verticalAlignment = Alignment.CenterVertically) { Text(l, Modifier.weight(1f)); Switch(v, { vm.setVoicePrefs(k to it) }) }
        }
        Text("Hands-free and push-to-talk are saved now and take effect once live conversation ships (needs speech recognition).", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(16.dp))
    }
}
