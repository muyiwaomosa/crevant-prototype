-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 — Engagement & Experience Update, S1 groundwork part 2
-- (20270126100000): Home measurement. One transaction, rolled back. Proves:
--   * app_home_page returns exactly app_home_feed_page's rows in its order, for every filter and with a cursor;
--   * while measurement is on it records each served post once (ids only) and the day's load; while off, nothing;
--   * analytics.home_measure counts, per followed post whose 7-day window closed: eligible followers (following
--     before the post, no block either way, not muting, active on Home in the window), served and viewed in the
--     window, and the creator cohort; it is idempotent, recorded, and deletes served records older than 30 days;
--   * the fail-safe: healthy only with a successful run inside coverage_failsafe_hours and measurement on;
--   * the founder view gives delivery and reach separately; members cannot call it; every table is closed;
--   * AC-10-3: sample and synthetic activity stays out: a test (tester) follower, a synthetic fan and the official
--     account are never eligible, and a sample creator's post is never measured (reporting class 1 only).
--
--   C 01 creator (established)   A 02 active follower who saw it   B 03 active follower, served, not viewed
--   I 04 inactive follower       K 05 follower blocked by C        M 06 follower muting C
--   L 07 followed after the post  F 08 founder
--   T 09 tester follower           Y 10 synthetic fan follower        O 11 official account   S 12 sample creator
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d13001' || n)::uuid $$;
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
grant execute on function pg_temp.q(text, text) to authenticated;
-- The columns S5 (20270126600000) adds at the end of app_home_page (absent before it).
create function pg_temp.s5_columns() returns text[] language sql immutable as $$
  select array['is_suggestion', 'suggestion_reason', 'suggestion_topic', 'suggestion_label', 'divider'] $$;
grant execute on function pg_temp.s5_columns() to authenticated;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'ux13m-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']) n;
reset role;
update public.profiles set username = 'ux13m_' || right(id::text, 2), display_name = 'Ux13m ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('08') where id;
select ops.set_external_access('ux13m-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('08'), 'founder', 'ux13m-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ux13m-test') from unnest(array['01', '02', '03', '04', '05', '06', '07', '10', '12']) n;
select ops.grant_member_access(pg_temp.u('09'), 'tester', 'ux13m-test');
-- Y is a synthetic fan (inside this rolled-back transaction only), O the official account, S a sample creator.
insert into ops.synthetic_accounts (user_id, run_label) values (pg_temp.u('10'), 'ux13m-test');
delete from social.official_account;
insert into social.official_account (user_id, set_up_by) values (pg_temp.u('11'), 'ux13m-test');
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) values (pg_temp.u('12'), 'sample_creator', 'int.food', 'Sample', 'ux13m-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'ux13m test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'ux13m test: none required');

-- C has posted regularly (established). The measured post is 10 days old; four recent ones feed Home.
insert into social.posts (id, author_id, body, created_at)
select pg_temp.u('a' || g), pg_temp.u('01'), 'C earlier post ' || g, now() - interval '40 days' + (g || ' days')::interval from generate_series(1, 5) g;
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('b1'), pg_temp.u('01'), 'C, the measured post.', now() - interval '10 days'),
  (pg_temp.u('c1'), pg_temp.u('01'), 'C, recent 1.', now() - interval '3 hours'),
  (pg_temp.u('c2'), pg_temp.u('01'), 'C, recent 2.', now() - interval '2 hours');
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u(n), pg_temp.u('01'), now() - interval '30 days' from unnest(array['02', '03', '04', '05', '06']) n;
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('07'), pg_temp.u('01'), now() - interval '5 days');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('01'), pg_temp.u('05'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('06'), pg_temp.u('01'));

-- ===========================================================================
-- 1. Same rows, same order; recording on and off.
do $$
declare
  f text;
  a jsonb;
  b jsonb;
  c jsonb;
