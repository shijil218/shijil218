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
)

@Serializable data class ConversationList(val conversations: List<Conversation>)
@Serializable data class ConversationOne(val conversation: Conversation)
@Serializable data class ConversationWithMessages(val conversation: Conversation, val messages: List<Message>)
@Serializable data class SendResult(val message: Message, val conversation: Conversation)

class ApiException(val status: Int, message: String) : Exception(message)
