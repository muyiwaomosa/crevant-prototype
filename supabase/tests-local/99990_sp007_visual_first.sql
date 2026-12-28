-- TEST ONLY (throwaway databases). SP-PRODUCT-007 visual first (20270130500000), behind visual_first.
--   1. Off: everything as before (a text post publishes and is listed everywhere).
--   2. On, publishing: a new original post without a photo or video is refused with media_required by every overload,
--      storing nothing; a repeat of a request stored earlier still returns its post; a written take still publishes,
--      and its mark does not outlive the call.
--   3. On, listing: Home (with a repost of a text post), the Clique strip, Discover, search and reposts leave standalone
--      text posts and takes on them out; photo posts and takes on them stay.
--   4. On, profiles: another member sees listable posts and counts; the member sees all of their own, and the count.
--   5. On, recommendations: a creator with only text posts leaves the lists, stays findable by name, keeps followers.
--   6. A post's own page still opens. Nothing stored changes. Off again: as before.
--
--   01 founder   02 T (text only)   03 V (a photo post and a text post)   04 viewer (follows T, V and R)
--   05 R (takes and a repost)   06 newcomer (follows no one)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000f1a000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: visual first: %', what; end if;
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
-- v8.3 (20270131970000): a written take as it was stored before reactions became videos (test only: the reaction
-- functions refuse it now), written directly, to prove existing written takes keep reading as before.
create function pg_temp.legacy_take(m text, original uuid, body text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into social.posts (author_id, body, client_request_id) values (pg_temp.u(m), body, gen_random_uuid()) returning id into v;
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  select v, pg_temp.u(m), s.id, s.author_id from social.posts s where s.id = original;
  return v;
end $$;
-- The ids a listing returns for member m (sql selects rows with an id column).
create function pg_temp.ids(m text, sql text) returns uuid[] language sql as $$
  select coalesce(array(select (x #>> '{}')::uuid from jsonb_array_elements(pg_temp.q(m, 'select coalesce(jsonb_agg(z.id), ''[]''::jsonb) from (' || sql || ') z')) x), '{}') $$;
create function pg_temp.has(a uuid[], p uuid) returns boolean language sql as $$ select p = any (a) $$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.reposts),
                   (select count(*) from social.likes), (select count(*) from social.comments), (select count(*) from social.follows),
                   (select count(*) from social.clique_members), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                   (select md5(string_agg(id::text || body || coalesce(media_kind, '') || coalesce(deleted_at::text, ''), ',' order by id)) from social.posts)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'vf-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'vfirst_' || right(id::text, 2), display_name = 'Visual First ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000f1a000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('vf-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'vf-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'vf-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'vf test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'vf test: none required');
update ops.feature_switches set enabled = true where feature in ('reactions', 'profile_reactions', 'profile_reposts');
update ops.feature_switches set enabled = false where feature = 'visual_first';
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u('04'), pg_temp.u(c), now() - interval '10 days' from unnest(array['02', '03', '05']) c;
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('05'), pg_temp.u('03'), now() - interval '10 days');
-- Their posts, a day old: T's text post, V's text post (published with a request id) and V's photo post.
insert into social.posts (id, author_id, body, created_at, client_request_id) values
  (pg_temp.u('a1'), pg_temp.u('02'), 'tangerine words only', now() - interval '1 day', null),
  (pg_temp.u('a2'), pg_temp.u('03'), 'marmalade words only', now() - interval '1 day', '00000000-0000-4000-9000-0000f1a000c1'),
  (pg_temp.u('a3'), pg_temp.u('03'), 'kumquat with a photo', now() - interval '1 day', null);
update social.posts set media_kind = 'photo' where id = pg_temp.u('a3');
-- The newcomer shares a topic with T and V that no one else posts about, so both lead the suggestions whatever else
-- the database holds (the list is capped at 20).
create temp table vf_topic as
  select t.slug from social.topics t where t.active
  order by (select count(*) from social.creator_topics ct where ct.topic = t.slug), t.slug limit 1;
insert into social.member_topics (user_id, topic) select pg_temp.u('06'), slug from vf_topic;
insert into social.creator_topics (user_id, topic) select pg_temp.u(c), slug from vf_topic, unnest(array['02', '03']) c;

-- Video posts open (a take is a video since 20270131970000).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature = 'video_posts';

\o
do $$
declare
  r jsonb; take_ok uuid; take_txt uuid; before text; a uuid[];
begin
  -- R's written takes (one on the photo post, one on V's text post), as stored before 20270131970000, and R's repost of
  -- V's text post.
  take_ok := pg_temp.legacy_take('05', pg_temp.u('a3'), 'quince take on the photo');
  take_txt := pg_temp.legacy_take('05', pg_temp.u('a2'), 'medlar take on the words');
  perform pg_temp.ok(take_ok is not null and take_txt is not null, 'setup: both takes publish');
  r := pg_temp.q('05', format('select to_jsonb(public.app_repost(%L::uuid))', pg_temp.u('a2')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'setup: the repost of V''s text post: ' || coalesce(pg_temp.err(r), ''));
  update social.posts set created_at = now() - interval '1 hour' where id in (take_ok, take_txt);

  -- 1. Off: as before.
  r := pg_temp.q('04', 'select to_jsonb(public.app_create_post(''off: still words'', ''00000000-0000-4000-9000-0000f1a000e1''::uuid))');
  perform pg_temp.ok(pg_temp.err(r) is null, 'off: a text post publishes');
  delete from social.posts where client_request_id = '00000000-0000-4000-9000-0000f1a000e1';
  a := pg_temp.ids('04', 'select id from public.app_home_feed_page(''all'', null, null, 50)');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('a1')) and pg_temp.has(a, pg_temp.u('a2')) and pg_temp.has(a, pg_temp.u('a3')), 'off: Home lists every post');
  perform pg_temp.ok(pg_temp.has(pg_temp.ids('06', 'select id from public.app_suggested_creators(20)'), pg_temp.u('02')), 'off: T is suggested');

  before := pg_temp.stored();
  update ops.feature_switches set enabled = true where feature = 'visual_first';

  -- 2. Publishing.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(public.app_create_post(''just words''))')) = 'media_required', 'on: app_create_post(text) refuses');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(public.app_create_post(''just words'', ''00000000-0000-4000-9000-0000f1a000e2''::uuid))')) = 'media_required', 'on: app_create_post(text, uuid) refuses');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(public.app_create_post(''just words'', ''00000000-0000-4000-9000-0000f1a000e3''::uuid, null, null))')) = 'media_required', 'on: the media overload without media refuses');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(public.app_create_post('''', ''00000000-0000-4000-9000-0000f1a000e4''::uuid))')) = 'media_required', 'on: an empty post is refused as needing media');
  perform pg_temp.ok(pg_temp.stored() = before, 'on: a refused post stores nothing');
  r := pg_temp.q('03', 'select to_jsonb(public.app_create_post(''marmalade words only'', ''00000000-0000-4000-9000-0000f1a000c1''::uuid))');
  perform pg_temp.ok((r #>> '{}')::uuid = pg_temp.u('a2'), 'on: a repeat of a request stored before returns its post: ' || r::text);
  -- 20270131970000: a take is a video (a written one is refused, whatever visual_first says); a video take publishes.
  r := pg_temp.q('04', format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid))', pg_temp.u('a3'), 'a written take', '00000000-0000-4000-9000-0000f1a000d4'));
  perform pg_temp.ok(pg_temp.err(r) = 'reaction_video_required' and pg_temp.stored() = before, 'on: a written take is refused, storing nothing: ' || r::text);
  r := pg_temp.q('04', format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', pg_temp.u('a3'), 'a video take still works', '00000000-0000-4000-9000-0000f1a000d3', pg_temp.vclip('04')));
  perform pg_temp.ok(pg_temp.err(r) is null and exists (select 1 from social.reactions x where x.post_id = (r #>> '{}')::uuid), 'on: a video take publishes: ' || r::text);
  perform pg_temp.ok(coalesce(current_setting('splitpost.visual_first_take', true), '') = '', 'on: the take''s mark is cleared after the call');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(public.app_create_post(''after a take'', ''00000000-0000-4000-9000-0000f1a000e5''::uuid))')) = 'media_required', 'on: a text post right after a take is still refused');
  -- The new take is the only thing stored since: from here, nothing more may change.
  before := pg_temp.stored();
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', format('select to_jsonb(social.post_listable(%L::uuid))', pg_temp.u('a1')))) is not null, 'members cannot call social.post_listable');

  -- 3. Listing.
  a := pg_temp.ids('04', 'select id from public.app_home_feed_page(''all'', null, null, 50)');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('a3')) and not pg_temp.has(a, pg_temp.u('a1')) and not pg_temp.has(a, pg_temp.u('a2')), 'on: Home lists the photo post only: ' || a::text);
  perform pg_temp.ok(pg_temp.has(a, take_ok) and not pg_temp.has(a, take_txt), 'on: Home lists the take on the photo, not the take on text');
  a := pg_temp.ids('04', 'select id from public.app_home_feed_page(''following'', null, null, 50)');
  perform pg_temp.ok(not pg_temp.has(a, pg_temp.u('a2')) and not pg_temp.has(a, pg_temp.u('a1')), 'on: Following lists no text post');
  a := pg_temp.ids('04', 'select id from public.app_feed_items_page(null, null, 50, ''all'')');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('a3')) and not pg_temp.has(a, pg_temp.u('a1')) and not pg_temp.has(a, pg_temp.u('a2')), 'on: the older feed lists the photo post only');
  a := pg_temp.ids('04', 'select id from public.app_unseen_creators()');
  perform pg_temp.ok(not pg_temp.has(a, pg_temp.u('02')) and pg_temp.has(a, pg_temp.u('03')), 'on: the Clique strip has V (a photo post unseen), not T (only text)');
  perform pg_temp.ok((pg_temp.q('04', format('select to_jsonb(u.unseen_count) from public.app_unseen_creators() u where u.id = %L', pg_temp.u('03'))) #>> '{}')::int = 1, 'on: V''s unseen count is 1 (the photo post)');
  perform pg_temp.ok(pg_temp.ids('04', format('select id from public.app_catch_up(%L::uuid)', pg_temp.u('02'))) = '{}', 'on: catch up with T lists nothing');
  a := pg_temp.ids('06', 'select id from public.app_discover_feed(null, 50)');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('a3')) and not pg_temp.has(a, pg_temp.u('a1')) and not pg_temp.has(a, pg_temp.u('a2')), 'on: Discover lists the photo post only: ' || a::text);
  perform pg_temp.ok(not pg_temp.has(a, take_txt), 'on: Discover leaves the take on text out');
  a := pg_temp.ids('06', 'select id from public.app_discover_content(null, 50)');
  perform pg_temp.ok(not pg_temp.has(a, pg_temp.u('a1')) and not pg_temp.has(a, pg_temp.u('a2')), 'on: Discover content lists no text post');
  perform pg_temp.ok(pg_temp.ids('06', 'select id from public.app_search_posts(''tangerine'', 30)') = '{}', 'on: search finds no text post');
  perform pg_temp.ok(pg_temp.ids('06', 'select id from public.app_search_posts(''marmalade'', 30)') = '{}', 'on: search finds no text post (V)');
  perform pg_temp.ok(pg_temp.ids('06', 'select id from public.app_search_posts(''kumquat'', 30)') = array[pg_temp.u('a3')], 'on: search finds the photo post');
  a := pg_temp.ids('04', format('select id from public.app_member_shares_page(%L::uuid, null, 50)', pg_temp.u('05')));
  perform pg_temp.ok(a = '{}', 'on: R''s Reposts leave out the repost of a text post');
  a := pg_temp.ids('05', format('select id from public.app_member_shares_page(%L::uuid, null, 50)', pg_temp.u('05')));
  perform pg_temp.ok(a = '{}', 'on: R''s own Reposts leave it out too (no resurfacing)');

  -- 4. Profiles.
  a := pg_temp.ids('04', format('select id from public.app_member_posts_page(%L::uuid, null, null, 50)', pg_temp.u('03')));
  perform pg_temp.ok(a = array[pg_temp.u('a3')], 'on: another member sees V''s photo post only: ' || a::text);
  a := pg_temp.ids('03', format('select id from public.app_member_posts_page(%L::uuid, null, null, 50)', pg_temp.u('03')));
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('a2')) and pg_temp.has(a, pg_temp.u('a3')), 'on: V sees both of their own posts');
  perform pg_temp.ok(pg_temp.ids('04', format('select id from public.app_member_posts_kind_page(%L::uuid, ''originals'', null, null, 50)', pg_temp.u('02'))) = '{}', 'on: T''s Posts are empty for others');
  perform pg_temp.ok(pg_temp.ids('02', format('select id from public.app_member_posts_kind_page(%L::uuid, ''originals'', null, null, 50)', pg_temp.u('02'))) = array[pg_temp.u('a1')], 'on: T still sees their own text post');
  a := pg_temp.ids('04', format('select id from public.app_member_posts_kind_page(%L::uuid, ''reactions'', null, null, 50)', pg_temp.u('05')));
  perform pg_temp.ok(a = array[take_ok], 'on: others see R''s take on the photo only: ' || a::text);
  a := pg_temp.ids('05', format('select id from public.app_member_posts_kind_page(%L::uuid, ''reactions'', null, null, 50)', pg_temp.u('05')));
  perform pg_temp.ok(pg_temp.has(a, take_ok) and pg_temp.has(a, take_txt), 'on: R sees both of their own takes');
  r := pg_temp.q('04', format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('03')));
  perform pg_temp.ok(r = '{"originals": 1, "reactions": 0, "reposts": 0}'::jsonb, 'on: V''s counts for others: ' || r::text);
  r := pg_temp.q('03', format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('03')));
  perform pg_temp.ok(r = '{"originals": 2, "reactions": 0, "reposts": 0}'::jsonb, 'on: V''s own counts: ' || r::text);
  r := pg_temp.q('04', format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('05')));
  perform pg_temp.ok(r = '{"originals": 0, "reactions": 1, "reposts": 0}'::jsonb, 'on: R''s counts for others: ' || r::text);
  r := pg_temp.q('05', format('select public.app_member_post_counts(%L::uuid)', pg_temp.u('05')));
  perform pg_temp.ok(r = '{"originals": 0, "reactions": 2, "reposts": 0}'::jsonb, 'on: R''s own counts (the repost of text is not counted): ' || r::text);

  -- 5. Recommendations.
  a := pg_temp.ids('06', 'select id from public.app_suggested_creators(20)');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('03')) and not pg_temp.has(a, pg_temp.u('02')), 'on: V is suggested, T is not: ' || a::text);
  a := pg_temp.ids('06', 'select id from public.app_discover_people(null, null, 50)');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('03')) and not pg_temp.has(a, pg_temp.u('02')), 'on: the people list has V, not T');
  a := pg_temp.ids('06', 'select id from public.app_discover_people_cards(null, null, 50)');
  perform pg_temp.ok(not pg_temp.has(a, pg_temp.u('02')), 'on: the people cards leave T out');
  a := pg_temp.ids('06', 'select id from public.app_discover(null, 50)');
  perform pg_temp.ok(not pg_temp.has(a, pg_temp.u('02')), 'on: the older people list leaves T out');
  perform pg_temp.ok(pg_temp.has(pg_temp.ids('06', 'select id from public.app_discover_people(''vfirst_02'', null, 50)'), pg_temp.u('02')), 'on: T is found by name');
  perform pg_temp.ok(exists (select 1 from social.follows where follower_id = pg_temp.u('04') and creator_id = pg_temp.u('02')), 'on: T keeps their follower');

  -- 6. A post's own page; nothing stored changed; off again.
  perform pg_temp.ok(pg_temp.ids('04', format('select id from public.app_post(%L::uuid)', pg_temp.u('a2'))) = array[pg_temp.u('a2')], 'on: V''s text post still opens by its link');
  perform pg_temp.ok(pg_temp.stored() = before, 'on: no post, take, repost, like, comment, follow, Clique or ledger row changed');
  update ops.feature_switches set enabled = false where feature = 'visual_first';
  a := pg_temp.ids('04', 'select id from public.app_home_feed_page(''all'', null, null, 50)');
  perform pg_temp.ok(pg_temp.has(a, pg_temp.u('a1')) and pg_temp.has(a, pg_temp.u('a2')), 'off again: Home lists the text posts');
  perform pg_temp.ok(pg_temp.has(pg_temp.ids('06', 'select id from public.app_suggested_creators(20)'), pg_temp.u('02')), 'off again: T is suggested');
  raise notice 'PASS: visual first: off as before; on, a new original post needs media (takes may be written), standalone text posts and takes on them leave Home, the Clique strip, Discover, search, reposts, others'' profiles and recommendations, owners keep theirs, links still open, nothing stored changes';
end $$;

rollback;
