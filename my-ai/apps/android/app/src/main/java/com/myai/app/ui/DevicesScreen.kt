package com.myai.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.myai.app.ChatViewModel
import com.myai.app.Screen
import com.myai.app.data.Device
import java.time.Duration
import java.time.Instant

private fun ago(iso: String): String = try {
    val s = Duration.between(Instant.parse(iso), Instant.now()).seconds
    when { s < 90 -> "just now"; s < 3600 -> "${s / 60} min ago"; s < 86400 -> "${s / 3600} h ago"; else -> "${s / 86400} d ago" }
} catch (_: Exception) { "" }

@Composable
fun DevicesScreen(vm: ChatViewModel) {
    val d by vm.dev.collectAsState()
    var editing by remember { mutableStateOf<Device?>(null) }
    var name by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf(false) }
    ScreenScaffold("Devices", onBack = { vm.go(Screen.Chat) }) {
        Text("Where you’re signed in. Chats, memory, voice and AI settings sync across all of them automatically.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        ErrorText(d.error); InfoText(d.info)
        if (!d.loaded && d.error == null) { CircularProgressIndicator(Modifier.padding(16.dp)); return@ScreenScaffold }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp)) {
            items(d.devices, key = { it.id }) { dev ->
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (dev.platform == "android") Icons.Default.PhoneAndroid else Icons.Default.Language, null)
                        Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                            Text(dev.name + if (dev.id == d.thisId) "  · This device" else "", style = MaterialTheme.typography.titleSmall)
                            Text("${dev.platform} · active ${ago(dev.lastSeenAt)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        IconButton({ editing = dev; name = dev.name }) { Icon(Icons.Default.Edit, "Rename ${dev.name}") }
                        if (dev.id != d.thisId) IconButton({ vm.removeDevice(dev.id) }) { Icon(Icons.Default.Delete, "Remove ${dev.name}", tint = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            item {
                Card {
                    Text("Sign out everywhere else", style = MaterialTheme.typography.titleSmall)
                    Text("Other devices can no longer refresh their login (they may stay signed in up to about an hour). Removing a device from the list does not sign it out — use this for a lost or shared device.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedButton({ confirm = true }, enabled = d.devices.size > 1, modifier = Modifier.padding(top = 8.dp)) { Text("Sign out other devices", color = MaterialTheme.colorScheme.error) }
                }
            }
        }
    }
    editing?.let { dev ->
        AlertDialog({ editing = null }, title = { Text("Rename device") }, text = { OutlinedTextField(name, { name = it.take(100) }, singleLine = true) },
            confirmButton = { TextButton({ vm.renameDevice(dev.id, name); editing = null }, enabled = name.isNotBlank()) { Text("Save") } }, dismissButton = { TextButton({ editing = null }) { Text("Cancel") } })
    }
    if (confirm) AlertDialog({ confirm = false }, title = { Text("Sign out other devices?") }, text = { Text("Every other device will be signed out.") },
        confirmButton = { TextButton({ vm.signOutOthers(); confirm = false }) { Text("Sign them out", color = MaterialTheme.colorScheme.error) } }, dismissButton = { TextButton({ confirm = false }) { Text("Cancel") } })
}
