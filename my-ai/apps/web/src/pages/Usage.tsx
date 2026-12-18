import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { aiApi, type Usage as U } from '../lib/aiApi';

const fmt = (n: number) => n.toLocaleString();

export function Usage() {
  const [days, setDays] = useState(30); const [u, setU] = useState<U | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setU(null); aiApi.usage(days).then(setU).catch((e: Error) => setErr(e.message)); }, [days]);
  const max = Math.max(1, ...(u?.daily.map((d) => d.tokens) ?? [1]));
  return (
    <div className="mx-auto h-full max-w-2xl overflow-y-auto p-5">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm opacity-70 hover:opacity-100"><ArrowLeft size={14} /> Back to chat</Link>
      <div className="mb-4 flex items-center justify-between"><h1 className="text-2xl font-semibold">Usage</h1>
        <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-white/15 dark:bg-[#14141f]">{[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select></div>
      {err && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{err}</p>}
      {!u && !err && <p className="opacity-60">Loading…</p>}
      {u && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Requests', u.total_requests], ['Tokens in', u.total_tokens_in], ['Tokens out', u.total_tokens_out], ['Failed', u.errors]].map(([l, v]) => (
              <div key={l as string} className="rounded-2xl border border-zinc-200 p-3 dark:border-white/10"><div className="text-xs opacity-60">{l}</div><div className="text-xl font-semibold tabular-nums">{fmt(v as number)}</div></div>))}
          </div>
          <h2 className="mb-2 font-semibold">Tokens per day</h2>
          <div className="mb-5 flex h-28 items-end gap-1 rounded-2xl border border-zinc-200 p-3 dark:border-white/10" role="img" aria-label="Daily token usage">
            {u.daily.length === 0 && <span className="text-sm opacity-60">No usage yet.</span>}
            {u.daily.map((d) => <div key={d.date} title={`${d.date}: ${fmt(d.tokens)} tokens`} style={{ height: `${Math.max(4, (d.tokens / max) * 100)}%` }} className="min-w-[6px] flex-1 rounded-t bg-gradient-to-t from-brand-600 to-fuchsia-500" />)}
          </div>
          <h2 className="mb-2 font-semibold">By model</h2>
          <table className="w-full text-sm"><thead><tr className="text-left opacity-60"><th className="py-1">Model</th><th>Requests</th><th>In</th><th>Out</th></tr></thead>
            <tbody>{u.models.map((m) => <tr key={m.provider + m.model} className="border-t border-zinc-200 dark:border-white/10"><td className="py-1.5">{m.model}<div className="text-xs opacity-60">{m.provider}</div></td><td className="tabular-nums">{fmt(m.requests)}</td><td className="tabular-nums">{fmt(m.tokens_in)}</td><td className="tabular-nums">{fmt(m.tokens_out)}</td></tr>)}</tbody></table>
          <p className="mt-3 text-xs opacity-50">{u.note}</p>
        </>
      )}
    </div>
  );
}
