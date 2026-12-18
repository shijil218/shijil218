package com.myai.app

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.myai.app.data.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

enum class Screen { Chat, Voice, Ai, Usage, Memory, Devices }
enum class Conv { Off, Starting, Listening, Hearing, Transcribing, Thinking, Speaking, Denied, Error }
data class ConvUi(val state: Conv = Conv.Off, val heard: String? = null, val error: String? = null) {
    val active get() = state != Conv.Off && state != Conv.Denied && state != Conv.Error
}

data class UiState(
    val conversations: List<Conversation> = emptyList(),
    val query: String = "",
    val activeId: String? = null,
    val title: String = "New chat",
    val messages: List<Message> = emptyList(),
    val streaming: Boolean = false,
    val note: String? = null,
    val error: String? = null,
    val needsSetup: Boolean = false,
    val screen: Screen = Screen.Chat,
    val memoryOff: Boolean = false,                 // keep this chat out of memory
    val memNote: String? = null, val memWarn: Boolean = false,
)

data class DevUi(val loaded: Boolean = false, val devices: List<Device> = emptyList(), val thisId: String? = null, val error: String? = null, val info: String? = null)
data class MemUi(val loaded: Boolean = false, val notes: List<MemoryNote> = emptyList(), val enabled: Boolean = true, val autoSave: Boolean = true, val limit: Int = 200, val error: String? = null, val info: String? = null)

data class AiUi(
    val providers: List<AiProviderInfo> = emptyList(), val keyStorage: Boolean = false, val settings: AiSettings? = null,
    val models: Map<String, List<String>> = emptyMap(), val usage: Usage? = null, val message: String? = null, val error: String? = null,
)

data class VoiceUi(
    val ready: Boolean = false, val disabled: String? = null, val prefs: VoicePrefs? = null, val profiles: List<VoiceProfile> = emptyList(),
    val providers: List<VoiceProviderInfo> = emptyList(), val note: String? = null, val error: String? = null,
    val library: LibraryResp? = null, val libraryLoading: Boolean = false, val previewing: String? = null,
    val cloneBusy: Boolean = false, val cloneDone: String? = null, val consent: ConsentStatement? = null,
)

class ChatViewModel(app: Application) : AndroidViewModel(app) {
    val endpoints = Endpoints(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_ANON_KEY, BuildConfig.API_URL)
    val repo = Repository(endpoints, EncryptedSessionStore(app))
    val session = repo.session
    val player = VoicePlayer(app)
    val speaking: StateFlow<Speak> = player.state

    private val _ui = MutableStateFlow(UiState())
    val ui: StateFlow<UiState> = _ui
    private val _ai = MutableStateFlow(AiUi())
    val ai: StateFlow<AiUi> = _ai
    private val _voice = MutableStateFlow(VoiceUi())
    val voice: StateFlow<VoiceUi> = _voice
    private val _dev = MutableStateFlow(DevUi())
    val dev: StateFlow<DevUi> = _dev
    private val _theme = MutableStateFlow("system")
    val theme: StateFlow<String> = _theme   // follows the account's theme setting (synced from other devices)
    private val _mem = MutableStateFlow(MemUi())
    val mem: StateFlow<MemUi> = _mem
    private val _conv = MutableStateFlow(ConvUi())
    val conv: StateFlow<ConvUi> = _conv
    private var listener: Listener? = null
    private var turnJob: Job? = null
    val micLevel: StateFlow<Float> get() = listener?.level ?: MutableStateFlow(0f)
    private var searchJob: Job? = null
    private var chatJob: Job? = null
    private var speakJob: Job? = null

    private fun msg(e: Exception) = if (e is ApiException) e.message ?: "Error" else "Unexpected error"
    private fun <T> guarded(onErr: (Exception) -> Unit = { e -> _ui.update { it.copy(error = msg(e)) } }, block: suspend () -> T) =
        viewModelScope.launch { try { block() } catch (e: CancellationException) { throw e } catch (e: Exception) { onErr(e) } }

