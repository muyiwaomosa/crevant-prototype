-- TEST ONLY (throwaway databases). SP-PRODUCT-005 (20270129000000): interface foundations.
--   1. Created off: the three switches are off with no recorded change; every new function answers not_available;
--      members reach neither read state table nor the item key.
--   2. A profile's originals and reactions: never the same post twice, deleted posts and blocked members left out,
--      bad requests refused; the counts match the lists, reposts of live visible posts only.
--   3. Activity feed: the items of app_activity, each with a stable key, unread until opened or Mark all as read;
--      a member's marks touch only their own read state; limits refused.
--   4. Reading and marking change nothing in the economy.
--
--   F 01 founder   A 02 creator   B 03 reacts to A   C 04 reposts A   D 05 blocked by B
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99400' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 interface: %', what; end if;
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
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000099' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
-- The post ids member m sees in member p's list of kind k.
create function pg_temp.kind_ids(m text, p text, k text) returns uuid[] language sql as $$
  select coalesce((select array_agg((e ->> 'id')::uuid order by e ->> 'created_at' desc, e ->> 'id' desc)
                   from jsonb_array_elements(pg_temp.q(m, pg_catalog.format(
                     'select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.app_member_posts_kind_page(%L::uuid, %L) x', pg_temp.u(p), k))) e), '{}');
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp5i-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'sp5i_' || right(id::text, 2), display_name = 'Interface ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99400%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp5i-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp5i-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp5i-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp5i test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp5i test: none required');

-- Video posts open (a take is a video since 20270131970000).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature = 'video_posts';

\o
do $$
declare
  r jsonb; p1 uuid; p2 uuid; b1 uuid; t1 uuid; items jsonb; k1 text; k2 text; n integer;
  before_economy text;
  economy text;
