package com.myai.app

import com.myai.app.data.*
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class VadTest {
    private fun run(v: Vad, frames: List<Pair<Float, Int>>): List<Pair<Vad.Event, Long>> {
        val out = ArrayList<Pair<Vad.Event, Long>>(); var t = 0L
        for ((rms, ms) in frames) repeat(ms / 50) { t += 50; v.push(rms, t)?.let { out.add(it to t) } }
        return out
    }
    @Test fun detectsStartAndEnd() {
        val ev = run(Vad(), listOf(0.003f to 500, 0.2f to 1000, 0.003f to 1500))
        assertEquals(listOf(Vad.Event.Start, Vad.Event.End), ev.map { it.first })
        assertTrue(ev[1].second - 1500 >= 900)
    }
    @Test fun ignoresShortClicks() = assertTrue(run(Vad(), listOf(0.003f to 300, 0.4f to 100, 0.003f to 2000)).isEmpty())
    @Test fun shortPauseDoesNotEndUtterance() =
        assertEquals(listOf(Vad.Event.Start, Vad.Event.End), run(Vad(), listOf(0.2f to 600, 0.003f to 500, 0.2f to 600, 0.003f to 1500)).map { it.first })
    @Test fun steadyHumBelowThresholdIsIgnored() = assertTrue(run(Vad(), listOf(0.012f to 4000)).isEmpty())
    @Test fun endlessSpeechIsForceEnded() =
        assertEquals(listOf(Vad.Event.Start, Vad.Event.End), run(Vad(maxUtteranceMs = 3000), listOf(0.3f to 5000)).take(2).map { it.first })
    @Test fun bargeInStartsInSpeech() {
        val v = Vad(); v.beginSpeech(0)
        assertTrue(v.inSpeech)
        assertEquals(Vad.Event.End, run(v, listOf(0.003f to 1500)).first().first)
    }
}

class TranscribeTest {
    private lateinit var auth: MockWebServer; private lateinit var api: MockWebServer; private lateinit var repo: Repository
    @Before fun up() {
        auth = MockWebServer().also { it.start() }; api = MockWebServer().also { it.start() }
        repo = Repository(Endpoints(auth.url("/").toString(), "anon", api.url("/").toString()), MemorySessionStore().also { it.save(AuthSession("A", "R", AuthUser("u1", "a@b.c"))) })
    }
    @After fun down() { auth.shutdown(); api.shutdown() }

    @Test fun sendsWavAsMultipartWithLanguageAndParsesResult() = runTest {
        api.enqueue(MockResponse().setBody("""{"text":"നമസ്കാരം","language":"ml","provider":"openai","support":"unverified"}"""))
        val wav = AudioQuality.encodeWav(ShortArray(16000), 16000)
        val t = repo.transcribe(wav, "ml")
        assertEquals("നമസ്കാരം", t.text); assertEquals("unverified", t.support)
        val req = api.takeRequest(); val body = req.body.readUtf8()
        assertEquals("/api/voice/transcribe", req.path)
        assertTrue(req.getHeader("Content-Type")!!.startsWith("multipart/form-data"))
        assertEquals("Bearer A", req.getHeader("Authorization"))
        assertTrue(body.contains("name=\"language\"") && body.contains("ml"))
        assertTrue(body.contains("filename=\"speech.wav\"") && body.contains("RIFF"))
    }
    @Test fun autoLanguageIsOmittedSoProviderDetects() = runTest {
        api.enqueue(MockResponse().setBody("""{"text":"hello","provider":"openai"}"""))
        repo.transcribe(AudioQuality.encodeWav(ShortArray(16000), 16000), "auto")
        assertFalse(api.takeRequest().body.readUtf8().contains("name=\"language\""))
    }
    @Test fun notConfiguredSurfacesServerMessage() = runTest {
        api.enqueue(MockResponse().setResponseCode(503).setBody("""{"error":"No speech-to-text provider is configured","code":"stt_not_configured"}"""))
        val e = runCatching { repo.transcribe(ByteArray(10), null) }.exceptionOrNull() as ApiException
        assertEquals("stt_not_configured", e.code)
    }
}
