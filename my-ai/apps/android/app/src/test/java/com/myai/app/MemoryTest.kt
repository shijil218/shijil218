package com.myai.app

import com.myai.app.data.*
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class MemoryTest {
    private lateinit var auth: MockWebServer; private lateinit var api: MockWebServer; private lateinit var repo: Repository
    @Before fun up() {
        auth = MockWebServer().also { it.start() }; api = MockWebServer().also { it.start() }
        repo = Repository(Endpoints(auth.url("/").toString(), "anon", api.url("/").toString()), MemorySessionStore().also { it.save(AuthSession("A", "R", AuthUser("u1", "a@b.c"))) })
    }
    @After fun down() { auth.shutdown(); api.shutdown() }

    @Test fun listsNotesAndFlags() = runTest {
        api.enqueue(MockResponse().setBody("""{"memories":[{"id":"1","content":"I am vegetarian","category":"preference","pinned":true,"source":"chat_request","updated_at":"2026-01-01"}],"enabled":true,"auto_save":false,"limit":200}"""))
        val r = repo.memories()
        assertEquals("I am vegetarian", r.memories[0].content); assertTrue(r.memories[0].pinned); assertFalse(r.autoSave)
        assertEquals("/api/memory", api.takeRequest().path)
    }
    @Test fun addFromMessageSendsSourceAndConversation() = runTest {
        api.enqueue(MockResponse().setResponseCode(201).setBody("""{"memory":{"id":"2","content":"x"}}"""))
        repo.addMemory("x", fromMessage = true, conversationId = "c-1")
        val b = api.takeRequest().body.readUtf8()
        assertTrue(b.contains("\"source\":\"chat_message\"") && b.contains("\"source_conversation_id\":\"c-1\""))
    }
    @Test fun duplicateIsReported() = runTest {
        api.enqueue(MockResponse().setBody("""{"memory":{"id":"2","content":"x"},"duplicate":true}"""))
        assertTrue(repo.addMemory("x").duplicate)
    }
    @Test fun secretRefusalSurfacesServerMessage() = runTest {
        api.enqueue(MockResponse().setResponseCode(422).setBody("""{"error":"That looks like a password.","code":"sensitive_content"}"""))
        val e = runCatching { repo.addMemory("password is x") }.exceptionOrNull() as ApiException
        assertEquals("sensitive_content", e.code)
    }
    @Test fun patchPinDeleteAndDeleteAllUseTheRightRoutes() = runTest {
        repeat(3) { api.enqueue(MockResponse().setResponseCode(200).setBody("{}")) }
        repo.updateMemory("m1", buildJsonObject { put("pinned", true) }); repo.deleteMemory("m1"); repo.deleteAllMemories()
        assertEquals("PATCH /api/memory/m1", api.takeRequest().let { "${it.method} ${it.path}" })
        assertEquals("DELETE /api/memory/m1", api.takeRequest().let { "${it.method} ${it.path}" })
        assertEquals("DELETE /api/memory?confirm=all", api.takeRequest().let { "${it.method} ${it.path}" })
    }
    @Test fun chatStreamsMemoryEventAndCanOptOut() = runTest {
        val sse = "event: memory\ndata: {\"used\":2,\"saved\":{\"id\":\"9\",\"content\":\"my cat is Mia\"}}\n\n" +
            "event: memory\ndata: {\"used\":0,\"blocked\":\"That looks like a password, so I did not save it.\"}\n\n"
        api.enqueue(MockResponse().setHeader("Content-Type", "text/event-stream").setBody(sse))
        val got = ArrayList<ChatEvent.Memory>()
        repo.streamChat("c1", "hi", useMemory = false) { if (it is ChatEvent.Memory) got.add(it) }
        assertEquals(2, got[0].used); assertEquals("my cat is Mia", got[0].saved?.content)
        assertTrue(got[1].blocked!!.contains("password")); assertNull(got[1].saved)
        assertTrue(api.takeRequest().body.readUtf8().contains("\"memory\":false"))
    }
}
