-- TEST ONLY (throwaway databases). Premium redesign v8: the small reads (20270131300000).
-- One transaction, rolled back. Proves:
--   1. Gating: with design_v3 off every read answers nothing (null or no rows, never an error); Activity's new posts
--      also need activity_centre and activity_feed; invalid input is refused.
--   2. Member since: the month of the member's own profile, or of a member the caller may see; null when blocked
--      either way, profile hidden by a moderator, or unknown.
--   3. Insights totals: only others' likes, comments, saves, reactions and reposts on the caller's own live posts, in
--      the window and the previous one; all time; reactions per Toronto day.
--   4. Activity's new posts: originals by followed and Clique members, newest first; never takes, the caller's own,
--      deleted posts, blocked, muted, hidden or unfollowed members; the app_activity_feed key and unread rule
--      (app_mark_activity_read marks one read); paging.
--   5. Batched takes: exactly app_post_takes' first rows for each post, cut to p_per_post; nothing for a post the
--      caller cannot see.
--   6. Nothing stored changes but the read mark the test itself makes; members only.
--
--   02 viewer V  03 A (followed)  04 B (followed, in V's Clique)  05 K (followed, V blocks K)  06 M (followed, muted)
--   07 H (followed, profile hidden)  08 X (not followed)  09 L1  10 L2  11 E (followed, blocks V)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e8d000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: v8 small reads: %', what; end if;
end $$;
create function pg_temp.rows(m text, sql text) returns jsonb language sql as $$
  select pg_temp.q(m, 'select coalesce(jsonb_agg(to_jsonb(z)), ''[]''::jsonb) from (' || sql || ') z') $$;
create function pg_temp.item_posts(r jsonb) returns uuid[] language sql as $$
  select coalesce(array(select (x ->> 'post_id')::uuid from jsonb_array_elements(coalesce(r -> 'items', '[]')) x), '{}') $$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.likes),
                   (select count(*) from social.comments), (select count(*) from social.saves), (select count(*) from social.reposts),
                   (select count(*) from social.follows), (select count(*) from social.activity_item_reads), (select count(*) from social.activity_read),
                   (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.shadow_ledger)) $$;
create function pg_temp.post(t text, m text, ago interval) returns void language sql as $$
  insert into social.posts (id, author_id, body, created_at, media_kind) values (pg_temp.u(t), pg_temp.u(m), 'post ' || t, now() - ago, 'photo') $$;
create function pg_temp.take(t text, m text, o text, ago interval) returns void language sql as $$
  insert into social.posts (id, author_id, body, created_at, media_kind) values (pg_temp.u(t), pg_temp.u(m), 'take ' || t, now() - ago, 'photo');
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id, created_at)
  select pg_temp.u(t), pg_temp.u(m), pg_temp.u(o), p.author_id, now() - ago from social.posts p where p.id = pg_temp.u(o) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'v8sr-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n;
reset role;
update public.profiles set username = 'veightsr_' || right(id::text, 2), display_name = 'Veight SR ' || right(id::text, 2),
                           created_at = timestamptz '2026-10-17 15:30:00+00'
