-- TEST ONLY (throwaway databases). SP-PRODUCT-007H Porcelain Activity, Conversations view (20270130400000).
--   1. A comment on the member's own post: new 1, conversations_beyond 0 (new holds it); after Notifications is opened,
--      new 0 and conversations_beyond 1, so the one bell (new + conversations_beyond) counts it once throughout. The
--      conversation keeps the five earlier fields and adds reply_count, media (null without one), latest_replies and
--      newest_unread_id.
--   2. A reply to the member and a mention (notifications) and a plain comment on another post: each counted once.
--      latest_replies holds at most two, newest first.
--   3. A hidden comment is not counted, listed or unread.
--   4. Reading a conversation clears its part and its unread link; opening Notifications clears the notifications.
--   5. Muted conversations count nothing; with conversations off neither conversation count is sent.
--   6. Reading writes nothing; the helper is closed to members; the limit of 50 is kept.
--
--   A 02 member   G 03 commenter   B 04 another creator   X 05 a third member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000c72000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: cv2: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- Every count of the answer, compared whole.
create function pg_temp.bell(m text) returns jsonb language sql as $$ select pg_temp.q(m, 'select public.app_activity_summary()') $$;
-- The one bell (design_v2): new + conversations_beyond.
create function pg_temp.one(m text) returns integer language sql as $$
  select (pg_temp.bell(m) ->> 'new')::int + (pg_temp.bell(m) ->> 'conversations_beyond')::int $$;
create function pg_temp.convs(m text) returns jsonb language sql as $$ select pg_temp.q(m, 'select public.app_my_conversations(50)') $$;
create function pg_temp.conv_of(m text, p uuid) returns jsonb language sql as $$
  select c from jsonb_array_elements(pg_temp.convs(m)) c where c ->> 'post_id' = p::text $$;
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
select pg_temp.u(n), 'cv2-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'cv2_' || right(id::text, 2), display_name = 'Cv2 ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000c72000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('cv2-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'cv2-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'cv2-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'cv2 test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'cv2 test: none required');
update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations', 'reactions');

\o
do $$
declare
  a1 uuid; b1 uuid; ac uuid; gc uuid; gr uuid; xm uuid; xp uuid; c jsonb; before jsonb;
