import { useEffect, useRef } from 'react';
import type { Message } from '../lib/types';
import { Markdown } from './Markdown';
import { Logo } from './Logo';
import { BookmarkPlus, Volume2 } from 'lucide-react';
import { useVoice } from '../auth/VoiceProvider';

export type UiMessage = Message & { streaming?: boolean; provider?: string | null; model?: string | null };

export function MessageList({ messages, onRemember }: { messages: UiMessage[]; onRemember?: (m: UiMessage) => void }) {
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice();
  const tail = messages[messages.length - 1]?.content.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView?.({ behavior: 'auto', block: 'end' }); }, [messages.length, tail]);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      {messages.map((m) =>
        m.role === 'user' ? (
          <div key={m.id} className="flex animate-pop justify-end">
            <div className="group flex max-w-[85%] items-end gap-1">
              {onRemember && m.id !== 'pending-user' && (
                <button aria-label="Remember this" title="Save to memory" onClick={() => onRemember(m)} className="mb-1 rounded-md p-1 opacity-0 transition hover:bg-zinc-100 focus:opacity-100 group-hover:opacity-60 max-md:opacity-40 dark:hover:bg-white/10"><BookmarkPlus size={14} /></button>
              )}
              <div className="whitespace-pre-wrap break-words rounded-3xl rounded-br-lg bg-brand-600 px-4 py-2.5 text-white">{m.content}</div>
            </div>
          </div>
        ) : (
          <div key={m.id} className="flex animate-pop gap-3">
            <Logo size={28} />
            <div className="min-w-0 flex-1">
              {m.content ? <Markdown text={m.content} /> : <span className="inline-flex gap-1 py-2" aria-label="Thinking">{[0, 1, 2].map((i) => <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-brand-500" style={{ animationDelay: `${i * 0.15}s` }} />)}</span>}
              {m.streaming && m.content && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-brand-500 align-middle" />}
              {!m.streaming && m.model && <div className="mt-1 text-[11px] opacity-40">{m.model}</div>}
              {!m.streaming && voice.ready && !voice.disabled && (
                <button aria-label="Read aloud" onClick={() => voice.speak(m.content)} className="mt-1 rounded-md p-1 opacity-50 hover:bg-zinc-100 hover:opacity-100 dark:hover:bg-white/10"><Volume2 size={14} /></button>
              )}
            </div>
          </div>
        ),
      )}
      <div ref={end} />
    </div>
  );
}
