import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Loader2, Mic, Play, Trash2, User, UserRound } from 'lucide-react';
import { useVoice } from '../auth/VoiceProvider';
import { CloneStudio } from '../components/CloneStudio';
import { Waveform } from '../components/Waveform';
import { LANGS, voiceApi, type LibraryVoice, type Mode } from '../lib/voiceApi';

type Tab = 'library' | 'clone' | 'mine' | 'settings';
const TABS: [Tab, string][] = [['library', 'Voice library'], ['clone', 'Clone my voice'], ['mine', 'My voices'], ['settings', 'Settings']];

const Badge = ({ kind }: { kind: 'cloned' | 'female' | 'male' | 'neutral' }) => {
  const m = { cloned: ['Cloned', 'bg-violet-500/15 text-violet-500'], female: ['Female', 'bg-pink-500/15 text-pink-500'], male: ['Male', 'bg-sky-500/15 text-sky-500'], neutral: ['Neutral', 'bg-zinc-500/15 text-zinc-500'] }[kind];
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${m[0] === 'Cloned' ? m[1] : m[1]}`}>{m[0]}</span>;
};

export function VoiceStudio() {
  const v = useVoice();
  const [tab, setTab] = useState<Tab>('library');
  const [inputDevice, setInputDevice] = useState(localStorage.getItem('voice.inputDeviceId') ?? '');
  if (!v.ready) return <div className="grid h-full place-items-center opacity-60">Loading…</div>;
  return (
    <div className="mx-auto h-full max-w-3xl overflow-y-auto p-5">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm opacity-70 hover:opacity-100"><ArrowLeft size={14} /> Back to chat</Link>
      <h1 className="mb-1 text-2xl font-semibold">Voice Studio</h1>
      <p className="mb-5 text-sm opacity-60">Choose how MY AI sounds. Switching voices never affects your conversation.</p>
      {v.disabled ? (
        <p role="alert" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">Voice engine unavailable: {v.disabled}. See <code>docs/VOICE.md</code>.</p>
      ) : (
        <>
          <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto rounded-2xl bg-zinc-100 p-1 dark:bg-white/5">
            {TABS.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-sm ${tab === id ? 'bg-white shadow dark:bg-white/15' : 'opacity-70'}`}>{l}</button>)}
          </div>
          {tab === 'library' && <Library />}
          {tab === 'clone' && <CloneStudio providers={v.providers} inputDeviceId={inputDevice || undefined} />}
          {tab === 'mine' && <MyVoices />}
          {tab === 'settings' && <Settings inputDevice={inputDevice} setInputDevice={setInputDevice} />}
        </>
      )}
    </div>
  );
}

