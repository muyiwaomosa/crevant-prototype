-- TEST ONLY (throwaway databases). Premium redesign v8: the Reactions rail and Top reactions (20270131200000).
-- One transaction, rolled back. Proves:
--   1. Gating: with design_v3 or reactions off, both reads answer no rows (no error); invalid input is refused.
--   2. The rail: reactions by followed and Clique members, newest first, never the member's own; sample creators and
--      tester or founder cohorts included (a relationship feed, as Home); every field (reactor, original, media kind,
--      duration, poster, caption, like count, liked by me, 50/50 handle).
--   3. Eligibility (social.reaction_visible_to), on both reads: blocked either way (reactor or original creator),
--      moderator-hidden or author-deleted reaction, deleted or hidden original, moderator-hidden profile, muted member,
--      text-only take, high-sensitivity topic without consent (shown with consent; labels read only while
--      ux13_home_suggestions is on, through ops.home_topic_labels), snoozed topic.
--   4. Top reactions: today, week and all-time windows by counted likes in the window; tester, sample and founder
--      reactors and likers excluded (ops.champions_excluded), self-likes never counted; ties newer first; rank; limit.
--   5. Pagination of the rail (cursor, no overlap, no gap) and invalid cursors.
--   6. Nothing stored changes: posts, likes, reactions, every points ledger, award and shadow table.
--   7. Grants: members only; the helpers are server only.
--   8. Performance on a Staging-sized set (40 more members, 1,000 reactions, 20,000 likes): each read well under a
--      second, and the plans use existing indexes (EXPLAIN reported).
--
--   01 founder (also reacts)  02 viewer V  03 creator C  04 A (followed)  05 B (V's Clique)  06 T tester (followed)
--   07 S sample creator (followed)  08 K (followed, V blocks K)  09 L1  10 L2 (likers)  11 L3 tester liker
--   12 H (followed, profile hidden)  13 M (followed, muted by V)  14 X (not followed)  15 E (creator who blocks V)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e8a000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: v8 reactions: %', what; end if;
end $$;
-- The rows of a read as a json array, in order.
create function pg_temp.rows(m text, sql text) returns jsonb language sql as $$
  select pg_temp.q(m, 'select coalesce(jsonb_agg(to_jsonb(z)), ''[]''::jsonb) from (' || sql || ') z') $$;
create function pg_temp.ids(r jsonb) returns uuid[] language sql as $$
  select coalesce(array(select (x ->> 'reaction_id')::uuid from jsonb_array_elements(case when jsonb_typeof(r) = 'array' then r else '[]' end) x), '{}') $$;
create function pg_temp.feed(m text) returns uuid[] language sql as $$
  select pg_temp.ids(pg_temp.rows(m, 'select * from public.app_reactions_feed(null, null, 50)')) $$;
create function pg_temp.top(m text, w text) returns jsonb language sql as $$
  select pg_temp.rows(m, format('select * from public.app_top_reactions(%L, 20)', w)) $$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.likes),
                   (select count(*) from social.comments), (select count(*) from social.follows),
                   (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.loyalty_awards),
                   (select count(*) from sim.loyalty_cp_awards), (select count(*) from sim.recognition_awards), (select count(*) from sim.shadow_ledger),
                   (select count(*) from sim.shadow_reaction_links), (select count(*) from sim.award_holds),
                   (select md5(string_agg(id::text || coalesce(deleted_at::text, ''), ',' order by id)) from social.posts)) $$;
-- A post by member m, ago hours old, with a photo (kind photo), a video (kind video) or none.
create function pg_temp.post(t text, m text, kind text, ago interval, b text default 'a post') returns void language sql as $$
  insert into social.posts (id, author_id, body, created_at, media_kind) values (pg_temp.u(t), pg_temp.u(m), b, now() - ago, kind) $$;