begin
  delete from analytics.home_served; delete from analytics.home_loads;
  update ops.ux13_settings set measure_home = false;
  foreach f in array array['all', 'following', 'clique'] loop
    a := pg_temp.q('02', format('select jsonb_agg(to_jsonb(x)) from public.app_home_feed_page(%L, null, null, 20) x', f));
    -- S5 (20270126600000) adds five columns at the end; with ux13_home_suggestions off they are null, and every
    -- other column is exactly the feed page's.
    c := pg_temp.q('02', format('select jsonb_agg(to_jsonb(x)) from public.app_home_page(%L, null, null, 20) x', f));
    perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]' end) e, jsonb_each(e) kv
                                   where kv.key = any (pg_temp.s5_columns()) and kv.value <> 'null'::jsonb),
                       'the S5 columns are null with suggestions off for ' || f);
    b := pg_temp.q('02', format('select jsonb_agg(to_jsonb(x) - pg_temp.s5_columns()) from public.app_home_page(%L, null, null, 20) x', f));
    perform pg_temp.ok(a is not distinct from b and not (b ? 'error'), 'app_home_page equals app_home_feed_page for ' || f || ': ' || coalesce(b::text, 'null'));
  end loop;
  a := pg_temp.q('02', format('select jsonb_agg(to_jsonb(x)) from public.app_home_feed_page(''all'', %L, %L, 2) x', now() - interval '1 hour', pg_temp.u('c2')));
  b := pg_temp.q('02', format('select jsonb_agg(to_jsonb(x) - pg_temp.s5_columns()) from public.app_home_page(''all'', %L, %L, 2) x', now() - interval '1 hour', pg_temp.u('c2')));
  perform pg_temp.ok(a is not distinct from b, 'the same with a cursor and a limit');
  perform pg_temp.ok((select count(*) from analytics.home_served) = 0 and (select count(*) from analytics.home_loads) = 0, 'nothing recorded while measurement is off');

  update ops.ux13_settings set measure_home = true;
  b := pg_temp.q('02', 'select jsonb_agg(to_jsonb(x)) from public.app_home_page(''all'', null, null, 20) x');
  perform pg_temp.q('02', 'select jsonb_agg(to_jsonb(x)) from public.app_home_page(''all'', null, null, 20) x');
  perform pg_temp.ok(jsonb_array_length(b) >= 7, 'Home has C''s posts for A: ' || coalesce(jsonb_array_length(b), 0));
  perform pg_temp.ok((select count(*) from analytics.home_served where member_id = pg_temp.u('02')) = jsonb_array_length(b),
                     'each served post recorded once for the member');
  perform pg_temp.ok((select pages from analytics.home_loads where member_id = pg_temp.u('02')) = 2, 'two loads counted for today');
  perform pg_temp.ok(pg_temp.q(null::text, 'select to_jsonb(count(*)) from public.app_home_page()') ? 'error', 'a visitor cannot call it');
  raise notice 'PASS: ux13 measurement: app_home_page returns exactly app_home_feed_page''s rows and order (every filter, cursor, limit), records served posts once and the day''s loads only while measurement is on; visitors refused';
end $$;

-- ===========================================================================
-- 2. The measurement of the 10-day-old post.
do $$
declare
  r jsonb;
  m analytics.home_post_measures;
