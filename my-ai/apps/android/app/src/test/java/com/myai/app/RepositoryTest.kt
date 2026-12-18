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
