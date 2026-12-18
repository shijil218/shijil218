package com.myai.app

import com.myai.app.data.*
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class RepositoryTest {
    private lateinit var auth: MockWebServer
    private lateinit var api: MockWebServer
    private lateinit var store: MemorySessionStore
    private lateinit var repo: Repository

    @Before fun setUp() {
        auth = MockWebServer().also { it.start() }; api = MockWebServer().also { it.start() }
        store = MemorySessionStore()
        repo = Repository(Endpoints(auth.url("/").toString(), "anon", api.url("/").toString()), store)
    }
    @After fun tearDown() { auth.shutdown(); api.shutdown() }

    private fun session(a: String, r: String) = """{"access_token":"$a","refresh_token":"$r","user":{"id":"u1","email":"a@b.c"}}"""

    @Test fun signInStoresSession() = runTest {
        auth.enqueue(MockResponse().setBody(session("A1", "R1")))
        repo.signIn("a@b.c", "password1")
        assertEquals("A1", store.load()?.accessToken)
        assertEquals("anon", auth.takeRequest().getHeader("apikey"))
    }

    @Test fun signInErrorSurfacesMessage() = runTest {
        auth.enqueue(MockResponse().setResponseCode(400).setBody("""{"error_description":"Invalid login credentials"}"""))
        val e = runCatching { repo.signIn("a@b.c", "bad") }.exceptionOrNull() as ApiException
        assertEquals("Invalid login credentials", e.message)
        assertNull(store.load())
    }

    @Test fun signUpWithoutSessionAsksToConfirmEmail() = runTest {
        auth.enqueue(MockResponse().setBody("""{"id":"u1","email":"a@b.c"}"""))
        assertEquals(SignUpResult.ConfirmEmail, repo.signUp("a@b.c", "password1"))
    }

    @Test fun refreshesOn401AndRetries() = runTest {
        auth.enqueue(MockResponse().setBody(session("A1", "R1")))
        repo.signIn("a@b.c", "password1")
        api.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"Invalid or expired token"}"""))
        auth.enqueue(MockResponse().setBody(session("A2", "R2")))
        api.enqueue(MockResponse().setBody("""{"conversations":[{"id":"c1","title":"Hi"}]}"""))
        val list = repo.conversations()
        assertEquals("Hi", list.single().title)
        assertEquals("Bearer A1", api.takeRequest().getHeader("Authorization"))
        assertEquals("Bearer A2", api.takeRequest().getHeader("Authorization"))
    }

    @Test fun failedRefreshSignsOut() = runTest {
        auth.enqueue(MockResponse().setBody(session("A1", "R1")))
        repo.signIn("a@b.c", "password1")
        api.enqueue(MockResponse().setResponseCode(401).setBody("{}"))
        auth.enqueue(MockResponse().setResponseCode(400).setBody("{}"))
        assertTrue(runCatching { repo.conversations() }.isFailure)
        assertNull(repo.session.value)
    }
}

class StreamingTest {
    private lateinit var auth: MockWebServer
    private lateinit var api: MockWebServer
    private lateinit var repo: Repository

    @Before fun setUp() {
        auth = MockWebServer().also { it.start() }; api = MockWebServer().also { it.start() }
        val store = MemorySessionStore().also { it.save(AuthSession("A1", "R1", AuthUser("u1", "a@b.c"))) }
        repo = Repository(Endpoints(auth.url("/").toString(), "anon", api.url("/").toString()), store)
    }
    @After fun tearDown() { auth.shutdown(); api.shutdown() }

    private val sse = "event: start\ndata: {\"user_message\":{\"id\":\"m1\",\"conversation_id\":\"c1\",\"role\":\"user\",\"content\":\"hi\"},\"conversation\":{\"id\":\"c1\",\"title\":\"hi\"}}\n\n" +
        "event: model\ndata: {\"provider\":\"anthropic\",\"model\":\"claude-x\"}\n\n" +
        "event: delta\ndata: {\"text\":\"നമ\"}\n\nevent: delta\ndata: {\"text\":\"സ്കാരം\"}\n\n" +
        "event: done\ndata: {\"message\":{\"id\":\"m2\",\"conversation_id\":\"c1\",\"role\":\"assistant\",\"content\":\"നമസ്കാരം\",\"provider\":\"anthropic\",\"model\":\"claude-x\"}}\n\n"

    @Test fun streamsEventsInOrder() = kotlinx.coroutines.test.runTest {
        api.enqueue(MockResponse().setHeader("Content-Type", "text/event-stream").setBody(sse))
        val events = ArrayList<ChatEvent>()
        repo.streamChat("c1", "hi") { events.add(it) }
        assertEquals(listOf("Start", "Model", "Delta", "Delta", "Done"), events.map { it::class.simpleName })
        assertEquals("നമസ്കാരം", events.filterIsInstance<ChatEvent.Delta>().joinToString("") { it.text })
        assertEquals("claude-x", (events.last() as ChatEvent.Done).message.model)
        assertEquals("Bearer A1", api.takeRequest().getHeader("Authorization"))
    }

    @Test fun surfacesSetupErrorsBeforeStreaming() = kotlinx.coroutines.test.runTest {
        api.enqueue(MockResponse().setResponseCode(503).setBody("""{"error":"No AI provider is ready.","code":"no_ai_provider"}"""))
        val e = runCatching { repo.streamChat("c1", "hi") {} }.exceptionOrNull() as ApiException
        assertEquals("no_ai_provider", e.code); assertEquals(503, e.status)
    }

    @Test fun refreshesTokenOn401ThenStreams() = kotlinx.coroutines.test.runTest {
        api.enqueue(MockResponse().setResponseCode(401).setBody("{}"))
        auth.enqueue(MockResponse().setBody("""{"access_token":"A2","refresh_token":"R2"}"""))
        api.enqueue(MockResponse().setBody(sse))
        val events = ArrayList<ChatEvent>()
        repo.streamChat("c1", "hi") { events.add(it) }
        assertTrue(events.last() is ChatEvent.Done)
        api.takeRequest(); assertEquals("Bearer A2", api.takeRequest().getHeader("Authorization"))
    }

    @Test fun midStreamErrorEventIsReported() = kotlinx.coroutines.test.runTest {
        api.enqueue(MockResponse().setBody("event: error\ndata: {\"error\":\"boom\",\"partial\":true}\n\n"))
        val events = ArrayList<ChatEvent>(); repo.streamChat("c1", "x") { events.add(it) }
        assertEquals(ChatEvent.Error("boom", true), events.single())
    }

    @Test fun speakReturnsAudioAndMetadata() = kotlinx.coroutines.test.runTest {
        api.enqueue(MockResponse().setHeader("X-Voice-Provider", "google").setHeader("X-Voice-Fallback", "elevenlabs does not support \"ml\"").setBody(okio.Buffer().write(byteArrayOf(1, 2, 3))))
        val a = repo.speak("നമസ്കാരം")
        assertArrayEquals(byteArrayOf(1, 2, 3), a.bytes); assertEquals("google", a.provider); assertTrue(a.fallback.contains("does not support"))
    }

    @Test fun patchOfSendsExplicitNullsAndFallbackList() {
        val j = patchOf("provider" to null, "temperature" to 0.5, "fallback" to listOf("openai" to "gpt-x")).toString()
        assertTrue(j, j.contains("\"provider\":null")); assertTrue(j.contains("\"model\":\"gpt-x\""))
    }
}
