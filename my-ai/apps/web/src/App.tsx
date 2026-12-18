import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useMatch, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { isConfigured } from './lib/env';
import { api } from './lib/api';
import { applyTheme, currentTheme } from './lib/theme';
import { devicesApi } from './lib/devicesApi';
import { usePolling, useOnline } from './lib/sync';
import { DevicesPage } from './pages/Devices';
import type { Conversation } from './lib/types';
import { Login } from './pages/Login';
import { Chat } from './pages/Chat';
import { Profile } from './pages/Profile';
import { VoiceStudio } from './pages/VoiceStudio';
import { AiSettings } from './pages/AiSettings';
import { MemoryPage } from './pages/Memory';
import { Usage } from './pages/Usage';
import { VoiceProvider } from './auth/VoiceProvider';
import { Sidebar } from './components/Sidebar';
import { SetupNeeded } from './components/SetupNeeded';

export type ShellCtx = { refresh: () => void; openMenu: () => void };

function Shell() {
  const { session, signOut } = useAuth();
  const nav = useNavigate();
  const id = useMatch('/c/:id')?.params.id;
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api.listConversations(query || undefined).then((r) => { setConvs(r.conversations); setErr(null); }).catch((e: Error) => setErr(e.message));
  }, [query]);

  useEffect(() => { const t = setTimeout(refresh, query ? 250 : 0); return () => clearTimeout(t); }, [refresh, query]);

  // ── cross-device sync ──
  const online = useOnline();
  usePolling(refresh, 12_000);                                   // chats created/renamed/deleted on other devices
  usePolling(() => { void devicesApi.register().catch(() => {}); }, 5 * 60_000);  // "last seen" heartbeat
  useEffect(() => { void devicesApi.register().catch(() => {}); }, []);
  useEffect(() => { api.me().then((r) => applyTheme(r.profile.theme)).catch(() => {}); }, []); // theme follows the account, not just this browser

  return (
    <div className="flex h-full">
      {menu && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setMenu(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-40 w-72 border-r border-zinc-200 bg-white transition-transform dark:border-white/10 dark:bg-[#0f0f18] md:static md:translate-x-0 ${menu ? 'translate-x-0' : '-translate-x-full'}`}>
        <Sidebar
          conversations={convs} activeId={id} query={query} onQuery={setQuery} email={session?.user.email}
          onNew={() => { nav('/'); setMenu(false); }}
          onRename={async (cid, t) => { try { await api.rename(cid, t); refresh(); } catch (e) { setErr((e as Error).message); } }}
          onDelete={async (cid) => { try { await api.remove(cid); if (cid === id) nav('/'); refresh(); } catch (e) { setErr((e as Error).message); } }}
          onSignOut={signOut} onNavigate={() => setMenu(false)}
        />
      </aside>
      <main className="min-w-0 flex-1">
        {!online && <p role="status" data-testid="offline" className="bg-amber-500/15 px-3 py-1.5 text-center text-xs text-amber-700 dark:text-amber-300">You’re offline. Reconnect to send messages — everything will sync automatically.</p>}
        {err && <p role="alert" className="bg-red-500/10 px-3 py-1.5 text-center text-xs text-red-500">{err}</p>}
        <Outlet context={{ refresh, openMenu: () => setMenu(true) } satisfies ShellCtx} />
      </main>
    </div>
  );
}

function Gate() {
  const { session, loading } = useAuth();
  if (loading) return <div className="grid h-full place-items-center opacity-60">Loading…</div>;
  if (!session) return <Login />;
  return (
    <VoiceProvider>
    <Routes>
      <Route element={<Shell />}>
        <Route path="profile" element={<Profile />} />
        <Route path="voice" element={<VoiceStudio />} />
        <Route path="ai" element={<AiSettings />} />
        <Route path="usage" element={<Usage />} />
        <Route path="memory" element={<MemoryPage />} />
        <Route path="devices" element={<DevicesPage />} />
        {/* One splat route for "/" and "/c/:id": the first message flips / → /c/:id and must not remount Chat (it would kill a live voice conversation). */}
        <Route path="*" element={<Chat />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </VoiceProvider>
  );
}

export default function App() {
  useEffect(() => applyTheme(currentTheme()), []);
  if (!isConfigured) return <SetupNeeded />;
  return (
    <BrowserRouter>
      <AuthProvider><Gate /></AuthProvider>
    </BrowserRouter>
  );
}