begin
  a1 := (pg_temp.q('02', $q$select to_jsonb(public.app_create_post('A asks about dinner', gen_random_uuid()))$q$) #>> '{}')::uuid;
  b1 := (pg_temp.q('04', $q$select to_jsonb(public.app_create_post('B posts a recipe', gen_random_uuid()))$q$) #>> '{}')::uuid;

  -- 1. One comment on A's own post: a notification and an unread conversation comment, counted once.
  perform pg_temp.age_all();
  gc := pg_temp.cm('03', a1, 'G: jollof, of course');
  perform pg_temp.ok(gc is not null, 'G comments on A''s post');
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 1, "unread_replies": 0, "conversations_unread": 1, "conversations_beyond": 0}'::jsonb,
                     'one comment, once: ' || pg_temp.bell('02')::text);
  c := pg_temp.conv_of('02', a1);
  perform pg_temp.ok(c ->> 'post_id' = a1::text and c -> 'author' ->> 'username' = 'cv2_02' and c ->> 'excerpt' = 'A asks about dinner'
                     and c ? 'last_activity' and (c ->> 'unread')::int = 1, 'the five fields as before: ' || c::text);
  perform pg_temp.ok((c ->> 'reply_count')::int = 1 and c ? 'media' and c -> 'media' = 'null'::jsonb
                     and jsonb_array_length(c -> 'latest_replies') = 1 and c -> 'latest_replies' -> 0 ->> 'id' = gc::text
                     and c -> 'latest_replies' -> 0 ->> 'body' = 'G: jollof, of course'
                     and c -> 'latest_replies' -> 0 -> 'author' ->> 'username' = 'cv2_03' and c -> 'latest_replies' -> 0 ? 'created_at'
                     and c ->> 'newest_unread_id' = gc::text, 'reply count, no media, the latest reply, the newest unread: ' || c::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())')) is null, 'A opens Notifications');
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 0, "unread_replies": 0, "conversations_unread": 1, "conversations_beyond": 1}'::jsonb,
                     'after Notifications, the conversation still holds it, now beyond new: ' || pg_temp.bell('02')::text);
  perform pg_temp.ok(pg_temp.one('02') = 1, 'the one bell still counts it once');
  raise notice 'PASS: cv2: a comment on the member''s own post counts once on the one bell, before and after Notifications is opened';

  -- 2. On B's post: A comments; G replies to A and X mentions A (notifications); X adds a plain comment (not one).
  perform pg_temp.age_all();
  ac := pg_temp.cm('02', b1, 'A: lovely recipe');
  perform pg_temp.age_all();
  gr := pg_temp.cm('03', b1, 'G answers A', ac);
  perform pg_temp.age_all();
  xm := pg_temp.cm('05', b1, 'X: @cv2_02 you should try it');
  perform pg_temp.age_all();
  xp := pg_temp.cm('05', b1, 'X: I added more pepper');
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 2, "unread_replies": 1, "conversations_unread": 4, "conversations_beyond": 2}'::jsonb,
                     'two notifications, four unread conversation comments, two of them beyond new: ' || pg_temp.bell('02')::text);
  perform pg_temp.ok(pg_temp.one('02') = 4, 'the one bell: 4 distinct things (G''s reply, X''s mention, X''s comment, G''s first comment)');
  c := pg_temp.conv_of('02', b1);
  perform pg_temp.ok((c ->> 'reply_count')::int = 4 and jsonb_array_length(c -> 'latest_replies') = 2
                     and c -> 'latest_replies' -> 0 ->> 'id' = xp::text and c -> 'latest_replies' -> 1 ->> 'id' = xm::text
                     and c ->> 'newest_unread_id' = xp::text and (c ->> 'unread')::int = 3, 'at most two, newest first; the newest unread: ' || c::text);

  -- 3. B hides X's plain comment: no longer counted, listed or unread.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_hide_comment(%L::uuid, true))', xp))) is null, 'B hides it');
  c := pg_temp.conv_of('02', b1);
  perform pg_temp.ok((c ->> 'reply_count')::int = 3 and c -> 'latest_replies' -> 0 ->> 'id' = xm::text and c -> 'latest_replies' -> 1 ->> 'id' = gr::text
                     and c ->> 'newest_unread_id' = xm::text, 'a hidden comment is not counted or shown: ' || c::text);
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 2, "unread_replies": 0, "conversations_unread": 3, "conversations_beyond": 1}'::jsonb,
                     'nor counted on the bell: ' || pg_temp.bell('02')::text);

  -- 4. A reads B's conversation: its part clears; the notifications stay until Notifications is opened.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_mark_conversation_read(%L::uuid))', b1))) is null, 'A reads it');
  c := pg_temp.conv_of('02', b1);
  perform pg_temp.ok(c -> 'newest_unread_id' = 'null'::jsonb and (c ->> 'unread')::int = 0, 'nothing unread, no unread link: ' || c::text);
  perform pg_temp.ok(pg_temp.bell('02') = '{"new": 2, "unread_replies": 0, "conversations_unread": 1, "conversations_beyond": 1}'::jsonb,
                     'the notifications and A''s own post''s comment remain: ' || pg_temp.bell('02')::text);
  perform pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())');
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_mark_conversation_read(%L::uuid))', a1));
  perform pg_temp.ok(pg_temp.one('02') = 0 and (pg_temp.bell('02') ->> 'conversations_unread')::int = 0, 'all read: ' || pg_temp.bell('02')::text);

  -- 5. A muted conversation counts nothing; conversations off: neither conversation count.
  perform pg_temp.age_all();
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', b1, 'muted'));
  perform pg_temp.cm('05', b1, 'X: and a little thyme');
  perform pg_temp.ok(pg_temp.one('02') = 0 and pg_temp.conv_of('02', b1) is null, 'a muted conversation counts nothing and is not listed');
  update ops.feature_switches set enabled = false where feature = 'conversations';
  perform pg_temp.ok(not (pg_temp.bell('02') ? 'conversations_beyond') and not (pg_temp.bell('02') ? 'conversations_unread'), 'conversations off: ' || pg_temp.bell('02')::text);
  update ops.feature_switches set enabled = true where feature = 'conversations';
  raise notice 'PASS: cv2: replies and mentions count once, other unread comments once beyond them; hidden comments, read and muted conversations drop out; conversations off adds nothing';

  -- 6. Reading writes nothing; the helper is closed to members.
  before := jsonb_build_array((select count(*) from social.activity_seen), (select count(*) from social.conversation_reads),
                              (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger));
  perform pg_temp.bell('02'); perform pg_temp.convs('02'); perform pg_temp.bell('03'); perform pg_temp.convs('03');
  perform pg_temp.ok(jsonb_build_array((select count(*) from social.activity_seen), (select count(*) from social.conversation_reads),
                                       (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger)) = before, 'reading wrote nothing');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'social.conversation_unread_comments(uuid, uuid)', 'execute')
                     and not has_function_privilege('anon', 'social.conversation_unread_comments(uuid, uuid)', 'execute'), 'members cannot call the helper');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_my_conversations(51)')) = 'invalid_request', 'still at most 50');
  raise notice 'PASS: cv2: reading writes nothing; the helper is closed to members; the limit is kept';
end $$;
\o /dev/null

rollback;
