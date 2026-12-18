import { useEffect, useRef } from 'react';
import type { Message } from '../lib/types';
import { Markdown } from './Markdown';
import { Logo } from './Logo';
import { Volume2 } from 'lucide-react';
import { useVoice } from '../auth/VoiceProvider';

export function MessageList({ messages }: { messages: Message[] }) {
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice();
  useEffect(() => { end.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }, [messages.length]);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      {messages.map((m) =>
        m.role === 'user' ? (
          <div key={m.id} className="flex animate-pop justify-end">
            <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl rounded-br-lg bg-brand-600 px-4 py-2.5 text-white">{m.content}</div>
          </div>
        ) : (
          <div key={m.id} className="flex animate-pop gap-3">
            <Logo size={28} />
            <div className="min-w-0 flex-1">
              <Markdown text={m.content} />
              {voice.ready && !voice.disabled && (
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
