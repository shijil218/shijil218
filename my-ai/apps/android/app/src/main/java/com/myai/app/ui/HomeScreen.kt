package com.myai.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.myai.app.*
import com.myai.app.data.Conversation
import com.myai.app.data.Message
import com.myai.app.data.Speak
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.launch

private val SUGGESTIONS = listOf("Explain how voice cloning works", "മലയാളത്തിൽ ഒരു ചെറുകഥ എഴുതൂ", "Help me plan my week", "Debug my Python code")

@Composable
fun AppRoot(vm: ChatViewModel, signedIn: Boolean) {
    if (!signedIn) { LoginScreen(vm.endpoints.configured, vm::signIn, vm::signUp); return }
    val ui by vm.ui.collectAsState()
    LaunchedEffect(Unit) { vm.refreshList(); vm.loadAi(); vm.loadVoice(); vm.registerDevice() }
    // Cross-device sync while the app is on screen: immediately on return, then every 10 s.
    val owner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    LaunchedEffect(owner) { owner.lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) { var n = 0; while (true) { vm.syncOnce(); if (n++ % 30 == 29) vm.registerDevice(); kotlinx.coroutines.delay(10_000) } } }
    BackHandler(enabled = ui.screen != Screen.Chat) { vm.go(Screen.Chat) }
    when (ui.screen) {
        Screen.Chat -> HomeScreen(vm)
        Screen.Voice -> VoiceStudioScreen(vm)
        Screen.Ai -> AiSettingsScreen(vm)
        Screen.Usage -> UsageScreen(vm)
        Screen.Memory -> MemoryScreen(vm)
        Screen.Devices -> DevicesScreen(vm)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(vm: ChatViewModel) {
    val ui by vm.ui.collectAsState()
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    ModalNavigationDrawer(
        drawerState = drawer,
        drawerContent = { ModalDrawerSheet(drawerContainerColor = MaterialTheme.colorScheme.surface) { DrawerContent(ui, vm, close = { scope.launch { drawer.close() } }) } },
    ) {
        AuroraBackground {
            Column(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
                TopAppBar(
                    title = { Text(ui.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    navigationIcon = { IconButton({ scope.launch { drawer.open() } }) { Icon(Icons.Default.Menu, "Open menu") } },
                    actions = { IconButton({ vm.newChat() }) { Icon(Icons.Default.Add, "New chat") } },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
                )
                ControlStrip(vm)
                Box(Modifier.weight(1f)) { if (ui.messages.isEmpty()) EmptyState(vm::send) else MessageList(ui.messages, vm) }
                ui.error?.let { e ->
                    Row(Modifier.padding(horizontal = 20.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(e, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f, fill = false))
                        if (ui.needsSetup) TextButton({ vm.go(Screen.Ai) }) { Text("Set up AI") }
                    }
                }
                ui.memNote?.let { n -> Row(Modifier.padding(horizontal = 20.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(n, color = if (ui.memWarn) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f, fill = false))
                    TextButton({ vm.go(Screen.Memory) }) { Text("Manage") }
                } }
                ui.note?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 20.dp, vertical = 2.dp)) }
                if (ui.streaming) {
                    OutlinedButton({ vm.stopGenerating() }, Modifier.align(Alignment.CenterHorizontally), shape = CircleShape) { Icon(Icons.Default.Stop, null, Modifier.size(16.dp)); Spacer(Modifier.width(6.dp)); Text("Stop generating") }
                }
                ConversationBar(vm)
                Composer(onSend = vm::send, enabled = !ui.streaming)
            }
        }
    }
}

