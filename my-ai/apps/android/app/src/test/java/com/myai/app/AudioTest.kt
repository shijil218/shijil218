package com.myai.app

import com.myai.app.data.*
import org.junit.Assert.*
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class AudioTest {
    private val sr = 16000
    private fun synth(sec: Int, amp: Double, noise: Double, clip: Boolean = false): FloatArray {
        val r = java.util.Random(1)
        return FloatArray(sr * sec) { i ->
            val on = (i / (sr * 0.3).toInt()) % 2 == 0
            var s = (if (on) amp * sin(2 * PI * 220 * i / sr) else 0.0) + noise * (r.nextDouble() * 2 - 1)
            if (clip) s = (s * 6).coerceIn(-1.0, 1.0)
            s.toFloat()
        }
    }

    @Test fun acceptsCleanLongSpeech() { val q = AudioQuality.analyze(synth(40, 0.5, 0.002), sr); assertTrue(q.errors.toString(), q.ok); assertTrue(q.snrDb > 25) }
    @Test fun rejectsTooShort() { val q = AudioQuality.analyze(synth(3, 0.5, 0.002), sr); assertFalse(q.ok); assertTrue(q.errors[0].startsWith("Too short")) }
    @Test fun flagsNoise() { val q = AudioQuality.analyze(synth(40, 0.3, 0.2), sr); assertTrue(q.errors.any { it.contains("background noise") }) }
    @Test fun flagsClipping() { val q = AudioQuality.analyze(synth(40, 0.5, 0.002, true), sr); assertTrue(q.clippingPct > 1); assertTrue(q.errors.any { it.contains("distorted") }) }
    @Test fun flagsSilence() { val q = AudioQuality.analyze(FloatArray(sr * 40), sr); assertTrue(q.errors.any { it.contains("silent") }) }

    @Test fun wavRoundTripAndSniff() {
        val pcm = ShortArray(1000) { (it * 20).toShort() }
        val wav = AudioQuality.encodeWav(pcm, 22050)
        assertEquals(44 + 2000, wav.size)
        assertEquals("wav", AudioQuality.sniff(wav))
        val (samples, rate) = AudioQuality.parseWav(wav)!!
        assertEquals(22050, rate); assertEquals(1000, samples.size)
        assertEquals(pcm[500] / 32768f, samples[500], 1e-6f)
    }

    @Test fun sniffRejectsDisguisedFiles() {
        assertNull(AudioQuality.sniff("MZ this is an exe pretending to be audio.wav".toByteArray()))
        assertEquals("mp3", AudioQuality.sniff("ID3".toByteArray() + ByteArray(20)))
        assertNull(AudioQuality.parseWav("ID3".toByteArray() + ByteArray(40)))
    }
}

class SseParserTest {
    @Test fun parsesEventsMultilineCommentsAndTail() {
        val p = SseParser(); val out = ArrayList<SseEvent>()
        listOf("event: delta", "data: {\"text\":\"നമസ്കാരം\"}", "", ": keepalive", "", "event: x", "data: l1", "data: l2", "", "data: tail").forEach { p.pushLine(it)?.let(out::add) }
        p.finish()?.let(out::add)
        assertEquals(listOf(SseEvent("delta", "{\"text\":\"നമസ്കാരം\"}"), SseEvent("x", "l1\nl2"), SseEvent("message", "tail")), out)
    }
}
