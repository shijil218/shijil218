-- MY AI — Phase 5: user-controlled memory.
-- Memories are short notes the USER owns: visible, editable, deletable, exportable. Nothing is stored silently.
-- Master switch = profiles.memory_enabled (exists since 0001); new profiles.memory_auto_save lets "remember that …" requests save themselves.
-- Conversations marked is_private never read or write memory (enforced by the API).

alter table public.profiles add column memory_auto_save boolean not null default true;
grant update (memory_auto_save) on public.profiles to authenticated;

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 500),
  category text not null default 'other' check (category in ('preference','fact','person','project','other')),
  pinned boolean not null default false,
  -- who initiated the save: user typed it in Memory, user asked in chat ("remember that…"), or user saved a chat message
  source text not null default 'user' check (source in ('user','chat_request','chat_message')),
  source_conversation_id uuid references public.conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memories_user_idx on public.memories (user_id, pinned desc, updated_at desc);
create trigger memories_updated before update on public.memories
  for each row execute function public.set_updated_at();

-- hard cap so memory can never grow without bound
create function public.memories_cap() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.memories where user_id = new.user_id) >= 200 then
    raise exception 'memory limit reached (200)' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger memories_cap_trg before insert on public.memories for each row execute function public.memories_cap();

alter table public.memories enable row level security;
create policy mem_select on public.memories for select to authenticated using (user_id = auth.uid());
create policy mem_insert on public.memories for insert to authenticated with check (user_id = auth.uid());
create policy mem_update on public.memories for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy mem_delete on public.memories for delete to authenticated using (user_id = auth.uid());
revoke all on public.memories from anon;
