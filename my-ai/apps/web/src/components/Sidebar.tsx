import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { AudioLines, BarChart3, Brain, Laptop, Check, Cpu, MessageSquare, Pencil, Plus, Search, Trash2, User, X, LogOut } from 'lucide-react';
import type { Conversation } from '../lib/types';
import { Logo } from './Logo';

type Props = {
  conversations: Conversation[];
  activeId?: string;
  query: string;
  onQuery: (q: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onSignOut: () => void;
  onNavigate: () => void;
  email?: string | null;
};

export function Sidebar(p: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center gap-2 px-1 pt-1"><Logo /><span className="font-semibold tracking-tight">MY AI</span></div>
      <button onClick={p.onNew} className="flex items-center gap-2 rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium transition hover:bg-zinc-100 dark:border-white/10 dark:hover:bg-white/5">
        <Plus size={16} /> New chat
      </button>
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
        <input aria-label="Search conversations" placeholder="Search chats" value={p.query} onChange={(e) => p.onQuery(e.target.value)}
          className="w-full rounded-xl bg-zinc-100 py-2 pl-8 pr-3 text-sm outline-none focus:ring-2 focus:ring-brand-500/50 dark:bg-white/5" />
      </div>
      <nav aria-label="Conversations" className="-mx-1 flex-1 space-y-0.5 overflow-y-auto px-1">
        {p.conversations.length === 0 && <p className="px-2 py-4 text-sm opacity-50">{p.query ? 'No matching chats.' : 'No chats yet. Start one!'}</p>}
        {p.conversations.map((c) => (
          <div key={c.id} className="group relative">
            {editing === c.id ? (
              <form className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-white/10"
                onSubmit={(e) => { e.preventDefault(); if (draft.trim()) p.onRename(c.id, draft.trim()); setEditing(null); }}>
                <input autoFocus value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} aria-label="Chat title"
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm outline-none" />
                <button aria-label="Save title" className="p-1"><Check size={14} /></button>
                <button type="button" aria-label="Cancel" className="p-1" onClick={() => setEditing(null)}><X size={14} /></button>
              </form>
            ) : confirmDel === c.id ? (
              <div className="flex items-center justify-between rounded-lg bg-red-500/10 px-3 py-2 text-sm">
                <span>Delete?</span>
                <span className="flex gap-2">
                  <button className="font-medium text-red-500" onClick={() => { p.onDelete(c.id); setConfirmDel(null); }}>Yes</button>
                  <button onClick={() => setConfirmDel(null)}>No</button>
                </span>
              </div>
            ) : (
              <NavLink to={`/c/${c.id}`} onClick={p.onNavigate}
                className={({ isActive }) => `flex items-center gap-2 rounded-lg px-3 py-2 pr-16 text-sm transition ${isActive ? 'bg-brand-500/15 font-medium' : 'hover:bg-zinc-100 dark:hover:bg-white/5'}`}>
                <MessageSquare size={14} className="shrink-0 opacity-60" />
                <span className="truncate">{c.title}</span>
                <span className="absolute right-1 top-1/2 flex -translate-y-1/2 gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100">
                  <button aria-label={`Rename ${c.title}`} className="rounded p-1.5 hover:bg-black/10 dark:hover:bg-white/10"
                    onClick={(e) => { e.preventDefault(); setDraft(c.title); setEditing(c.id); }}><Pencil size={13} /></button>
                  <button aria-label={`Delete ${c.title}`} className="rounded p-1.5 hover:bg-black/10 dark:hover:bg-white/10"
                    onClick={(e) => { e.preventDefault(); setConfirmDel(c.id); }}><Trash2 size={13} /></button>
                </span>
              </NavLink>
            )}
          </div>
        ))}
      </nav>
      <div className="border-t border-zinc-200 pt-2 dark:border-white/10">
        <NavLink to="/ai" onClick={p.onNavigate} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <Cpu size={14} /> AI models & keys
        </NavLink>
        <NavLink to="/usage" onClick={p.onNavigate} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <BarChart3 size={14} /> Usage
        </NavLink>
        <NavLink to="/memory" onClick={p.onNavigate} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <Brain size={14} /> Memory
        </NavLink>
        <NavLink to="/voice" onClick={p.onNavigate} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <AudioLines size={14} /> Voice Studio
        </NavLink>
        <NavLink to="/devices" onClick={p.onNavigate} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <Laptop size={14} /> Devices
        </NavLink>
        <NavLink to="/profile" onClick={p.onNavigate} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <User size={14} /> <span className="truncate">{p.email ?? 'Profile'}</span>
        </NavLink>
        <button onClick={p.onSignOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/5">
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </div>
  );
}
