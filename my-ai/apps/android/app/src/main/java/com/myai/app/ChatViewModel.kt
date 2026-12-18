package com.myai.app

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.myai.app.data.*
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class UiState(
    val conversations: List<Conversation> = emptyList(),
    val query: String = "",
    val activeId: String? = null,
    val title: String = "New chat",
    val messages: List<Message> = emptyList(),
    val sending: Boolean = false,
    val error: String? = null,
)

class ChatViewModel(app: Application) : AndroidViewModel(app) {
    val endpoints = Endpoints(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_ANON_KEY, BuildConfig.API_URL)
    val repo = Repository(endpoints, EncryptedSessionStore(app))
    val session = repo.session

    private val _ui = MutableStateFlow(UiState())
    val ui: StateFlow<UiState> = _ui
    private var searchJob: Job? = null

    private fun <T> guarded(onErr: (String) -> Unit = { m -> _ui.update { it.copy(error = m) } }, block: suspend () -> T) =
        viewModelScope.launch { try { block() } catch (e: ApiException) { onErr(e.message ?: "Error") } catch (e: Exception) { onErr("Unexpected error") } }

    fun refreshList() = guarded { _ui.update { it.copy(conversations = repo.conversations(it.query), error = null) } }

    fun onQuery(q: String) {
        _ui.update { it.copy(query = q) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch { delay(250); refreshList() }
    }

    fun newChat() = _ui.update { it.copy(activeId = null, title = "New chat", messages = emptyList(), error = null) }

    fun open(id: String) {
        _ui.update { it.copy(activeId = id, messages = emptyList(), error = null) }
        guarded { val r = repo.conversation(id); _ui.update { s -> if (s.activeId == id) s.copy(messages = r.messages, title = r.conversation.title) else s } }
    }

    fun rename(id: String, title: String) = guarded { repo.rename(id, title.trim()); refreshList(); if (_ui.value.activeId == id) _ui.update { it.copy(title = title.trim()) } }

    fun delete(id: String) = guarded { repo.delete(id); if (_ui.value.activeId == id) newChat(); refreshList() }

    fun send(text: String) {
        if (text.isBlank() || _ui.value.sending) return
        _ui.update { it.copy(sending = true, error = null) }
        guarded(onErr = { m -> _ui.update { it.copy(error = m, sending = false) } }) {
            val id = _ui.value.activeId ?: repo.createConversation().id
            val r = repo.send(id, text.trim())
            _ui.update { it.copy(activeId = id, messages = (if (it.activeId == id) it.messages else emptyList()) + r.message, title = r.conversation.title, sending = false) }
            refreshList()
        }
    }

    fun signIn(email: String, pw: String, onError: (String) -> Unit) = guarded(onErr = onError) { repo.signIn(email, pw) }
    fun signUp(email: String, pw: String, onResult: (SignUpResult) -> Unit, onError: (String) -> Unit) =
        guarded(onErr = onError) { onResult(repo.signUp(email, pw)) }
    fun signOut() { repo.signOut(); _ui.value = UiState() }
}
