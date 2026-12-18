\set ON_ERROR_STOP on
create temp table results(name text, ok boolean);
grant all on results to public;

insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000000a','alice@x.dev'),('00000000-0000-0000-0000-00000000000b','bob@x.dev');

-- profile auto-created by trigger
insert into results select 'profile trigger', count(*)=2 from public.profiles;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into public.conversations(title) values ('alice chat');
insert into public.messages(conversation_id, role, content) select id,'user','hello' from public.conversations;
insert into results select 'alice sees own', (select count(*) from public.conversations)=1 and (select count(*) from public.messages)=1;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
insert into results select 'bob sees none', (select count(*) from public.conversations)=0 and (select count(*) from public.messages)=0 and (select count(*) from public.profiles)=1;
update public.conversations set title='pwn';
delete from public.conversations;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into results select 'bob cannot modify/delete', (select title from public.conversations)='alice chat';

-- bob inserting a message into alice's conversation must fail (explicit target id)
reset role;
create temp table alice_conv as select id from public.conversations where title='alice chat';
grant select on alice_conv to public;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
do $$ begin
  begin
    insert into public.messages(conversation_id,role,content) values ((select id from alice_conv),'user','x');
    insert into results values ('cross-user insert raised', false);
  exception when insufficient_privilege or check_violation then insert into results values ('cross-user insert raised', true); end;
end $$;
reset role;
insert into results select 'cross-user message blocked',
  (select count(*) from public.messages where content='x')=0;

-- bob cannot forge ownership
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
do $$ begin
  begin insert into public.conversations(user_id,title) values ('00000000-0000-0000-0000-00000000000a','forged');
  exception when others then null; end;
end $$;
reset role;
insert into results select 'forged owner blocked', (select count(*) from public.conversations where title='forged')=0;

-- audit log is append-only; profile id/created_at not user-updatable; anon sees nothing
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into public.audit_logs(user_id,action) values ('00000000-0000-0000-0000-00000000000a','t');
update public.audit_logs set action='edited';
delete from public.audit_logs;
insert into results select 'audit immutable', (select action from public.audit_logs)='t';
do $$ begin
  begin update public.profiles set id = gen_random_uuid(); insert into results values ('profile id locked', false);
  exception when insufficient_privilege then insert into results values ('profile id locked', true); end;
end $$;
update public.profiles set theme='dark';
insert into results select 'profile update ok', (select theme from public.profiles)='dark';
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.conversations; insert into results values ('anon denied', false);
  exception when insufficient_privilege then insert into results values ('anon denied', true); end;
end $$;
reset role;

-- cascade: deleting a conversation removes messages
delete from public.conversations;
insert into results select 'cascade delete', (select count(*) from public.messages)=0;

select name, case when ok then 'PASS' else 'FAIL' end from results order by 1;
select case when bool_and(ok) then 'ALL PASS' else 'FAILURES' end from results;

-- ───────── voice engine (0002) ─────────
\echo '--- voice engine ---'
create temp table vres(name text, ok boolean);
grant all on vres to public;
insert into public.voice_profiles(user_id,provider,provider_voice_id,name,voice_type,status,is_default)
  values ('00000000-0000-0000-0000-00000000000a','elevenlabs','vid1','Alice clone','cloned','ready',true);
insert into public.voice_consent_records(user_id,provider,statement_version,statement_text,attests_own_voice)
  values ('00000000-0000-0000-0000-00000000000a','elevenlabs','v1','I confirm',true);
insert into public.voice_preferences(user_id) values ('00000000-0000-0000-0000-00000000000a');