-- A take: post id by m, reacting to original o.
create function pg_temp.take(t text, m text, o text, kind text, ago interval) returns void language sql as $$
  insert into social.posts (id, author_id, body, created_at, media_kind) values (pg_temp.u(t), pg_temp.u(m), 'take ' || t, now() - ago, kind);
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id, created_at)
  select pg_temp.u(t), pg_temp.u(m), pg_temp.u(o), p.author_id, now() - ago from social.posts p where p.id = pg_temp.u(o) $$;
create function pg_temp.like(m text, p text, ago interval) returns void language sql as $$
  insert into social.likes (user_id, post_id, created_at) values (pg_temp.u(m), pg_temp.u(p), now() - ago) $$;
create function pg_temp.label(post text, node text) returns void language sql as $$
  insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, source, review_state, taxonomy_version)
  values (pg_temp.u(post), md5(post) || md5(post || 'x'), 'topic', node, 'explicit', 'creator', 'accepted', 'v8rx-test-1') $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'v8rx-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) n;
reset role;
update public.profiles set username = 'veight_' || right(id::text, 2), display_name = 'Veight ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e8a000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('v8rx-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'v8rx-test');
select ops.grant_member_access(pg_temp.u(n), 'tester', 'v8rx-test') from unnest(array['06', '11']) n;
select ops.grant_member_access(pg_temp.u(n), 'fan', 'v8rx-test') from unnest(array['02', '03', '04', '05', '07', '08', '09', '10', '12', '13', '14', '15']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) n
on conflict do nothing;
select ops.set_policy_requirements(c, null, null, null, null, 'v8rx test: none required') from unnest(array['fan', 'founder', 'tester']) c;
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by)
values (pg_temp.u('07'), 'sample_creator', 'int.food', 'Sample', 'v8rx-test');
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "v8rx-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.faith", "kind": "interest", "label": "Faith & Spirituality", "legacy_slug": "faith", "sensitivity": "high"},
    {"id": "top.recipes", "kind": "topic", "parent": "int.food", "label": "Home cooking & recipes"},
    {"id": "top.prayer", "kind": "topic", "parent": "int.faith", "label": "Prayer", "sensitivity": "high"}
  ],
  "mappings": []}$j$, 'test', 'v8rx test taxonomy'), 'test', 'v8rx test taxonomy');
update ops.feature_switches set enabled = true where feature in ('design_v3', 'reactions', 'ux13_home_suggestions');
update ops.feature_switches set enabled = false where feature = 'take_sequencing';

-- Only this test's posts are live (Top is global).
update social.posts set deleted_at = coalesce(hidden_at, greatest(now(), created_at)) where deleted_at is null;

-- Relationships: V follows A, T, S, K, H, M, the founder and E; B is in V's Clique (and followed).
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u('02'), pg_temp.u(c), now() - interval '20 days' from unnest(array['01', '04', '05', '06', '07', '08', '12', '13', '15']) c;
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('02'), pg_temp.u('05'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('08')), (pg_temp.u('15'), pg_temp.u('02'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('02'), pg_temp.u('13'));
insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('12'), now() - interval '1 day')
on conflict (user_id) do update set hidden_at = excluded.hidden_at;

-- Originals by C: o1 (photo), o2 (photo, deleted later), o3 (photo, Prayer: high sensitivity), o4 (photo),
-- o5 (photo, recipes), o7 (photo, hidden by a moderator later); E's o6 (E blocks V).
select pg_temp.post(o, '03', 'photo', interval '20 days') from unnest(array['b1', 'b2', 'b3', 'b4', 'b5', 'b7']) o;
select pg_temp.post('b6', '15', 'photo', interval '20 days');
select pg_temp.label('b3', 'top.prayer');
select pg_temp.label('b5', 'top.recipes');