where id::text like '00000000-0000-4000-8000-0000e8d000%';
select ops.set_external_access('v8sr-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'v8sr-test') from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n
on conflict do nothing;
select ops.set_policy_requirements(c, null, null, null, null, 'v8sr test: none required') from unnest(array['fan', 'founder', 'tester']) c;
update ops.feature_switches set enabled = true where feature in ('design_v3', 'reactions', 'activity_centre', 'activity_feed');

insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u('02'), pg_temp.u(c), now() - interval '20 days' from unnest(array['03', '04', '05', '06', '07', '11']) c;
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('02'), pg_temp.u('04'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('05')), (pg_temp.u('11'), pg_temp.u('02'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('02'), pg_temp.u('06'));
insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('07'), now() - interval '1 day')
on conflict (user_id) do update set hidden_at = excluded.hidden_at;

-- V's own posts f1 (photo, 20 days) and f2 (deleted). Others: A's a1 (1 h), a2 (3 h), a3 (deleted), A's take on f1;
-- B's b1 (2 h); K's, M's, H's, X's and E's posts (1 h each); V's own new post f3 (30 min).
select pg_temp.post('a1', '03', interval '1 hour');
select pg_temp.post('a2', '03', interval '3 hours');
select pg_temp.post('a3', '03', interval '90 minutes');
select pg_temp.post('b1', '04', interval '2 hours');
select pg_temp.post(p, m, interval '1 hour') from (values ('c5', '05'), ('c6', '06'), ('c7', '07'), ('c8', '08'), ('e1', '11')) t(p, m);
select pg_temp.post('f1', '02', interval '20 days');
select pg_temp.post('f2', '02', interval '20 days');
select pg_temp.post('f3', '02', interval '30 minutes');
-- Takes on V's f1: A 1 hour ago (it is also an original-looking post, but a take), B 2 days ago, L1 10 days ago (the
-- previous 7-day period) (a member cannot react to their own post); and L2's take on A's a2 1 hour ago (not V's).
select pg_temp.take('d1', '03', 'f1', interval '1 hour');
select pg_temp.take('d2', '04', 'f1', interval '2 days');
select pg_temp.take('d3', '09', 'f1', interval '10 days');
select pg_temp.take('d5', '10', 'a2', interval '1 hour');
update social.posts set deleted_at = now() - interval '10 minutes' where id in (pg_temp.u('a3'), pg_temp.u('f2'));
-- Likes on f1: L1 and L2 now, B 10 days ago, V's own (never); on f2 (deleted): L1 (never); on a1: L1 (not V's).
insert into social.likes (user_id, post_id, created_at) values
  (pg_temp.u('09'), pg_temp.u('f1'), now() - interval '1 hour'), (pg_temp.u('10'), pg_temp.u('f1'), now() - interval '2 hours'),
  (pg_temp.u('04'), pg_temp.u('f1'), now() - interval '10 days'), (pg_temp.u('02'), pg_temp.u('f1'), now() - interval '1 hour'),
  (pg_temp.u('09'), pg_temp.u('f2'), now() - interval '1 day'), (pg_temp.u('09'), pg_temp.u('a1'), now() - interval '1 hour');
insert into social.comments (post_id, author_id, body, created_at) values
  (pg_temp.u('f1'), pg_temp.u('09'), 'nice', now() - interval '1 hour'), (pg_temp.u('f1'), pg_temp.u('02'), 'thanks', now() - interval '1 hour'),
  (pg_temp.u('f1'), pg_temp.u('10'), 'old', now() - interval '9 days');
insert into social.comments (post_id, author_id, body, created_at, deleted_at) values
  (pg_temp.u('f1'), pg_temp.u('10'), 'gone', now() - interval '1 hour', now());
insert into social.saves (member_id, post_id, saved_at) values
  (pg_temp.u('09'), pg_temp.u('f1'), now() - interval '1 hour'), (pg_temp.u('02'), pg_temp.u('f1'), now() - interval '1 hour');
insert into social.reposts (reposter_id, post_id, created_at) values
  (pg_temp.u('09'), pg_temp.u('f1'), now() - interval '1 hour'), (pg_temp.u('10'), pg_temp.u('f1'), now() - interval '8 days');

\o
do $$
declare
  r jsonb; x jsonb; before text := pg_temp.stored(); k text;
  v_today date := (now() at time zone 'America/Toronto')::date;