begin
  -- 1. Created off.
  perform pg_temp.ok((select count(*) from ops.feature_switches where feature in ('reaction_identity', 'profile_reactions', 'activity_feed') and not enabled) = 3,
                     'the three switches are created off');
  perform pg_temp.ok(not exists (select 1 from ops.feature_switch_events where feature in ('reaction_identity', 'profile_reactions', 'activity_feed')),
                     'no change is recorded by the migration');
  r := pg_temp.q('02', 'select public.app_features()');
  perform pg_temp.ok((r ->> 'reaction_identity')::boolean = false and (r ->> 'profile_reactions')::boolean = false and (r ->> 'activity_feed')::boolean = false,
                     'members see all three off: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', pg_catalog.format('select to_jsonb(count(*)) from public.app_member_posts_kind_page(%L::uuid, ''originals'')', pg_temp.u('02')))) = 'not_available'
                     and pg_temp.err(pg_temp.q('02', pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('02')))) = 'not_available',
                     'the profile functions answer not_available while profile_reactions is off');
  update ops.feature_switches set enabled = true where feature = 'activity_centre';
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_activity_feed()')) = 'not_available'
                     and pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_mark_all_activity_read())')) = 'not_available'
                     and pg_temp.err(pg_temp.q('02', $q$select to_jsonb(public.app_mark_activity_read(array[md5('x')]))$q$)) = 'not_available',
                     'the Activity functions answer not_available while activity_feed is off, even with activity_centre on');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from social.activity_read')) is not null
                     and pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from social.activity_item_reads')) is not null
                     and pg_temp.err(pg_temp.q('02', $q$select to_jsonb(social.activity_item_key('like', now(), auth.uid(), null, null))$q$)) is not null,
                     'members reach neither read state table nor the item key');
  raise notice 'PASS: sp005 interface: created off (functions not_available; tables and key closed to members)';

  -- Content: A posts two originals; B posts one and reacts to A's first; C reposts it; A deletes the second.
  update ops.feature_switches set enabled = true where feature in ('reactions', 'profile_reactions', 'activity_feed');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', 'A first', pg_temp.rq('01')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A posts: ' || r::text);
  p1 := (r #>> '{}')::uuid;
  update social.posts set created_at = now() - interval '2 hours' where id = p1;
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', 'A second', pg_temp.rq('02')));
  p2 := (r #>> '{}')::uuid;
  r := pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', 'B own', pg_temp.rq('03')));
  b1 := (r #>> '{}')::uuid;
  update social.posts set created_at = now() - interval '1 hour' where id = b1;
  r := pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', p1, 'B reacts', pg_temp.rq('04'), pg_temp.vclip('03')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'B reacts to A: ' || r::text);
  t1 := (r #>> '{}')::uuid;
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_repost(%L::uuid))', p1))) is null, 'C reposts A');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_like(%L::uuid))', p1))) is null, 'C likes A');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p2))) is null, 'A deletes the second');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('03'), pg_temp.u('05'));

  before_economy := concat_ws('|', (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
                              (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                              (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.reposts));

  -- 2. A profile's originals and reactions.
  perform pg_temp.ok(pg_temp.kind_ids('04', '03', 'originals') = array[b1], 'B''s Posts tab lists B''s original only');
  perform pg_temp.ok(pg_temp.kind_ids('04', '03', 'reactions') = array[t1], 'B''s Reactions tab lists B''s reaction only');
  perform pg_temp.ok(pg_temp.kind_ids('04', '02', 'originals') = array[p1], 'A''s Posts tab leaves out the deleted post');
  perform pg_temp.ok(cardinality(pg_temp.kind_ids('04', '02', 'reactions')) = 0, 'A has no reactions');
  perform pg_temp.ok(cardinality(pg_temp.kind_ids('05', '03', 'originals')) = 0 and cardinality(pg_temp.kind_ids('05', '03', 'reactions')) = 0,
                     'a member B blocked sees none of B''s posts');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(count(*)) from public.app_member_posts_kind_page(%L::uuid, ''everything'')', pg_temp.u('03')))) = 'invalid_request',
                     'an unknown kind is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select to_jsonb(count(*)) from public.app_member_posts_kind_page(%L::uuid, ''originals'', now(), null)', pg_temp.u('03')))) = 'invalid_cursor',
                     'half a cursor is refused');
  perform pg_temp.ok(pg_temp.q('04', pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('03'))) = '{"originals": 1, "reactions": 1, "reposts": 0}'::jsonb,
                     'B''s counts match the tabs: ' || pg_temp.q('04', pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('03')))::text);
  perform pg_temp.ok(pg_temp.q('03', pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('04'))) = '{"originals": 0, "reactions": 0, "reposts": 1}'::jsonb,
                     'C''s repost is counted');
  perform pg_temp.ok(pg_temp.q('05', pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('03'))) = '{"originals": 0, "reactions": 0, "reposts": 0}'::jsonb,
                     'a blocked member counts nothing of B''s');
  raise notice 'PASS: sp005 interface: originals and reactions never overlap; deleted posts and blocks respected; counts match; bad requests refused';

  -- 3. Activity feed: A hears of B's reaction, C's repost and C's like, all unread.
  r := pg_temp.q('02', 'select public.app_activity_feed()');
  items := r -> 'items';
  perform pg_temp.ok(pg_temp.err(r) is null and jsonb_array_length(items) = 3, 'A has three items: ' || r::text);
  perform pg_temp.ok((select array_agg(e ->> 'kind' order by e ->> 'kind') from jsonb_array_elements(items) e) = array['like', 'repost', 'take'],
                     'the feed lists what app_activity lists');
  perform pg_temp.ok((select array_agg(e ->> 'kind' order by e ->> 'kind') from jsonb_array_elements(pg_temp.q('02', 'select public.app_activity()') -> 'items') e)
                     = array['like', 'repost', 'take'], 'app_activity agrees');
  perform pg_temp.ok((select bool_and((e ->> 'key') ~ '^[0-9a-f]{32}$' and (e ->> 'unread')::boolean) from jsonb_array_elements(items) e)
                     and (select count(distinct e ->> 'key') from jsonb_array_elements(items) e) = 3, 'each item has its own key and is unread');
  k1 := (select e ->> 'key' from jsonb_array_elements(items) e where e ->> 'kind' = 'take');
  k2 := (select e ->> 'key' from jsonb_array_elements(items) e where e ->> 'kind' = 'like');
  perform pg_temp.ok(k1 = (select e ->> 'key' from jsonb_array_elements(pg_temp.q('02', 'select public.app_activity_feed()') -> 'items') e where e ->> 'kind' = 'take'),
                     'keys are stable between reads');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_mark_activity_read(array[%L, %L]))', k1, k1));
  perform pg_temp.ok(pg_temp.err(r) is null and (r #>> '{}')::integer = 1, 'A opens the reaction: ' || r::text);
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_mark_activity_read(array[%L]))', k1));
  perform pg_temp.ok((r #>> '{}')::integer = 0, 'opening it again records nothing new');
  items := pg_temp.q('02', 'select public.app_activity_feed()') -> 'items';
  perform pg_temp.ok((select array_agg(e ->> 'kind' order by e ->> 'kind') from jsonb_array_elements(items) e where (e ->> 'unread')::boolean) = array['like', 'repost'],
                     'only the opened item is read');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_mark_activity_read(array[%L]))', k2))) is null
                     and (select count(*) from social.activity_item_reads where member_id = pg_temp.u('02')) = 1,
                     'another member''s mark touches only their own read state');
  perform pg_temp.ok((select (e ->> 'unread')::boolean from jsonb_array_elements(pg_temp.q('02', 'select public.app_activity_feed()') -> 'items') e where e ->> 'kind' = 'like'),
                     'so A''s like is still unread');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', $q$select to_jsonb(public.app_mark_activity_read(array['not-a-key']))$q$)) = 'invalid_request'
                     and pg_temp.err(pg_temp.q('02', $q$select to_jsonb(public.app_mark_activity_read(array[]::text[]))$q$)) = 'invalid_request'
                     and pg_temp.err(pg_temp.q('02', $q$select to_jsonb(public.app_mark_activity_read(array(select md5(g::text) from generate_series(1, 51) g)))$q$)) = 'invalid_request'
                     and pg_temp.err(pg_temp.q('02', 'select public.app_activity_feed(null, 51)')) = 'invalid_request',
                     'bad keys, empty lists, more than 50 keys and pages over 50 are refused');
  r := pg_temp.q('02', 'select to_jsonb(public.app_mark_all_activity_read())');
  perform pg_temp.ok(pg_temp.err(r) is null, 'A marks all as read: ' || r::text);
  r := pg_temp.q('02', 'select public.app_activity_feed()');
  perform pg_temp.ok((select bool_and(not (e ->> 'unread')::boolean) from jsonb_array_elements(r -> 'items') e) and r ->> 'read_through' is not null,
                     'everything is read after Mark all as read');
  perform pg_temp.ok((select count(*) from social.activity_item_reads where member_id = pg_temp.u('02')) = 0
                     and (select count(*) from social.activity_item_reads where member_id = pg_temp.u('03')) = 1,
                     'A''s single marks are cleared; B''s are kept');
  perform pg_temp.ok((pg_temp.q('02', 'select public.app_activity_summary()') ->> 'new')::integer = 3,
                     'the bell is unchanged: reading or marking never opens Notifications');
  raise notice 'PASS: sp005 interface: feed keys stable; unread until opened or Mark all as read; marks are the member''s own; limits refused; the bell unchanged';

  -- 4. Nothing in the economy or in content changed.
  economy := concat_ws('|', (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
                       (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                       (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.reposts));
  perform pg_temp.ok(economy = before_economy, 'reading and marking changed nothing: ' || before_economy || ' then ' || economy);
  raise notice 'PASS: sp005 interface: reading and marking change no award, ledger, post, reaction or repost';
end $$;

rollback;
