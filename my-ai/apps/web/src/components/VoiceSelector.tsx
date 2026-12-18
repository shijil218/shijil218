import { Mic, Pause, Play, Square, User, UserRound, Volume2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useVoice } from '../auth/VoiceProvider';
import type { Mode } from '../lib/voiceApi';

const MODES: { id: Mode; label: string; short: string; icon: typeof Mic; badge: string }[] = [
  { id: 'cloned', label: 'My cloned voice', short: 'My voice', icon: Mic, badge: 'from-violet-500 to-fuchsia-500' },
  { id: 'female', label: 'Female AI voice', short: 'Female', icon: UserRound, badge: 'from-pink-500 to-rose-500' },
  { id: 'male', label: 'Male AI voice', short: 'Male', icon: User, badge: 'from-sky-500 to-indigo-500' },
];

/** In-chat switcher. Switching is optimistic and never touches the conversation. */
export function VoiceSelector() {
  const v = useVoice();
  if (!v.ready) return null;
  if (v.disabled) return <Link to="/voice" title={v.disabled} className="rounded-full border border-amber-500/40 px-3 py-1 text-xs text-amber-600 dark:text-amber-400">Voice unavailable</Link>;
  const mode = v.prefs?.mode;
  const clonedReady = v.profiles.some((p) => p.voice_type === 'cloned' && p.status === 'ready');
  return (
    <div className="flex items-center gap-2">
      <div role="radiogroup" aria-label="AI voice" className="flex rounded-full border border-zinc-300 bg-zinc-100 p-0.5 dark:border-white/10 dark:bg-white/5">
        {MODES.map((m) => {
          const on = mode === m.id; const Icon = m.icon;
          return (
            <button key={m.id} role="radio" aria-checked={on} title={m.label + (m.id === 'cloned' && !clonedReady ? ' — create one in Voice Studio' : '')}
              onClick={() => v.setMode(m.id)}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition ${on ? `bg-gradient-to-r ${m.badge} text-white shadow` : 'opacity-70 hover:opacity-100'}`}>
              <Icon size={13} /> <span className="max-sm:hidden">{m.short}</span>
            </button>
          );
        })}
      </div>
      {v.speaking === 'playing' && <button aria-label="Pause" onClick={v.pause} className="rounded-full p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><Pause size={14} /></button>}
      {v.speaking === 'paused' && <button aria-label="Resume" onClick={v.resume} className="rounded-full p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><Play size={14} /></button>}
      {v.speaking !== 'idle' && <button aria-label="Stop speaking" onClick={v.stop} className="rounded-full bg-red-500/15 p-1.5 text-red-500"><Square size={13} /></button>}
      {v.speaking === 'loading' && <span className="text-xs opacity-60">Generating…</span>}
      <Link to="/voice" aria-label="Voice Studio" className="rounded-full p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><Volume2 size={14} /></Link>
    </div>
  );
}