-- consent constraints (as superuser = backend): third-party voice needs name + written authorization
do $$ begin
  begin insert into public.voice_consent_records(user_id,provider,statement_version,statement_text,attests_authorization)
    values ('00000000-0000-0000-0000-00000000000a','elevenlabs','v1','x',true);
    insert into vres values ('third-party consent needs subject+note', false);
  exception when check_violation then insert into vres values ('third-party consent needs subject+note', true); end;
  begin insert into public.voice_consent_records(user_id,provider,statement_version,statement_text)
    values ('00000000-0000-0000-0000-00000000000a','elevenlabs','v1','x');
    insert into vres values ('empty attestation rejected', false);
  exception when check_violation then insert into vres values ('empty attestation rejected', true); end;
  begin insert into public.voice_profiles(user_id,provider,provider_voice_id,name,voice_type,is_default)
    values ('00000000-0000-0000-0000-00000000000a','openai','v2','dup default','female',true);
    insert into vres values ('single default voice', false);
  exception when unique_violation then insert into vres values ('single default voice', true); end;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into vres select 'owner reads voice rows',
  (select count(*) from public.voice_profiles)=1 and (select count(*) from public.voice_consent_records)=1;
do $$ begin
  begin insert into public.voice_profiles(user_id,provider,provider_voice_id,name,voice_type,status)
    values ('00000000-0000-0000-0000-00000000000a','elevenlabs','fake','Forged clone','cloned','ready');
    insert into vres values ('client cannot forge cloned voice', false);
  exception when insufficient_privilege then insert into vres values ('client cannot forge cloned voice', true); end;
  begin delete from public.voice_consent_records; 
    insert into vres values ('client cannot erase consent', false);
  exception when insufficient_privilege then insert into vres values ('client cannot erase consent', true); end;
  begin update public.voice_preferences set mode='cloned';
    insert into vres values ('client cannot write prefs directly', false);
  exception when insufficient_privilege then insert into vres values ('client cannot write prefs directly', true); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
insert into vres select 'other user sees no voice data',
  (select count(*) from public.voice_profiles)=0 and (select count(*) from public.voice_consent_records)=0
  and (select count(*) from public.voice_preferences)=0;
reset role;
select 'voice: '||name, case when ok then 'PASS' else 'FAIL' end from vres order by 1;
select case when bool_and(ok) then 'VOICE ALL PASS' else 'VOICE FAILURES' end from vres;

-- ───────── AI providers (0003) ─────────
\echo '--- ai providers ---'
create temp table ares(name text, ok boolean);
grant all on ares to public;
insert into public.ai_settings(user_id,provider,model) values ('00000000-0000-0000-0000-00000000000a','anthropic','m');
insert into public.ai_provider_configs(user_id,provider,encrypted_key,key_hint) values ('00000000-0000-0000-0000-00000000000a','openai','ENC','1234');
insert into public.usage_logs(user_id,provider,model,status) values ('00000000-0000-0000-0000-00000000000a','openai','m','ok');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
do $$ begin
  begin perform 1 from public.ai_provider_configs; insert into ares values ('client cannot read provider keys', false);
  exception when insufficient_privilege then insert into ares values ('client cannot read provider keys', true); end;
  begin insert into public.usage_logs(user_id,provider,model,status) values ('00000000-0000-0000-0000-00000000000a','x','y','ok'); insert into ares values ('client cannot forge usage', false);
  exception when insufficient_privilege then insert into ares values ('client cannot forge usage', true); end;
  begin update public.ai_settings set model='z'; insert into ares values ('client cannot write ai settings', false);
  exception when insufficient_privilege then insert into ares values ('client cannot write ai settings', true); end;
end $$;
insert into ares select 'owner reads settings+usage', (select count(*) from public.ai_settings)=1 and (select count(*) from public.usage_logs)=1;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
insert into ares select 'other user sees no ai data', (select count(*) from public.ai_settings)=0 and (select count(*) from public.usage_logs)=0;
reset role;
do $$ begin
  begin insert into public.ai_settings(user_id,temperature) values ('00000000-0000-0000-0000-00000000000b',5); insert into ares values ('temperature bounded', false);
  exception when check_violation then insert into ares values ('temperature bounded', true); end;
end $$;
select 'ai: '||name, case when ok then 'PASS' else 'FAIL' end from ares order by 1;
select case when bool_and(ok) then 'AI ALL PASS' else 'AI FAILURES' end from ares;

