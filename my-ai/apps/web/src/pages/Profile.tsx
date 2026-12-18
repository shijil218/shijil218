import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../lib/api';
import { applyTheme, currentTheme, type Theme } from '../lib/theme';
import type { Profile as P } from '../lib/types';
import { useAuth } from '../auth/AuthProvider';

const LANGS = [['en', 'English'], ['ml', 'Malayalam (മലയാളം)'], ['ml-Latn', 'Manglish'], ['hi', 'Hindi (हिन्दी)'], ['ta', 'Tamil (தமிழ்)']];

export function Profile() {
  const { session } = useAuth();
  const [p, setP] = useState<P | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => { api.me().then((r) => setP(r.profile)).catch((e: Error) => setError(e.message)); }, []);

  async function save(patch: Partial<P>) {
    setError(null); setSaved(false);
    try {
      const r = await api.updateMe(patch);
      setP(r.profile); setSaved(true);
      if (patch.theme) applyTheme(patch.theme);
    } catch (e) { setError((e as Error).message); }
  }

  const sel = 'w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-2 dark:border-white/15 dark:bg-[#14141f]';
  return (
    <div className="mx-auto h-full max-w-xl overflow-y-auto p-5">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm opacity-70 hover:opacity-100"><ArrowLeft size={14} /> Back to chat</Link>
      <h1 className="mb-1 text-2xl font-semibold">Profile & preferences</h1>
      <p className="mb-6 text-sm opacity-60">{session?.user.email}</p>
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-500/10 p-2 text-sm text-red-500">{error}</p>}
      {saved && <p role="status" className="mb-3 rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-600">Saved.</p>}
      {!p ? !error && <p className="opacity-60">Loading…</p> : (
        <div className="space-y-5">
          <label className="block"><span className="mb-1 block text-sm font-medium">Display name</span>
            <input defaultValue={p.display_name ?? ''} maxLength={80} className={sel}
              onBlur={(e) => e.target.value !== (p.display_name ?? '') && save({ display_name: e.target.value.trim() || null })} /></label>
          <label className="block"><span className="mb-1 block text-sm font-medium">Theme</span>
            <select className={sel} value={currentTheme()} onChange={(e) => save({ theme: e.target.value as Theme })}>
              <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <label className="block"><span className="mb-1 block text-sm font-medium">Chat language</span>
            <select className={sel} value={p.chat_language} onChange={(e) => save({ chat_language: e.target.value })}>
              {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
      )}
    </div>
  );
}