-- Takes on o1: A (video, 1 h), T tester (3 h), S sample (4 h), founder (5 h), K blocked, H hidden profile, M muted,
-- V's own, B (12 days ago), X (not followed, 40 h).
select pg_temp.take('c1', '04', 'b1', 'video', interval '1 hour');
select pg_temp.take('c2', '06', 'b1', 'photo', interval '3 hours');
select pg_temp.take('c3', '07', 'b1', 'photo', interval '4 hours');
select pg_temp.take('c4', '01', 'b1', 'photo', interval '5 hours');
select pg_temp.take('c5', '08', 'b1', 'photo', interval '2 hours');
select pg_temp.take('c6', '12', 'b1', 'photo', interval '2 hours');
select pg_temp.take('c7', '13', 'b1', 'photo', interval '2 hours');
select pg_temp.take('c8', '02', 'b1', 'photo', interval '2 hours');
select pg_temp.take('c9', '05', 'b1', 'photo', interval '12 days');
select pg_temp.take('ca', '14', 'b1', 'photo', interval '40 hours');
-- Other takes by A: on o2 (deleted original), o3 (sensitive), o4 (text only), o6 (E blocks V), o5 (recipes, snoozed
-- later), o7 (hidden original). B: on o4 (moderator hidden), on o5 (author deleted).
select pg_temp.take('d1', '04', 'b2', 'photo', interval '6 hours');
select pg_temp.take('d2', '04', 'b3', 'photo', interval '7 hours');
select pg_temp.take('d3', '04', 'b4', null, interval '8 hours');
select pg_temp.take('d4', '04', 'b6', 'photo', interval '9 hours');
select pg_temp.take('d5', '04', 'b5', 'photo', interval '10 hours');
select pg_temp.take('d6', '04', 'b7', 'photo', interval '11 hours');
select pg_temp.take('e1', '05', 'b4', 'photo', interval '6 hours');
select pg_temp.take('e2', '05', 'b5', 'photo', interval '6 hours');
update social.posts set deleted_at = now() - interval '1 hour' where id in (pg_temp.u('b2'), pg_temp.u('e2'));
update social.posts set deleted_at = now() - interval '1 hour', hidden_at = now() - interval '1 hour' where id in (pg_temp.u('b7'), pg_temp.u('e1'));
-- A's take c1 has its video: 14.4 seconds, with a poster.
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, purpose, duration_ms, codec, declared_bytes)
values (pg_temp.u('f1'), pg_temp.u('04'), 'video', pg_temp.u('04')::text || '/' || pg_temp.u('f1')::text || '.mp4',
        pg_temp.u('04')::text || '/' || pg_temp.u('f1')::text || '-poster.jpg', 'published', 720, 1280, 1000000, 50000, now(), 'post', 14400, 'avc1', 1000000);
insert into social.post_media (post_id, upload_id, kind) values (pg_temp.u('c1'), pg_temp.u('f1'), 'video');

-- Likes. Today: c1 by L1, L2 and V (3); c9 by L1, L2 and V (3, a tie, older), and by L3 tester, its own author B
-- and the founder (none counted); c2 (tester), c3 (sample) and c4 (founder) by L1 (their reactors are excluded).
-- Week: ca by L1, L2, V and C 26 hours ago (4). All time: c9 also by C 10 days ago (4, a tie with ca, which is newer).
select pg_temp.like(m, 'c1', interval '30 minutes') from unnest(array['09', '10']) m;
select pg_temp.like(m, 'c9', interval '2 hours') from unnest(array['09', '10', '11', '05', '01', '02']) m;
select pg_temp.like('09', p, interval '1 hour') from unnest(array['c2', 'c3', 'c4']) p;
select pg_temp.like(m, 'ca', interval '26 hours') from unnest(array['09', '10', '02', '03']) m;
select pg_temp.like('03', 'c9', interval '10 days');
select pg_temp.like('02', 'c1', interval '10 minutes');
-- Likes on ineligible takes, so they would rank if eligibility failed.
select pg_temp.like(m, p, interval '1 hour') from unnest(array['09', '10', '03']) m, unnest(array['c5', 'c6', 'c7', 'd1', 'd2', 'd3', 'd4', 'd6', 'e1', 'e2']) p;

