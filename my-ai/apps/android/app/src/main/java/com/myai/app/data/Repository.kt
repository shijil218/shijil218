package com.myai.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class Endpoints(val supabaseUrl: String, val anonKey: String, val apiUrl: String) {
    val configured get() = supabaseUrl.isNotBlank() && anonKey.isNotBlank()
}

sealed interface SignUpResult { data object SignedIn : SignUpResult; data object ConfirmEmail : SignUpResult }

class RawResponse(val code: Int, val bytes: ByteArray, val headers: Map<String, String>) { val text get() = bytes.toString(Charsets.UTF_8) }
class SampleFile(val name: String, val mime: String, val bytes: ByteArray)

/** Supabase Auth (GoTrue REST) + the MY AI backend API. Holds the session; refreshes it on 401. */
class Repository(
    private val ep: Endpoints,
    private val store: SessionStore,
    private val http: OkHttpClient = OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).build(),
) {
    private val _session = MutableStateFlow(store.load())
    val session: StateFlow<AuthSession?> = _session
    private val jsonType = "application/json".toMediaType()
    /** Streaming replies can run for minutes: no overall call timeout, generous read timeout. */
    private val streamHttp = http.newBuilder().callTimeout(0, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS).build()

    private suspend fun exec(req: Request, client: OkHttpClient = http): RawResponse = withContext(Dispatchers.IO) {
        try {
            client.newCall(req).execute().use { r ->
                RawResponse(r.code, r.body?.bytes() ?: ByteArray(0), r.headers.names().associateWith { r.header(it) ?: "" })
            }
        } catch (e: IOException) {
            throw ApiException(0, "Cannot reach the server. Check your connection.")
        }
    }

    private fun parseError(body: String, fallback: String): Pair<String, String?> = try {
        val o = Json.parseToJsonElement(body).jsonObject
        val msg = listOf("error_description", "msg", "message", "error").firstNotNullOfOrNull { o[it]?.jsonPrimitive?.contentOrNull } ?: fallback
        msg to o["code"]?.jsonPrimitive?.contentOrNull
    } catch (_: Exception) { fallback to null }
    private fun errorText(body: String, fallback: String) = parseError(body, fallback).first

    // ───────── auth ─────────
    private suspend fun authCall(path: String, body: JsonObject): RawResponse =
        exec(Request.Builder().url("${ep.supabaseUrl.trimEnd('/')}/auth/v1/$path")
            .header("apikey", ep.anonKey).post(body.toString().toRequestBody(jsonType)).build())

    suspend fun signIn(email: String, password: String) {
        val r = authCall("token?grant_type=password", buildJsonObject { put("email", email); put("password", password) })
        if (r.code !in 200..299) throw ApiException(r.code, errorText(r.text, "Sign-in failed"))
        adopt(AppJson.decodeFromString(AuthSession.serializer(), r.text))
    }

    suspend fun signUp(email: String, password: String): SignUpResult {
        val r = authCall("signup", buildJsonObject { put("email", email); put("password", password) })
        if (r.code !in 200..299) throw ApiException(r.code, errorText(r.text, "Sign-up failed"))
        val hasSession = Json.parseToJsonElement(r.text).jsonObject.containsKey("access_token")
        if (!hasSession) return SignUpResult.ConfirmEmail
        adopt(AppJson.decodeFromString(AuthSession.serializer(), r.text))
        return SignUpResult.SignedIn
    }

    fun signOut() { store.clear(); _session.value = null }
    private fun adopt(s: AuthSession) { store.save(s); _session.value = s }

    private suspend fun refresh(stale: String): Boolean {
        val cur = _session.value ?: return false
        if (cur.accessToken != stale) return true // another call already refreshed
        val r = authCall("token?grant_type=refresh_token", buildJsonObject { put("refresh_token", cur.refreshToken) })
        if (r.code !in 200..299) { signOut(); return false }
        adopt(AppJson.decodeFromString(AuthSession.serializer(), r.text).let { it.copy(user = it.user ?: cur.user) })
        return true
    }

    // ───────── backend API (with one transparent token refresh) ─────────
    private fun build(method: String, path: String, body: RequestBody?, token: String): Request {
        val b = Request.Builder().url("${ep.apiUrl.trimEnd('/')}/api$path").header("Authorization", "Bearer $token")
        b.method(method, body ?: if (method == "GET" || method == "DELETE") null else "{}".toRequestBody(jsonType))
        return b.build()
    }

    private suspend fun call(method: String, path: String, body: RequestBody? = null, client: OkHttpClient = http): RawResponse {
        val token = _session.value?.accessToken ?: throw ApiException(401, "Not signed in")
        var r = exec(build(method, path, body, token), client)
        if (r.code == 401 && refresh(token)) r = exec(build(method, path, body, _session.value!!.accessToken), client)
        if (r.code !in 200..299) { val (m, c) = parseError(r.text, "Request failed (${r.code})"); throw ApiException(r.code, m, c) }
        return r
    }
    private suspend fun api(method: String, path: String, json: String? = null): String = call(method, path, json?.toRequestBody(jsonType)).text

    // ───────── conversations ─────────
    suspend fun conversations(query: String? = null): List<Conversation> {
        val q = if (query.isNullOrBlank()) "" else "?q=" + URLEncoder.encode(query, "UTF-8")
        return AppJson.decodeFromString(ConversationList.serializer(), api("GET", "/conversations$q")).conversations
    }
    suspend fun createConversation(): Conversation =
        AppJson.decodeFromString(ConversationOne.serializer(), api("POST", "/conversations", "{}")).conversation
    suspend fun conversation(id: String): ConversationWithMessages =
        AppJson.decodeFromString(ConversationWithMessages.serializer(), api("GET", "/conversations/$id"))
    suspend fun rename(id: String, title: String) { api("PATCH", "/conversations/$id", buildJsonObject { put("title", title) }.toString()) }
    suspend fun delete(id: String) { api("DELETE", "/conversations/$id") }

    /**
     * Streams an AI reply (SSE). Cancelling the calling coroutine cancels the HTTP call; the server then
     * aborts the model request and keeps the partial reply.
     */
    suspend fun streamChat(id: String, content: String, useMemory: Boolean = true, onEvent: (ChatEvent) -> Unit) {
        val bodyJson = buildJsonObject { put("content", content); if (!useMemory) put("memory", false) }.toString().toRequestBody(jsonType)
        withContext(Dispatchers.IO) {
            val job = currentCoroutineContext()[Job]
            var token = _session.value?.accessToken ?: throw ApiException(401, "Not signed in")
            var attempt = 0
            while (true) {
                val call = streamHttp.newCall(build("POST", "/conversations/$id/chat", bodyJson, token))
                job?.invokeOnCompletion { if (it != null) call.cancel() }
                val resp = try { call.execute() } catch (e: IOException) {
                    currentCoroutineContext().ensureActive()
                    throw ApiException(0, "Cannot reach the server. Check your connection.")
                }
                resp.use { r ->
                    if (r.code == 401 && attempt++ == 0 && refresh(token)) { token = _session.value!!.accessToken; return@use }
                    if (!r.isSuccessful) { val (m, c) = parseError(r.body?.string() ?: "", "Request failed (${r.code})"); throw ApiException(r.code, m, c) }
                    val src = r.body!!.source()
                    val parser = SseParser()
                    try {
                        while (true) {
                            val line = src.readUtf8Line() ?: break
                            parser.pushLine(line)?.let { dispatch(it, onEvent) }
                        }
                        parser.finish()?.let { dispatch(it, onEvent) }
                    } catch (e: IOException) {
                        currentCoroutineContext().ensureActive() // cancelled by user: not an error
                        throw ApiException(0, "Connection lost while streaming.")
                    }
                    return@withContext
                }
            }
        }
    }

    private fun dispatch(e: SseEvent, on: (ChatEvent) -> Unit) {
        val o = try { Json.parseToJsonElement(e.data).jsonObject } catch (_: Exception) { return }
        fun s(k: String) = o[k]?.jsonPrimitive?.contentOrNull ?: ""
        when (e.event) {
            "start" -> on(ChatEvent.Start(AppJson.decodeFromJsonElement(Message.serializer(), o["user_message"]!!), AppJson.decodeFromJsonElement(Conversation.serializer(), o["conversation"]!!)))
            "model" -> on(ChatEvent.Model(s("provider"), s("model")))
            "delta" -> on(ChatEvent.Delta(s("text")))
            "fallback" -> on(ChatEvent.Fallback(s("from"), s("to"), s("reason")))
            "done" -> on(ChatEvent.Done(AppJson.decodeFromJsonElement(Message.serializer(), o["message"]!!)))
            "memory" -> on(ChatEvent.Memory(o["used"]?.jsonPrimitive?.intOrNull ?: 0,
                o["saved"]?.takeIf { it is JsonObject }?.let { AppJson.decodeFromJsonElement(MemoryNote.serializer(), it) }, o["blocked"]?.jsonPrimitive?.contentOrNull))
            "error" -> on(ChatEvent.Error(s("error"), o["partial"]?.jsonPrimitive?.booleanOrNull ?: false))
        }
    }

    // ───────── devices & profile ─────────
    fun deviceId(): String? = store.deviceId()
    suspend fun devices() = AppJson.decodeFromString(DevicesResp.serializer(), api("GET", "/devices")).devices
    /** Idempotent: refreshes this device's "last seen", or (re)creates it if the server no longer knows the saved id. */
    suspend fun registerDevice(name: String) {
        val saved = store.deviceId()
        val r = AppJson.decodeFromString(DeviceOne.serializer(), api("POST", "/devices/register", buildJsonObject {
            saved?.let { put("id", it) }; put("name", name); put("platform", "android") }.toString()))
        if (r.device.id != saved) store.saveDeviceId(r.device.id)
    }
    suspend fun renameDevice(id: String, name: String) { api("PATCH", "/devices/$id", buildJsonObject { put("name", name) }.toString()) }
    suspend fun removeDevice(id: String) { api("DELETE", "/devices/$id") }
    suspend fun signOutOthers(): Int = AppJson.decodeFromString(SignOutOthersResp.serializer(),
        api("POST", "/devices/sign-out-others", buildJsonObject { store.deviceId()?.let { put("keep_device_id", it) } }.toString())).removed
    suspend fun theme(): String = AppJson.decodeFromString(MeResp.serializer(), api("GET", "/me")).profile.theme

    // ───────── memory ─────────
    suspend fun memories() = AppJson.decodeFromString(MemoryList.serializer(), api("GET", "/memory"))
    suspend fun addMemory(content: String, category: String = "other", fromMessage: Boolean = false, conversationId: String? = null) =
        AppJson.decodeFromString(MemoryOne.serializer(), api("POST", "/memory", buildJsonObject {
            put("content", content); put("category", category)
            if (fromMessage) { put("source", "chat_message"); conversationId?.let { put("source_conversation_id", it) } }
        }.toString()))
    suspend fun updateMemory(id: String, patch: JsonObject) { api("PATCH", "/memory/$id", patch.toString()) }
    suspend fun deleteMemory(id: String) { api("DELETE", "/memory/$id") }
    suspend fun deleteAllMemories() { api("DELETE", "/memory?confirm=all") }
    suspend fun saveProfileFlags(patch: JsonObject) { api("PATCH", "/me", patch.toString()) }

    // ───────── AI settings ─────────
    suspend fun aiProviders() = AppJson.decodeFromString(AiProvidersResp.serializer(), api("GET", "/ai/providers"))
    suspend fun aiModels(provider: String) = AppJson.decodeFromString(ModelsResp.serializer(), api("GET", "/ai/models?provider=$provider")).models
    suspend fun aiSettings() = AppJson.decodeFromString(AiSettingsResp.serializer(), api("GET", "/ai/settings")).settings
    suspend fun saveAiSettings(patch: JsonObject) = AppJson.decodeFromString(AiSettingsResp.serializer(), api("PUT", "/ai/settings", patch.toString())).settings
    suspend fun saveAiKey(provider: String, apiKey: String?, baseUrl: String?) {
        api("PUT", "/ai/keys/$provider", buildJsonObject { apiKey?.let { put("api_key", it) }; baseUrl?.let { put("base_url", it) } }.toString())
    }
    suspend fun deleteAiKey(provider: String) { api("DELETE", "/ai/keys/$provider") }
    suspend fun usage(days: Int = 30) = AppJson.decodeFromString(Usage.serializer(), api("GET", "/ai/usage?days=$days"))

    // ───────── voice ─────────
    suspend fun voicePrefs() = AppJson.decodeFromString(VoicePrefsResp.serializer(), api("GET", "/voice/preferences")).preferences
    suspend fun saveVoicePrefs(patch: JsonObject) = AppJson.decodeFromString(VoicePrefsResp.serializer(), api("PUT", "/voice/preferences", patch.toString())).preferences
    suspend fun voiceProfiles() = AppJson.decodeFromString(VoiceProfilesResp.serializer(), api("GET", "/voice/profiles")).profiles
    suspend fun voiceProviders() = AppJson.decodeFromString(VoiceProvidersResp.serializer(), api("GET", "/voice/providers")).providers
    suspend fun voiceLibrary(gender: String, language: String) =
        AppJson.decodeFromString(LibraryResp.serializer(), api("GET", "/voice/library?gender=$gender&language=$language"))
    suspend fun consentStatement() = AppJson.decodeFromString(ConsentStatement.serializer(), api("GET", "/voice/consent-statement"))
    suspend fun setDefaultVoice(id: String) { api("POST", "/voice/profiles/$id/default") }
    suspend fun deleteVoice(id: String) { api("DELETE", "/voice/profiles/$id") }

    private fun audio(r: RawResponse) = SpokenAudio(r.bytes, r.headers.entries.firstOrNull { it.key.equals("x-voice-provider", true) }?.value ?: "",
        r.headers.entries.firstOrNull { it.key.equals("x-voice-language", true) }?.value ?: "",
        r.headers.entries.firstOrNull { it.key.equals("x-voice-support", true) }?.value ?: "",
        r.headers.entries.firstOrNull { it.key.equals("x-voice-fallback", true) }?.value ?: "")
    suspend fun speak(text: String): SpokenAudio =
        audio(call("POST", "/voice/tts", buildJsonObject { put("text", text); put("purpose", "read_aloud") }.toString().toRequestBody(jsonType)))
    suspend fun previewVoice(provider: String, voiceId: String, language: String): SpokenAudio =
        audio(call("POST", "/voice/preview", buildJsonObject { put("provider", provider); put("voice_id", voiceId); put("language", language) }.toString().toRequestBody(jsonType)))

    /** Speech-to-text. The recording is sent for transcription only; the server neither stores nor logs it. */
    suspend fun transcribe(wav: ByteArray, language: String?): Transcript {
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
        if (!language.isNullOrBlank() && language != "auto") form.addFormDataPart("language", language)
        form.addFormDataPart("audio", "speech.wav", wav.toRequestBody("audio/wav".toMediaType()))
        val long = http.newBuilder().callTimeout(60, TimeUnit.SECONDS).build()
        return AppJson.decodeFromString(Transcript.serializer(), call("POST", "/voice/transcribe", form.build(), long).text)
    }

    /** Success is returned only after the backend confirms the provider created the voice. */
    suspend fun cloneVoice(name: String, provider: String, language: String, consentVersion: String, own: Boolean,
                           subject: String?, authNote: String?, samples: List<SampleFile>): VoiceProfile {
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("name", name).addFormDataPart("provider", provider).addFormDataPart("language", language)
            .addFormDataPart("statement_version", consentVersion)
            .addFormDataPart("attests_own_voice", own.toString()).addFormDataPart("attests_authorization", (!own).toString())
        if (!own) { form.addFormDataPart("subject_name", subject.orEmpty()); form.addFormDataPart("authorization_note", authNote.orEmpty()) }
        samples.forEach { form.addFormDataPart("samples", it.name, it.bytes.toRequestBody(it.mime.toMediaType())) }
        val long = http.newBuilder().callTimeout(120, TimeUnit.SECONDS).build()
        return AppJson.decodeFromString(VoiceProfileOne.serializer(), call("POST", "/voice/clones", form.build(), long).text).profile
    }
}

/** Builds a JSON patch; a null value is sent as explicit JSON null (to clear a field). */
fun patchOf(vararg pairs: Pair<String, Any?>): JsonObject = buildJsonObject {
    pairs.forEach { (k, v) ->
        val e: JsonElement = when (v) { null -> JsonNull; is Boolean -> JsonPrimitive(v); is Number -> JsonPrimitive(v); is String -> JsonPrimitive(v)
            is List<*> -> kotlinx.serialization.json.JsonArray(v.map { x -> val m = x as Pair<*, *>; buildJsonObject { put("provider", m.first as String); put("model", m.second as String) } })
            else -> error("unsupported") }
        put(k, e)
    }
}
