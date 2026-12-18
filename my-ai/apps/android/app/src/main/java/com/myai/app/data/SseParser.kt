package com.myai.app.data

data class SseEvent(val event: String, val data: String)

/** Feed lines of a text/event-stream (UTF-8, already split); a blank line dispatches the pending event. */
class SseParser {
    private var event = "message"
    private val data = mutableListOf<String>()

    fun pushLine(line: String): SseEvent? {
        if (line.isEmpty()) {
            val out = if (data.isNotEmpty()) SseEvent(event, data.joinToString("\n")) else null
            event = "message"; data.clear()
            return out
        }
        if (line.startsWith(":")) return null // comment / keep-alive
        when {
            line.startsWith("event:") -> event = line.substring(6).trim()
            line.startsWith("data:") -> data.add(line.substring(5).removePrefix(" "))
        }
        return null
    }

    /** Flush a trailing event if the stream ended without a final blank line. */
    fun finish(): SseEvent? = pushLine("")
}
