package com.myai.app.data

/** True when the server's copy differs from what this device shows (ignores in-flight temp messages). */
fun conversationChanged(local: List<Message>, remote: List<Message>): Boolean {
    val l = local.filter { it.id != "pending-user" && it.id != "streaming-reply" }
    return l.size != remote.size || remote.indices.any { remote[it].id != l[it].id }
}

/** e.g. "Google Pixel 8"; avoids "Google Google Pixel". */
fun deviceLabel(manufacturer: String, model: String): String {
    val m = manufacturer.trim(); val d = model.trim()
    val name = if (d.startsWith(m, ignoreCase = true)) d else "$m $d"
    return name.trim().replaceFirstChar { it.uppercase() }.take(100).ifBlank { "Android device" }
}
