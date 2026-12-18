package com.myai.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

val AppJson = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }

@Serializable data class AuthUser(val id: String, val email: String? = null)

@Serializable
data class AuthSession(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String,
    val user: AuthUser? = null,
)

@Serializable
data class Conversation(
    val id: String,
    val title: String,
    @SerialName("is_private") val isPrivate: Boolean = false,
    @SerialName("updated_at") val updatedAt: String = "",
)

@Serializable
data class Message(
    val id: String,
    @SerialName("conversation_id") val conversationId: String,
    val role: String,
    val content: String,
    val provider: String? = null,
    val model: String? = null,
    @kotlinx.serialization.Transient val streaming: Boolean = false,
)

@Serializable data class ConversationList(val conversations: List<Conversation>)
@Serializable data class ConversationOne(val conversation: Conversation)
@Serializable data class ConversationWithMessages(val conversation: Conversation, val messages: List<Message>)
@Serializable data class SendResult(val message: Message, val conversation: Conversation)

class ApiException(val status: Int, message: String, val code: String? = null) : Exception(message)

// ───────── AI ─────────
@Serializable
data class AiProviderInfo(
    val id: String, val label: String, val configured: Boolean, val source: String? = null,
    @SerialName("key_hint") val keyHint: String? = null, @SerialName("base_url") val baseUrl: String? = null,
)
@Serializable data class AiProvidersResp(val providers: List<AiProviderInfo>, @SerialName("key_storage") val keyStorage: Boolean = false)
@Serializable data class FallbackEntry(val provider: String, val model: String)
@Serializable
data class AiSettings(
    val provider: String? = null, val model: String? = null, val temperature: Double = 0.7,
    @SerialName("max_tokens") val maxTokens: Int = 2048, @SerialName("system_prompt") val systemPrompt: String? = null,
    val fallback: List<FallbackEntry> = emptyList(),
)
@Serializable data class AiSettingsResp(val settings: AiSettings)
@Serializable data class ModelsResp(val models: List<String>)
@Serializable data class UsageModel(val provider: String, val model: String, val requests: Int, @SerialName("tokens_in") val tokensIn: Long, @SerialName("tokens_out") val tokensOut: Long)
@Serializable data class UsageDay(val date: String, val tokens: Long, val requests: Int)
@Serializable
data class Usage(
    val days: Int, val errors: Int, @SerialName("total_requests") val totalRequests: Int,
    @SerialName("total_tokens_in") val totalTokensIn: Long, @SerialName("total_tokens_out") val totalTokensOut: Long,
    val models: List<UsageModel>, val daily: List<UsageDay>,
)

sealed interface ChatEvent {
    data class Start(val userMessage: Message, val conversation: Conversation) : ChatEvent
    data class Model(val provider: String, val model: String) : ChatEvent
    data class Delta(val text: String) : ChatEvent
    data class Fallback(val from: String, val to: String, val reason: String) : ChatEvent
    data class Done(val message: Message) : ChatEvent
    data class Error(val error: String, val partial: Boolean) : ChatEvent
    data class Memory(val used: Int, val saved: MemoryNote?, val blocked: String?) : ChatEvent
}

// ───────── Voice ─────────
@Serializable
data class VoicePrefs(
    val mode: String = "female",
    @SerialName("cloned_profile_id") val clonedProfileId: String? = null,
    @SerialName("female_provider") val femaleProvider: String? = null, @SerialName("female_voice_id") val femaleVoiceId: String? = null,
    @SerialName("male_provider") val maleProvider: String? = null, @SerialName("male_voice_id") val maleVoiceId: String? = null,
    val speed: Double = 1.0, val pitch: Double = 0.0, val volume: Double = 1.0, val language: String = "auto",
    @SerialName("auto_play") val autoPlay: Boolean = true, @SerialName("hands_free") val handsFree: Boolean = false,
    @SerialName("push_to_talk") val pushToTalk: Boolean = false,
)
@Serializable data class VoicePrefsResp(val preferences: VoicePrefs)
@Serializable
data class VoiceProfile(
    val id: String, val provider: String, @SerialName("provider_voice_id") val providerVoiceId: String, val name: String,
    @SerialName("voice_type") val voiceType: String, val language: String = "en", val status: String = "ready",
    @SerialName("is_default") val isDefault: Boolean = false, @SerialName("consent_status") val consentStatus: String = "none",
)
@Serializable data class VoiceProfilesResp(val profiles: List<VoiceProfile>)
@Serializable data class VoiceProfileOne(val profile: VoiceProfile)
@Serializable data class LibraryVoice(val provider: String, val id: String, val name: String, val gender: String, val languages: List<String> = emptyList(), val category: String? = null)
@Serializable data class LibraryError(val provider: String, val error: String)
@Serializable
data class LibraryResp(
    val voices: List<LibraryVoice>, val errors: List<LibraryError> = emptyList(),
    @SerialName("language_support") val languageSupport: Map<String, String>? = null,
)
@Serializable data class VoiceCaps(val stt: Boolean = false, val clone: Boolean = false, val pitch: Boolean = false, val streaming: Boolean = false)
@Serializable data class VoiceProviderInfo(val id: String, val configured: Boolean, val enabled: Boolean = true, val capabilities: VoiceCaps = VoiceCaps(), val languages: Map<String, String> = emptyMap())
@Serializable data class VoiceProvidersResp(val providers: List<VoiceProviderInfo>)
@Serializable data class ConsentStatement(val version: String, val text: String)

class SpokenAudio(val bytes: ByteArray, val provider: String, val language: String, val support: String, val fallback: String)

@Serializable data class Transcript(val text: String = "", val language: String? = null, val provider: String = "", val support: String? = null)

// ───────── Memory ─────────
@Serializable data class MemoryNote(
    val id: String, val content: String, val category: String = "other", val pinned: Boolean = false, val source: String = "user",
    @SerialName("updated_at") val updatedAt: String = "",
)
@Serializable data class MemoryList(val memories: List<MemoryNote> = emptyList(), val enabled: Boolean = true, @SerialName("auto_save") val autoSave: Boolean = true, val limit: Int = 200)
@Serializable data class MemoryOne(val memory: MemoryNote, val duplicate: Boolean = false)

// ───────── Devices / profile ─────────
@Serializable data class Device(val id: String, val name: String, val platform: String = "other",
    @SerialName("last_seen_at") val lastSeenAt: String = "", @SerialName("created_at") val createdAt: String = "")
@Serializable data class DevicesResp(val devices: List<Device> = emptyList())
@Serializable data class DeviceOne(val device: Device)
@Serializable data class SignOutOthersResp(val removed: Int = 0)
@Serializable data class ProfileLite(val theme: String = "system")
@Serializable data class MeResp(val profile: ProfileLite = ProfileLite())
