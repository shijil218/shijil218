package com.myai.app

import com.myai.app.data.*
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class SyncLogicTest {
    private fun m(id: String) = Message(id, "c", "user", id)
    @Test fun detectsNewMessageFromAnotherDevice() = assertTrue(conversationChanged(listOf(m("1"), m("2")), listOf(m("1"), m("2"), m("3"))))
    @Test fun stableWhenUnchanged() = assertFalse(conversationChanged(listOf(m("1"), m("2")), listOf(m("1"), m("2"))))
    @Test fun ignoresInFlightTempMessages() = assertFalse(conversationChanged(listOf(m("1"), m("pending-user"), m("streaming-reply")), listOf(m("1"))))
    @Test fun detectsReplacedMessage() = assertTrue(conversationChanged(listOf(m("1"), m("2")), listOf(m("1"), m("9"))))
    @Test fun deviceLabelAvoidsDuplicatedManufacturer() {
        assertEquals("Google Pixel 8", deviceLabel("Google", "Pixel 8"))
        assertEquals("Samsung SM-S918B", deviceLabel("samsung", "SM-S918B"))
        assertEquals("Samsung Galaxy S23", deviceLabel("Samsung", "Samsung Galaxy S23"))
        assertEquals("Android device", deviceLabel("", ""))
    }
}

class DevicesRepoTest {
    private lateinit var auth: MockWebServer; private lateinit var api: MockWebServer; private lateinit var repo: Repository; private lateinit var store: MemorySessionStore
    @Before fun up() {
        auth = MockWebServer().also { it.start() }; api = MockWebServer().also { it.start() }
        store = MemorySessionStore().also { it.save(AuthSession("A", "R", AuthUser("u1", "a@b.c"))) }
        repo = Repository(Endpoints(auth.url("/").toString(), "anon", api.url("/").toString()), store)
    }
    @After fun down() { auth.shutdown(); api.shutdown() }

    @Test fun firstRegistrationSendsNoIdAndStoresTheServerOne() = runTest {
        api.enqueue(MockResponse().setResponseCode(201).setBody("""{"device":{"id":"d-1","name":"Google Pixel 8","platform":"android"}}"""))
        repo.registerDevice("Google Pixel 8")
        val b = api.takeRequest().body.readUtf8()
        assertFalse(b.contains("\"id\"")); assertTrue(b.contains("\"platform\":\"android\""))
        assertEquals("d-1", store.deviceId())
    }
    @Test fun laterRegistrationSendsSavedIdAndAdoptsANewOneIfServerForgot() = runTest {
        store.saveDeviceId("old")
        api.enqueue(MockResponse().setBody("""{"device":{"id":"new-id","name":"x","platform":"android"}}"""))
        repo.registerDevice("x")
        assertTrue(api.takeRequest().body.readUtf8().contains("\"id\":\"old\""))
        assertEquals("new-id", store.deviceId())
    }
    @Test fun signOutOthersKeepsThisDeviceAndReturnsCount() = runTest {
        store.saveDeviceId("me")
        api.enqueue(MockResponse().setBody("""{"ok":true,"removed":2}"""))
        assertEquals(2, repo.signOutOthers())
        val r = api.takeRequest(); assertEquals("/api/devices/sign-out-others", r.path); assertTrue(r.body.readUtf8().contains("\"keep_device_id\":\"me\""))
    }
    @Test fun serverWithoutServiceRoleSurfacesItsMessage() = runTest {
        api.enqueue(MockResponse().setResponseCode(501).setBody("""{"error":"Signing out other devices needs SUPABASE_SERVICE_ROLE_KEY","code":"sessions_unavailable"}"""))
        val e = runCatching { repo.signOutOthers() }.exceptionOrNull() as ApiException
        assertEquals("sessions_unavailable", e.code)
    }
    @Test fun themeComesFromTheAccount() = runTest {
        api.enqueue(MockResponse().setBody("""{"user":{"id":"u1"},"profile":{"theme":"dark","id":"u1"}}"""))
        assertEquals("dark", repo.theme())
    }
    @Test fun listAndRemove() = runTest {
        api.enqueue(MockResponse().setBody("""{"devices":[{"id":"a","name":"A","platform":"web","last_seen_at":"2026-01-01T00:00:00Z","created_at":"2026-01-01T00:00:00Z"}]}"""))
        api.enqueue(MockResponse().setResponseCode(204))
        assertEquals("A", repo.devices()[0].name); repo.removeDevice("a")
        api.takeRequest(); assertEquals("DELETE /api/devices/a", api.takeRequest().let { "${it.method} ${it.path}" })
    }
}
