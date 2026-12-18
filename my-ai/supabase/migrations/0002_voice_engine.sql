-- MY AI — Dual Voice Engine.
-- Integrity rule: voice rows are written ONLY by the backend (service role) after the provider
-- confirms the result. Authenticated users get SELECT only, so a client cannot fabricate a
-- "cloned" voice or edit/erase its consent record. No raw API keys are stored anywhere here.

create table public.voice_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('elevenlabs','openai','google')),
  provider_voice_id text not null,
  name text not null check (char_length(name) between 1 and 80),
  voice_type text not null check (voice_type in ('cloned','female','male')),
  language text not null default 'en',
  status text not null default 'pending' check (status in ('pending','ready','failed')),
  is_default boolean not null default false,
  consent_status text not null default 'none' check (consent_status in ('none','recorded','revoked')),
  created_at timestamptz not null default now(),
  unique (user_id, provider, provider_voice_id)
);
create unique index voice_profiles_one_default on public.voice_profiles (user_id) where is_default;
create index voice_profiles_user_idx on public.voice_profiles (user_id);

create table public.voice_consent_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  voice_profile_id uuid references public.voice_profiles(id) on delete set null,
  provider text not null,
  statement_version text not null,
  statement_text text not null,
  attests_own_voice boolean not null default false,
  attests_authorization boolean not null default false,
  subject_name text check (char_length(subject_name) <= 120),
  authorization_note text check (char_length(authorization_note) <= 1000),
  ip_hash text,
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  -- consent is meaningless unless at least one attestation is true
  check (attests_own_voice or attests_authorization),
  -- a voice that is not the user's own needs a named speaker and a written authorization
  check (attests_own_voice or (subject_name is not null and authorization_note is not null))
);
create index voice_consent_user_idx on public.voice_consent_records (user_id);

create table public.voice_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null default 'female' check (mode in ('cloned','female','male')),
  cloned_profile_id uuid references public.voice_profiles(id) on delete set null,
  female_provider text check (female_provider in ('elevenlabs','openai','google')),
  female_voice_id text,
  male_provider text check (male_provider in ('elevenlabs','openai','google')),
  male_voice_id text,
  speed numeric(3,2) not null default 1.0 check (speed between 0.25 and 4),
  pitch numeric(4,1) not null default 0 check (pitch between -20 and 20),
  volume numeric(3,2) not null default 1.0 check (volume between 0 and 1),
  language text not null default 'auto',
  auto_play boolean not null default true,
  hands_free boolean not null default false,
  push_to_talk boolean not null default false,
  updated_at timestamptz not null default now()
);
create trigger voice_prefs_updated before update on public.voice_preferences
  for each row execute function public.set_updated_at();

-- Per-user switches only. Provider secrets live in server environment variables, never here.
create table public.voice_provider_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('elevenlabs','openai','google')),
  enabled boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, provider)
);

-- Metadata only (never the spoken text) — keeps usage auditable without storing conversation content.
create table public.voice_generation_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  voice_profile_id uuid references public.voice_profiles(id) on delete set null,
  provider text not null,
  provider_voice_id text not null,
  language text not null,
  characters integer not null check (characters >= 0),
  purpose text not null check (purpose in ('preview','reply','read_aloud')),
  created_at timestamptz not null default now()
);
create index voice_history_user_idx on public.voice_generation_history (user_id, created_at desc);

alter table public.voice_profiles enable row level security;
alter table public.voice_consent_records enable row level security;
alter table public.voice_preferences enable row level security;
alter table public.voice_provider_settings enable row level security;
alter table public.voice_generation_history enable row level security;

create policy vp_select on public.voice_profiles for select to authenticated using (user_id = auth.uid());
create policy vc_select on public.voice_consent_records for select to authenticated using (user_id = auth.uid());
create policy vpref_select on public.voice_preferences for select to authenticated using (user_id = auth.uid());
create policy vps_select on public.voice_provider_settings for select to authenticated using (user_id = auth.uid());
create policy vh_select on public.voice_generation_history for select to authenticated using (user_id = auth.uid());

-- Lock writes for clients; the service role (backend) bypasses RLS and keeps its own grants.
revoke all on public.voice_profiles, public.voice_consent_records, public.voice_preferences,
  public.voice_provider_settings, public.voice_generation_history from anon, authenticated;
grant select on public.voice_profiles, public.voice_consent_records, public.voice_preferences,
  public.voice_provider_settings, public.voice_generation_history to authenticated;
