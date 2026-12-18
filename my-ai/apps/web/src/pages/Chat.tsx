import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Info, Menu } from 'lucide-react';
import { VoiceSelector } from '../components/VoiceSelector';
import { useVoice } from '../auth/VoiceProvider';
import { api } from '../lib/api';
import type { Conversation, Message } from '../lib/types';
import { Composer } from '../components/Composer';
import { MessageList } from '../components/MessageList';
import { Logo } from '../components/Logo';
import type { ShellCtx } from '../App';

const SUGGESTIONS = ['Explain how voice cloning works', 'മലയാളത്തിൽ ഒരു ചെറുകഥ എഴുതൂ', 'Help me plan my week', 'Debug my Python code'];

export function Chat() {
  const { id } = useParams();
  const nav = useNavigate();
  const shell = useOutletContext<ShellCtx>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [title, setTitle] = useState('New chat');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const voice = useVoice();

  useEffect(() => {
    setError(null);
    if (!id) { setMessages([]); setTitle('New chat'); return; }
    let live = true;
    api.getConversation(id)
      .then((r) => { if (live) { setMessages(r.messages); setTitle(r.conversation.title); } })
      .catch((e: Error) => { if (live) { setError(e.message); setMessages([]); } });
    return () => { live = false; };
  }, [id]);

  async function send(text: string) {
    setSending(true); setError(null);
    try {
      let convId = id;
      let created: Conversation | undefined;
      if (!convId) { created = (await api.createConversation()).conversation; convId = created.id; }
      const r = await api.send(convId, text);
      setMessages((m) => [...m, r.message]); setTitle(r.conversation.title);
      shell.refresh();
      if (!id) nav(`/c/${convId}`, { replace: true });
    } catch (e) { setError((e as Error).message); }
    finally { setSending(false); }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2.5 dark:border-white/10">
        <button aria-label="Open menu" className="rounded-lg p-2 hover:bg-zinc-100 md:hidden dark:hover:bg-white/5" onClick={shell.openMenu}><Menu size={18} /></button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h2>
        <VoiceSelector />
      </header>
      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 && !error ? (
          <div className="mx-auto flex h-full max-w-2xl animate-pop flex-col items-center justify-center gap-6 p-6 text-center">
            <Logo size={56} />
            <h1 className="bg-gradient-to-r from-brand-400 to-fuchsia-400 bg-clip-text text-3xl font-semibold text-transparent">How can I help today?</h1>
            <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} className="rounded-2xl border border-zinc-200 p-3 text-left text-sm transition hover:border-brand-500/60 hover:bg-brand-500/5 dark:border-white/10">{s}</button>
              ))}
            </div>
          </div>
        ) : <MessageList messages={messages} />}
      </div>
      <div className="px-3 pb-4 pt-2">
        {(voice.error || voice.note) && <p role="status" className="mx-auto mb-2 max-w-3xl rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">{voice.error ?? voice.note}</p>}
        {error && <p role="alert" className="mx-auto mb-2 max-w-3xl rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-500">{error}</p>}
        <div className="mx-auto mb-2 flex max-w-3xl items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <Info size={14} className="shrink-0" /> Messages are saved to your history. AI replies and voice arrive in the next build phases — no AI provider is connected yet.
        </div>
        <Composer onSend={send} disabled={sending} />
      </div>
    </div>
  );
}
