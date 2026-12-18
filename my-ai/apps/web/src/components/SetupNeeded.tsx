export function SetupNeeded() {
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="max-w-lg rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6">
        <h1 className="mb-2 text-xl font-semibold">Supabase is not configured</h1>
        <p className="mb-3 text-sm opacity-80">
          Copy <code>apps/web/.env.example</code> to <code>apps/web/.env</code> and set{' '}
          <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, then restart the dev server.
          See <code>docs/SETUP.md</code>.
        </p>
      </div>
    </div>
  );
}
