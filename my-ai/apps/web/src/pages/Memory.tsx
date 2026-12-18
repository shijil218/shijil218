import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Download, Pencil, Pin, PinOff, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { CATEGORIES, memoryApi, type Category, type Memory } from '../lib/memoryApi';

const SRC: Record<Memory['source'], string> = { user: 'Added by you', chat_request: 'You asked in chat', chat_message: 'Saved from a message' };

function Switch({ on, label, hint, onChange }: { on: boolean; label: string; hint: string; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-2">
      <input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-brand-600" />
      <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs opacity-60">{hint}</span></span>
    </label>
  );
}

export function MemoryPage() {
  const [mems, setMems] = useState<Memory[] | null>(null);
  const [enabled, setEnabled] = useState(true); const [auto, setAuto] = useState(true); const [limit, setLimit] = useState(200);
  const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const [draft, setDraft] = useState(''); const [cat, setCat] = useState<Category>('other');
  const [editing, setEditing] = useState<string | null>(null); const [edit, setEdit] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);

  const load = () => memoryApi.list().then((r) => { setMems(r.memories); setEnabled(r.enabled); setAuto(r.auto_save); setLimit(r.limit); }).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const run = async (f: () => Promise<unknown>, ok?: string) => { setErr(null); setInfo(null); try { await f(); if (ok) setInfo(ok); await load(); } catch (e) { setErr((e as Error).message); } };

  const setFlag = (patch: { memory_enabled?: boolean; memory_auto_save?: boolean }) => run(() => api.updateMe(patch));
  async function download() {
    try {
      const url = URL.createObjectURL(await memoryApi.exportJson());
      const a = document.createElement('a'); a.href = url; a.download = 'my-ai-memory.json'; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="mx-auto h-full max-w-2xl overflow-y-auto p-5">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm opacity-70 hover:opacity-100"><ArrowLeft size={14} /> Back to chat</Link>
      <h1 className="mb-1 text-2xl font-semibold">Memory</h1>
      <p className="mb-4 text-sm opacity-70">Short notes you choose to keep, so MY AI can personalise answers. Nothing is saved unless you add it or ask in chat (“remember that …”). You can see, edit, export and delete everything here.</p>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-500">{err}</p>}
      {info && <p role="status" className="mb-3 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400">{info}</p>}

      <div className="mb-5 rounded-2xl border border-zinc-200 px-4 py-2 dark:border-white/10">
        <Switch on={enabled} label="Use memory" hint="When off, saved notes are neither used in answers nor added to. Your notes are kept." onChange={(v) => { setEnabled(v); void setFlag({ memory_enabled: v }); }} />
        <Switch on={auto} label="Save when I ask in chat" hint="Lets “remember that I’m vegetarian” save a note. Turn off to save only from this page." onChange={(v) => { setAuto(v); void setFlag({ memory_auto_save: v }); }} />
      </div>

      <form className="mb-5 rounded-2xl border border-zinc-200 p-3 dark:border-white/10" onSubmit={(e) => { e.preventDefault(); const c = draft.trim(); if (!c) return; void run(async () => { const r = await memoryApi.create({ content: c, category: cat }); if (r.duplicate) setInfo('You already have that note.'); setDraft(''); }, 'Saved.'); }}>
        <label htmlFor="mem-new" className="mb-1 block text-sm font-medium">Add a note</label>
        <textarea id="mem-new" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} rows={2} placeholder="e.g. I prefer short answers. I live in Kannur."
          className="w-full resize-none rounded-xl border border-zinc-300 bg-transparent p-2 text-sm outline-none focus:border-brand-500 dark:border-white/15" />
        <div className="mt-2 flex items-center gap-2">
          <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value as Category)} className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-white/15 dark:bg-[#14141f]">{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <span className="flex-1 text-xs opacity-50">{draft.length}/500 · Don’t save passwords, card or ID numbers.</span>
          <button disabled={!draft.trim()} className="rounded-xl bg-gradient-to-br from-brand-600 to-fuchsia-500 px-4 py-1.5 text-sm text-white disabled:opacity-40">Save</button>
        </div>
      </form>

      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Saved notes {mems && <span className="text-sm font-normal opacity-60">({mems.length}/{limit})</span>}</h2>
        <span className="flex gap-1">
          <button onClick={() => void download()} disabled={!mems?.length} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-white/5"><Download size={14} /> Export</button>
          <button onClick={() => setConfirmAll(true)} disabled={!mems?.length} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-red-500 hover:bg-red-500/10 disabled:opacity-40"><Trash2 size={14} /> Delete all</button>
        </span>
      </div>
      {confirmAll && (
        <div role="alertdialog" aria-label="Confirm delete all" className="mb-3 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/5 p-3 text-sm">
          <span className="flex-1">Delete all {mems?.length} notes? This can’t be undone.</span>
          <button onClick={() => { setConfirmAll(false); void run(() => memoryApi.removeAll(), 'All notes deleted.'); }} className="rounded-lg bg-red-500 px-3 py-1 text-white">Delete all</button>
          <button onClick={() => setConfirmAll(false)} className="rounded-lg px-3 py-1 hover:bg-black/5 dark:hover:bg-white/10">Cancel</button>
        </div>
      )}
      {!mems && !err && <p className="opacity-60">Loading…</p>}
      {mems?.length === 0 && <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-sm opacity-60 dark:border-white/15">No notes yet. Add one above, or tell MY AI “remember that …” in a chat.</p>}
      <ul className="space-y-2">
        {mems?.map((m) => (
          <li key={m.id} className="rounded-2xl border border-zinc-200 p-3 dark:border-white/10">
            {editing === m.id ? (
              <div className="flex gap-2">
                <textarea aria-label="Edit note" value={edit} onChange={(e) => setEdit(e.target.value)} maxLength={500} rows={2} className="flex-1 resize-none rounded-lg border border-zinc-300 bg-transparent p-2 text-sm dark:border-white/15" />
                <button aria-label="Save edit" onClick={() => { setEditing(null); void run(() => memoryApi.update(m.id, { content: edit.trim() })); }} className="rounded-lg p-2 hover:bg-zinc-100 dark:hover:bg-white/10"><Check size={16} /></button>
                <button aria-label="Cancel edit" onClick={() => setEditing(null)} className="rounded-lg p-2 hover:bg-zinc-100 dark:hover:bg-white/10"><X size={16} /></button>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><p className="whitespace-pre-wrap break-words text-sm">{m.content}</p>
                  <p className="mt-1 text-[11px] opacity-50">{m.category} · {SRC[m.source]} · {new Date(m.updated_at).toLocaleDateString()}{m.pinned && ' · pinned'}</p></div>
                <button aria-label={m.pinned ? 'Unpin' : 'Pin'} title="Pinned notes are used first" onClick={() => void run(() => memoryApi.update(m.id, { pinned: !m.pinned }))} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10">{m.pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
                <button aria-label="Edit note" onClick={() => { setEditing(m.id); setEdit(m.content); }} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><Pencil size={14} /></button>
                <button aria-label="Delete note" onClick={() => void run(() => memoryApi.remove(m.id))} className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"><Trash2 size={14} /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
