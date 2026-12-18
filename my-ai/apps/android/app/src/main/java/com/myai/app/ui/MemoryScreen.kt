package com.myai.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.myai.app.ChatViewModel
import com.myai.app.Screen
import com.myai.app.data.MemoryNote

private val CATS = listOf("preference", "fact", "person", "project", "other").map { it to it }
private val SRC = mapOf("user" to "Added by you", "chat_request" to "You asked in chat", "chat_message" to "Saved from a message")

@Composable
fun MemoryScreen(vm: ChatViewModel) {
    val m by vm.mem.collectAsState()
    var draft by remember { mutableStateOf("") }
    var cat by remember { mutableStateOf("other") }
    var editing by remember { mutableStateOf<MemoryNote?>(null) }
    var editText by remember { mutableStateOf("") }
    var confirmAll by remember { mutableStateOf(false) }

    ScreenScaffold("Memory", onBack = { vm.go(Screen.Chat) }) {
        Text("Short notes you choose to keep so MY AI can personalise answers. Nothing is saved unless you add it or say “remember that …” in chat. You can see, edit and delete everything here.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        ErrorText(m.error); InfoText(m.info)
        if (!m.loaded && m.error == null) { CircularProgressIndicator(Modifier.padding(16.dp)); return@ScreenScaffold }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp)) {
            item {
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text("Use memory"); Text("When off, notes are not used or added to. They are kept.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        Switch(m.enabled, { vm.setMemoryFlag("memory_enabled", it) }) }
                    Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text("Save when I ask in chat"); Text("Lets “remember that …” save a note.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        Switch(m.autoSave, { vm.setMemoryFlag("memory_auto_save", it) }) }
                }
            }
            item {
                Card {
                    OutlinedTextField(draft, { draft = it.take(500) }, label = { Text("Add a note") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                    Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Picker("Category", cat, CATS, { cat = it }, Modifier.weight(1f))
                        Button({ vm.addMemory(draft, cat); draft = "" }, enabled = draft.isNotBlank()) { Text("Save") }
                    }
                    Text("${draft.length}/500 · Don’t save passwords, card or ID numbers.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Saved notes (${m.notes.size}/${m.limit})", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    TextButton({ confirmAll = true }, enabled = m.notes.isNotEmpty()) { Text("Delete all", color = MaterialTheme.colorScheme.error) }
                }
                if (m.notes.isEmpty()) Text("No notes yet. Add one above, or tell MY AI “remember that …” in a chat.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items(m.notes, key = { it.id }) { n ->
                Card {
                    Text(n.content)
                    Text("${n.category} · ${SRC[n.source] ?: n.source}${if (n.pinned) " · pinned" else ""}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row {
                        IconButton({ vm.pinMemory(n) }) { Icon(if (n.pinned) Icons.Default.PushPin else Icons.Outlined.PushPin, if (n.pinned) "Unpin" else "Pin") }
                        IconButton({ editing = n; editText = n.content }) { Icon(Icons.Default.Edit, "Edit note") }
                        Spacer(Modifier.weight(1f))
                        IconButton({ vm.deleteMemory(n.id) }) { Icon(Icons.Default.Delete, "Delete note", tint = MaterialTheme.colorScheme.error) }
                    }
                }
            }
        }
    }
    editing?.let { n ->
        AlertDialog({ editing = null }, title = { Text("Edit note") }, text = { OutlinedTextField(editText, { editText = it.take(500) }, modifier = Modifier.fillMaxWidth(), minLines = 2) },
            confirmButton = { TextButton({ vm.editMemory(n.id, editText); editing = null }, enabled = editText.isNotBlank()) { Text("Save") } }, dismissButton = { TextButton({ editing = null }) { Text("Cancel") } })
    }
    if (confirmAll) AlertDialog({ confirmAll = false }, title = { Text("Delete all notes?") }, text = { Text("All ${m.notes.size} notes will be deleted. This can’t be undone.") },
        confirmButton = { TextButton({ vm.deleteAllMemories(); confirmAll = false }) { Text("Delete all", color = MaterialTheme.colorScheme.error) } }, dismissButton = { TextButton({ confirmAll = false }) { Text("Cancel") } })
}