-- ───────── Memory (0004) ─────────
\echo '--- memory ---'
create temp table mres(name text, ok boolean);
grant all on mres to public;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into public.memories(content, category, pinned) values ('I prefer short answers', 'preference', true);
insert into public.memories(content) values ('My cat is called Mia');
do $$ begin
  insert into mres values ('owner sees exactly own memories', (select count(*) from public.memories) = 2);
  begin insert into public.memories(user_id, content) values ('00000000-0000-0000-0000-00000000000b','planted'); insert into mres values ('cannot insert for another user', false);
  exception when insufficient_privilege or check_violation then insert into mres values ('cannot insert for another user', true); end;
  begin insert into public.memories(content) values ('   '); insert into mres values ('blank memory rejected', false);
  exception when check_violation then insert into mres values ('blank memory rejected', true); end;
  begin insert into public.memories(content) values (repeat('x',501)); insert into mres values ('over-long memory rejected', false);
  exception when check_violation then insert into mres values ('over-long memory rejected', true); end;
  begin insert into public.memories(content, source) values ('x','hacked'); insert into mres values ('source constrained', false);
  exception when check_violation then insert into mres values ('source constrained', true); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
do $$ declare n int; begin
  insert into mres values ('other user sees none', (select count(*) from public.memories) = 0);
  delete from public.memories; get diagnostics n = row_count;
  insert into mres values ('other user cannot delete', n = 0);
  update public.memories set content = 'hijacked'; get diagnostics n = row_count;
  insert into mres values ('other user cannot update', n = 0);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
do $$ declare i int; begin
  for i in 1..198 loop insert into public.memories(content) values ('m'||i); end loop;  -- now 200
  begin insert into public.memories(content) values ('one too many'); insert into mres values ('200 memory cap enforced', false);
  exception when check_violation then insert into mres values ('200 memory cap enforced', true); end;
  update public.profiles set memory_auto_save = false where id = '00000000-0000-0000-0000-00000000000a';
  insert into mres values ('user can toggle memory_auto_save', (select memory_auto_save from public.profiles where id='00000000-0000-0000-0000-00000000000a') = false);
  delete from public.memories;
  insert into mres values ('owner can delete all own', (select count(*) from public.memories) = 0);
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.memories; insert into mres values ('anon has no access', false);
  exception when insufficient_privilege then insert into mres values ('anon has no access', true); end;
end $$;
reset role;
select 'memory: '||name, case when ok then 'PASS' else 'FAIL' end from mres order by 1;
select case when bool_and(ok) then 'MEMORY ALL PASS' else 'MEMORY FAILURES' end from mres;

-- ───────── Devices (0001) ─────────
\echo '--- devices ---'
create temp table dres(name text, ok boolean);
grant all on dres to public;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into public.devices(name, platform) values ('Alice phone','android');
do $$ begin
  insert into dres values ('owner sees own device', (select count(*) from public.devices) = 1);
  begin insert into public.devices(name, platform) values ('x','toaster'); insert into dres values ('platform constrained', false);
  exception when check_violation then insert into dres values ('platform constrained', true); end;
  begin insert into public.devices(user_id, name, platform) values ('00000000-0000-0000-0000-00000000000b','planted','web'); insert into dres values ('cannot register for another user', false);
  exception when insufficient_privilege or check_violation then insert into dres values ('cannot register for another user', true); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
do $$ declare n int; begin
  insert into dres values ('other user sees no devices', (select count(*) from public.devices) = 0);
  update public.devices set name='hijack'; get diagnostics n = row_count; insert into dres values ('other user cannot rename', n = 0);
  delete from public.devices; get diagnostics n = row_count; insert into dres values ('other user cannot delete', n = 0);
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.devices; insert into dres values ('anon has no access to devices', false);
  exception when insufficient_privilege then insert into dres values ('anon has no access to devices', true); end;
end $$;
reset role;
select 'devices: '||name, case when ok then 'PASS' else 'FAIL' end from dres order by 1;
select case when bool_and(ok) then 'DEVICES ALL PASS' else 'DEVICES FAILURES' end from dres;
