package com.myai.app.data

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

data class Quality(
    val durationSec: Double, val peak: Double, val clippingPct: Double, val noiseFloorDb: Double, val snrDb: Double,
    val errors: List<String>, val warnings: List<String>,
) { val ok get() = errors.isEmpty() }

object AudioQuality {
    private fun db(x: Double) = 20 * log10(max(x, 1e-9))

    /** Objective checks on mono samples in [-1,1]: length, level, clipping, noise floor and SNR (same rules as the web app). */
    fun analyze(samples: FloatArray, sampleRate: Int): Quality {
        val dur = samples.size.toDouble() / sampleRate
        var peak = 0.0; var clipped = 0
        for (s in samples) { val a = abs(s.toDouble()); if (a > peak) peak = a; if (a >= 0.99) clipped++ }
        val frame = max(1, (sampleRate * 0.05).toInt())
        val rms = ArrayList<Double>()
        var i = 0
        while (i + frame <= samples.size) { var sum = 0.0; for (j in i until i + frame) sum += samples[j] * samples[j]; rms.add(sqrt(sum / frame)); i += frame }
        rms.sort()
        fun pct(p: Double) = if (rms.isEmpty()) 0.0 else rms[minOf(rms.size - 1, (p * rms.size).toInt())]
        val noise = pct(0.1); val speech = pct(0.9)
        val noiseDb = db(noise); val snr = db(speech) - db(noise)
        val clip = if (samples.isNotEmpty()) clipped * 100.0 / samples.size else 0.0
        val errors = mutableListOf<String>(); val warnings = mutableListOf<String>()
        if (dur < 10) errors.add("Too short (%.1fs). Record at least 30 seconds of clear speech.".format(dur))
        else if (dur < 30) warnings.add("Under 30 seconds — 1–3 minutes gives a noticeably better clone.")
        if (peak < 0.05) errors.add("Recording is almost silent. Move closer to the microphone.")
        else if (peak < 0.2) warnings.add("Quiet recording — speak up or move closer to the microphone.")
        if (clip > 1) errors.add("Audio is distorted (%.1f%% clipped). Lower the volume or move back.".format(clip))
        else if (clip > 0.1) warnings.add("Slight clipping detected — speak a little softer.")
        if (peak >= 0.05 && snr < 12) errors.add("Too much background noise (SNR %.0f dB). Record somewhere quieter.".format(snr))
        else if (peak >= 0.05 && snr < 20) warnings.add("Some background noise (SNR %.0f dB). A quieter room will clone better.".format(snr))
        if (noiseDb > -40 && peak >= 0.05) warnings.add("High noise floor — check for fans, traffic or hum.")
        return Quality(dur, peak, clip, noiseDb, snr, errors, warnings)
    }

    fun encodeWav(pcm: ShortArray, sampleRate: Int): ByteArray {
        val data = pcm.size * 2
        val b = ByteBuffer.allocate(44 + data).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + data).put("WAVE".toByteArray()).put("fmt ".toByteArray()).putInt(16)
            .putShort(1).putShort(1).putInt(sampleRate).putInt(sampleRate * 2).putShort(2).putShort(16)
            .put("data".toByteArray()).putInt(data)
        for (s in pcm) b.putShort(s)
        return b.array()
    }

    /** Parses a 16-bit PCM WAV (mono or first channel of stereo). Returns null for other encodings. */
    fun parseWav(bytes: ByteArray): Pair<FloatArray, Int>? {
        if (sniff(bytes) != "wav") return null
        val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        var pos = 12; var channels = 1; var rate = 0; var bits = 0; var fmt = 0
        while (pos + 8 <= bytes.size) {
            val id = String(bytes, pos, 4); val size = b.getInt(pos + 4); val body = pos + 8
            if (id == "fmt ") { fmt = b.getShort(body).toInt(); channels = b.getShort(body + 2).toInt(); rate = b.getInt(body + 4); bits = b.getShort(body + 14).toInt() }
            else if (id == "data") {
                if (fmt != 1 || bits != 16 || rate <= 0 || channels < 1) return null
                val n = minOf(size, bytes.size - body) / (2 * channels)
                return FloatArray(n) { b.getShort(body + it * 2 * channels) / 32768f } to rate
            }
            if (size < 0) return null
            pos = body + size + (size and 1)
        }
        return null
    }

    /** Magic-byte check: the file must really be WAV or MP3. */
    fun sniff(b: ByteArray): String? {
        if (b.size < 12) return null
        if (String(b, 0, 4) == "RIFF" && String(b, 8, 4) == "WAVE") return "wav"
        if (String(b, 0, 3) == "ID3") return "mp3"
        if ((b[0].toInt() and 0xFF) == 0xFF && (b[1].toInt() and 0xE0) == 0xE0) return "mp3"
        return null
    }
}

