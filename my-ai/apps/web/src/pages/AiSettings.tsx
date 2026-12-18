import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, Trash2 } from 'lucide-react';
import { aiApi, type AiProviderId, type AiProviderInfo, type AiSettings as S } from '../lib/aiApi';

const input = 'w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-2 dark:border-white/15 dark:bg-[#14141f]';

function ProviderRow({ p, storage, onChange }: { p: AiProviderInfo; storage: boolean; onChange: () => void }) {
  const [key, setKey] = useState(''); const [url, setUrl] = useState(p.base_url ?? ''); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  async function save() {
    setErr(null); setMsg(null);
    try { await aiApi.saveKey(p.id, { ...(key ? { api_key: key } : {}), ...(p.id === 'custom' ? { base_url: url } : {}) }); setKey(''); setMsg('Saved.'); onChange(); } catch (e) { setErr((e as Error).message); }
  }
  async function remove() { try { await aiApi.deleteKey(p.id); setMsg('Removed.'); onChange(); } catch (e) { setErr((e as Error).message); } }
  return (
    <div className="rounded-2xl border border-zinc-200 p-4 dark:border-white/10">
      <div className="mb-2 flex items-center justify-between"><span className="font-medium">{p.label}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${p.configured ? 'bg-emerald-500/15 text-emerald-500' : 'bg-zinc-500/15 text-zinc-500'}`}>{p.configured ? `Ready · ${p.source === 'user' ? `your key ${p.key_hint ?? ''}` : 'server key'}` : 'Not configured'}</span></div>
      {storage ? (
        <div className="space-y-2">
          {p.id === 'custom' && <input aria-label="Custom base URL" className={input} placeholder="https://your-endpoint/v1 (OpenAI-compatible)" value={url} onChange={(e) => setUrl(e.target.value)} />}
          <div className="flex gap-2">
            <input aria-label={`${p.label} API key`} type="password" autoComplete="off" className={input} placeholder={p.key_hint ? `Replace key (${p.key_hint})` : p.id === 'custom' ? 'API key (optional)' : 'Paste API key'} value={key} onChange={(e) => setKey(e.target.value)} />
            <button onClick={save} disabled={p.id === 'custom' ? !url.trim() : !key} className="flex items-center gap-1 rounded-xl bg-brand-600 px-3 text-sm text-white disabled:opacity-40"><KeyRound size={14} />Save</button>
            {p.source === 'user' && <button aria-label={`Remove ${p.label} key`} onClick={remove} className="rounded-xl p-2 text-red-500 hover:bg-red-500/10"><Trash2 size={15} /></button>}
          </div>
        </div>
      ) : <p className="text-xs opacity-60">Per-user key storage is off on this server (set AI_KEY_ENCRYPTION_SECRET). Keys come from server environment variables.</p>}
      {msg && <p role="status" className="mt-2 text-sm text-emerald-500">{msg}</p>}
      {err && <p role="alert" className="mt-2 text-sm text-red-500">{err}</p>}
    </div>
  );
}

export function AiSettings() {
  const [providers, setProviders] = useState<AiProviderInfo[]>([]); const [storage, setStorage] = useState(false);
  const [s, setS] = useState<S | null>(null); const [dsp, setDsp] = useState('');
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const load = () => Promise.all([aiApi.providers(), aiApi.settings()]).then(([p, st]) => { setProviders(p.providers); setStorage(p.key_storage); setS(st.settings); setDsp(st.default_system_prompt); }).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const ready = providers.filter((p) => p.configured);
  useEffect(() => { // live model lists for every ready provider (primary + fallbacks)
    ready.forEach((p) => { if (!models[p.id]) aiApi.models(p.id).then((r) => setModels((m) => ({ ...m, [p.id]: r.models }))).catch(() => setModels((m) => ({ ...m, [p.id]: [] }))); });
  }, [providers]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!s) return; setErr(null); setMsg(null);
    try { setS((await aiApi.saveSettings({ provider: s.provider, model: s.model, temperature: s.temperature, max_tokens: s.max_tokens, system_prompt: s.system_prompt?.trim() || null, fallback: s.fallback })).settings); setMsg('Saved.'); } catch (e) { setErr((e as Error).message); }
  }
  const ModelPick = ({ provider, value, onChange }: { provider: AiProviderId; value: string; onChange: (v: string) => void }) => (
    <select aria-label={`Model for ${provider}`} className={input} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{(models[provider]?.length ?? 0) === 0 ? 'No models listed — type below' : 'Select model'}</option>
      {value && !(models[provider] ?? []).includes(value) && <option value={value}>{value}</option>}
      {(models[provider] ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
    </select>
  );

  return (
    <div className="mx-auto h-full max-w-2xl overflow-y-auto p-5">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm opacity-70 hover:opacity-100"><ArrowLeft size={14} /> Back to chat</Link>
      <h1 className="mb-1 text-2xl font-semibold">AI models & keys</h1>
      <p className="mb-5 text-sm opacity-60">Keys are encrypted on the server and never sent back to your devices.</p>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{err}</p>}
      <h2 className="mb-2 font-semibold">Providers</h2>
      <div className="mb-6 space-y-3">{providers.map((p) => <ProviderRow key={p.id} p={p} storage={storage} onChange={() => void load()} />)}</div>
      {s && (
        <>
          <h2 className="mb-2 font-semibold">Defaults</h2>
          <div className="mb-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">Provider<select aria-label="Default provider" className={input} value={s.provider ?? ''} onChange={(e) => setS({ ...s, provider: (e.target.value || null) as AiProviderId | null, model: null })}>
                <option value="">Auto (first configured)</option>{ready.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
              <label className="block text-sm">Model{s.provider ? <ModelPick provider={s.provider} value={s.model ?? ''} onChange={(v) => setS({ ...s, model: v || null })} /> : <input className={input} disabled placeholder="Pick a provider" />}</label>
            </div>
            <label className="block text-sm">Temperature <b className="tabular-nums">{s.temperature.toFixed(1)}</b><input type="range" min={0} max={2} step={0.1} className="w-full" value={s.temperature} onChange={(e) => setS({ ...s, temperature: Number(e.target.value) })} />
              <span className="text-xs opacity-60">Lower = focused, higher = creative. Anthropic caps at 1.</span></label>
            <label className="block text-sm">Max response length (tokens) <b className="tabular-nums">{s.max_tokens}</b><input type="range" min={256} max={8192} step={256} className="w-full" value={s.max_tokens} onChange={(e) => setS({ ...s, max_tokens: Number(e.target.value) })} /></label>
            <label className="block text-sm">System instructions<textarea className={input} rows={4} maxLength={4000} placeholder={dsp} value={s.system_prompt ?? ''} onChange={(e) => setS({ ...s, system_prompt: e.target.value })} /></label>
          </div>
          <h2 className="mb-1 font-semibold">Automatic fallback</h2>
          <p className="mb-2 text-sm opacity-60">If the main model fails before it starts answering, MY AI tries these in order.</p>
          <div className="mb-3 space-y-2">
            {s.fallback.map((f, i) => (
              <div key={i} className="flex items-center gap-2">
                <select aria-label={`Fallback ${i + 1} provider`} className={input} value={f.provider} onChange={(e) => setS({ ...s, fallback: s.fallback.map((x, j) => (j === i ? { provider: e.target.value as AiProviderId, model: '' } : x)) })}>{ready.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
                <ModelPick provider={f.provider} value={f.model} onChange={(v) => setS({ ...s, fallback: s.fallback.map((x, j) => (j === i ? { ...x, model: v } : x)) })} />
                <button aria-label={`Remove fallback ${i + 1}`} onClick={() => setS({ ...s, fallback: s.fallback.filter((_, j) => j !== i) })} className="p-2 text-red-500"><Trash2 size={15} /></button>
              </div>
            ))}
            {s.fallback.length < 4 && ready.length > 0 && <button onClick={() => setS({ ...s, fallback: [...s.fallback, { provider: ready[0]!.id, model: '' }] })} className="rounded-xl border border-zinc-300 px-3 py-1.5 text-sm dark:border-white/15">+ Add fallback</button>}
          </div>
          {msg && <p role="status" className="mb-2 text-sm text-emerald-500">{msg}</p>}
          <button onClick={save} disabled={s.fallback.some((f) => !f.model)} className="rounded-xl bg-gradient-to-r from-brand-600 to-fuchsia-500 px-5 py-2.5 font-medium text-white disabled:opacity-40">Save settings</button>
        </>
      )}
    </div>
  );
}