    fun go(s: Screen) {
        _ui.update { it.copy(screen = s) }
        when (s) { Screen.Voice -> loadVoice(); Screen.Ai -> loadAi(); Screen.Usage -> loadUsage(); Screen.Memory -> loadMemory(); Screen.Devices -> loadDevices(); Screen.Chat -> {} }
    }

    // ───────── conversations ─────────
    fun refreshList() = guarded { _ui.update { it.copy(conversations = repo.conversations(it.query)) } }

    fun onQuery(q: String) {
        _ui.update { it.copy(query = q) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch { delay(250); refreshList() }
    }

    fun newChat() { stopConversation(); stopGenerating(); stopSpeaking(); _ui.update { it.copy(activeId = null, title = "New chat", messages = emptyList(), error = null, note = null, screen = Screen.Chat) } }

    fun open(id: String) {
        stopGenerating(); stopSpeaking()
        _ui.update { it.copy(activeId = id, messages = emptyList(), error = null, note = null, screen = Screen.Chat) }
        guarded { val r = repo.conversation(id); _ui.update { s -> if (s.activeId == id) s.copy(messages = r.messages, title = r.conversation.title) else s } }
    }

    fun rename(id: String, title: String) = guarded { repo.rename(id, title.trim()); refreshList(); if (_ui.value.activeId == id) _ui.update { it.copy(title = title.trim()) } }
    fun delete(id: String) = guarded { repo.delete(id); if (_ui.value.activeId == id) newChat(); refreshList() }

    // ───────── devices & cross-device sync ─────────
    private fun devErr(e: Exception) { _dev.update { it.copy(error = msg(e), info = null) } }
    private val deviceName get() = deviceLabel(android.os.Build.MANUFACTURER ?: "", android.os.Build.MODEL ?: "")
    fun registerDevice() = viewModelScope.launch { try { repo.registerDevice(deviceName); _dev.update { it.copy(thisId = repo.deviceId()) } } catch (_: Exception) { /* heartbeat: retried next tick */ } }
    fun loadDevices() = guarded(onErr = { devErr(it) }) { _dev.update { it.copy(devices = repo.devices(), thisId = repo.deviceId(), loaded = true, error = null) } }
    fun renameDevice(id: String, name: String) = guarded(onErr = { devErr(it) }) { repo.renameDevice(id, name.trim()); loadDevices() }
    fun removeDevice(id: String) = guarded(onErr = { devErr(it) }) { repo.removeDevice(id); _dev.update { it.copy(info = "Device removed from the list.") }; loadDevices() }
    fun signOutOthers() = guarded(onErr = { devErr(it) }) { val n = repo.signOutOthers(); _dev.update { it.copy(info = "Signed out $n other device${if (n == 1) "" else "s"}.", error = null) }; loadDevices() }

    /** Pulls changes made on other devices. Quiet (errors ignored); skipped while this device is generating or in a live conversation. */
    fun syncOnce() = viewModelScope.launch {
        if (repo.session.value == null) return@launch
        try {
            _theme.value = repo.theme()
            if (_ui.value.streaming || _conv.value.active) return@launch
            _ui.update { it.copy(conversations = repo.conversations(it.query)) }
            val id = _ui.value.activeId ?: return@launch
            val r = repo.conversation(id)
            if (_ui.value.activeId == id && !_ui.value.streaming && conversationChanged(_ui.value.messages, r.messages))
                _ui.update { it.copy(messages = r.messages, title = r.conversation.title) }
        } catch (e: CancellationException) { throw e } catch (_: Exception) { }
    }

    // ───────── memory ─────────
    private fun memErr(e: Exception) { _mem.update { it.copy(error = msg(e), info = null) } }
    fun loadMemory() = guarded(onErr = { memErr(it) }) { val r = repo.memories(); _mem.update { it.copy(loaded = true, notes = r.memories, enabled = r.enabled, autoSave = r.autoSave, limit = r.limit, error = null) } }
    fun addMemory(text: String, category: String) = guarded(onErr = { memErr(it) }) {
        val r = repo.addMemory(text.trim(), category); _mem.update { it.copy(info = if (r.duplicate) "You already have that note." else "Saved.", error = null) }; loadMemory()
    }
    fun editMemory(id: String, text: String) = guarded(onErr = { memErr(it) }) { repo.updateMemory(id, buildJsonObject { put("content", text.trim()) }); loadMemory() }
    fun pinMemory(n: MemoryNote) = guarded(onErr = { memErr(it) }) { repo.updateMemory(n.id, buildJsonObject { put("pinned", !n.pinned) }); loadMemory() }
    fun deleteMemory(id: String) = guarded(onErr = { memErr(it) }) { repo.deleteMemory(id); loadMemory() }
    fun deleteAllMemories() = guarded(onErr = { memErr(it) }) { repo.deleteAllMemories(); _mem.update { it.copy(info = "All notes deleted.") }; loadMemory() }
    fun setMemoryFlag(key: String, v: Boolean) {
        _mem.update { if (key == "memory_enabled") it.copy(enabled = v) else it.copy(autoSave = v) } // optimistic
        guarded(onErr = { memErr(it); loadMemory() }) { repo.saveProfileFlags(buildJsonObject { put(key, v) }) }
    }
    fun toggleChatMemory() = _ui.update { it.copy(memoryOff = !it.memoryOff) }
    fun rememberMessage(m: Message) = guarded(onErr = { e -> _ui.update { it.copy(memNote = msg(e), memWarn = true) } }) {
        val r = repo.addMemory(m.content.take(500), fromMessage = true, conversationId = _ui.value.activeId)
        _ui.update { it.copy(memNote = if (r.duplicate) "You already have that in memory." else "Saved to memory.", memWarn = false) }
    }

    // ───────── live voice conversation ─────────
    private fun setConv(f: (ConvUi) -> ConvUi) = _conv.update(f)
    fun conversationAvailable(): String? {
        val v = _voice.value
        return when {
            !v.ready -> "Loading voice…"
            v.disabled != null -> "Voice engine is not set up on the server."
            v.providers.none { it.capabilities.stt } -> "Speech recognition needs an ElevenLabs, OpenAI or Google key on the server."
            else -> null
        }
    }
    fun micDenied() = setConv { ConvUi(Conv.Denied, error = "Microphone permission was denied. Allow it in Android Settings → Apps → MY AI → Permissions.") }

    /** Call only after RECORD_AUDIO has been granted. */
    fun startConversation() {
        if (_conv.value.active) return
        val ptt = _voice.value.prefs?.pushToTalk == true
        setConv { ConvUi(Conv.Starting) }
        val l = Listener(ptt,
            onStarted = { setConv { if (it.active) it.copy(state = Conv.Hearing) else it } },
            onBargeIn = { viewModelScope.launch { turnJob?.cancel(); stopGenerating(); stopSpeaking(); setConv { it.copy(state = Conv.Hearing) } } },
            onUtterance = { pcm, rate -> viewModelScope.launch { handleUtterance(pcm, rate) } },
        )
        if (!l.start()) { setConv { ConvUi(Conv.Error, error = "Could not start the microphone.") }; return }
        listener = l; setConv { ConvUi(Conv.Listening) }
    }

    fun holdMic(down: Boolean) { if (_conv.value.state == Conv.Listening || _conv.value.state == Conv.Hearing) { if (down) stopSpeaking(); listener?.hold(down) } }

    private fun handleUtterance(pcm: ShortArray, rate: Int) {
        if (!_conv.value.active) return
        turnJob?.cancel()
        turnJob = viewModelScope.launch {
            listener?.busy = true
            try {
                setConv { it.copy(state = Conv.Transcribing, error = null) }
                val lang = _voice.value.prefs?.language
                val text = try { repo.transcribe(AudioQuality.encodeWav(pcm, rate), lang).text.trim() }
                    catch (e: CancellationException) { throw e }
                    catch (e: Exception) { setConv { it.copy(state = Conv.Listening, error = msg(e)) }; return@launch }
                if (text.isEmpty()) { setConv { it.copy(state = Conv.Listening) }; return@launch }
                setConv { it.copy(state = Conv.Thinking, heard = text) }
                val reply = runChat(text)
                if (reply != null && _conv.value.state == Conv.Thinking) {
                    setConv { it.copy(state = Conv.Speaking) }
                    speakAndWait(reply.content)
                }
            } finally {
                listener?.busy = false
                withContext(NonCancellable) { setConv { if (it.active && (it.state == Conv.Thinking || it.state == Conv.Speaking || it.state == Conv.Transcribing)) it.copy(state = Conv.Listening) else it } }
            }
        }
    }

    private suspend fun speakAndWait(text: String) {
        player.loading()
        try {
            val a = repo.speak(text); player.play(a.bytes)
            _voice.update { it.copy(note = when { a.fallback.isNotEmpty() -> "Using an alternative voice (${a.provider}) — ${a.fallback}."; else -> null }) }
            player.state.first { it == Speak.Idle } // resolves when playback finishes, errors or is interrupted
        } catch (e: CancellationException) { player.stop(); throw e }
        catch (e: Exception) { player.stop(); _voice.update { it.copy(error = msg(e)) } }
    }

    fun stopConversation() {
        if (listener == null && !_conv.value.active) return
        turnJob?.cancel(); stopGenerating(); stopSpeaking()
        listener?.stop(); listener = null
        setConv { ConvUi() }
    }

    // ───────── streaming chat ─────────
    fun stopGenerating() { chatJob?.cancel() }

    fun send(text: String) {
        if (text.isBlank() || _ui.value.streaming) return
        chatJob = viewModelScope.launch {
            val reply = runChat(text)
            val p = _voice.value
            if (reply != null && p.prefs?.autoPlay == true && p.disabled == null && p.ready) speak(reply.content)
        }
    }

    /** Streams one exchange; returns the finished reply, or null on failure/Stop. */
    private suspend fun runChat(text: String): Message? {
        if (_ui.value.streaming) return null
        stopSpeaking()
        val tempUser = Message("pending-user", "", "user", text.trim())
        val live = Message("streaming-reply", "", "assistant", "", streaming = true)
        _ui.update { it.copy(streaming = true, error = null, note = null, memNote = null, memWarn = false, needsSetup = false, messages = it.messages + tempUser + live) }
        var done: Message? = null
        run {
            var convId = _ui.value.activeId
            try {
                if (convId == null) convId = repo.createConversation().id
                val cid = convId
                _ui.update { it.copy(activeId = cid) }
                repo.streamChat(cid, text.trim(), useMemory = !_ui.value.memoryOff) { ev ->
                    when (ev) {
                        is ChatEvent.Start -> _ui.update { s -> s.copy(title = ev.conversation.title, messages = s.messages.map { if (it.id == "pending-user") ev.userMessage else it }) }
                        is ChatEvent.Model -> updateLive { it.copy(provider = ev.provider, model = ev.model) }
                        is ChatEvent.Delta -> updateLive { it.copy(content = it.content + ev.text) }
                        is ChatEvent.Fallback -> { _ui.update { it.copy(note = "${ev.from} failed (${ev.reason}). Switching to ${ev.to}…") }; updateLive { it.copy(content = "") } }
                        is ChatEvent.Done -> { done = ev.message; _ui.update { s -> s.copy(messages = s.messages.map { if (it.id == "streaming-reply") ev.message else it }) } }
                        is ChatEvent.Memory -> _ui.update { it.copy(
                            memNote = ev.blocked ?: ev.saved?.let { n -> "Saved to memory: “${n.content}”" } ?: if (ev.used > 0) "Using ${ev.used} saved note${if (ev.used == 1) "" else "s"}" else null,
                            memWarn = ev.blocked != null) }
                        is ChatEvent.Error -> _ui.update { it.copy(error = ev.error) }
                    }
                }
            } catch (e: CancellationException) {
                // user pressed Stop: the server keeps the partial reply
            } catch (e: Exception) {
                val setup = (e as? ApiException)?.code.let { it == "no_ai_provider" || it == "ai_disabled" }
                _ui.update { it.copy(error = msg(e), needsSetup = setup, messages = it.messages.filter { m -> m.id != "streaming-reply" && m.id != "pending-user" }) }
            } finally {
                withContext(NonCancellable) {
                    _ui.update { s -> s.copy(streaming = false, messages = s.messages.map { if (it.id == "streaming-reply") it.copy(streaming = false) else it }.filterNot { it.id == "streaming-reply" && it.content.isEmpty() }) }
                    try { refreshListNow() } catch (_: Exception) {}
                }
            }
        }
        return if (_ui.value.error == null) done else null
    }

    private suspend fun refreshListNow() { _ui.update { it.copy(conversations = repo.conversations(it.query)) } }
    private fun updateLive(f: (Message) -> Message) = _ui.update { s -> s.copy(messages = s.messages.map { if (it.id == "streaming-reply") f(it) else it }) }

    // ───────── AI settings ─────────
    fun loadAi() = guarded(onErr = { e -> _ai.update { it.copy(error = msg(e)) } }) {
        val p = repo.aiProviders(); val s = repo.aiSettings()
        _ai.update { it.copy(providers = p.providers, keyStorage = p.keyStorage, settings = s, error = null) }
        p.providers.filter { it.configured }.forEach { pr -> loadModels(pr.id) }
    }
    fun loadModels(provider: String) = guarded(onErr = { _ai.update { it.copy(models = it.models + (provider to emptyList())) } }) {
        _ai.update { it.copy(models = it.models + (provider to repo.aiModels(provider))) }
    }
    fun saveAi(vararg patch: Pair<String, Any?>) = guarded(onErr = { e -> _ai.update { it.copy(error = msg(e), message = null) } }) {
        _ai.update { it.copy(settings = repo.saveAiSettings(patchOf(*patch)), message = "Saved.", error = null) }
    }
    fun saveKey(provider: String, key: String?, baseUrl: String?) = guarded(onErr = { e -> _ai.update { it.copy(error = msg(e), message = null) } }) {
        repo.saveAiKey(provider, key?.takeIf { it.isNotBlank() }, baseUrl?.takeIf { it.isNotBlank() }); _ai.update { it.copy(message = "Saved.", error = null) }; loadAi()
    }
    fun removeKey(provider: String) = guarded(onErr = { e -> _ai.update { it.copy(error = msg(e)) } }) { repo.deleteAiKey(provider); _ai.update { it.copy(message = "Removed.") }; loadAi() }
    fun loadUsage(days: Int = 30) = guarded(onErr = { e -> _ai.update { it.copy(error = msg(e)) } }) { _ai.update { it.copy(usage = repo.usage(days), error = null) } }

    // ───────── voice ─────────
    fun loadVoice() = guarded(onErr = { e -> _voice.update { it.copy(disabled = msg(e), ready = true) } }) {
        val p = repo.voicePrefs(); val pr = repo.voiceProfiles(); val pv = repo.voiceProviders()
        player.setVolume(p.volume.toFloat())
        _voice.update { it.copy(prefs = p, profiles = pr, providers = pv, disabled = null, ready = true) }
    }
    fun setVoicePrefs(vararg patch: Pair<String, Any?>) {
        // optimistic for the mode switch so changing voices is instant
        patch.firstOrNull { it.first == "mode" }?.let { m -> _voice.update { s -> s.copy(prefs = s.prefs?.copy(mode = m.second as String)) } }
        patch.firstOrNull { it.first == "volume" }?.let { player.setVolume((it.second as Number).toFloat()) }
        guarded(onErr = { e -> _voice.update { it.copy(error = msg(e)) }; loadVoice() }) { _voice.update { it.copy(prefs = repo.saveVoicePrefs(patchOf(*patch)), error = null) } }
    }
    fun loadLibrary(gender: String, language: String) {
        _voice.update { it.copy(libraryLoading = true, library = null, error = null) }
        guarded(onErr = { e -> _voice.update { it.copy(error = msg(e), libraryLoading = false) } }) { _voice.update { it.copy(library = repo.voiceLibrary(gender, language), libraryLoading = false) } }
    }
    fun useLibraryVoice(v: LibraryVoice, gender: String) =
        if (gender == "female") setVoicePrefs("mode" to "female", "female_provider" to v.provider, "female_voice_id" to v.id)
        else setVoicePrefs("mode" to "male", "male_provider" to v.provider, "male_voice_id" to v.id)

    fun preview(provider: String, voiceId: String, language: String) {
        speakJob?.cancel(); player.loading(); _voice.update { it.copy(previewing = provider + voiceId, error = null) }
        speakJob = guarded(onErr = { e -> player.stop(); _voice.update { it.copy(error = msg(e), previewing = null) } }) {
            val a = repo.previewVoice(provider, voiceId, language); player.play(a.bytes); _voice.update { it.copy(previewing = null) }
        }
    }
    fun speak(text: String) {
        speakJob?.cancel(); player.loading(); _voice.update { it.copy(note = null, error = null) }
        speakJob = guarded(onErr = { e -> player.stop(); _voice.update { it.copy(error = msg(e)) } }) {
            val a = repo.speak(text); player.play(a.bytes)
            _voice.update { it.copy(note = when { a.fallback.isNotEmpty() -> "Using an alternative voice (${a.provider}) — ${a.fallback}."; a.support == "unverified" -> "${a.provider} may not pronounce this language naturally. Try another voice in Voice Studio."; else -> null }) }
        }
    }
    fun stopSpeaking() { speakJob?.cancel(); player.stop() }
    fun setDefaultVoice(id: String) = guarded(onErr = { e -> _voice.update { it.copy(error = msg(e)) } }) { repo.setDefaultVoice(id); loadVoice() }
    fun deleteVoice(id: String) = guarded(onErr = { e -> _voice.update { it.copy(error = msg(e)) } }) { repo.deleteVoice(id); loadVoice() }
    fun loadConsent() = guarded(onErr = { e -> _voice.update { it.copy(error = msg(e)) } }) { _voice.update { it.copy(consent = repo.consentStatement()) } }

    fun cloneVoice(name: String, language: String, own: Boolean, subject: String?, note: String?, samples: List<SampleFile>) {
        val consent = _voice.value.consent ?: return
        val provider = _voice.value.providers.firstOrNull { it.configured && it.capabilities.clone }?.id ?: return
        _voice.update { it.copy(cloneBusy = true, cloneDone = null, error = null) }
        guarded(onErr = { e -> _voice.update { it.copy(error = msg(e), cloneBusy = false) } }) {
            val p = repo.cloneVoice(name, provider, language, consent.version, own, subject, note, samples)
            _voice.update { it.copy(cloneBusy = false, cloneDone = "\"${p.name}\" is ready.") }   // only after the server confirms the provider created it
            loadVoice()
        }
    }

    fun signIn(email: String, pw: String, onError: (String) -> Unit) = guarded(onErr = { onError(msg(it)) }) { repo.signIn(email, pw) }
    fun signUp(email: String, pw: String, onResult: (SignUpResult) -> Unit, onError: (String) -> Unit) = guarded(onErr = { onError(msg(it)) }) { onResult(repo.signUp(email, pw)) }
    fun signOut() { _dev.value = DevUi(); _mem.value = MemUi(); stopConversation(); stopGenerating(); player.stop(); repo.signOut(); _ui.value = UiState(); _ai.value = AiUi(); _voice.value = VoiceUi() }

    override fun onCleared() { stopConversation(); player.stop() }
}
