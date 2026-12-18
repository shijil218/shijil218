-- MY AI — Phase 2: AI provider settings, per-user encrypted keys, usage logs.
-- Provider keys are AES-256-GCM encrypted by the backend and are NEVER readable by clients:
-- ai_provider_configs has no grants for authenticated/anon (service role only).

create table public.ai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text check (provider in ('openai','anthropic','gemini','custom')),
  model text check (char_length(model) <= 200),
  temperature numeric(3,2) not null default 0.7 check (temperature between 0 and 2),
  max_tokens integer not null default 2048 check (max_tokens between 16 and 32000),
  system_prompt text check (char_length(system_prompt) <= 4000),
  -- ordered fallbacks: [{"provider":"anthropic","model":"..."}]
  fallback jsonb not null default '[]'::jsonb check (jsonb_typeof(fallback) = 'array' and jsonb_array_length(fallback) <= 4),
  updated_at timestamptz not null default now()
);
create trigger ai_settings_updated before update on public.ai_settings
  for each row execute function public.set_updated_at();

create table public.ai_provider_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('openai','anthropic','gemini','custom')),
  encrypted_key text,                 -- base64(iv|tag|ciphertext); decrypt only on the server
  key_hint text,                      -- last 4 characters, for display
  base_url text check (char_length(base_url) <= 300),
  created_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table public.usage_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  provider text not null,
  model text not null,
  tokens_in integer not null default 0 check (tokens_in >= 0),
  tokens_out integer not null default 0 check (tokens_out >= 0),
  estimated boolean not null default false,   -- true when the provider sent no usage and we estimated
  latency_ms integer check (latency_ms >= 0),
  status text not null check (status in ('ok','error','aborted')),
  error text check (char_length(error) <= 300),
  created_at timestamptz not null default now()
);
create index usage_user_created_idx on public.usage_logs (user_id, created_at desc);

alter table public.ai_settings enable row level security;
alter table public.ai_provider_configs enable row level security;
alter table public.usage_logs enable row level security;

create policy ai_settings_select on public.ai_settings for select to authenticated using (user_id = auth.uid());
create policy usage_select on public.usage_logs for select to authenticated using (user_id = auth.uid());
-- ai_provider_configs: deliberately NO policy and NO grant for clients.

revoke all on public.ai_settings, public.ai_provider_configs, public.usage_logs from anon, authenticated;
grant select on public.ai_settings, public.usage_logs to authenticated;
