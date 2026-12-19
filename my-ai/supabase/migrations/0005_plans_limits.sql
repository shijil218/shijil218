-- MY AI — Phase 8: plans, subscriptions, usage limits.
-- Clients may READ plans and their own subscription. Nobody but the backend (service role) can write them,
-- so a user cannot upgrade themselves. Payments are NOT integrated here: set subscriptions via SQL or a future webhook.

create table public.plans (
  id text primary key check (id ~ '^[a-z0-9_]{2,30}$'),
  name text not null,
  sort_order int not null default 0,
  daily_messages int check (daily_messages >= 0),       -- NULL = unlimited
  monthly_tokens bigint check (monthly_tokens >= 0),
  monthly_tts_chars bigint check (monthly_tts_chars >= 0),
  max_voice_clones int check (max_voice_clones >= 0),
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id),
  status text not null default 'active' check (status in ('active','past_due','canceled')),
  current_period_end timestamptz,                       -- NULL = no expiry
  source text not null default 'manual' check (source in ('manual','stripe')),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_updated before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Usage made with the user's OWN provider key costs us nothing, so it is not counted against plan limits.
alter table public.usage_logs add column byok boolean not null default false;
create index usage_logs_user_byok_idx on public.usage_logs (user_id, created_at desc) where not byok;

alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
create policy plans_select on public.plans for select to authenticated using (true);
create policy subs_select on public.subscriptions for select to authenticated using (user_id = auth.uid());
revoke all on public.plans, public.subscriptions from anon, authenticated;
grant select on public.plans, public.subscriptions to authenticated;

-- Editable defaults. NULL means unlimited. Change these to fit your costs.
insert into public.plans (id, name, sort_order, daily_messages, monthly_tokens, monthly_tts_chars, max_voice_clones) values
  ('free', 'Free', 0, 30,   200000,  20000, 1),
  ('pro',  'Pro',  1, 1000, 5000000, 500000, 5);
