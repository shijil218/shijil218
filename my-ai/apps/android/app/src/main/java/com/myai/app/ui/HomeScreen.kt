package com.myai.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.myai.app.ChatViewModel
import com.myai.app.UiState
import com.myai.app.data.Conversation
import com.myai.app.data.Message
import kotlinx.coroutines.launch

private val SUGGESTIONS = listOf("Explain how voice cloning works", "മലയാളത്തിൽ ഒരു ചെറുകഥ എഴുതൂ", "Help me plan my week", "Debug my Python code")

@Composable
fun AppRoot(vm: ChatViewModel, signedIn: Boolean) {
    if (!signedIn) { LoginScreen(vm.endpoints.configured, vm::signIn, vm::signUp); return }
    LaunchedEffect(Unit) { vm.refreshList() }
    HomeScreen(vm)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(vm: ChatViewModel) {
    val ui by vm.ui.collectAsState()
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    ModalNavigationDrawer(
        drawerState = drawer,
        drawerContent = {
            ModalDrawerSheet(drawerContainerColor = MaterialTheme.colorScheme.surface) {
                DrawerContent(ui, vm, close = { scope.launch { drawer.close() } })
            }
        },
    ) {
        AuroraBackground {
            Column(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
                TopAppBar(
                    title = { Text(ui.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    navigationIcon = { IconButton({ scope.launch { drawer.open() } }) { Icon(Icons.Default.Menu, "Open menu") } },
                    actions = { IconButton({ vm.newChat() }) { Icon(Icons.Default.Add, "New chat") } },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
                )
                Box(Modifier.weight(1f)) {
                    if (ui.messages.isEmpty()) EmptyState(vm::send) else MessageList(ui.messages)
                }
                ui.error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) }
                Text("Messages are saved to your history. AI replies & voice arrive in later phases — no AI provider is connected yet.",
                    style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp))
                Composer(onSend = vm::send, enabled = !ui.sending)
            }
        }
    }
}

@Composable
private fun EmptyState(onPick: (String) -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        AiOrb(size = 110.dp)
        Text("How can I help today?", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(20.dp))
        SUGGESTIONS.forEach { s ->
            Text(s, modifier = Modifier.padding(vertical = 4.dp).fillMaxWidth().widthIn(max = 480.dp)
                .clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .7f))
                .clickable { onPick(s) }.padding(14.dp), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun MessageList(messages: List<Message>) {
    val state = rememberLazyListState()
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) state.animateScrollToItem(messages.lastIndex) }
    LazyColumn(state = state, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items(messages, key = { it.id }) { m ->
            if (m.role == "user") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    Text(m.content, color = Color.White, modifier = Modifier.widthIn(max = 300.dp)
                        .clip(RoundedCornerShape(22.dp, 22.dp, 6.dp, 22.dp)).background(BrandBrush).padding(horizontal = 16.dp, vertical = 10.dp))
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { LogoBadge(28.dp); Text(m.content, modifier = Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
private fun Composer(onSend: (String) -> Unit, enabled: Boolean) {
    var text by remember { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().padding(12.dp).clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .9f)).padding(start = 6.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.Bottom) {
        TextField(text, { text = it.take(32000) }, modifier = Modifier.weight(1f), placeholder = { Text("Message MY AI…") }, maxLines = 5,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Default),
            colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent, focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
        val canSend = enabled && text.isNotBlank()
        Box(Modifier.padding(bottom = 4.dp).size(44.dp).clip(CircleShape).background(if (canSend) BrandBrush else androidx.compose.ui.graphics.SolidColor(MaterialTheme.colorScheme.surfaceVariant))
            .clickable(enabled = canSend) { onSend(text); text = "" }, contentAlignment = Alignment.Center) {
            Icon(Icons.Default.ArrowUpward, "Send message", tint = if (canSend) Color.White else MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun DrawerContent(ui: UiState, vm: ChatViewModel, close: () -> Unit) {
    var renaming by remember { mutableStateOf<Conversation?>(null) }
    var deleting by remember { mutableStateOf<Conversation?>(null) }
    Column(Modifier.fillMaxHeight().padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(8.dp)) { LogoBadge(); Spacer(Modifier.width(10.dp)); Text("MY AI", style = MaterialTheme.typography.titleLarge) }
        FilledTonalButton({ vm.newChat(); close() }, Modifier.fillMaxWidth()) { Icon(Icons.Default.Add, null); Spacer(Modifier.width(8.dp)); Text("New chat") }
        OutlinedTextField(ui.query, vm::onQuery, Modifier.fillMaxWidth().padding(top = 8.dp), singleLine = true, placeholder = { Text("Search chats") },
            leadingIcon = { Icon(Icons.Default.Search, null) }, shape = RoundedCornerShape(16.dp))
        LazyColumn(Modifier.weight(1f).padding(top = 8.dp)) {
            if (ui.conversations.isEmpty()) item { Text(if (ui.query.isBlank()) "No chats yet." else "No matching chats.", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(12.dp)) }
            items(ui.conversations, key = { it.id }) { c ->
                val active = c.id == ui.activeId
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (active) MaterialTheme.colorScheme.primary.copy(alpha = .15f) else Color.Transparent)
                    .clickable { vm.open(c.id); close() }.padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(c.title, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    IconButton({ renaming = c }) { Icon(Icons.Default.Edit, "Rename ${c.title}", Modifier.size(18.dp)) }
                    IconButton({ deleting = c }) { Icon(Icons.Default.Delete, "Delete ${c.title}", Modifier.size(18.dp)) }
                }
            }
        }
        TextButton({ vm.signOut() }, Modifier.fillMaxWidth()) { Icon(Icons.AutoMirrored.Filled.Logout, null); Spacer(Modifier.width(8.dp)); Text("Sign out") }
    }
    renaming?.let { c ->
        var t by remember(c.id) { mutableStateOf(c.title) }
        AlertDialog(onDismissRequest = { renaming = null }, title = { Text("Rename chat") },
            text = { OutlinedTextField(t, { t = it.take(120) }, singleLine = true) },
            confirmButton = { TextButton({ if (t.isNotBlank()) vm.rename(c.id, t); renaming = null }) { Text("Save") } },
            dismissButton = { TextButton({ renaming = null }) { Text("Cancel") } })
    }
    deleting?.let { c ->
        AlertDialog(onDismissRequest = { deleting = null }, title = { Text("Delete chat?") }, text = { Text("“${c.title}” and its messages will be permanently deleted.") },
            confirmButton = { TextButton({ vm.delete(c.id); deleting = null }) { Text("Delete", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton({ deleting = null }) { Text("Cancel") } })
    }
}
