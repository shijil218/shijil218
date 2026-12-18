import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Globe, Monitor, Pencil, Smartphone, Trash2, X } from 'lucide-react';
import { currentDeviceId, devicesApi, type Device } from '../lib/devicesApi';

const ICON = { web: Globe, android: Smartphone, windows: Monitor, other: Monitor } as const;
const ago = (iso: string) => { const s = (Date.now() - new Date(iso).getTime()) / 1000; return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

export function DevicesPage() {
  const [devs, setDevs] = useState<Device[] | null>(null);
  const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null); const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const me = currentDeviceId();
  const load = () => devicesApi.list().then((r) => setDevs(r.devices)).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const run = async (f: () => Promise<unknown>, ok?: string) => { setErr(null); setInfo(null); try { await f(); if (ok) setInfo(ok); await load(); } catch (e) { setErr((e as Error).message); } };
  return (
    <div className="mx-auto h-full max-w-2xl overflow-y-auto p-5">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm opacity-70 hover:opacity-100"><ArrowLeft size={14} /> Back to chat</Link>
      <h1 className="mb-1 text-2xl font-semibold">Devices</h1>
      <p className="mb-4 text-sm opacity-70">Where you’re signed in. Chats, memory, voice and AI settings sync across all of them automatically (new activity appears within ~10 seconds, or instantly when you switch back to the app).</p>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{err}</p>}
      {info && <p role="status" className="mb-3 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400">{info}</p>}
      {!devs && !err && <p className="opacity-60">Loading…</p>}
      <ul className="mb-5 space-y-2">
        {devs?.map((d) => { const I = ICON[d.platform]; return (
          <li key={d.id} className="flex items-center gap-3 rounded-2xl border border-zinc-200 p-3 dark:border-white/10">
            <I size={18} className="shrink-0 opacity-70" />
            <div className="min-w-0 flex-1">
              {editing === d.id ? (
                <div className="flex gap-1"><input aria-label="Device name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-white/15" />
                  <button aria-label="Save name" onClick={() => { setEditing(null); void run(() => devicesApi.rename(d.id, name.trim())); }} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><Check size={14} /></button>
                  <button aria-label="Cancel" onClick={() => setEditing(null)} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><X size={14} /></button></div>
              ) : (<>
                <p className="truncate text-sm font-medium">{d.name}{d.id === me && <span className="ml-2 rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-normal text-brand-600 dark:text-brand-400">This device</span>}</p>
                <p className="text-xs opacity-60">{d.platform} · active {ago(d.last_seen_at)} · added {new Date(d.created_at).toLocaleDateString()}</p></>)}
            </div>
            {editing !== d.id && <button aria-label={`Rename ${d.name}`} onClick={() => { setEditing(d.id); setName(d.name); }} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><Pencil size={14} /></button>}
            {d.id !== me && <button aria-label={`Remove ${d.name}`} onClick={() => void run(() => devicesApi.remove(d.id), 'Device removed from the list.')} className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"><Trash2 size={14} /></button>}
          </li>); })}
      </ul>
      <div className="rounded-2xl border border-zinc-200 p-4 dark:border-white/10">
        <h2 className="font-semibold">Sign out everywhere else</h2>
        <p className="mb-3 mt-1 text-xs opacity-70">Signs every other device out so it can’t refresh its login. A device may stay signed in for up to about an hour until its current access token expires. Removing a device from the list does <em>not</em> sign it out — use this for a lost or shared device.</p>
        {confirm ? (
          <div role="alertdialog" aria-label="Confirm sign out others" className="flex items-center gap-2 text-sm"><span className="flex-1">Sign out all other devices?</span>
            <button onClick={() => { setConfirm(false); void run(async () => { const r = await devicesApi.signOutOthers(); setInfo(`Signed out ${r.removed} other device${r.removed === 1 ? '' : 's'}.`); }); }} className="rounded-lg bg-red-500 px-3 py-1 text-white">Sign them out</button>
            <button onClick={() => setConfirm(false)} className="rounded-lg px-3 py-1 hover:bg-black/5 dark:hover:bg-white/10">Cancel</button></div>
        ) : <button onClick={() => setConfirm(true)} disabled={(devs?.length ?? 0) < 2} className="rounded-xl border border-red-500/50 px-4 py-1.5 text-sm text-red-500 hover:bg-red-500/10 disabled:opacity-40">Sign out other devices</button>}
      </div>
    </div>
  );
}
