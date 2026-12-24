-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package E correction (20270127500000): the bell counts each
-- thing once, and opening Notifications clears it (Staging acceptance run #28, E1).
--   1. One comment on the member's own post: the bell counts 1 (not 2); opening Notifications clears it to 0; the
--      conversation itself still shows it unread until read.
--   2. A reply to the member's comment on someone else's post, and a comment there that @mentions them: notifications,
--      each counted once.
--   3. A comment in a conversation the member follows on someone else's post, neither a reply to them nor a mention:
--      not a notification, so the bell counts it as an unread reply; opening Notifications clears it too; the
--      conversation keeps it unread until read. A muted conversation counts nothing.
--   4. Nothing is written by reading the bell.
--
--   A 02 member   G 03 commenter   B 04 another creator   X 05 a third member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a91000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: bell: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- The bell's two counts. Since 20270129400000 the answer also carries conversations_unread (the Conversations icon's own
-- count, tested in 999), and since 20270130400000 conversations_beyond (the one bell's, tested in 9999), which this bell
-- does not use; they are left out here so the bell's counts are compared exactly.
create function pg_temp.bell(m text) returns jsonb language sql as $$ select pg_temp.q(m, 'select public.app_activity_summary()') - 'conversations_unread' - 'conversations_beyond' $$;
create function pg_temp.total(m text) returns integer language sql as $$
  select (pg_temp.bell(m) ->> 'new')::int + (pg_temp.bell(m) ->> 'unread_replies')::int $$;
create function pg_temp.cm(m text, p uuid, body text, parent uuid default null) returns uuid language sql as $$
  select (pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), %L::uuid))', p, body, parent)) #>> '{}')::uuid $$;
create function pg_temp.conv_unread(m text, p uuid) returns integer language sql as $$
  select (pg_temp.q(m, pg_catalog.format('select public.app_conversation(%L::uuid)', p)) ->> 'unread')::int $$;
-- One transaction has one clock: what came before is set back by hand, so later things are newer.
create function pg_temp.age_all() returns void language sql as $$
  update social.posts set created_at = created_at - interval '1 hour';
  update social.comments set created_at = created_at - interval '1 hour';
  update social.conversation_reads set read_at = read_at - interval '1 hour';
  update social.conversation_prefs set updated_at = updated_at - interval '1 hour';
  update social.activity_seen set seen_at = seen_at - interval '1 hour';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'bell-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'bell_' || right(id::text, 2), display_name = 'Bell ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a91000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('bell-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'bell-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'bell-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'bell test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'bell test: none required');
update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations', 'reactions');

\o
do $$
declare
  a1 uuid; b1 uuid; ac uuid; gc uuid; before jsonb;
begin
  a1 := (pg_temp.q('02', $q$select to_jsonb(public.app_create_post('A asks about dinner', gen_random_uuid()))$q$) #>> '{}')::uuid;
  b1 := (pg_temp.q('04', $q$select to_jsonb(public.app_create_post('B posts a recipe', gen_random_uuid()))$q$) #>> '{}')::uuid;
  perform pg_temp.ok(pg_temp.total('02') = 0, 'nothing on the bell yet');

  -- 1. One comment on A's own post.
  perform pg_temp.age_all();
  gc := pg_temp.cm('03', a1, 'G: jollof, of course');
  perform pg_temp.ok(gc is not null, 'G comments on A''s post');
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 1, "unread_replies": 0}'::jsonb, 'one comment is counted once: ' || pg_temp.bell('02')::text);
  perform pg_temp.ok(pg_temp.conv_unread('02', a1) = 1, 'the conversation shows it unread');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())')) is null, 'A opens Notifications');
  perform pg_temp.ok(pg_temp.total('02') = 0, 'opening Notifications clears the bell: ' || pg_temp.bell('02')::text);
  perform pg_temp.ok(pg_temp.conv_unread('02', a1) = 1, 'the conversation keeps it unread until A reads it');
  raise notice 'PASS: bell: a comment on the member''s own post counts once, and opening Notifications clears the bell; the conversation keeps it unread until read';

  -- 2. On B's post: A comments; G replies to A; X mentions A. Both are notifications, each counted once.
  perform pg_temp.age_all();
  ac := pg_temp.cm('02', b1, 'A: lovely recipe');
  perform pg_temp.age_all();
  perform pg_temp.cm('03', b1, 'G answers A', ac);
  perform pg_temp.cm('05', b1, 'X: @bell_02 you should try it');
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 2, "unread_replies": 0}'::jsonb, 'a reply and a mention, each once: ' || pg_temp.bell('02')::text);
  perform pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())');
  perform pg_temp.ok(pg_temp.total('02') = 0, 'cleared again');

  -- 3. On B's post, a comment by X that is neither a reply to A nor a mention: only the conversation tells A.
  perform pg_temp.age_all();
  perform pg_temp.cm('05', b1, 'X: I added more pepper');
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 0, "unread_replies": 1}'::jsonb, 'a followed conversation''s comment is counted: ' || pg_temp.bell('02')::text);
  perform pg_temp.ok(pg_temp.conv_unread('02', b1) = 3, 'the conversation shows all three unread');
  perform pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())');
  perform pg_temp.ok(pg_temp.total('02') = 0, 'opening Notifications clears it too');
  perform pg_temp.ok(pg_temp.conv_unread('02', b1) = 3, 'the conversation still shows them until read');
  perform pg_temp.age_all();
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', b1, 'muted'));
  perform pg_temp.cm('05', b1, 'X: and a little thyme');
  perform pg_temp.ok(pg_temp.total('02') = 0, 'a muted conversation counts nothing');
  raise notice 'PASS: bell: replies and mentions count once as notifications; other comments in followed conversations count as unread replies until Notifications is opened; muted counts nothing';

  -- 4. Reading the bell writes nothing.
  before := jsonb_build_array((select count(*) from social.activity_seen), (select count(*) from social.conversation_reads),
                              (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger));
  perform pg_temp.bell('02'); perform pg_temp.bell('03');
  perform pg_temp.ok(jsonb_build_array((select count(*) from social.activity_seen), (select count(*) from social.conversation_reads),
                                       (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger)) = before, 'reading the bell wrote nothing');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'social.bell_unread_after(uuid, uuid, timestamptz)', 'execute')
                     and not has_function_privilege('anon', 'social.bell_unread_after(uuid, uuid, timestamptz)', 'execute'), 'members cannot call the helper');
  raise notice 'PASS: bell: reading it writes nothing; the helper is closed to members';
end $$;
\o /dev/null

rollback;