begin
  -- 1. Gating and input.
  update ops.feature_switches set enabled = false where feature = 'design_v3';
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', pg_temp.u('03'))) = 'null'::jsonb, 'design_v3 off: no Member since');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_insights_totals(7)') = 'null'::jsonb, 'design_v3 off: no Insights totals');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_activity_new_posts(null, 30)') = 'null'::jsonb, 'design_v3 off: no new posts');
  perform pg_temp.ok(pg_temp.rows('02', format('select * from public.app_posts_takes(array[%L]::uuid[], 3)', pg_temp.u('f1'))) = '[]'::jsonb, 'design_v3 off: no takes');
  update ops.feature_switches set enabled = true where feature = 'design_v3';
  update ops.feature_switches set enabled = false where feature = 'activity_feed';
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_activity_new_posts(null, 30)') = 'null'::jsonb, 'activity_feed off: no new posts');
  update ops.feature_switches set enabled = true where feature = 'activity_feed';
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_insights_totals(5)') ->> 'error' = 'invalid_request', 'Insights: another period is refused');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_activity_new_posts(null, 0)') ->> 'error' = 'invalid_request', 'new posts: limit 0 is refused');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_activity_new_posts(null, 51)') ->> 'error' = 'invalid_request', 'new posts: limit 51 is refused');
  perform pg_temp.ok(pg_temp.rows('02', 'select * from public.app_posts_takes(array(select gen_random_uuid() from generate_series(1, 51)), 3)') ->> 'error' = 'too_many', 'takes: 51 posts are refused');
  perform pg_temp.ok(pg_temp.rows('02', format('select * from public.app_posts_takes(array[%L]::uuid[], 0)', pg_temp.u('f1'))) ->> 'error' = 'invalid_request', 'takes: 0 per post is refused');
  perform pg_temp.ok(pg_temp.rows('02', format('select * from public.app_posts_takes(array[%L]::uuid[], 21)', pg_temp.u('f1'))) ->> 'error' = 'invalid_request', 'takes: 21 per post is refused');

  -- 2. Member since: the month only.
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', pg_temp.u('02'))) = to_jsonb(timestamptz '2026-10-01 00:00:00+00'), 'Member since: my own month');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', pg_temp.u('08'))) = to_jsonb(timestamptz '2026-10-01 00:00:00+00'), 'Member since: a visible member (not followed)');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', pg_temp.u('05'))) = 'null'::jsonb, 'Member since: a member I block');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', pg_temp.u('11'))) = 'null'::jsonb, 'Member since: a member who blocks me');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', pg_temp.u('07'))) = 'null'::jsonb, 'Member since: a hidden profile');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_member_since(%L))', gen_random_uuid())) = 'null'::jsonb, 'Member since: unknown');
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(public.app_member_since(null))') = 'null'::jsonb, 'Member since: null');

  -- 3. Insights totals.
  r := pg_temp.q('02', 'select public.app_insights_totals(7)');
  perform pg_temp.ok(r -> 'totals' = '{"likes": 2, "comments": 1, "saves": 1, "reactions": 2, "reposts": 1}'::jsonb, '7 days: totals ' || (r -> 'totals')::text);
  perform pg_temp.ok(r -> 'previous' = '{"likes": 1, "comments": 1, "saves": 0, "reactions": 1, "reposts": 1}'::jsonb, '7 days: previous ' || (r -> 'previous')::text);
  perform pg_temp.ok((r ->> 'days')::int = 7 and r ->> 'time_zone' = 'America/Toronto', '7 days: days and time zone');
  perform pg_temp.ok(jsonb_array_length(r -> 'daily_reactions') = 7 and (r -> 'daily_reactions' -> 6 ->> 'day')::date = v_today
                     and (r -> 'daily_reactions' -> 0 ->> 'day')::date = v_today - 6, '7 days: seven Toronto days ending today');
  perform pg_temp.ok((select sum((d ->> 'count')::int) from jsonb_array_elements(r -> 'daily_reactions') d) = 2, '7 days: the daily reactions add up');
  r := pg_temp.q('02', 'select public.app_insights_totals(28)');
  perform pg_temp.ok(r -> 'totals' = '{"likes": 3, "comments": 2, "saves": 1, "reactions": 3, "reposts": 2}'::jsonb, '28 days: totals ' || (r -> 'totals')::text);
  perform pg_temp.ok(jsonb_array_length(r -> 'daily_reactions') = 28, '28 days: 28 days');
  r := pg_temp.q('02', 'select public.app_insights_totals(null)');
  perform pg_temp.ok(r -> 'totals' = '{"likes": 3, "comments": 2, "saves": 1, "reactions": 3, "reposts": 2}'::jsonb and r -> 'previous' = 'null'::jsonb
                     and r -> 'days' = 'null'::jsonb, 'all time: totals, no previous period');
  perform pg_temp.ok((select sum((d ->> 'count')::int) from jsonb_array_elements(r -> 'daily_reactions') d) = 3
                     and (r -> 'daily_reactions' -> 0 ->> 'day')::date <= v_today - 9, 'all time: from the first reaction');
  r := pg_temp.q('03', 'select public.app_insights_totals(7)');
  perform pg_temp.ok(r -> 'totals' = '{"likes": 1, "comments": 0, "saves": 0, "reactions": 1, "reposts": 0}'::jsonb, 'A sees only A''s own: ' || (r -> 'totals')::text);

  -- 4. Activity's new posts.
  r := pg_temp.q('02', 'select public.app_activity_new_posts(null, 30)');
  perform pg_temp.ok(pg_temp.item_posts(r) = array[pg_temp.u('a1'), pg_temp.u('b1'), pg_temp.u('a2')], 'new posts: A and B''s originals, newest first, nothing else: ' || r::text);
  x := r -> 'items' -> 0;
  perform pg_temp.ok(x ->> 'kind' = 'post' and (x -> 'actor' ->> 'id')::uuid = pg_temp.u('03') and x -> 'actor' ->> 'username' = 'veightsr_03'
                     and x ->> 'excerpt' = 'post a1' and x -> 'comment_id' = 'null'::jsonb and (x ->> 'unread')::boolean
                     and x ->> 'key' = social.activity_item_key('post', (x ->> 'at')::timestamptz, pg_temp.u('03'), pg_temp.u('a1'), null),
                     'new posts: the item shape and key of app_activity_feed');
  k := x ->> 'key';
  r := pg_temp.q('02', format('select public.app_activity_new_posts(%L, 30)', (r -> 'items' -> 0 ->> 'at')));
  perform pg_temp.ok(pg_temp.item_posts(r) = array[pg_temp.u('b1'), pg_temp.u('a2')], 'new posts: paging before a time');
  perform pg_temp.ok(pg_temp.item_posts(pg_temp.q('02', 'select public.app_activity_new_posts(null, 1)')) = array[pg_temp.u('a1')], 'new posts: the limit');
  perform pg_temp.ok(pg_temp.stored() = before, 'nothing stored changed: ' || before || ' then ' || pg_temp.stored());
  perform pg_temp.q('02', format('select to_jsonb(public.app_mark_activity_read(array[%L]))', k));
  r := pg_temp.q('02', 'select public.app_activity_new_posts(null, 30)');
  perform pg_temp.ok(not (r -> 'items' -> 0 ->> 'unread')::boolean and (r -> 'items' -> 1 ->> 'unread')::boolean, 'new posts: app_mark_activity_read marks one read');

  -- 5. Batched takes.
  r := pg_temp.rows('02', format('select * from public.app_posts_takes(array[%L, %L, %L]::uuid[], 2)', pg_temp.u('f1'), pg_temp.u('a2'), pg_temp.u('c5')));
  perform pg_temp.ok(jsonb_array_length(r) = 3, 'takes: 2 for f1, 1 for a2, none for a blocked member''s post: ' || r::text);
  perform pg_temp.ok((select array_agg((e ->> 'id')::uuid order by o) from jsonb_array_elements(r) with ordinality t(e, o) where (e ->> 'post_id')::uuid = pg_temp.u('f1'))
                     = (select array_agg((e ->> 'id')::uuid order by o) from jsonb_array_elements(pg_temp.rows('02', format('select * from public.app_post_takes(%L) limit 2', pg_temp.u('f1')))) with ordinality t(e, o)),
                     'takes: exactly app_post_takes'' first rows');
  perform pg_temp.ok((select to_jsonb(e) - 'post_id' from jsonb_array_elements(r) e where (e ->> 'post_id')::uuid = pg_temp.u('a2'))
                     = (pg_temp.rows('02', format('select * from public.app_post_takes(%L)', pg_temp.u('a2'))) -> 0), 'takes: the same columns as app_post_takes');

  -- 6. Members only.
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_member_since(uuid)', 'execute')
                     and not has_function_privilege('anon', 'public.app_insights_totals(integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_activity_new_posts(timestamptz, integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_posts_takes(uuid[], integer)', 'execute'), 'members only');
  raise notice 'PASS: v8 small reads: gating and input, Member since (own and visible members, month only, blocks and hidden profiles), Insights totals (others'' actions on own live posts, previous period, all time, Toronto days), Activity''s new posts (relationships, originals only, exclusions, key, unread, paging), batched takes (exactly app_post_takes), nothing stored, members only';
end $$;

rollback;
