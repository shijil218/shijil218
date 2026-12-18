package com.myai.app.data

import kotlin.math.max

/**
 * Energy-based voice activity detector with an adaptive noise floor (port of the web client's).
 * Pure: feed RMS levels + timestamps. It detects loudness, not words, so music/TV nearby can trigger it.
 */
class Vad(
    private val minSpeechMs: Long = 200, private val endSilenceMs: Long = 900, private val maxUtteranceMs: Long = 60_000,
    private val minThreshold: Float = 0.02f, private val floorFactor: Float = 3f,
) {
    enum class Event { Start, End }
    private var floor = 0.004f
    private var candidateAt = -1L
    private var speaking = false
    private var startedAt = 0L
    private var lastLoud = 0L

    val inSpeech get() = speaking
    val threshold get() = max(minThreshold, floor * floorFactor)
    fun reset() { candidateAt = -1; speaking = false }
    /** Treat speech as already in progress (used when a barge-in detector has just confirmed it). */
    fun beginSpeech(now: Long) { speaking = true; startedAt = now; lastLoud = now; candidateAt = -1 }

    fun push(rms: Float, now: Long): Event? {
        val loud = rms > threshold
        if (!speaking) {
            if (loud) {
                if (candidateAt < 0) candidateAt = now
                if (now - candidateAt >= minSpeechMs) { speaking = true; startedAt = candidateAt; lastLoud = now; return Event.Start }
            } else { candidateAt = -1; floor = floor * 0.95f + rms * 0.05f }
            return null
        }
        if (loud) lastLoud = now
        if (now - lastLoud >= endSilenceMs || now - startedAt >= maxUtteranceMs) { speaking = false; candidateAt = -1; return Event.End }
        return null
    }
}
