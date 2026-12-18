import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Player } from '../lib/player';
import { voiceApi, type Mode, type Prefs, type Profile, type ProviderInfo, type SpeakMeta } from '../lib/voiceApi';

type Ctx = {
  ready: boolean; disabled: string | null;
  prefs: Prefs | null; profiles: Profile[]; providers: ProviderInfo[];
  speaking: 'idle' | 'loading' | 'playing' | 'paused'; note: string | null; error: string | null;
  setMode: (m: Mode) => void; update: (p: Partial<Prefs>) => Promise<void>; reload: () => Promise<void>;
  speak: (text: string) => Promise<void>; stop: () => void; pause: () => void; resume: () => void;
  play: (blob: Blob) => Promise<void>;
};
const C = createContext<Ctx | null>(null);
export const useVoice = () => { const v = useContext(C); if (!v) throw new Error('VoiceProvider missing'); return v; };

const MODE_KEY = 'voice.mode';

export function VoiceProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [disabled, setDisabled] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [speaking, setSpeaking] = useState<Ctx['speaking']>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const player = useRef(new Player());
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    player.current.onState = (s) => setSpeaking(s);
    return () => player.current.stop();
  }, []);

  const reload = useCallback(async () => {
    try {
      const [p, pr, pv] = await Promise.all([voiceApi.prefs(), voiceApi.profiles(), voiceApi.providers()]);
      // Settings sync across devices through the server; localStorage only makes the last choice instant on this device.
      const cached = localStorage.getItem(MODE_KEY) as Mode | null;
      setPrefs(cached && cached !== p.preferences.mode ? { ...p.preferences, mode: cached } : p.preferences);
      setProfiles(pr.profiles); setProviders(pv.providers); setDisabled(null);
      player.current.setVolume(p.preferences.volume);
      const out = localStorage.getItem('voice.outputDeviceId'); if (out) player.current.sinkId = out;
    } catch (e) { setDisabled((e as Error).message); }
    finally { setReady(true); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const update = useCallback(async (patch: Partial<Prefs>) => {
    setPrefs((p) => (p ? { ...p, ...patch } : p)); // optimistic: switching voices is instant
    if (patch.volume !== undefined) player.current.setVolume(patch.volume);
    if (patch.mode) localStorage.setItem(MODE_KEY, patch.mode);
    try { setPrefs((await voiceApi.savePrefs(patch)).preferences); setError(null); }
    catch (e) { setError((e as Error).message); void reload(); }
  }, [reload]);

  const stop = useCallback(() => { abort.current?.abort(); abort.current = null; player.current.stop(); setSpeaking('idle'); }, []);

  const speak = useCallback(async (text: string) => {
    stop(); setError(null); setNote(null); setSpeaking('loading');
    const ac = new AbortController(); abort.current = ac;
    try {
      const { blob, meta } = await voiceApi.speak(text, {}, ac.signal);
      if (ac.signal.aborted) return;
      setNote(describe(meta));
      await player.current.play(blob);
      await player.current.whenIdle(); // resolves when playback finishes or is interrupted
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setSpeaking('idle'); setError((e as Error).message);
    }
  }, [stop]);

  const play = useCallback(async (blob: Blob) => { stop(); await player.current.play(blob); }, [stop]);

  const value = useMemo<Ctx>(() => ({
    ready, disabled, prefs, profiles, providers, speaking, note, error,
    setMode: (m) => void update({ mode: m }), update, reload, speak, stop,
    pause: () => player.current.pause(), resume: () => player.current.resume(), play,
  }), [ready, disabled, prefs, profiles, providers, speaking, note, error, update, reload, speak, stop, play]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

function describe(m: SpeakMeta): string | null {
  if (m.fallback) return `Using an alternative voice (${m.provider}) — ${m.fallback}.`;
  if (m.support === 'unverified') return `${m.provider} may not pronounce this language naturally. Try another voice in Voice Studio.`;
  return null;
}
