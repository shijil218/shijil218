package com.myai.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

data class Endpoints(val supabaseUrl: String, val anonKey: String, val apiUrl: String) {
    val configured get() = supabaseUrl.isNotBlank() && anonKey.isNotBlank()
}

sealed interface SignUpResult { data object SignedIn : SignUpResult; data object ConfirmEmail : SignUpResult }

/** Supabase Auth (GoTrue REST) + the MY AI backend API. Holds the session; refreshes it on 401. */
class Repository(
    private val ep: Endpoints,
    private val store: SessionStore,
    private val http: OkHttpClient = OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).build(),
) {
    private val _session = MutableStateFlow(store.load())
    val session: StateFlow<AuthSession?> = _session
    private val jsonType = "application/json".toMediaType()

    private suspend fun exec(req: Request): Pair<Int, String> = withContext(Dispatchers.IO) {
        try {
            http.newCall(req).execute().use { it.code to (it.body?.string() ?: "") }
        } catch (e: IOException) {
            throw ApiException(0, "Cannot reach the server. Check your connection.")
        }
    }

    private fun errorText(body: String, fallback: String): String = try {
        val o = Json.parseToJsonElement(body).jsonObject
        listOf("error_description", "msg", "message", "error").firstNotNullOfOrNull { o[it]?.jsonPrimitive?.contentOrNull } ?: fallback
    } catch (_: Exception) { fallback }

    // ───────── auth ─────────
    private suspend fun authCall(path: String, body: JsonObject): Pair<Int, String> =
        exec(Request.Builder().url("${ep.supabaseUrl.trimEnd('/')}/auth/v1/$path")
            .header("apikey", ep.anonKey).post(body.toString().toRequestBody(jsonType)).build())

    suspend fun signIn(email: String, password: String) {
        val (code, body) = authCall("token?grant_type=password", buildJsonObject { put("email", email); put("password", password) })
        if (code !in 200..299) throw ApiException(code, errorText(body, "Sign-in failed"))
        adopt(AppJson.decodeFromString(AuthSession.serializer(), body))
    }

    suspend fun signUp(email: String, password: String): SignUpResult {
        val (code, body) = authCall("signup", buildJsonObject { put("email", email); put("password", password) })
        if (code !in 200..299) throw ApiException(code, errorText(body, "Sign-up failed"))
        val hasSession = Json.parseToJsonElement(body).jsonObject.containsKey("access_token")
        if (!hasSession) return SignUpResult.ConfirmEmail
        adopt(AppJson.decodeFromString(AuthSession.serializer(), body))
        return SignUpResult.SignedIn
    }

    fun signOut() { store.clear(); _session.value = null }

    private fun adopt(s: AuthSession) { store.save(s); _session.value = s }

    private suspend fun refresh(stale: String): Boolean {
        val cur = _session.value ?: return false
        if (cur.accessToken != stale) return true // another call already refreshed
        val (code, body) = authCall("token?grant_type=refresh_token", buildJsonObject { put("refresh_token", cur.refreshToken) })
        if (code !in 200..299) { signOut(); return false }
        adopt(AppJson.decodeFromString(AuthSession.serializer(), body).let { it.copy(user = it.user ?: cur.user) })
        return true
    }

    // ───────── backend API ─────────
    private suspend fun api(method: String, path: String, json: String? = null): String {
        suspend fun once(): Pair<Int, String> {
            val token = _session.value?.accessToken ?: throw ApiException(401, "Not signed in")
            val b = Request.Builder().url("${ep.apiUrl.trimEnd('/')}/api$path").header("Authorization", "Bearer $token")
            b.method(method, json?.toRequestBody(jsonType) ?: if (method == "GET" || method == "DELETE") null else "{}".toRequestBody(jsonType))
            return exec(b.build())
        }
        val token = _session.value?.accessToken
        var (code, body) = once()
        if (code == 401 && token != null && refresh(token)) { val r = once(); code = r.first; body = r.second }
        if (code !in 200..299) throw ApiException(code, errorText(body, "Request failed ($code)"))
        return body
    }

    suspend fun conversations(query: String? = null): List<Conversation> {
        val q = if (query.isNullOrBlank()) "" else "?q=" + java.net.URLEncoder.encode(query, "UTF-8")
        return AppJson.decodeFromString(ConversationList.serializer(), api("GET", "/conversations$q")).conversations
    }
    suspend fun createConversation(): Conversation =
        AppJson.decodeFromString(ConversationOne.serializer(), api("POST", "/conversations", "{}")).conversation
    suspend fun conversation(id: String): ConversationWithMessages =
        AppJson.decodeFromString(ConversationWithMessages.serializer(), api("GET", "/conversations/$id"))
    suspend fun rename(id: String, title: String) {
        api("PATCH", "/conversations/$id", buildJsonObject { put("title", title) }.toString())
    }
    suspend fun delete(id: String) { api("DELETE", "/conversations/$id") }
    suspend fun send(id: String, content: String): SendResult =
        AppJson.decodeFromString(SendResult.serializer(), api("POST", "/conversations/$id/messages", buildJsonObject { put("content", content) }.toString()))
}