\o
do $$
declare
  r jsonb; a uuid[]; x jsonb; before text := pg_temp.stored(); cur jsonb; p1 uuid[]; p2 uuid[];
begin
  -- 1. Gating.
  update ops.feature_switches set enabled = false where feature = 'design_v3';
  perform pg_temp.ok(pg_temp.rows('02', 'select * from public.app_reactions_feed()') = '[]'::jsonb, 'design_v3 off: the rail is empty');
  perform pg_temp.ok(pg_temp.top('02', 'week') = '[]'::jsonb, 'design_v3 off: Top is empty');
  update ops.feature_switches set enabled = true where feature = 'design_v3';
  update ops.feature_switches set enabled = false where feature = 'reactions';
  perform pg_temp.ok(pg_temp.rows('02', 'select * from public.app_reactions_feed()') = '[]'::jsonb, 'reactions off: the rail is empty');
  perform pg_temp.ok(pg_temp.top('02', 'all') = '[]'::jsonb, 'reactions off: Top is empty');
  update ops.feature_switches set enabled = true where feature = 'reactions';
  perform pg_temp.ok(pg_temp.top('02', 'month') ->> 'error' = 'invalid_request', 'Top refuses another window');
  perform pg_temp.ok(pg_temp.top('02', null) ->> 'error' = 'invalid_request', 'Top refuses no window');

  -- 2. The rail: newest first; A, T (tester), S (sample), the founder, B (Clique); never V's own or X's.
  a := pg_temp.feed('02');
  perform pg_temp.ok(a = array[pg_temp.u('c1'), pg_temp.u('c2'), pg_temp.u('c3'), pg_temp.u('c4'), pg_temp.u('d5'), pg_temp.u('c9')],
                     format('the rail lists exactly the eligible takes, newest first (%s)', a));
  r := pg_temp.rows('02', 'select * from public.app_reactions_feed(null, null, 1)');
  x := r -> 0;
  perform pg_temp.ok(jsonb_array_length(r) = 1 and (x ->> 'reaction_id')::uuid = pg_temp.u('c1'), 'a limit of 1 gives the newest');
  perform pg_temp.ok((x ->> 'reactor_id')::uuid = pg_temp.u('04') and x ->> 'reactor_username' = 'veight_04' and x ->> 'reactor_display_name' = 'Veight 04',
                     'the reactor: ' || x::text);
  perform pg_temp.ok((x ->> 'original_post_id')::uuid = pg_temp.u('b1') and (x ->> 'original_creator_id')::uuid = pg_temp.u('03')
                     and x ->> 'original_creator_username' = 'veight_03' and x ->> 'split_with_username' = 'veight_03', 'the original and 50/50 handle');
  perform pg_temp.ok(x -> 'reaction_media' ->> 'kind' = 'video' and x -> 'reaction_media' ->> 'source' = 'post'
                     and (x -> 'reaction_media' ->> 'duration_seconds')::int = 14 and (x -> 'reaction_media' ->> 'has_poster')::boolean,
                     'the reaction media: video, 14 seconds, a poster: ' || (x -> 'reaction_media')::text);
  perform pg_temp.ok(x ->> 'body' = 'take c1' and (x ->> 'like_count')::int = 3 and (x ->> 'liked_by_me')::boolean and x ? 'created_at',
                     'caption, like count (every like) and liked by me');
  perform pg_temp.ok(x -> 'original_media' ? 'kind' or x -> 'original_media' = 'null'::jsonb, 'the original media is the post media json');
  x := pg_temp.rows('02', 'select * from public.app_reactions_feed(null, null, 50)') -> 1;
  perform pg_temp.ok(x -> 'reaction_media' = 'null'::jsonb or (x -> 'reaction_media' ->> 'duration_seconds') is null, 'a photo take without stored media has no duration');

  -- 3. Eligibility details (each also excluded from Top below).
  perform pg_temp.ok(not (pg_temp.u('c5') = any (a)), 'blocked reactor (V blocks K) left out');
  perform pg_temp.ok(not (pg_temp.u('d4') = any (a)), 'original creator who blocks V left out');
  perform pg_temp.ok(not (pg_temp.u('c6') = any (a)), 'reactor with a moderator-hidden profile left out');
  perform pg_temp.ok(not (pg_temp.u('c7') = any (a)), 'muted reactor left out');
  perform pg_temp.ok(not (pg_temp.u('c8') = any (a)), 'the member''s own take left out');
  perform pg_temp.ok(not (pg_temp.u('d1') = any (a)), 'take on a deleted original left out');
  perform pg_temp.ok(not (pg_temp.u('d6') = any (a)), 'take on a moderator-hidden original left out');
  perform pg_temp.ok(not (pg_temp.u('d3') = any (a)), 'text-only take left out');
  perform pg_temp.ok(not (pg_temp.u('e1') = any (a)), 'moderator-hidden take left out');
  perform pg_temp.ok(not (pg_temp.u('e2') = any (a)), 'author-deleted take left out');
  perform pg_temp.ok(not (pg_temp.u('d2') = any (a)), 'take on a high-sensitivity original without consent left out');
  perform pg_temp.ok(not (pg_temp.u('ca') = any (a)), 'take by someone V does not follow left out');
  perform pg_temp.ok(pg_temp.u('d4') = any (pg_temp.feed('15')) is not true, 'E (not following A) has no rail entry');
  -- Labels reach the rules only through Home suggestions' reader: with ux13_home_suggestions off, none is read (as Home).
  update ops.feature_switches set enabled = false where feature = 'ux13_home_suggestions';
  perform pg_temp.ok(pg_temp.u('d2') = any (pg_temp.feed('02')), 'ux13_home_suggestions off: no label is read, so the take shows (as Home)');
  update ops.feature_switches set enabled = true where feature = 'ux13_home_suggestions';
  -- Consent in the Faith area shows the sensitive take.
  insert into social.member_interest_nodes (member_id, node_id, consented_at) values (pg_temp.u('02'), 'int.faith', now());
  perform pg_temp.ok(pg_temp.u('d2') = any (pg_temp.feed('02')), 'with consent in the area, the sensitive take shows');
  delete from social.member_interest_nodes where member_id = pg_temp.u('02') and node_id = 'int.faith';
  -- Chosen without consent: still left out.
  insert into social.member_interest_nodes (member_id, node_id) values (pg_temp.u('02'), 'int.faith');
  perform pg_temp.ok(not (pg_temp.u('d2') = any (pg_temp.feed('02'))), 'chosen without consent: still left out');
  delete from social.member_interest_nodes where member_id = pg_temp.u('02') and node_id = 'int.faith';
  -- A snoozed topic (or its interest) leaves its takes out.
  insert into social.member_topic_snoozes (member_id, node_id, snoozed_until) values (pg_temp.u('02'), 'int.food', now() + interval '30 days');
  perform pg_temp.ok(not (pg_temp.u('d5') = any (pg_temp.feed('02'))), 'a take on a snoozed interest''s topic is left out');
  delete from social.member_topic_snoozes where member_id = pg_temp.u('02');
  -- A sequenced take with a recorded clip counts as a video reaction while take_sequencing is on (its media: the
  -- clips, their total length); off, a take without its own media is left out.
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, stored_at, purpose, duration_ms, codec, declared_bytes)
  values (pg_temp.u('f2'), pg_temp.u('04'), 'video', pg_temp.u('04')::text || '/' || pg_temp.u('f2')::text || '.mp4',
          pg_temp.u('04')::text || '/' || pg_temp.u('f2')::text || '-poster.jpg', 'published', 720, 1280, 1000000, now(), 'post', 8400, 'avc1', 1000000);
  insert into social.take_segments (take_id, position, placement, upload_id, duration_ms) values (pg_temp.u('d3'), 1, 'before', pg_temp.u('f2'), 8400);
  perform pg_temp.ok(not (pg_temp.u('d3') = any (pg_temp.feed('02'))), 'take_sequencing off: a clip-only take is left out');
  update ops.feature_switches set enabled = true where feature = 'take_sequencing';
  r := pg_temp.rows('02', 'select * from public.app_reactions_feed(null, null, 50)');
  x := (select e from jsonb_array_elements(r) e where (e ->> 'reaction_id')::uuid = pg_temp.u('d3'));
  perform pg_temp.ok(x -> 'reaction_media' ->> 'kind' = 'video' and x -> 'reaction_media' ->> 'source' = 'sequence'
                     and (x -> 'reaction_media' ->> 'duration_seconds')::int = 8 and not (x -> 'reaction_media' ->> 'has_poster')::boolean,
                     'take_sequencing on: the clip take is a video, source sequence, 8 seconds, no poster: ' || coalesce(x::text, 'missing'));
  update ops.feature_switches set enabled = false where feature = 'take_sequencing';
  delete from social.take_segments where take_id = pg_temp.u('d3');
  -- An unblock brings K back; K blocking V leaves it out again.
  delete from social.blocks where blocker_id = pg_temp.u('02') and blocked_id = pg_temp.u('08');
  perform pg_temp.ok(pg_temp.u('c5') = any (pg_temp.feed('02')), 'unblocked, K''s take shows');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('08'), pg_temp.u('02'));
  perform pg_temp.ok(not (pg_temp.u('c5') = any (pg_temp.feed('02'))), 'K blocking V leaves it out');

  -- 4. Top reactions.
  r := pg_temp.top('02', 'today');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('c1'), pg_temp.u('c9')], format('today: c1 then c9 (a tie, newer first): %s', r));
  perform pg_temp.ok((r -> 0 ->> 'rank')::int = 1 and (r -> 1 ->> 'rank')::int = 2, 'ranks 1 and 2');
  perform pg_temp.ok((r -> 0 ->> 'window_like_count')::int = 3 and (r -> 1 ->> 'window_like_count')::int = 3,
                     'today: 3 counted likes each (tester, self and founder likes on c9 not counted)');
  r := pg_temp.top('02', 'week');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('ca'), pg_temp.u('c1'), pg_temp.u('c9')], format('week: ca, c1, c9: %s', r));
  perform pg_temp.ok((r -> 0 ->> 'window_like_count')::int = 4, 'week: ca has 4 counted likes');
  r := pg_temp.top('02', 'all');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('ca'), pg_temp.u('c9'), pg_temp.u('c1')], format('all time: ca and c9 tie at 4 (ca newer), then c1: %s', r));
  perform pg_temp.ok((r -> 1 ->> 'window_like_count')::int = 4 and (r -> 1 ->> 'like_count')::int = 7,
                     'all time: c9 has 4 counted likes of 7 (tester, self and founder likes not counted)');
  perform pg_temp.ok(not (pg_temp.u('c2') = any (pg_temp.ids(r))) and not (pg_temp.u('c3') = any (pg_temp.ids(r))) and not (pg_temp.u('c4') = any (pg_temp.ids(r))),
                     'tester, sample and founder reactors are not ranked');
  perform pg_temp.ok(pg_temp.ids(r) && array[pg_temp.u('c5'), pg_temp.u('c6'), pg_temp.u('c7'), pg_temp.u('d1'), pg_temp.u('d2'), pg_temp.u('d3'),
                                            pg_temp.u('d4'), pg_temp.u('d6'), pg_temp.u('e1'), pg_temp.u('e2')] is not true,
                     'no ineligible take is ranked, however liked');
  perform pg_temp.ok(jsonb_array_length(pg_temp.rows('02', 'select * from public.app_top_reactions(''all'', 1)')) = 1, 'a limit of 1');
  perform pg_temp.ok(jsonb_array_length(pg_temp.rows('02', 'select * from public.app_top_reactions(''all'', 500)')) <= 20, 'never more than 20');
  -- The ranking is the viewer's own eligibility: C (who liked ca) still sees it; X sees its own take ranked.
  perform pg_temp.ok(pg_temp.u('ca') = any (pg_temp.ids(pg_temp.top('14', 'week'))), 'the reactor sees their own take ranked');

  -- 5. Pagination of the rail.
  r := pg_temp.rows('02', 'select * from public.app_reactions_feed(null, null, 3)');
  p1 := pg_temp.ids(r);
  cur := r -> 2;
  p2 := pg_temp.ids(pg_temp.rows('02', format('select * from public.app_reactions_feed(%L::timestamptz, %L::uuid, 3)', cur ->> 'created_at', cur ->> 'reaction_id')));
  perform pg_temp.ok(p1 || p2 = pg_temp.feed('02'), format('two pages of 3 are the whole rail, in order (%s + %s)', p1, p2));
  perform pg_temp.ok(pg_temp.rows('02', format('select * from public.app_reactions_feed(%L::timestamptz, null, 3)', cur ->> 'created_at')) ->> 'error' = 'invalid_cursor',
                     'half a cursor is refused');

  -- 6. Nothing stored changed (the consent, snooze and block changes above were undone or are social settings only).
  delete from social.blocks where blocker_id = pg_temp.u('08') and blocked_id = pg_temp.u('02');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('08'));
  perform pg_temp.ok(pg_temp.stored() = before, 'no post, like, reaction, ledger, award, hold or shadow row changed');

  -- 7. Grants.
  perform pg_temp.ok(has_function_privilege('authenticated', 'public.app_reactions_feed(timestamptz, uuid, integer)', 'execute')
                     and has_function_privilege('authenticated', 'public.app_top_reactions(text, integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_reactions_feed(timestamptz, uuid, integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_top_reactions(text, integer)', 'execute'), 'members only');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'social.reaction_visible_to(uuid, uuid)', 'execute')
                     and not has_function_privilege('authenticated', 'social.reaction_rank_counted(uuid)', 'execute')
                     and not has_function_privilege('authenticated', 'social.reaction_media_json(uuid)', 'execute'), 'the helpers are server only');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(social.reaction_visible_to(%L::uuid, %L::uuid))', pg_temp.u('c1'), pg_temp.u('02'))) ? 'error',
                     'a member cannot call the eligibility helper');
  raise notice 'PASS: v8 reactions: gating, the rail (relationships, newest first, every field), eligibility on both reads (blocks either way, hidden and deleted takes and originals, hidden profiles, mutes, text-only, sensitive without consent, snoozed), Top by window with the Champions exclusion and ties newer first, pagination, nothing stored, members only';
