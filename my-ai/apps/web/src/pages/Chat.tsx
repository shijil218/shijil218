import { useEffect, useRef, useState } from 'react';
import { Link, useMatch, useNavigate, useOutletContext } from 'react-router-dom';
import { Brain, Menu, Square } from 'lucide-react';
import { memoryApi } from '../lib/memoryApi';
import { api, ApiError } from '../lib/api';
import { streamChat } from '../lib/aiApi';
import type { Message } from '../lib/types';
import { Composer } from '../components/Composer';
import { MessageList, type UiMessage } from '../components/MessageList';
import { Logo } from '../components/Logo';
import { VoiceSelector } from '../components/VoiceSelector';
import { ModelSelector } from '../components/ModelSelector';
import { useVoice } from '../auth/VoiceProvider';
import { ConversationBar } from '../components/ConversationBar';
import { useConversation } from '../lib/useConversation';
import { conversationChanged, usePolling } from '../lib/sync';
import type { ShellCtx } from '../App';

const SUGGESTIONS = ['Explain how voice cloning works', 'മലയാളത്തിൽ ഒരു ചെറുകഥ എഴുതൂ', 'Help me plan my week', 'Debug my Python code'];
const TEMP = 'pending-user';

export function Chat() {
  const id = useMatch('/c/:id')?.params.id;
  const nav = useNavigate();
  const shell = useOutletContext<ShellCtx>();
  const voice = useVoice();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [title, setTitle] = useState('New chat');
  const [error, setError] = useState<{ text: string; needsSetup?: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [memNote, setMemNote] = useState<{ text: string; warn?: boolean } | null>(null);
  const [noMemory, setNoMemory] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const currentId = useRef<string | undefined>(id);

  useEffect(() => {
    currentId.current = id;
    if (streaming) return; // do not clobber the live stream when the URL flips from / to /c/:id
    setError(null); setNote(null);
    if (!id) { setMessages([]); setTitle('New chat'); return; }
    let live = true;
    api.getConversation(id)
      .then((r) => { if (live) { setMessages(r.messages); setTitle(r.conversation.title); } })
      .catch((e: Error) => { if (live) { setError({ text: e.message }); setMessages([]); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => () => abort.current?.abort(), []);

  async function send(text: string, opts: { autoSpeak?: boolean } = {}): Promise<string | null> {
    if (streaming) return null;
    setStreaming(true); setError(null); setNote(null); setMemNote(null); voice.stop();
    const ac = new AbortController(); abort.current = ac;
    const streamKey = 'stream-' + Date.now();
    setMessages((m) => [...m, { id: TEMP, conversation_id: '', role: 'user', content: text, created_at: '' }, { id: streamKey, conversation_id: '', role: 'assistant', content: '', created_at: '', streaming: true }]);
    let convId = id; let finalMsg: Message | null = null; let failed = false;
    try {
      if (!convId) convId = (await api.createConversation()).conversation.id;
      await streamChat(convId, { content: text, ...(noMemory ? { memory: false } : {}) }, {
        onMemory: (d) => setMemNote(d.blocked ? { text: d.blocked, warn: true } : d.saved ? { text: `Saved to memory: “${d.saved.content}”` } : d.used > 0 ? { text: `Using ${d.used} saved note${d.used === 1 ? '' : 's'}` } : null),
        onStart: (d) => { setMessages((m) => m.map((x) => (x.id === TEMP ? d.user_message : x))); setTitle(d.conversation.title); },
        onModel: (d) => setMessages((m) => m.map((x) => (x.id === streamKey ? { ...x, provider: d.provider, model: d.model } : x))),
        onDelta: (t) => setMessages((m) => m.map((x) => (x.id === streamKey ? { ...x, content: x.content + t } : x))),
        onFallback: (d) => { setNote(`${d.from} failed (${d.reason}). Switching to ${d.to}…`); setMessages((m) => m.map((x) => (x.id === streamKey ? { ...x, content: '' } : x))); },
        onDone: (d) => { finalMsg = d.message; setMessages((m) => m.map((x) => (x.id === streamKey ? { ...d.message, provider: d.provider, model: d.model } : x))); },
        onError: (d) => { failed = true; setError({ text: d.error }); setMessages((m) => m.filter((x) => !(x.id === streamKey && !x.content)).map((x) => (x.id === streamKey ? { ...x, streaming: false } : x))); },
      }, ac.signal);
    } catch (e) {
      failed = true;
      const code = (e as ApiError & { code?: string }).code;
      setError({ text: (e as Error).message, needsSetup: code === 'no_ai_provider' || code === 'ai_disabled' });
      setMessages((m) => m.filter((x) => x.id !== streamKey && x.id !== TEMP));
    } finally {
      setMessages((m) => m.map((x) => (x.id === streamKey ? { ...x, streaming: false } : x)).filter((x) => !(x.role === 'assistant' && x.id === streamKey && !x.content)));
      setStreaming(false); abort.current = null; shell.refresh();
    }
    if (convId && !id) nav(`/c/${convId}`, { replace: true });
    if (finalMsg && !failed && (opts.autoSpeak ?? true) && voice.prefs?.auto_play && voice.ready && !voice.disabled) void voice.speak((finalMsg as Message).content);
    return finalMsg && !failed ? (finalMsg as Message).content : null;
  }

  async function remember(m: UiMessage) {
    try {
      const r = await memoryApi.create({ content: m.content.slice(0, 500), source: 'chat_message', source_conversation_id: id });
      setMemNote({ text: r.duplicate ? 'You already have that in memory.' : 'Saved to memory.' });
    } catch (e) { setMemNote({ text: (e as Error).message, warn: true }); }
  }

  const sendRef = useRef(send); sendRef.current = send;
  const conv = useConversation({
    language: voice.prefs?.language ?? 'auto',
    onUtterance: (t) => sendRef.current(t, { autoSpeak: false }),
    speak: (t) => voice.speak(t),
    stopSpeaking: () => voice.stop(),
    cancelReply: () => abort.current?.abort(),
  }, voice.prefs?.push_to_talk ?? false);
  // Pick up messages sent from another device. Skipped while this device is generating or in a live voice conversation.
  usePolling(() => {
    if (!id || streaming || conv.state !== 'off') return;
    const target = id;
    api.getConversation(target).then((r) => {
      if (currentId.current !== target || abort.current) return;
      setTitle(r.conversation.title);
      setMessages((cur) => (conversationChanged(cur, r.messages) ? r.messages : cur));
    }).catch(() => {});
  }, 8_000, !!id);
  const sttReady = voice.providers.some((p) => p.capabilities.stt);
  const convUnavailable = voice.disabled ? 'Voice engine is not set up on the server.' : !voice.ready ? 'Loading voice…' : !sttReady ? 'Speech recognition needs an ElevenLabs, OpenAI or Google key on the server.' : null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2.5 dark:border-white/10">
        <button aria-label="Open menu" className="rounded-lg p-2 hover:bg-zinc-100 md:hidden dark:hover:bg-white/5" onClick={shell.openMenu}><Menu size={18} /></button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h2>
        <button onClick={() => setNoMemory((v) => !v)} aria-pressed={noMemory} aria-label={noMemory ? 'Memory is off for this chat' : 'Memory is on for this chat'} title={noMemory ? 'Memory off for this chat — click to turn on' : 'Memory on — click to keep this chat out of memory'}
          className={`flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs ${noMemory ? 'border-amber-500/50 text-amber-600 dark:text-amber-400' : 'border-zinc-200 opacity-70 dark:border-white/10'}`}><Brain size={13} /> {noMemory ? 'Memory off' : 'Memory'}</button>
        <ModelSelector refreshKey={messages.length === 0 ? 0 : 1} />
        <VoiceSelector />
      </header>
      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 && !error ? (
          <div className="mx-auto flex h-full max-w-2xl animate-pop flex-col items-center justify-center gap-6 p-6 text-center">
            <Logo size={56} />
            <h1 className="bg-gradient-to-r from-brand-400 to-fuchsia-400 bg-clip-text text-3xl font-semibold text-transparent">How can I help today?</h1>
            <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => void send(s)} className="rounded-2xl border border-zinc-200 p-3 text-left text-sm transition hover:border-brand-500/60 hover:bg-brand-500/5 dark:border-white/10">{s}</button>
              ))}
            </div>
          </div>
        ) : <MessageList messages={messages} onRemember={(m) => void remember(m)} />}
      </div>
      <div className="px-3 pb-4 pt-2">
        {(voice.error || voice.note) && <p role="status" className="mx-auto mb-2 max-w-3xl rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{voice.error ?? voice.note}</p>}
        {memNote && <p role="status" data-testid="mem-note" className={`mx-auto mb-2 max-w-3xl rounded-xl px-3 py-2 text-sm ${memNote.warn ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-brand-500/10'}`}>{memNote.text} · <Link to="/memory" className="underline">Manage memory</Link></p>}
        {note && <p role="status" className="mx-auto mb-2 max-w-3xl rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{note}</p>}
        {error && (
          <p role="alert" className="mx-auto mb-2 max-w-3xl rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-500">
            {error.text} {error.needsSetup && <Link to="/ai" className="underline">Set up AI</Link>}
          </p>
        )}
        {streaming && (
          <div className="mx-auto mb-2 flex max-w-3xl justify-center">
            <button onClick={() => abort.current?.abort()} className="flex items-center gap-2 rounded-full border border-zinc-300 px-4 py-1.5 text-sm hover:bg-zinc-100 dark:border-white/15 dark:hover:bg-white/5"><Square size={12} /> Stop generating</button>
          </div>
        )}
        <ConversationBar state={conv.state} error={conv.error} heard={conv.heard} analyser={conv.analyser} pushToTalk={voice.prefs?.push_to_talk ?? false}
          unavailable={convUnavailable} onStart={() => void conv.start()} onStop={conv.stop} onHoldStart={conv.holdStart} onHoldEnd={conv.holdEnd} />
        <Composer onSend={(t) => void send(t)} disabled={streaming} />
      </div>
    </div>
  );
}
