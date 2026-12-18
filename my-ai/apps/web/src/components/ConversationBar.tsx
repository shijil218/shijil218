import { Mic, MicOff, PhoneOff } from 'lucide-react';
import { Waveform } from './Waveform';
import type { ConvState } from '../lib/useConversation';

const LABEL: Record<ConvState, string> = {
  off: 'Talk to MY AI', starting: 'Starting microphone…', listening: 'Listening…', hearing: 'Hearing you…',
  transcribing: 'Understanding…', thinking: 'Thinking…', speaking: 'Speaking — talk to interrupt', denied: 'Microphone blocked', error: 'Voice unavailable',
};

export function ConversationBar(p: {
  state: ConvState; error: string | null; heard: string | null; analyser: AnalyserNode | null; pushToTalk: boolean;
  unavailable: string | null; onStart: () => void; onStop: () => void; onHoldStart: () => void; onHoldEnd: () => void;
}) {
  const on = p.state !== 'off' && p.state !== 'denied' && p.state !== 'error';
  if (!on) {
    return (
      <div className="mx-auto mb-2 flex max-w-3xl flex-col items-center gap-1">
        <button onClick={p.onStart} disabled={!!p.unavailable} aria-label="Start voice conversation" title={p.unavailable ?? undefined}
          className="flex items-center gap-2 rounded-full border border-zinc-300 px-4 py-1.5 text-sm transition hover:bg-zinc-100 disabled:opacity-40 dark:border-white/15 dark:hover:bg-white/5">
          <Mic size={14} /> Talk to MY AI
        </button>
        {p.unavailable && <p className="text-xs opacity-60">{p.unavailable}</p>}
        {p.error && <p role="alert" className="text-xs text-red-500">{p.error}</p>}
      </div>
    );
  }
  const busy = p.state === 'transcribing' || p.state === 'thinking';
  return (
    <div role="region" aria-label="Voice conversation" className="glass mx-auto mb-2 max-w-3xl rounded-3xl border border-brand-500/40 p-3">
      <div className="flex items-center gap-3">
        {p.pushToTalk ? (
          <button aria-label="Hold to talk" data-state={p.state}
            onPointerDown={p.onHoldStart} onPointerUp={p.onHoldEnd} onPointerLeave={p.onHoldEnd}
            onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) p.onHoldStart(); }} onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') p.onHoldEnd(); }}
            className={`grid h-12 w-12 shrink-0 select-none place-items-center rounded-full text-white ${p.state === 'hearing' ? 'bg-red-500' : 'bg-gradient-to-br from-brand-600 to-fuchsia-500'}`}><Mic size={20} /></button>
        ) : (
          <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-white ${p.state === 'hearing' ? 'bg-red-500' : 'bg-gradient-to-br from-brand-600 to-fuchsia-500'}`}>{busy ? <MicOff size={20} /> : <Mic size={20} />}</div>
        )}
        <div className="min-w-0 flex-1">
          <p role="status" aria-live="polite" data-testid="conv-state" className="text-sm font-medium">{p.pushToTalk && p.state === 'listening' ? 'Hold the mic to talk' : LABEL[p.state]}</p>
          {p.heard && <p className="truncate text-xs opacity-60">“{p.heard}”</p>}
        </div>
        <button onClick={p.onStop} aria-label="End conversation" className="grid h-10 w-10 place-items-center rounded-full bg-red-500/10 text-red-500 hover:bg-red-500/20"><PhoneOff size={16} /></button>
      </div>
      <Waveform analyser={p.state === 'hearing' ? p.analyser : null} active={p.state === 'speaking' || busy} className="mt-2 h-10" />
      {p.error && <p role="alert" className="mt-1 text-xs text-red-500">{p.error}</p>}
    </div>
  );
}