/** Model picker + voice switcher (My voice / Female / Male) + playback controls. Switching never touches the conversation. */
@Composable
private fun ControlStrip(vm: ChatViewModel) {
    val ai by vm.ai.collectAsState()
    val ui by vm.ui.collectAsState()
    val voice by vm.voice.collectAsState()
    val speaking by vm.speaking.collectAsState()
    var menu by remember { mutableStateOf(false) }
    val provider = ai.settings?.provider ?: ai.providers.firstOrNull { it.configured }?.id
    val model = ai.settings?.model
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        FilterChip(ui.memoryOff, { vm.toggleChatMemory() }, label = { Text(if (ui.memoryOff) "Memory off" else "Memory") }, leadingIcon = { Icon(Icons.Default.Psychology, null, Modifier.size(16.dp)) })
        Box {
            AssistChip({ menu = true }, label = { Text(model ?: "Choose model", maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 150.dp)) }, leadingIcon = { Icon(Icons.Default.Memory, null, Modifier.size(16.dp)) })
            DropdownMenu(menu, { menu = false }) {
                val models = provider?.let { ai.models[it] }.orEmpty()
                if (provider == null) DropdownMenuItem(text = { Text("No provider configured — open AI settings") }, onClick = { menu = false; vm.go(Screen.Ai) })
                models.forEach { m -> DropdownMenuItem(text = { Text(m) }, onClick = { menu = false; vm.saveAi("provider" to provider, "model" to m) }) }
                if (provider != null && models.isEmpty()) DropdownMenuItem(text = { Text("Loading models…") }, onClick = { vm.loadModels(provider) })
                HorizontalDivider()
                DropdownMenuItem(text = { Text("AI settings, keys & fallback") }, onClick = { menu = false; vm.go(Screen.Ai) })
            }
        }
        if (voice.ready && voice.disabled == null) {
            val mode = voice.prefs?.mode
            listOf(Triple("cloned", "My voice", Icons.Default.Mic), Triple("female", "Female", Icons.Default.Face3), Triple("male", "Male", Icons.Default.Face)).forEach { (id, label, icon) ->
                FilterChip(selected = mode == id, onClick = { vm.setVoicePrefs("mode" to id) }, label = { Text(label) }, leadingIcon = { Icon(icon, null, Modifier.size(16.dp)) })
            }
            if (speaking != Speak.Idle) AssistChip({ vm.stopSpeaking() }, label = { Text(if (speaking == Speak.Loading) "Generating…" else "Stop speaking") }, leadingIcon = { Icon(Icons.Default.Stop, null, Modifier.size(16.dp)) })
            IconButton({ vm.go(Screen.Voice) }) { Icon(Icons.Default.GraphicEq, "Voice Studio") }
        } else if (voice.ready) AssistChip({ vm.go(Screen.Voice) }, label = { Text("Voice unavailable") })
    }
    voice.note?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp)) }
    voice.error?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp)) }
}