function Library() {
  const v = useVoice();
  const [gender, setGender] = useState<'female' | 'male'>('female');
  const [language, setLanguage] = useState('en');
  const [voices, setVoices] = useState<LibraryVoice[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [support, setSupport] = useState<Record<string, string>>({});
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);

  useEffect(() => {
    let live = true; setVoices(null); setLoadErr(null);
    voiceApi.library({ gender, language }).then((r) => { if (!live) return; setVoices(r.voices); setErrors(r.errors.map((e) => `${e.provider}: ${e.error}`)); setSupport(r.language_support ?? {}); })
      .catch((e: Error) => live && setLoadErr(e.message));
    return () => { live = false; };
  }, [gender, language]);

  const selected = (x: LibraryVoice) => (gender === 'female' ? v.prefs?.female_voice_id === x.id && v.prefs.female_provider === x.provider : v.prefs?.male_voice_id === x.id && v.prefs.male_provider === x.provider);
  async function preview(x: LibraryVoice) {
    setPreviewing(x.provider + x.id); v.stop();
    try { const { blob } = await voiceApi.preview(x.provider, x.id, language); await v.play(blob); } catch (e) { setErrors([(e as Error).message]); }
    finally { setPreviewing(null); }
  }
  const use = (x: LibraryVoice) => v.update(gender === 'female' ? { mode: 'female', female_provider: x.provider, female_voice_id: x.id } : { mode: 'male', male_provider: x.provider, male_voice_id: x.id });
  const weak = Object.entries(support).filter(([, s]) => s !== 'native');

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        {(['female', 'male'] as const).map((g) => (
          <button key={g} onClick={() => setGender(g)} aria-pressed={gender === g} className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${gender === g ? 'border-brand-500 bg-brand-500/10' : 'border-zinc-300 dark:border-white/15'}`}>
            {g === 'female' ? <UserRound size={14} /> : <User size={14} />} {g === 'female' ? 'Female voices' : 'Male voices'}
          </button>
        ))}
        <select aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-full border border-zinc-300 bg-transparent px-3 py-1.5 text-sm dark:border-white/15 dark:bg-[#14141f]">
          {LANGS.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
        </select>
      </div>
      {weak.length > 0 && <p className="mb-3 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">Natural {LANGS.find(([c]) => c === language)?.[1]} isn’t guaranteed on: {weak.map(([p, s]) => `${p} (${s === 'none' ? 'unsupported' : 'unverified'})`).join(', ')}. {Object.values(support).includes('native') ? 'Pick a voice from a provider marked native.' : 'No configured provider speaks this language natively — add Google Cloud TTS.'}</p>}
      {errors.map((e) => <p key={e} role="alert" className="mb-2 text-sm text-red-500">{e}</p>)}
      {loadErr && <p role="alert" className="mb-2 rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{loadErr}</p>}
      {!voices && !loadErr && <p className="flex items-center gap-2 text-sm opacity-60"><Loader2 size={14} className="animate-spin" /> Loading voices from your providers…</p>}
      {voices && voices.length === 0 && <p className="text-sm opacity-60">No {gender} voices for this language from your configured providers.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {voices?.map((x) => (
          <div key={x.provider + x.id} className={`rounded-2xl border p-4 transition ${selected(x) ? 'border-brand-500 bg-brand-500/10' : 'border-zinc-200 dark:border-white/10'}`}>
            <div className="mb-2 flex items-center justify-between gap-2"><span className="truncate font-medium">{x.name}</span><Badge kind={x.gender} /></div>
            <div className="mb-3 text-xs opacity-60">{x.provider}{x.category ? ` · ${x.category}` : ''}{x.languages.length ? ` · ${x.languages.join(', ')}` : ''}</div>
            <div className="flex gap-2">
              <button onClick={() => void preview(x)} disabled={previewing !== null} className="flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-sm dark:border-white/15">{previewing === x.provider + x.id ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Preview</button>
              <button onClick={() => void use(x)} className="flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-sm text-white">{selected(x) ? <><Check size={13} /> In use</> : 'Use'}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MyVoices() {
  const v = useVoice();
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const clones = v.profiles.filter((p) => p.voice_type === 'cloned');
  async function preview(provider: string, id: string, lang: string) { try { const { blob } = await voiceApi.preview(provider, id, lang); await v.play(blob); } catch (e) { setErr((e as Error).message); } }
  async function act(id: string, fn: () => Promise<unknown>) { setBusy(id); setErr(null); try { await fn(); await v.reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); setConfirm(null); } }
  if (clones.length === 0) return <p className="text-sm opacity-60">No cloned voices yet. Create one in the “Clone my voice” tab.</p>;
  return (
    <div className="space-y-3">
      {err && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{err}</p>}
      {clones.map((p) => {
        const active = v.prefs?.cloned_profile_id === p.id;
        return (
          <div key={p.id} className={`rounded-2xl border p-4 ${active ? 'border-brand-500 bg-brand-500/10' : 'border-zinc-200 dark:border-white/10'}`}>
            <div className="mb-2 flex items-center gap-2"><Mic size={16} /><span className="font-medium">{p.name}</span><Badge kind="cloned" />{active && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-500">Active</span>}</div>
            <div className="mb-3 text-xs opacity-60">{p.provider} · {p.language} · consent {p.consent_status} · created {new Date(p.created_at).toLocaleDateString()}</div>
            {confirm === p.id ? (
              <div className="flex items-center gap-3 rounded-lg bg-red-500/10 p-2 text-sm">Delete this voice, also at {p.provider}?
                <button className="font-medium text-red-500" disabled={busy === p.id} onClick={() => void act(p.id, () => voiceApi.remove(p.id))}>{busy === p.id ? 'Deleting…' : 'Delete'}</button><button onClick={() => setConfirm(null)}>Cancel</button></div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => void preview(p.provider, p.provider_voice_id, p.language)} className="flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-sm dark:border-white/15"><Play size={13} /> Preview</button>
                <button onClick={() => void act(p.id, () => voiceApi.setDefault(p.id))} disabled={active} className="rounded-lg bg-brand-600 px-2.5 py-1 text-sm text-white disabled:opacity-40">{active ? 'Default' : 'Set as default'}</button>
                <button aria-label={`Delete ${p.name}`} onClick={() => setConfirm(p.id)} className="ml-auto rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"><Trash2 size={15} /></button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Settings({ inputDevice, setInputDevice }: { inputDevice: string; setInputDevice: (v: string) => void }) {
  const v = useVoice();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => { navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => {}); }, []);
  const p = v.prefs; if (!p) return null;
  const caps = v.providers.filter((x) => x.configured).map((x) => x.capabilities);
  const pitchOk = caps.some((c) => c.pitch);
  const canSink = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  const row = 'flex items-center justify-between gap-4 py-3';
  const sel = 'rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-white/15 dark:bg-[#14141f]';
  const Toggle = ({ k, label }: { k: 'auto_play' | 'hands_free' | 'push_to_talk'; label: string }) => (
    <label className={row}><span>{label}</span><input type="checkbox" checked={p[k]} onChange={(e) => void v.update({ [k]: e.target.checked })} /></label>
  );
  return (
    <div className="divide-y divide-zinc-200 dark:divide-white/10">
      {v.error && <p role="alert" className="mb-2 text-sm text-red-500">{v.error}</p>}
      <div className={row}><span>Voice mode</span>
        <select aria-label="Voice mode" className={sel} value={p.mode} onChange={(e) => void v.update({ mode: e.target.value as Mode })}><option value="cloned">My cloned voice</option><option value="female">Female AI voice</option><option value="male">Male AI voice</option></select></div>
      <div className={row}><span>Speaking language</span>
        <select aria-label="Speaking language" className={sel} value={p.language} onChange={(e) => void v.update({ language: e.target.value })}><option value="auto">Auto-detect</option>{LANGS.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select></div>
      <label className={row}><span>Speaking speed <b className="tabular-nums">{p.speed.toFixed(2)}×</b></span><input type="range" min={0.7} max={1.2} step={0.05} value={p.speed} onChange={(e) => void v.update({ speed: Number(e.target.value) })} /></label>
      <label className={row}><span>Volume <b className="tabular-nums">{Math.round(p.volume * 100)}%</b></span><input type="range" min={0} max={1} step={0.05} value={p.volume} onChange={(e) => void v.update({ volume: Number(e.target.value) })} /></label>
      <label className={`${row} ${pitchOk ? '' : 'opacity-50'}`}><span>Pitch <b className="tabular-nums">{p.pitch.toFixed(0)}</b><small className="ml-2 opacity-70">{pitchOk ? 'Google voices only' : 'no configured provider supports pitch'}</small></span>
        <input type="range" min={-10} max={10} step={1} disabled={!pitchOk} value={p.pitch} onChange={(e) => void v.update({ pitch: Number(e.target.value) })} /></label>
      <Toggle k="auto_play" label="Auto-play AI responses" />
      <Toggle k="hands_free" label="Hands-free conversation" />
      <Toggle k="push_to_talk" label="Push-to-talk" />
      <div className={row}><span>Microphone <small className="opacity-60">(this device)</small></span>
        <select aria-label="Microphone" className={`${sel} max-w-[14rem]`} value={inputDevice} onChange={(e) => { setInputDevice(e.target.value); localStorage.setItem('voice.inputDeviceId', e.target.value); }}>
          <option value="">System default</option>{devices.filter((d) => d.kind === 'audioinput').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Microphone'}</option>)}</select></div>
      <div className={row}><span>Audio output <small className="opacity-60">(this device)</small></span>
        {canSink ? <select aria-label="Audio output" className={`${sel} max-w-[14rem]`} defaultValue={localStorage.getItem('voice.outputDeviceId') ?? ''} onChange={(e) => localStorage.setItem('voice.outputDeviceId', e.target.value)}>
          <option value="">System default</option>{devices.filter((d) => d.kind === 'audiooutput').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Speaker'}</option>)}</select>
          : <span className="text-xs opacity-60">Not supported by this browser</span>}</div>
      <div className="py-3"><p className="mb-2 text-sm opacity-60">Hands-free and push-to-talk are saved now and take effect once live conversation ships (needs the AI + speech-recognition phases).</p><Waveform active={v.speaking === 'playing'} /></div>
    </div>
  );
}
