import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mic, Square, Trash2, Upload, XCircle } from 'lucide-react';
import { analyzeFile, useRecorder, type Recording } from '../lib/useRecorder';
import type { Quality } from '../lib/audioQuality';
import { LANGS, voiceApi, type ProviderInfo } from '../lib/voiceApi';
import { useVoice } from '../auth/VoiceProvider';
import { Waveform } from './Waveform';

type Sample = { id: string; name: string; blob: Blob; quality: Quality | null };
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function QualityBadge({ q }: { q: Quality | null }) {
  if (!q) return <span className="text-xs opacity-60">Checking…</span>;
  return (
    <div className="mt-1 space-y-0.5 text-xs">
      <div className={`flex items-center gap-1 ${q.ok ? 'text-emerald-500' : 'text-red-500'}`}>
        {q.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
        {fmt(q.durationSec)} · SNR {q.snrDb.toFixed(0)} dB · noise floor {q.noiseFloorDb.toFixed(0)} dBFS · peak {(q.peak * 100).toFixed(0)}%
      </div>
      {q.errors.map((e) => <div key={e} className="flex items-start gap-1 text-red-500"><XCircle size={13} className="mt-0.5 shrink-0" />{e}</div>)}
      {q.warnings.map((e) => <div key={e} className="flex items-start gap-1 text-amber-500"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{e}</div>)}
    </div>
  );
}

export function CloneStudio({ providers, inputDeviceId }: { providers: ProviderInfo[]; inputDeviceId?: string }) {
  const voice = useVoice();
  const rec = useRecorder(inputDeviceId);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('en');
  const [own, setOwn] = useState(false);
  const [other, setOther] = useState(false);
  const [subject, setSubject] = useState('');
  const [authNote, setAuthNote] = useState('');
  const [consent, setConsent] = useState<{ version: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { voiceApi.consent().then(setConsent).catch((e: Error) => setError(e.message)); }, []);

  const cloner = providers.find((p) => p.configured && p.capabilities.clone);
  const totalSec = samples.reduce((n, s) => n + (s.quality?.durationSec ?? 0), 0);
  const blocking = samples.some((s) => s.quality && !s.quality.ok);
  const consentOk = own || (other && subject.trim() && authNote.trim());
  const canSubmit = Boolean(cloner && name.trim() && samples.length && !blocking && samples.every((s) => s.quality) && consentOk && consent && !busy);

  const addRecording = (r: Recording | null) => r && setSamples((s) => [...s, { id: crypto.randomUUID(), name: r.name, blob: r.blob, quality: r.quality }]);

  async function addFiles(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files)) {
      if (!/\.(wav|mp3)$/i.test(f.name)) { setError(`"${f.name}" is not a WAV or MP3 file.`); continue; }
      if (f.size > 10 * 1024 * 1024) { setError(`"${f.name}" is larger than 10 MB.`); continue; }
      const id = crypto.randomUUID();
      setSamples((s) => [...s, { id, name: f.name, blob: f, quality: null }]);
      analyzeFile(f).then((q) => setSamples((s) => s.map((x) => (x.id === id ? { ...x, quality: q } : x))))
        .catch(() => setSamples((s) => s.map((x) => (x.id === id ? { ...x, quality: { durationSec: 0, peak: 0, clippingPct: 0, noiseFloorDb: 0, snrDb: 0, errors: ['Could not decode this audio file.'], warnings: [], ok: false } } : x))));
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  async function submit() {
    if (!cloner || !consent) return;
    setBusy(true); setError(null); setDone(null);
    const f = new FormData();
    f.set('name', name.trim()); f.set('provider', cloner.id); f.set('language', language);
    f.set('statement_version', consent.version);
    f.set('attests_own_voice', String(own)); f.set('attests_authorization', String(other));
    if (!own) { f.set('subject_name', subject.trim()); f.set('authorization_note', authNote.trim()); }
    samples.forEach((s) => f.append('samples', s.blob, s.name));
    try {
      const r = await voiceApi.clone(f);       // success is claimed ONLY after the server confirms the provider created it
      setDone(`"${r.profile.name}" is ready.`);
      setSamples([]); setName(''); setOwn(false); setOther(false);
      await voice.reload();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const level = rec.state === 'recording';
  return (
    <div className="space-y-6">
      {!cloner && (
        <div role="note" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <b>Voice cloning isn’t available.</b> No configured provider supports it. ElevenLabs does; set <code>ELEVENLABS_API_KEY</code> on the server (see docs/VOICE.md).
          You can still use the professional female and male voices.
        </div>
      )}

      <section className="rounded-3xl border border-zinc-200 p-5 dark:border-white/10">
        <h3 className="mb-1 font-semibold">1 · Record or upload samples</h3>
        <p className="mb-4 text-sm opacity-60">Aim for 1–3 minutes of clear speech in a quiet room. WAV or MP3, up to 10 MB each.</p>
        <div className="mb-4 flex flex-col items-center gap-3">
          <button onClick={() => (level ? addRecording(rec.stop()) : void rec.start())} disabled={rec.state === 'requesting'}
            aria-label={level ? 'Stop recording' : 'Start recording'}
            className={`relative grid h-24 w-24 place-items-center rounded-full text-white shadow-xl transition ${level ? 'bg-red-500' : 'bg-gradient-to-br from-brand-600 to-fuchsia-500'}`}>
            {level && <span className="absolute inset-0 animate-ping rounded-full bg-red-500/40" />}
            {level ? <Square size={28} className="relative" /> : <Mic size={32} className="relative" />}
          </button>
          <div className="text-sm tabular-nums">{level ? <span className="text-red-500">● {fmt(rec.seconds)}</span> : rec.state === 'requesting' ? 'Waiting for microphone permission…' : 'Tap to record'}</div>
          <Waveform analyser={rec.analyser} active={level} className="max-w-md" />
          {rec.error && <p role="alert" className="text-sm text-red-500">{rec.error}</p>}
        </div>
        <input ref={fileRef} type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
        <button onClick={() => fileRef.current?.click()} className="flex items-center gap-2 rounded-xl border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100 dark:border-white/15 dark:hover:bg-white/5"><Upload size={14} /> Upload WAV / MP3</button>
        {samples.length > 0 && (
          <ul className="mt-4 space-y-2">
            {samples.map((s) => (
              <li key={s.id} className="rounded-xl bg-zinc-100 p-3 dark:bg-white/5">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{s.name}</span>
                  <button aria-label={`Remove ${s.name}`} onClick={() => setSamples((x) => x.filter((y) => y.id !== s.id))}><Trash2 size={14} /></button></div>
                <audio controls src={URL.createObjectURL(s.blob)} className="mt-2 h-8 w-full" />
                <QualityBadge q={s.quality} />
              </li>
            ))}
            <li className="text-xs opacity-60">Total: {fmt(totalSec)}</li>
          </ul>
        )}
      </section>

      <section className="rounded-3xl border border-zinc-200 p-5 dark:border-white/10">
        <h3 className="mb-3 font-semibold">2 · Name your voice</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <input aria-label="Voice name" placeholder="e.g. My voice" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 dark:border-white/15" />
          <select aria-label="Primary language" value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 dark:border-white/15 dark:bg-[#14141f]">
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </section>

      <section className="rounded-3xl border border-zinc-200 p-5 dark:border-white/10">
        <h3 className="mb-2 font-semibold">3 · Consent</h3>
        <p className="mb-3 rounded-xl bg-zinc-100 p-3 text-sm leading-relaxed dark:bg-white/5">{consent?.text ?? 'Loading…'}</p>
        <label className="mb-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={own} onChange={(e) => { setOwn(e.target.checked); if (e.target.checked) setOther(false); }} /> This is <b>my own voice</b>, and I agree to the statement above.</label>
        <label className="mb-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={other} onChange={(e) => { setOther(e.target.checked); if (e.target.checked) setOwn(false); }} /> This is <b>another person’s voice</b> and I have their explicit written permission.</label>
        {other && (
          <div className="mt-2 grid gap-2">
            <input aria-label="Speaker's full name" placeholder="Speaker’s full name" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 dark:border-white/15" />
            <textarea aria-label="How they authorized this" placeholder="How did they authorize this? (e.g. signed release dated…)" maxLength={1000} value={authNote} onChange={(e) => setAuthNote(e.target.value)} className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 dark:border-white/15" />
          </div>
        )}
      </section>

      {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{error}</p>}
      {done && <p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400">{done} The provider confirmed creation. Find it under My voices.</p>}
      <button onClick={submit} disabled={!canSubmit} className="w-full rounded-2xl bg-gradient-to-r from-brand-600 to-fuchsia-500 py-3 font-medium text-white shadow-lg disabled:opacity-40">
        {busy ? 'Sending to provider…' : 'Create voice profile'}
      </button>
      <p className="text-center text-xs opacity-50">Your recordings are sent to {cloner?.id ?? 'the provider'} to create the voice and are not stored by MY AI.</p>
    </div>
  );
}