begin
  delete from analytics.home_served; delete from analytics.home_loads; delete from analytics.home_measure_runs;
  -- Measurement started before the post (a load 12 days ago); A, B, K and M were active in the window; I was not.
  insert into analytics.home_loads (member_id, day) values (pg_temp.u('02'), ((now() - interval '12 days') at time zone 'America/Toronto')::date);
  insert into analytics.home_loads (member_id, day)
  select pg_temp.u(n), ((now() - interval '9 days') at time zone 'America/Toronto')::date from unnest(array['03', '05', '06', '07']) n
  on conflict do nothing;
  insert into analytics.home_loads (member_id, day) values (pg_temp.u('02'), ((now() - interval '9 days') at time zone 'America/Toronto')::date);
  insert into analytics.home_served (post_id, member_id, first_served_at) values
    (pg_temp.u('b1'), pg_temp.u('02'), now() - interval '9 days'),
    (pg_temp.u('b1'), pg_temp.u('03'), now() - interval '9 days'),
    (pg_temp.u('b1'), pg_temp.u('07'), now() - interval '9 days');
  insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('b1'), now() - interval '9 days', 'visible');
  -- AC-10-3: T (tester), Y (synthetic) and O (official) follow C, were active, were served it and viewed it; S, a
  -- sample creator, posted 10 days ago to A, who was active, served and viewed it. None of it counts.
  insert into social.follows (follower_id, creator_id, followed_at)
  select pg_temp.u(n), pg_temp.u('01'), now() - interval '30 days' from unnest(array['09', '10', '11']) n;
  insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('e1'), pg_temp.u('12'), 'S, a sample post.', now() - interval '10 days');
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('02'), pg_temp.u('12'), now() - interval '30 days');
  insert into analytics.home_loads (member_id, day)
  select pg_temp.u(n), ((now() - interval '9 days') at time zone 'America/Toronto')::date from unnest(array['09', '10', '11']) n;
  insert into analytics.home_served (post_id, member_id, first_served_at)
  select pg_temp.u('b1'), pg_temp.u(n), now() - interval '9 days' from unnest(array['09', '10', '11']) n
  union all select pg_temp.u('e1'), pg_temp.u('02'), now() - interval '9 days';
  insert into social.post_views (viewer_id, post_id, viewed_at, basis)
  select pg_temp.u(n), pg_temp.u('b1'), now() - interval '9 days', 'visible' from unnest(array['09', '10', '11']) n
  union all select pg_temp.u('02'), pg_temp.u('e1'), now() - interval '9 days', 'visible';
  -- An old served record (over 30 days) is cleaned up.
  insert into analytics.home_served (post_id, member_id, first_served_at) values (pg_temp.u('a1'), pg_temp.u('02'), now() - interval '35 days');

  r := analytics.home_measure();
  perform pg_temp.ok((r ->> 'ok')::boolean, 'the run succeeds: ' || r::text);
  select * into m from analytics.home_post_measures where post_id = pg_temp.u('b1');
  perform pg_temp.ok(m.eligible = 2 and m.served = 2 and m.viewed = 1 and m.cohort = 'established',
                     format('eligible A and B only (I inactive, K blocked, M muting, L followed later): %s', to_jsonb(m)));
  perform pg_temp.ok(not exists (select 1 from analytics.home_post_measures where post_id in (pg_temp.u('c1'), pg_temp.u('c2'))), 'recent posts wait for their window');
  perform pg_temp.ok(not exists (select 1 from analytics.home_post_measures where post_id = pg_temp.u('e1') or author_id = pg_temp.u('12')),
                     'AC-10-3: a sample creator''s post is never measured (and the tester, synthetic and official followers above were not eligible)');
  perform pg_temp.ok(not exists (select 1 from analytics.home_served where first_served_at < now() - interval '30 days'), 'served records over 30 days are deleted');
  perform pg_temp.ok((analytics.home_measure() ->> 'posts')::integer = 0, 'a second run adds nothing');
  perform pg_temp.ok((select count(*) from analytics.home_measure_runs where ok) = 2, 'each run is recorded');
  raise notice 'PASS: ux13 measurement: a closed window counts eligible followers (following before the post, no block, not muting, active on Home), served and viewed separately, with the cohort; recent posts wait; idempotent and recorded; old served records deleted; test, synthetic and official followers and sample creators stay out (AC-10-3)';
end $$;

-- ===========================================================================
-- 3. Fail-safe, founder view, closed tables.
do $$
declare
  r jsonb;
begin
  perform pg_temp.ok(analytics.home_measure_healthy(), 'healthy after a successful run');
  update analytics.home_measure_runs set ran_at = now() - interval '25 hours';
  perform pg_temp.ok(not analytics.home_measure_healthy(), 'not healthy when the last successful run is over 24 hours old');
  update analytics.home_measure_runs set ran_at = now();
  update ops.ux13_settings set measure_home = false;
  perform pg_temp.ok(not analytics.home_measure_healthy(), 'not healthy while measurement is off');
  perform pg_temp.ok(not ((analytics.home_measure() ->> 'ok')::boolean), 'a run while off records a failure');
  update ops.ux13_settings set measure_home = true;

  r := pg_temp.q('08', 'select jsonb_agg(to_jsonb(x)) from public.app_founder_home_measurement(28) x');
  perform pg_temp.ok(r @> '[{"cohort": "established", "eligible": 2, "served": 2, "viewed": 1, "delivery": 1.0000, "reach": 0.5000}]'::jsonb,
                     'the founder sees delivery and reach separately: ' || coalesce(r::text, 'null'));
  perform pg_temp.ok(pg_temp.q('02', 'select jsonb_agg(to_jsonb(x)) from public.app_founder_home_measurement(28) x') ? 'error', 'a member cannot read it');
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(count(*)) from analytics.home_served') ? 'error'
                     and pg_temp.q('02', 'select to_jsonb(count(*)) from analytics.home_post_measures') ? 'error'
                     and pg_temp.q('02', 'select to_jsonb(count(*)) from ops.ux13_settings') ? 'error', 'members cannot read the tables');
  raise notice 'PASS: ux13 measurement: the fail-safe is healthy only with a successful run within 24 hours and measurement on; the founder sees delivery and reach separately; members cannot read the view or the tables';
end $$;

rollback;
