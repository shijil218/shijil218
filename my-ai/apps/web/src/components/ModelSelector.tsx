import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cpu } from 'lucide-react';
import { aiApi, type AiProviderId, type AiProviderInfo, type AiSettings } from '../lib/aiApi';

/** Provider + model picker. Models are listed live from the chosen provider. */
export function ModelSelector({ refreshKey = 0 }: { refreshKey?: number }) {
  const [providers, setProviders] = useState<AiProviderInfo[]>([]);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([aiApi.providers(), aiApi.settings()]).then(([p, s]) => { setProviders(p.providers); setSettings(s.settings); }).catch((e: Error) => setErr(e.message));
  }, [refreshKey]);
  const provider = settings?.provider ?? providers.find((p) => p.configured)?.id ?? null;
  useEffect(() => {
    if (!open || !provider) return;
    setModels([]); setErr(null);
    aiApi.models(provider).then((r) => setModels(r.models)).catch((e: Error) => setErr(e.message));
  }, [open, provider]);

  async function save(p: Partial<AiSettings>) {
    try { setSettings((await aiApi.saveSettings(p)).settings); setErr(null); } catch (e) { setErr((e as Error).message); }
  }
  const ready = providers.filter((p) => p.configured);
  const model = settings?.model ?? providers.find((p) => p.id === provider)?.default_model ?? null;
  const sel = 'w-full rounded-lg border border-zinc-300 bg-transparent px-2 py-1.5 text-sm dark:border-white/15 dark:bg-[#14141f]';

  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex max-w-[11rem] items-center gap-1.5 rounded-full border border-zinc-300 px-2.5 py-1 text-xs hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">
        <Cpu size={13} className="shrink-0" /><span className="truncate">{provider && model ? model : 'Choose model'}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-72 space-y-2 rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xl dark:border-white/10 dark:bg-[#14141f]">
          {ready.length === 0 ? (
            <p className="text-sm">No AI provider is configured. <Link to="/ai" className="text-brand-500 underline" onClick={() => setOpen(false)}>Add an API key</Link>.</p>
          ) : (
            <>
              <label className="block text-xs font-medium">Provider
                <select aria-label="Provider" className={sel} value={provider ?? ''} onChange={(e) => void save({ provider: e.target.value as AiProviderId, model: null })}>
                  {ready.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select></label>
              <label className="block text-xs font-medium">Model
                <select aria-label="Model" className={sel} value={model ?? ''} onChange={(e) => void save({ model: e.target.value })}>
                  {model && !models.includes(model) && <option value={model}>{model}</option>}
                  {models.map((m) => <option key={m} value={m}>{m}</option>)}
                  {!model && models.length === 0 && <option value="">Loading…</option>}
                </select></label>
            </>
          )}
          {err && <p role="alert" className="text-xs text-red-500">{err}</p>}
          <Link to="/ai" onClick={() => setOpen(false)} className="block text-xs text-brand-500 underline">AI settings, keys & fallback</Link>
        </div>
      )}
    </div>
  );
}