class Recorded(val pcm: ShortArray, val sampleRate: Int)

/** Raw mono 16-bit capture (UNPROCESSED source when available, so noise/AGC don't hide real quality). */
class WavRecorder {
    val level = MutableStateFlow(0f)
    val seconds = MutableStateFlow(0f)
    @Volatile private var running = false
    private var thread: Thread? = null
    private var record: AudioRecord? = null
    private val chunks = ArrayList<ShortArray>()
    private val rate = 44100

    @SuppressLint("MissingPermission") // permission is requested by the UI before start()
    fun start(): Boolean {
        val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) return false
        val src = try { MediaRecorder.AudioSource.UNPROCESSED } catch (_: Throwable) { MediaRecorder.AudioSource.MIC }
        var r = AudioRecord(src, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, min * 4)
        if (r.state != AudioRecord.STATE_INITIALIZED) {
            r.release()
            r = AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, min * 4)
            if (r.state != AudioRecord.STATE_INITIALIZED) { r.release(); return false }
        }
        chunks.clear(); record = r; running = true; level.value = 0f; seconds.value = 0f
        r.startRecording()
        thread = Thread {
            val buf = ShortArray(2048); var total = 0L
            while (running) {
                val n = r.read(buf, 0, buf.size)
                if (n <= 0) continue
                var pk = 0; for (i in 0 until n) pk = max(pk, abs(buf[i].toInt()))
                synchronized(chunks) { chunks.add(buf.copyOf(n)) }
                total += n; level.value = pk / 32768f; seconds.value = total.toFloat() / rate
            }
        }.also { it.start() }
        return true
    }

    fun stop(): Recorded? {
        running = false
        thread?.join(); thread = null
        record?.let { try { it.stop() } catch (_: IllegalStateException) {}; it.release() }; record = null
        level.value = 0f
        val all = synchronized(chunks) { chunks.toList() }
        if (all.isEmpty()) return null
        val pcm = ShortArray(all.sumOf { it.size }); var o = 0
        for (c in all) { c.copyInto(pcm, o); o += c.size }
        return Recorded(pcm, rate)
    }
}

enum class Speak { Idle, Loading, Playing }

/** Plays synthesized MP3 bytes; a new play() or stop() interrupts immediately. */
class VoicePlayer(private val context: Context) {
    private var mp: MediaPlayer? = null
    private val _state = MutableStateFlow(Speak.Idle)
    val state: StateFlow<Speak> = _state
    private var level = 1f

    fun loading() { stop(); _state.value = Speak.Loading }

    fun play(bytes: ByteArray) {
        stopPlayer()
        val f = File(context.cacheDir, "tts-${System.nanoTime()}.mp3").apply { writeBytes(bytes); deleteOnExit() }
        val p = MediaPlayer()
        mp = p
        try {
            p.setDataSource(f.absolutePath)
            p.setVolume(level, level)
            p.setOnCompletionListener { if (mp === p) stop(); f.delete() }
            p.setOnErrorListener { _, _, _ -> if (mp === p) stop(); f.delete(); true }
            p.setOnPreparedListener { if (mp === p) { it.start(); _state.value = Speak.Playing } }
            p.prepareAsync()
        } catch (e: Exception) { stop(); f.delete() }
    }

    fun setVolume(v: Float) { level = v; mp?.setVolume(v, v) }
    private fun stopPlayer() { mp?.let { try { it.stop() } catch (_: IllegalStateException) {}; it.release() }; mp = null }
    fun stop() { stopPlayer(); _state.value = Speak.Idle }
}
