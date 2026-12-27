-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package E (20270127300000): the Activity Centre.
--   1. Off by default: every function answers not_available; members reach no Activity Centre table.
--   2. Notifications: likes, comments, replies to one's comments, takes, follows, reposts and @mentions by others;
--      never one's own activity or a blocked member's; new since Notifications was last opened; the bell's counts.
--   3. Muted conversations and hidden comments leave Notifications; paging and limits.
--   4. My Activity: one's own comments, takes, reposts, likes and saves, never on a blocked creator's posts.
--      Reading changes nothing live.
--
--   F 01 founder   A 02 creator   B 03 member   C 04 member   Z 05 a member A blocks   X 06 a later member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a89000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: pkge: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- v8.3 (20270131970000): reactions are videos. A stored video upload of member m's own, made directly (test only).
create function pg_temp.vclip(m text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at,
                                    duration_ms, codec, declared_bytes)
  values (v, pg_temp.u(m), 'video', pg_temp.u(m) || '/' || v || '.mp4', pg_temp.u(m) || '/' || v || '-poster.jpg', 'stored', 1280, 720,
          2000000, 60000, now(), 20000, 'avc1', 2000000);
  return v;
end $$;
grant execute on function pg_temp.vclip(text) to authenticated;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000000' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
-- A comment as member m on post p (a reply when parent is given), with request id rq.
create function pg_temp.cm(m text, p uuid, body text, rq text, parent uuid default null) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid, %L::uuid))', p, body, pg_temp.rq(rq), parent));
$$;
create function pg_temp.conv(m text, p uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select public.app_conversation(%L::uuid)', p));
$$;
create function pg_temp.ids_of(c jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e ->> 'id')::uuid order by (e ->> 'created_at'), e ->> 'id'), '{}') from jsonb_array_elements(c -> 'comments') e;
$$;
create function pg_temp.call(m text, sql text, variadic a text[]) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format(sql, variadic a));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'pkge-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'pkge_' || right(id::text, 2), display_name = 'Package E ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a89000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('pkge-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'pkge-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pkge-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'pkge test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'pkge test: none required');

create temp table live_before as
select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
       (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;

-- Video posts open (a take is a video since 20270131970000).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature = 'video_posts';

\o
do $$
declare r jsonb; p1 uuid; b1 uuid; ac uuid; t1 uuid; bc uuid; kinds text[]; n jsonb;
begin
  r := pg_temp.q('02', $q$select to_jsonb(public.app_create_post('Bread from scratch', '00000000-0000-4000-9000-00000000e001'::uuid))$q$);
  perform pg_temp.ok(pg_temp.err(r) is null, 'A posts: ' || r::text);
  p1 := (r #>> '{}')::uuid;
  -- One transaction has one clock: the post is an hour older than what follows, so its comments count as unread.
  update social.posts set created_at = now() - interval '1 hour' where id = p1;
  r := pg_temp.q('03', $q$select to_jsonb(public.app_create_post('B asks a question', '00000000-0000-4000-9000-00000000e002'::uuid))$q$);
  b1 := (r #>> '{}')::uuid;

  -- 1. Off by default.
  perform pg_temp.ok(not ops.feature_on('activity_centre'), 'activity_centre starts off');
  perform pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'activity_centre')::boolean = false, 'app_features says it is off');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_activity()')) = 'not_available'
                     and pg_temp.err(pg_temp.q('02', 'select public.app_activity_summary()')) = 'not_available'
                     and pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())')) = 'not_available'
                     and pg_temp.err(pg_temp.q('02', 'select public.app_my_activity()')) = 'not_available', 'every function answers not_available while off');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from social.activity_seen')) is not null, 'members reach no Activity Centre table');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', $q$select to_jsonb(count(*)) from social.activity_items(auth.uid(), null, 10)$q$)) is not null, 'members cannot call the item helper');
  raise notice 'PASS: pkge: off by default (every function not_available; the table and helper closed to members)';

  -- 2. Notifications.
  update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations', 'reactions');
  perform pg_temp.q('05', pg_catalog.format('select to_jsonb(public.app_like(%L::uuid))', p1));
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('05'));
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_like(%L::uuid))', p1))) is null, 'B likes');
  r := pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_add_comment(%L::uuid, %L, %L::uuid))', p1, 'Lovely crumb', pg_temp.rq('01')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'B comments: ' || r::text);
  bc := (r #>> '{}')::uuid;
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_follow(%L::uuid))', pg_temp.u('02')))) is null, 'C follows A');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_repost(%L::uuid))', p1))) is null, 'C reposts');
  r := pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', p1, 'My take on the bread', pg_temp.rq('02'), pg_temp.vclip('03')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'B takes: ' || r::text);
  t1 := (r #>> '{}')::uuid;
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid))', b1, 'A answers B', pg_temp.rq('03')));
  ac := (r #>> '{}')::uuid;
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid, %L::uuid))', b1, 'C replies to A', pg_temp.rq('04'), ac));
  perform pg_temp.ok(pg_temp.err(r) is null, 'C replies to A: ' || r::text);
  r := pg_temp.q('04', $q$select to_jsonb(public.app_create_post('Thanks @pkge_02 for the recipe', '00000000-0000-4000-9000-00000000e003'::uuid))$q$);
  perform pg_temp.ok(pg_temp.err(r) is null, 'C mentions A: ' || r::text);
  r := pg_temp.q('04', $q$select to_jsonb(public.app_create_post('Not a mention: x@pkge_02, @pkge_021', '00000000-0000-4000-9000-00000000e004'::uuid))$q$);

  r := pg_temp.q('02', 'select public.app_activity()');
  perform pg_temp.ok(pg_temp.err(r) is null and r -> 'seen_at' = 'null'::jsonb, 'A reads Notifications: ' || r::text);
  kinds := array(select e ->> 'kind' from jsonb_array_elements(r -> 'items') e order by 1);
  perform pg_temp.ok(kinds = array['comment', 'follow', 'like', 'mention', 'reply', 'repost', 'take'], 'one of each kind: ' || kinds::text);
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(r -> 'items') e where e -> 'actor' ->> 'id' in (pg_temp.u('05')::text, pg_temp.u('02')::text)),
                     'never the blocked member''s or A''s own');
  perform pg_temp.ok((select bool_and((e ->> 'new')::boolean) from jsonb_array_elements(r -> 'items') e), 'all new before Notifications was opened');
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'kind' = 'take' and e ->> 'post_id' = t1::text and e -> 'actor' ->> 'username' = 'pkge_03')
                     and exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'kind' = 'comment' and e ->> 'comment_id' = bc::text and e ->> 'excerpt' = 'Lovely crumb')
                     and exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'kind' = 'reply' and e ->> 'post_id' = b1::text),
                     'each item names its post, comment and actor');
  n := pg_temp.q('02', 'select public.app_activity_summary()');
  -- Every reply here is already a notification (on A's post, or to A's comment), so none is counted twice (20270127500000).
  perform pg_temp.ok((n ->> 'new')::int = 7 and (n ->> 'unread_replies')::int = 0, 'the bell counts 7 new, each once: ' || n::text);
  perform pg_temp.ok(array(select e ->> 'kind' from jsonb_array_elements(pg_temp.q('03', 'select public.app_activity()') -> 'items') e) = array['comment', 'comment'],
                     'B sees the two comments on B''s post (C answered A there, not B)');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_mark_activity_seen())')) is null, 'A opens Notifications');
  perform pg_temp.ok((pg_temp.q('02', 'select public.app_activity_summary()') ->> 'new')::int = 0
                     and not (select bool_or((e ->> 'new')::boolean) from jsonb_array_elements(pg_temp.q('02', 'select public.app_activity()') -> 'items') e),
                     'opened: nothing new');
  perform pg_temp.q('06', pg_catalog.format('select to_jsonb(public.app_like(%L::uuid))', p1));
  update social.likes set created_at = now() + interval '1 minute' where user_id = pg_temp.u('06') and post_id = p1;
  perform pg_temp.ok((pg_temp.q('02', 'select public.app_activity_summary()') ->> 'new')::int = 1, 'a later like is new');
  raise notice 'PASS: pkge: notifications of each kind (likes, comments, replies, takes, follows, reposts, mentions); never one''s own or a blocked member''s; new since last opened; the bell''s counts';

  -- 3. Muting, hiding, paging.
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', b1, 'muted'));
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_hide_comment(%L::uuid, true))', bc));
  kinds := array(select e ->> 'kind' from jsonb_array_elements(pg_temp.q('02', 'select public.app_activity()') -> 'items') e order by 1);
  perform pg_temp.ok(not ('reply' = any (kinds)) and not ('comment' = any (kinds)), 'a muted conversation and a hidden comment leave Notifications: ' || kinds::text);
  r := pg_temp.q('02', 'select public.app_activity(null, 2)');
  perform pg_temp.ok(jsonb_array_length(r -> 'items') = 2, 'a page of 2');
  n := pg_temp.q('02', pg_catalog.format('select public.app_activity(%L::timestamptz, 50)', r -> 'items' -> 1 ->> 'at'));
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(n -> 'items') e where (e ->> 'at')::timestamptz >= (r -> 'items' -> 1 ->> 'at')::timestamptz), 'the next page is older');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_activity(null, 0)')) = 'invalid_request'
                     and pg_temp.err(pg_temp.q('02', 'select public.app_activity(null, 51)')) = 'invalid_request'
                     and pg_temp.err(pg_temp.q('02', 'select public.app_my_activity(null, 51)')) = 'invalid_request', 'at most 50 a page');
  raise notice 'PASS: pkge: muted conversations and hidden comments leave Notifications; paging and limits';

  -- 4. My Activity.
  perform pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_save(%L::uuid))', p1));
  -- From here on only reads: they must change nothing live.
  create temp table live_mid as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;

  perform pg_temp.q('02', 'select public.app_activity()');
  perform pg_temp.q('02', 'select public.app_activity_summary()');
  r := pg_temp.q('03', 'select public.app_my_activity()');
  kinds := array(select e ->> 'kind' from jsonb_array_elements(r) e order by 1);
  perform pg_temp.ok(kinds = array['comment', 'like', 'save', 'take'], 'B''s own history: ' || kinds::text);
  perform pg_temp.ok((select bool_and(e -> 'author' ->> 'username' = 'pkge_02' and e ->> 'post_excerpt' = 'Bread from scratch') from jsonb_array_elements(r) e), 'each on the post it was on');
  perform pg_temp.ok(jsonb_array_length(pg_temp.q('05', 'select public.app_my_activity()')) = 0, 'nothing on a creator who blocked the member');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_mid),
                     'reading the Activity Centre changed no award, ledger or shadow entry');
  perform pg_temp.ok((select count(*) from social.activity_seen) = 1, 'the only write is when A last opened Notifications');
  raise notice 'PASS: pkge: My Activity lists one''s own comments, takes, likes and saves on visible posts; nothing live changed';
end $$;
\o /dev/null

rollback;