end $$;

-- 8. A Staging-sized set: 40 more members, each with 25 photo takes on 25 originals (1,000 takes), 20,000 likes.
\o /dev/null
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select ('00000000-0000-4000-8000-0000e8b000' || lpad(g::text, 2, '0'))::uuid, 'v8rx-bulk-' || g || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from generate_series(10, 49) g;
reset role;
update public.profiles set username = 'veightbulk_' || right(id::text, 2), display_name = 'Bulk ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e8b000%';
select ops.grant_member_access(('00000000-0000-4000-8000-0000e8b000' || lpad(g::text, 2, '0'))::uuid, 'fan', 'v8rx-test') from generate_series(10, 49) g;
insert into social.follows (follower_id, creator_id) select pg_temp.u('02'), ('00000000-0000-4000-8000-0000e8b000' || lpad(g::text, 2, '0'))::uuid from generate_series(10, 49) g;
insert into social.posts (id, author_id, body, created_at, media_kind)
select ('00000000-0000-4000-8000-0000e8c000' || lpad(g::text, 2, '0'))::uuid, pg_temp.u('03'), 'bulk original', now() - interval '30 days', 'photo' from generate_series(10, 34) g;
insert into social.posts (id, author_id, body, created_at, media_kind)
select ('00000000-0000-4000-8000-' || lpad((m * 100 + o)::text, 12, '0'))::uuid, ('00000000-0000-4000-8000-0000e8b000' || lpad(m::text, 2, '0'))::uuid,
       'bulk take', now() - ((m * 25 + o) || ' minutes')::interval * 10, 'photo'
