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