@Composable
private fun EmptyState(onPick: (String) -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        AiOrb(size = 110.dp)
        Text("How can I help today?", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(20.dp))
        SUGGESTIONS.forEach { s ->
            Text(s, modifier = Modifier.padding(vertical = 4.dp).fillMaxWidth().widthIn(max = 480.dp).clip(RoundedCornerShape(18.dp))
                .background(MaterialTheme.colorScheme.surface.copy(alpha = .7f)).clickable { onPick(s) }.padding(14.dp), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun MessageList(messages: List<Message>, vm: ChatViewModel) {
    val state = rememberLazyListState()
    val voice by vm.voice.collectAsState()
    val tail = messages.lastOrNull()?.content?.length ?: 0
    LaunchedEffect(messages.size, tail) { if (messages.isNotEmpty()) state.scrollToItem(messages.lastIndex) }
    LazyColumn(state = state, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items(messages, key = { it.id }) { m ->
            if (m.role == "user") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    if (m.id != "pending-user") IconButton({ vm.rememberMessage(m) }, Modifier.size(32.dp).align(Alignment.Bottom)) { Icon(Icons.Default.BookmarkAdd, "Remember this", Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                    Text(m.content, color = Color.White, modifier = Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(22.dp, 22.dp, 6.dp, 22.dp)).background(BrandBrush).padding(horizontal = 16.dp, vertical = 10.dp))
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    LogoBadge(28.dp)
                    Column(Modifier.weight(1f)) {
                        if (m.content.isEmpty()) Text("●  ●  ●", color = MaterialTheme.colorScheme.primary) else RichText(m.content + if (m.streaming) " ▍" else "")
                        if (!m.streaming) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                m.model?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                if (voice.ready && voice.disabled == null) IconButton({ vm.speak(m.content) }, Modifier.size(32.dp)) { Icon(Icons.Default.VolumeUp, "Read aloud", Modifier.size(18.dp)) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Composer(onSend: (String) -> Unit, enabled: Boolean) {
    var text by remember { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().padding(12.dp).clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .9f)).padding(6.dp), verticalAlignment = Alignment.Bottom) {
        TextField(text, { text = it.take(32000) }, modifier = Modifier.weight(1f), placeholder = { Text("Message MY AI…") }, maxLines = 5,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Default),
            colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
        val canSend = enabled && text.isNotBlank()
        Box(Modifier.padding(bottom = 4.dp).size(44.dp).clip(CircleShape).background(if (canSend) BrandBrush else SolidColor(MaterialTheme.colorScheme.surfaceVariant))
            .clickable(enabled = canSend) { onSend(text); text = "" }, contentAlignment = Alignment.Center) {
            Icon(Icons.Default.ArrowUpward, "Send message", tint = if (canSend) Color.White else MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun NavItem(icon: ImageVector, label: String, onClick: () -> Unit) {
    TextButton(onClick, Modifier.fillMaxWidth()) { Icon(icon, null); Spacer(Modifier.width(8.dp)); Text(label, Modifier.weight(1f)) }
}

@Composable
private fun DrawerContent(ui: UiState, vm: ChatViewModel, close: () -> Unit) {
    var renaming by remember { mutableStateOf<Conversation?>(null) }
    var deleting by remember { mutableStateOf<Conversation?>(null) }
    Column(Modifier.fillMaxHeight().padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(8.dp)) { LogoBadge(); Spacer(Modifier.width(10.dp)); Text("MY AI", style = MaterialTheme.typography.titleLarge) }
        FilledTonalButton({ vm.newChat(); close() }, Modifier.fillMaxWidth()) { Icon(Icons.Default.Add, null); Spacer(Modifier.width(8.dp)); Text("New chat") }
        OutlinedTextField(ui.query, vm::onQuery, Modifier.fillMaxWidth().padding(top = 8.dp), singleLine = true, placeholder = { Text("Search chats") }, leadingIcon = { Icon(Icons.Default.Search, null) }, shape = RoundedCornerShape(16.dp))
        LazyColumn(Modifier.weight(1f).padding(top = 8.dp)) {
            if (ui.conversations.isEmpty()) item { Text(if (ui.query.isBlank()) "No chats yet." else "No matching chats.", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(12.dp)) }
            items(ui.conversations, key = { it.id }) { c ->
                val active = c.id == ui.activeId
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (active) MaterialTheme.colorScheme.primary.copy(alpha = .15f) else Color.Transparent).clickable { vm.open(c.id); close() }.padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(c.title, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    IconButton({ renaming = c }) { Icon(Icons.Default.Edit, "Rename ${c.title}", Modifier.size(18.dp)) }
                    IconButton({ deleting = c }) { Icon(Icons.Default.Delete, "Delete ${c.title}", Modifier.size(18.dp)) }
                }
            }
        }
        HorizontalDivider(Modifier.padding(vertical = 4.dp))
        NavItem(Icons.Default.Memory, "AI models & keys") { vm.go(Screen.Ai); close() }
        NavItem(Icons.Default.Devices, "Devices") { vm.go(Screen.Devices); close() }
        NavItem(Icons.Default.Psychology, "Memory") { vm.go(Screen.Memory); close() }
        NavItem(Icons.Default.BarChart, "Usage") { vm.go(Screen.Usage); close() }
        NavItem(Icons.Default.GraphicEq, "Voice Studio") { vm.go(Screen.Voice); close() }
        NavItem(Icons.AutoMirrored.Filled.Logout, "Sign out") { vm.signOut() }
    }
    renaming?.let { c ->
        var t by remember(c.id) { mutableStateOf(c.title) }
        AlertDialog(onDismissRequest = { renaming = null }, title = { Text("Rename chat") }, text = { OutlinedTextField(t, { t = it.take(120) }, singleLine = true) },
            confirmButton = { TextButton({ if (t.isNotBlank()) vm.rename(c.id, t); renaming = null }) { Text("Save") } }, dismissButton = { TextButton({ renaming = null }) { Text("Cancel") } })
    }
    deleting?.let { c ->
        AlertDialog(onDismissRequest = { deleting = null }, title = { Text("Delete chat?") }, text = { Text("“${c.title}” and its messages will be permanently deleted.") },
            confirmButton = { TextButton({ vm.delete(c.id); deleting = null }) { Text("Delete", color = MaterialTheme.colorScheme.error) } }, dismissButton = { TextButton({ deleting = null }) { Text("Cancel") } })
    }
}
