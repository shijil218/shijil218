package com.myai.app.data

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import kotlinx.coroutines.flow.MutableStateFlow
import kotlin.math.sqrt

/**
 * Live microphone listener for voice conversation. Captures 16 kHz mono, cuts utterances with [Vad] (hands-free)
 * or on explicit hold/release (push-to-talk), keeps ~0.7 s of pre-roll so the first word is never clipped,
 * and while the assistant is busy listens with a stricter detector to catch barge-in.
 * Uses the VOICE_COMMUNICATION source with echo cancellation/noise suppression when the device offers them
 * (works best on headphones). Audio stays in memory and is dropped after the utterance is handed off.
 */
class Listener(
    private val pushToTalk: Boolean,
    private val onStarted: () -> Unit,
    private val onBargeIn: () -> Unit,
    private val onUtterance: (ShortArray, Int) -> Unit,
) {
    companion object { const val RATE = 16000; private const val FRAME = 800 /* 50 ms */; private const val PREROLL_FRAMES = 14 }

    val level = MutableStateFlow(0f)
    @Volatile var busy = false          // assistant is thinking/speaking → use barge-in detector
    @Volatile private var running = false
    @Volatile private var holding = false
    private var thread: Thread? = null

    @SuppressLint("MissingPermission") // RECORD_AUDIO is requested by the UI before start()
    fun start(): Boolean {
        val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) return false
        val rec = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, FRAME * 8))
        if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); return false }
        val fx = buildList {
            if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(rec.audioSessionId)?.also { it.enabled = true }?.let(::add)
            if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(rec.audioSessionId)?.also { it.enabled = true }?.let(::add)
        }
        running = true
        rec.startRecording()
        thread = Thread {
            val vad = Vad(); val barge = Vad(minSpeechMs = 350, minThreshold = 0.05f)
            val ring = ArrayDeque<ShortArray>(); var capture: ArrayList<ShortArray>? = null
            val t0 = System.nanoTime()
            while (running) {
                val buf = ShortArray(FRAME); var got = 0
                while (got < FRAME && running) { val n = rec.read(buf, got, FRAME - got); if (n <= 0) break; got += n }
                if (got < FRAME) continue
                val now = (System.nanoTime() - t0) / 1_000_000
                var sum = 0.0; for (s in buf) { val f = s / 32768.0; sum += f * f }
                val rms = sqrt(sum / FRAME).toFloat(); level.value = minOf(1f, rms * 3f)
                ring.addLast(buf); while (ring.size > PREROLL_FRAMES) ring.removeFirst()
                capture?.add(buf)

                if (pushToTalk) {
                    if (holding && capture == null) { capture = ArrayList(); onStarted() }
                    if (!holding && capture != null) { val c = capture; capture = null; deliver(c) }
                    continue
                }
                if (busy && capture == null) {
                    if (barge.push(rms, now) == Vad.Event.Start) {
                        capture = ArrayList(ring); vad.reset(); vad.beginSpeech(now); barge.reset(); onBargeIn()
                    }
                    continue
                }
                when (vad.push(rms, now)) {
                    Vad.Event.Start -> if (capture == null) { capture = ArrayList(ring); onStarted() }
                    Vad.Event.End -> { val c = capture; capture = null; if (c != null) deliver(c) }
                    null -> {}
                }
            }
            try { rec.stop() } catch (_: IllegalStateException) {}
            fx.forEach { it.release() }; rec.release(); level.value = 0f
        }.also { it.isDaemon = true; it.start() }
        return true
    }

    private fun deliver(frames: List<ShortArray>) {
        val pcm = ShortArray(frames.sumOf { it.size }); var o = 0
        for (f in frames) { f.copyInto(pcm, o); o += f.size }
        if (pcm.size >= RATE / 3) onUtterance(pcm, RATE) // ignore sub-⅓-second blips
    }

    fun hold(down: Boolean) { holding = down }
    fun stop() { running = false; holding = false; thread?.join(1500); thread = null }
}