from generate_series(10, 49) m, generate_series(10, 34) o;
insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id, created_at)
select ('00000000-0000-4000-8000-' || lpad((m * 100 + o)::text, 12, '0'))::uuid, ('00000000-0000-4000-8000-0000e8b000' || lpad(m::text, 2, '0'))::uuid,
       ('00000000-0000-4000-8000-0000e8c000' || lpad(o::text, 2, '0'))::uuid, pg_temp.u('03'), now() - ((m * 25 + o) || ' minutes')::interval * 10
from generate_series(10, 49) m, generate_series(10, 34) o;
insert into social.likes (user_id, post_id, created_at)
select ('00000000-0000-4000-8000-0000e8b000' || lpad(l::text, 2, '0'))::uuid, ('00000000-0000-4000-8000-' || lpad((m * 100 + o)::text, 12, '0'))::uuid,
       now() - (((l * 7 + m * 3 + o) % 200) || ' hours')::interval
from generate_series(10, 49) l, generate_series(10, 49) m, generate_series(10, 34) o
where l <> m and (l + m + o) % 2 = 0;
analyze social.posts; analyze social.reactions; analyze social.likes; analyze social.follows;
\o
do $$
declare
  t0 timestamptz; ms numeric; n integer; w text; plan text;
begin
  t0 := clock_timestamp();
  n := jsonb_array_length(pg_temp.rows('02', 'select * from public.app_reactions_feed(null, null, 20)'));
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  raise notice 'v8 reactions EXPLAIN: the rail, first page of 20 over % takes: % rows in % ms', (select count(*) from social.reactions), n, round(ms);
  perform pg_temp.ok(n = 20 and ms < 1000, format('the rail answers a page in under 1 s (%s ms)', round(ms)));
  foreach w in array array['today', 'week', 'all'] loop
    t0 := clock_timestamp();
    n := jsonb_array_length(pg_temp.top('02', w));
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    raise notice 'v8 reactions EXPLAIN: Top %: % rows in % ms (% likes)', w, n, round(ms), (select count(*) from social.likes);
    perform pg_temp.ok(n = 20 and ms < 1000, format('Top %s answers in under 1 s (%s ms)', w, round(ms)));
  end loop;
  -- The plans of the two scans the reads make, with the indexes they use.
  for plan in explain select x.post_id, count(*) from social.reactions x join social.posts s on s.id = x.post_id and s.deleted_at is null
                      join social.likes l on l.post_id = x.post_id where l.created_at >= now() - interval '24 hours' group by x.post_id loop
    raise notice 'v8 reactions EXPLAIN Top scan: %', plan;
  end loop;
  for plan in explain select s.id from social.follows f join social.posts s on s.author_id = f.creator_id and s.deleted_at is null
                      join social.reactions x on x.post_id = s.id where f.follower_id = '00000000-0000-4000-8000-0000e8a00002'
                      order by s.created_at desc, s.id desc limit 20 loop
    raise notice 'v8 reactions EXPLAIN rail scan: %', plan;
  end loop;
end $$;

rollback;
