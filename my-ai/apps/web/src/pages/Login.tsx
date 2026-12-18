import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { Logo } from '../components/Logo';

export function Login() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) setInfo('Check your inbox to confirm your email, then sign in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally { setBusy(false); }
  }

  async function reset() {
    if (!email) return setError('Enter your email first.');
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) setError(error.message); else setInfo('Password reset email sent.');
  }

  return (
    <div className="relative grid min-h-full place-items-center overflow-hidden p-4">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-brand-600/30 blur-3xl" />
      <form onSubmit={submit} className="glass relative w-full max-w-sm animate-pop rounded-3xl border border-zinc-200 p-7 shadow-2xl dark:border-white/10">
        <div className="mb-6 flex items-center gap-3"><Logo size={40} /><div><h1 className="text-xl font-semibold">MY AI</h1><p className="text-sm opacity-60">Your personal voice assistant</p></div></div>
        <label className="mb-1 block text-sm font-medium" htmlFor="email">Email</label>
        <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
          className="mb-3 w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-2.5 outline-none focus:border-brand-500 dark:border-white/15" />
        <label className="mb-1 block text-sm font-medium" htmlFor="password">Password</label>
        <input id="password" type="password" required minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
          value={password} onChange={(e) => setPassword(e.target.value)}
          className="mb-4 w-full rounded-xl border border-zinc-300 bg-transparent px-3 py-2.5 outline-none focus:border-brand-500 dark:border-white/15" />
        {error && <p role="alert" className="mb-3 rounded-lg bg-red-500/10 p-2 text-sm text-red-500">{error}</p>}
        {info && <p role="status" className="mb-3 rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-600 dark:text-emerald-400">{info}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-gradient-to-r from-brand-600 to-fuchsia-500 py-2.5 font-medium text-white shadow-lg shadow-brand-600/30 transition hover:opacity-90 disabled:opacity-50">
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>
        <div className="mt-4 flex justify-between text-sm">
          <button type="button" className="text-brand-500 hover:underline" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); setInfo(null); }}>
            {mode === 'signin' ? 'Create an account' : 'I have an account'}
          </button>
          {mode === 'signin' && <button type="button" className="opacity-60 hover:underline" onClick={reset}>Forgot password?</button>}
        </div>
      </form>
    </div>
  );
}
