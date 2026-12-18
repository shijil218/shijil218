-- MY AI — Phase 1 foundation: profiles, conversations, messages, devices, audit logs.
-- Later phases add their own migrations (providers, voices, memory, usage, subscriptions).

create extension if not exists pg_trgm;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ───────── profiles ─────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  theme text not null default 'system' check (theme in ('system','light','dark')),
  chat_language text not null default 'en',
  voice_input_language text not null default 'auto',
  speak_language text not null default 'en',
  memory_enabled boolean not null default true,
  private_mode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────── conversations ─────────
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'New chat' check (char_length(title) between 1 and 120),
  is_private boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_user_updated_idx on public.conversations (user_id, updated_at desc);
create index conversations_title_trgm_idx on public.conversations using gin (title gin_trgm_ops);
create trigger conversations_updated before update on public.conversations
  for each row execute function public.set_updated_at();

-- ───────── messages ─────────
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null check (char_length(content) between 1 and 100000),
  provider text,
  model text,
  tokens_in integer,
  tokens_out integer,
  created_at timestamptz not null default now()
);
create index messages_conv_created_idx on public.messages (conversation_id, created_at);
create index messages_user_idx on public.messages (user_id);

-- Bump the conversation's updated_at when a message arrives (keeps history sorted by activity).
create or replace function public.touch_conversation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end $$;
create trigger messages_touch after insert on public.messages
  for each row execute function public.touch_conversation();

-- ───────── devices (cross-device sessions) ─────────
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) <= 100),
  platform text not null check (platform in ('web','android','windows','other')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index devices_user_idx on public.devices (user_id);

-- ───────── audit logs (append-only for users) ─────────
create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (char_length(action) <= 100),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_user_created_idx on public.audit_logs (user_id, created_at desc);

-- ───────── Row Level Security ─────────
alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.devices enable row level security;
alter table public.audit_logs enable row level security;

create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy conv_select on public.conversations for select to authenticated using (user_id = auth.uid());
create policy conv_insert on public.conversations for insert to authenticated with check (user_id = auth.uid());
create policy conv_update on public.conversations for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy conv_delete on public.conversations for delete to authenticated using (user_id = auth.uid());

create policy msg_select on public.messages for select to authenticated using (user_id = auth.uid());
create policy msg_insert on public.messages for insert to authenticated with check (
  user_id = auth.uid()
  and exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid())
);
create policy msg_delete on public.messages for delete to authenticated using (user_id = auth.uid());

create policy dev_all on public.devices for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_select on public.audit_logs for select to authenticated using (user_id = auth.uid());
create policy audit_insert on public.audit_logs for insert to authenticated with check (user_id = auth.uid());
-- no update/delete policy on audit_logs: users cannot alter their trail.

-- Least privilege: nothing for anon; column-limited writes on profiles.
revoke all on public.profiles, public.conversations, public.messages, public.devices, public.audit_logs from anon;
revoke update on public.profiles from authenticated;
grant update (display_name, theme, chat_language, voice_input_language, speak_language, memory_enabled, private_mode)
  on public.profiles to authenticated;
revoke update on public.messages from authenticated;
