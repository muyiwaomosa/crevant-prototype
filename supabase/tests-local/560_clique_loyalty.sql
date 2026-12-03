-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 C2 (20270110000000): the
-- configurable Clique loyalty engine behind the clique_loyalty switch (created
-- off). One transaction, rolled back at the end, so nothing here stays (the
-- switch and every test configuration included).
--
-- Qualified views are written straight into sim.reading_qualifications with a
-- server time in the past (stream C's own tests prove how a view qualifies);
-- the engine's trigger awards them, and the member function answers again.
-- One end to end case goes through a real reading session.
--
-- Proves: switch off refuses and awards nothing; rewards paused refuses and
-- records nothing; the twelve founder scenarios (founder direction Dec 3,
-- 7.10) at database level, with base, bonus, total, progression, integrity
-- intervention and the member-facing explanation; every bonus mechanism, the
-- base cap, ordinary limits and emergency controls are configured
-- independently; one award per member and canonical post; exact duplicates
-- count once; the near-duplicate signal holds; review decisions, reversals
-- and restorations are ledger rows; immediate feedback through a reading
-- session; members see only their own account; founder functions are founder
-- only; the legacy ledger and reward settings are untouched; deletion
-- cascades.
--
--   Members 00000c56 0001 founder, 0002.. viewers; creators 0101.. (one per scenario)
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c56' || n)::uuid $$;
-- Runs q as member n (or anon); a jsonb result, or {"error": ...}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if n = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated, anon;

-- Week w (fractional) of the test's timeline: 20 weeks before the current loyalty week, aligned to its periods.
create temp table c56_t0 as
select sim.loyalty_period_start(c.period_anchor, c.consistency_period_days, now()) - interval '20 weeks' as t0
from sim.loyalty_configs c where c.version = 'loyalty-v0';
create function pg_temp.at(w numeric) returns timestamptz language sql stable as $$ select t0 + make_interval(secs => w * 7 * 86400) from c56_t0 $$;
create function pg_temp.set_switch(on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = 'clique_loyalty' $$;
-- A follow and a Clique membership from week w.
create function pg_temp.join_clique(fan text, creator text, w numeric) returns void language sql as $$
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(w) - interval '1 hour')
  on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(w)) $$;
create function pg_temp.post(creator text, w numeric, body text default null) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at)
  values (pg_temp.u(creator), coalesce(body, 'Post ' || gen_random_uuid()::text), pg_temp.at(w)) returning id $$;
create function pg_temp.award(m text, post uuid) returns jsonb language sql as $$
  select pg_temp.call(m, format('select public.app_loyalty_award(%L)', post)) $$;
-- A server-confirmed qualified view at week w (the engine's trigger awards it), then the member's answer.
create function pg_temp.view(m text, post uuid, w numeric) returns jsonb language plpgsql as $$
begin
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select pg_temp.u(m), s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3000, pg_temp.at(w)
  from social.posts s where s.id = post;
  return pg_temp.award(m, post);
end $$;
-- n new posts by a creator in week w (within its first five days); the member views the first `viewed` an hour later.
create function pg_temp.burst(m text, creator text, w integer, n integer, viewed integer default null) returns jsonb language plpgsql as $$
declare a jsonb := '[]'; p uuid; t numeric;
begin
  for i in 1..n loop
    t := w + (i - 0.5) * (5.0 / 7) / n;
    p := pg_temp.post(creator, t);
    if i <= coalesce(viewed, n) then
      a := a || jsonb_build_array(pg_temp.view(m, p, t + 1.0 / 168));
    end if;
  end loop;
  return a;
end $$;
create function pg_temp.tot(a jsonb, k text) returns integer language sql immutable as $$
  select coalesce(sum((x ->> k)::integer), 0)::integer from jsonb_array_elements(a) x $$;
-- A test configuration: loyalty-v0 with some values changed (never approved).
create function pg_temp.config(v text, changes jsonb) returns void language sql as $$
  insert into sim.loyalty_configs
  select (jsonb_populate_record(null::sim.loyalty_configs,
            to_jsonb(c) || jsonb_build_object('version', v, 'approved', false, 'created_by', 'test', 'created_at', now(),
                                              'source', 'Test configuration (not approved)') || changes)).*
  from sim.loyalty_configs c where c.version = 'loyalty-v0' $$;
create function pg_temp.use_config(v text) returns void language sql as $$
  select ops.set_loyalty_config(v, 'loyalty-test', 'Test of a configuration') $$;
create temp table c56_results (n integer primary key, scenario text, base integer, bonus integer, total integer,
                               progression text, intervention text, explanation text);

-- The switch starts off, as the migration created it; the seeded values claim no approval.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'clique_loyalty') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'clique_loyalty') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'clique_loyalty') then
    raise exception 'FAIL: clique loyalty: the switch was not created off by the migration';
  end if;
  if (select c.approved from sim.loyalty_settings s join sim.loyalty_configs c on c.version = s.config_version where s.id)
     or (select config_version from sim.loyalty_settings) <> 'loyalty-v0'
     or (select c.base_cap_enabled or c.ordinary_limits_enabled from sim.loyalty_configs c where c.version = 'loyalty-v0')
     or (select e.issuance_held or e.aggregate_daily_points is not null or e.creator_daily_points is not null from sim.loyalty_emergency e) then
    raise exception 'FAIL: clique loyalty: the seeded configuration claims approval, or a cap, limit or emergency control is on';
  end if;
  raise notice 'PASS: clique loyalty: clique_loyalty exists, off, set by the migration; loyalty-v0 is not approved; base uncapped, ordinary limits and emergency controls off';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'cl-' || n || '@example.test', now(), '{}'
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 19) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 122) g) x;
reset role;
update public.profiles p set username = 'cl_' || x.n, display_name = 'Cl ' || x.n
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 19) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 122) g) x where p.id = pg_temp.u(x.n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'cl-test');
select ops.grant_member_access(pg_temp.u(x.n), 'fan', 'cl-test')
from (select lpad(g::text, 4, '0') n from generate_series(2, 19) g union all select lpad(g::text, 4, '0') from generate_series(101, 122) g) x;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(x.n), 'adult-v1', 'test'
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 19) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 122) g) x
on conflict do nothing;

-- Clique memberships (one creator per scenario, so no scenario changes another's cadence).
select pg_temp.join_clique(f, c, -0.1) from (values
  ('0002', '0101'), ('0003', '0102'), ('0004', '0103'), ('0004', '0104'), ('0005', '0105'), ('0005', '0106'),
  ('0006', '0107'), ('0007', '0108'), ('0016', '0109'), ('0008', '0110'), ('0008', '0111'), ('0008', '0112'),
  ('0009', '0116'), ('0017', '0117'), ('0010', '0118'), ('0011', '0119'), ('0012', '0119'), ('0013', '0119'),
  ('0014', '0120'), ('0018', '0121'), ('0019', '0122')) v(f, c);

create temp table c56_snap as
select (select to_jsonb(r) - 'updated_at' - 'updated_by' from sim.reward_settings r where r.id) as settings,
       (select count(*) from sim.point_rules) as rules,
       (select count(*) from sim.connection_rules) as connection_rules;

-- ---------------------------------------------------------------------------
-- Switch off: the member function refuses, reads are empty, a qualification awards nothing.
do $$
declare p uuid; r jsonb;
begin
  p := pg_temp.post('0116', 0);
  r := pg_temp.view('0009', p, 0.01);
  if r ->> 'error' <> 'not_available' or exists (select 1 from sim.loyalty_awards) or exists (select 1 from sim.loyalty_ledger) then
    raise exception 'FAIL: clique loyalty: switch off: % or an award was recorded', r;
  end if;
  if pg_temp.call('0009', 'select public.app_loyalty_summary()') <> '{"available": false}'::jsonb
     or pg_temp.call('0009', 'select public.app_loyalty_activity()') <> '[]'::jsonb then
    raise exception 'FAIL: clique loyalty: switch off: the reads are not empty';
  end if;
  if pg_temp.call('anon', 'select public.app_loyalty_summary()') ->> 'error' is null then
    raise exception 'FAIL: clique loyalty: a visitor called a member function';
  end if;
  raise notice 'PASS: clique loyalty: switched off, app_loyalty_award refuses (not_available), the reads are empty, a qualified view awards nothing, visitors cannot call';
end $$;

select pg_temp.set_switch(true);

-- Rewards paused: refused, nothing recorded; the late call then awards the earlier view (its own window).
do $$
declare p uuid := (select id from social.posts where author_id = pg_temp.u('0116'));
  r jsonb;
begin
  update sim.reward_settings set paused = true where id;
  r := pg_temp.award('0009', p);
  if r ->> 'status' <> 'refused' or r ->> 'reason' <> 'rewards_paused' or r ->> 'explanation_key' <> 'points_paused'
     or (r ->> 'recorded')::boolean or exists (select 1 from sim.loyalty_awards) then
    raise exception 'FAIL: clique loyalty: rewards paused: %', r;
  end if;
  update sim.reward_settings set paused = false where id;
  r := pg_temp.award('0009', p);
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 or (r ->> 'bonus')::int <> 0 or (r ->> 'replayed')::boolean then
    raise exception 'FAIL: clique loyalty: the member''s call did not award the earlier qualified view: %', r;
  end if;
  raise notice 'PASS: clique loyalty: while rewards are paused the engine refuses and records nothing (it never changes the pause); afterwards the member''s call awards the earlier view';
end $$;

-- ---------------------------------------------------------------------------
-- Scenario 1: a genuine member enjoying every new post of a favourite creator (3 a week, 6 weeks).
do $$
declare a jsonb := '[]'; w jsonb; r jsonb; ledger_before bigint; p uuid;
begin
  for wk in 0..5 loop
    w := pg_temp.burst('0002', '0101', wk, 3);
    a := a || w;
    if wk = 0 and (w -> 0 ->> 'explanation_key' <> 'earned_base_points' or w -> 0 #>> '{boost,status}' <> 'building') then
      raise exception 'FAIL: clique loyalty: scenario 1 week 0: %', w -> 0;
    end if;
    if wk = 1 and (w -> 0 #>> '{boost,status}' <> 'introductory' or (w -> 0 ->> 'bonus')::int <> 2
                   or w -> 0 ->> 'explanation_key' <> 'earned_with_points_boost') then
      raise exception 'FAIL: clique loyalty: scenario 1 week 1 (introductory benefit after one consistent week): %', w -> 0;
    end if;
    if wk = 4 and (w -> 0 #>> '{boost,status}' <> 'boosted' or (w -> 0 #>> '{boost,multiplier}')::numeric <> 2) then
      raise exception 'FAIL: clique loyalty: scenario 1 week 4 (boost after four): %', w -> 0;
    end if;
  end loop;
  if pg_temp.tot(a, 'base') <> 72 or pg_temp.tot(a, 'bonus') <> 42 or pg_temp.tot(a, 'total') <> 114
     or exists (select 1 from jsonb_array_elements(a) x where x ->> 'status' <> 'issued' or (x ->> 'replayed')::boolean is not true) then
    raise exception 'FAIL: clique loyalty: scenario 1 totals base % bonus %', pg_temp.tot(a, 'base'), pg_temp.tot(a, 'bonus');
  end if;
  -- Base and bonus are separate entries of the same currency.
  if (select count(*) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and component = 'base') <> 18
     or (select count(*) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and component = 'bonus') <> 15
     or exists (select 1 from sim.loyalty_ledger where currency <> 'connection_points') then
    raise exception 'FAIL: clique loyalty: scenario 1 ledger entries';
  end if;
  -- Likes, comments, saves and reposts add no loyalty entry.
  ledger_before := (select count(*) from sim.loyalty_ledger);
  p := (select id from social.posts where author_id = pg_temp.u('0101') order by created_at limit 1);
  insert into social.likes (user_id, post_id) values (pg_temp.u('0002'), p);
  insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), p);
  insert into social.comments (post_id, author_id, body) values (p, pg_temp.u('0002'), 'A thoughtful comment about this lovely post today');
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0002'), p);
  if (select count(*) from sim.loyalty_ledger) <> ledger_before then
    raise exception 'FAIL: clique loyalty: a like, comment, save or repost added a loyalty entry';
  end if;
  insert into c56_results values (1, 'Genuine member, every new post of a favourite creator (3 a week, 6 weeks)', 72, 42, 114,
    'building, introductory from week 2, boosted from week 5', 'none', 'earned_base_points, then earned_with_points_boost');
  raise notice 'PASS: clique loyalty: scenario 1: 18 posts earn 72 base and 42 bonus (114): introductory benefit after one consistent week, boost after four; base and bonus are separate entries; likes, comments, saves and reposts add nothing';
end $$;

-- Scenario 2: a quiet member (views only) of a weekly creator.
do $$
declare a jsonb := '[]';
begin
  for wk in 0..5 loop
    a := a || pg_temp.burst('0003', '0102', wk, 1);
  end loop;
  if pg_temp.tot(a, 'base') <> 24 or pg_temp.tot(a, 'bonus') <> 14
     or a -> 5 #>> '{boost,status}' <> 'boosted' or a -> 1 #>> '{boost,status}' <> 'introductory'
     or exists (select 1 from social.likes where user_id = pg_temp.u('0003')) or exists (select 1 from social.comments where author_id = pg_temp.u('0003')) then
    raise exception 'FAIL: clique loyalty: scenario 2: %', a;
  end if;
  insert into c56_results values (2, 'Quiet member, views only, weekly creator (6 weeks)', 24, 14, 38,
    'same pace as scenario 1: introductory week 2, boosted week 5', 'none', 'earned_base_points, then earned_with_points_boost');
  raise notice 'PASS: clique loyalty: scenario 2: a quiet member of a weekly creator, with no like or comment, earns 24 base and 14 bonus and progresses at the same pace as a 3-a-week creator''s fan';
end $$;

-- Scenario 3: a highly active legitimate member (a daily and a 4-a-day creator, 2 weeks): never stopped, never held.
do $$
declare a jsonb := '[]';
begin
  for wk in 0..1 loop
    a := a || pg_temp.burst('0004', '0103', wk, 7) || pg_temp.burst('0004', '0104', wk, 28);
  end loop;
  if jsonb_array_length(a) <> 70 or pg_temp.tot(a, 'base') <> 280 or pg_temp.tot(a, 'bonus') <> 12
     or exists (select 1 from jsonb_array_elements(a) x where x ->> 'status' <> 'issued') then
    raise exception 'FAIL: clique loyalty: scenario 3: base % bonus %', pg_temp.tot(a, 'base'), pg_temp.tot(a, 'bonus');
  end if;
  insert into c56_results values (3, 'Highly active legitimate member: 70 posts from a daily and a 4-a-day creator (2 weeks)', 280, 12, 292,
    'introductory with both in week 2', 'none: never held, never limited', 'earned_base_points; bonus_used_up_still_earning_base after 3 boosted posts');
  raise notice 'PASS: clique loyalty: scenario 3: 70 eligible posts in two weeks all earn base (280) plus the bonus allocation (12); no limit, no hold';
end $$;

-- Scenario 4: several low-frequency creators (weekly and every other week, 9 weeks): silence is neutral.
do $$
declare weekly jsonb := '[]'; biweekly jsonb := '[]';
begin
  for wk in 0..8 loop
    weekly := weekly || pg_temp.burst('0005', '0105', wk, 1);
    if wk % 2 = 0 then
      biweekly := biweekly || pg_temp.burst('0005', '0106', wk, 1);
    end if;
  end loop;
  if pg_temp.tot(weekly, 'total') <> 62 or pg_temp.tot(biweekly, 'total') <> 30
     or biweekly -> 4 #>> '{boost,status}' <> 'boosted' or (biweekly -> 4 #>> '{progress,misses_in_window}')::int <> 0 then
    raise exception 'FAIL: clique loyalty: scenario 4: weekly % biweekly %', weekly, biweekly;
  end if;
  insert into c56_results values (4, 'Member of low-frequency creators (weekly; every other week; 9 weeks)', 56, 36, 92,
    'every-other-week creator reaches boosted by week 9; silent weeks cost nothing', 'none', 'earned_with_points_boost');
  raise notice 'PASS: clique loyalty: scenario 4: weekly 62 points, every-other-week 30 points; the creator''s silent weeks are neutral (no miss) and the relationship still reaches the boost';
end $$;

-- Scenario 5: high-frequency creator (28 a week), the member enjoys half: consistent; the bonus allocation is the same as for any creator.
do $$
declare a jsonb := '[]';
begin
  for wk in 0..1 loop
    a := a || pg_temp.burst('0006', '0107', wk, 28, 14);
  end loop;
  if pg_temp.tot(a, 'base') <> 112 or pg_temp.tot(a, 'bonus') <> 6 or a -> 14 #>> '{boost,status}' <> 'introductory'
     or a -> 17 ->> 'explanation_key' <> 'bonus_used_up_still_earning_base' then
    raise exception 'FAIL: clique loyalty: scenario 5: %', a -> 17;
  end if;
  insert into c56_results values (5, 'Member of a high-frequency creator (28 a week), enjoys half (2 weeks)', 112, 6, 118,
    'introductory in week 2 (half of the posts is consistent)', 'none', 'bonus_used_up_still_earning_base after 3 boosted posts');
  raise notice 'PASS: clique loyalty: scenario 5: half of a high-frequency creator''s posts is consistent; base is uncapped (112) while the bonus allocation (3 posts a week) is the same as for a weekly creator';
end $$;

-- Scenario 6: returning after a reasonable absence (2 weeks: boost kept) and a longer one (4 weeks: decays, never resets).
do $$
declare r jsonb; r2 jsonb;
begin
  for wk in 0..4 loop
    perform pg_temp.burst('0007', '0108', wk, 3);
    perform pg_temp.burst('0016', '0109', wk, 3);
  end loop;
  for wk in 5..6 loop
    perform pg_temp.burst('0007', '0108', wk, 3, 0);
  end loop;
  for wk in 5..8 loop
    perform pg_temp.burst('0016', '0109', wk, 3, 0);
  end loop;
  r := pg_temp.burst('0007', '0108', 7, 3);
  r2 := pg_temp.burst('0016', '0109', 9, 3);
  if r -> 0 #>> '{boost,status}' <> 'boosted' or (r -> 0 ->> 'total')::int <> 8 or (r -> 0 #>> '{progress,misses_in_window}')::int <> 1 then
    raise exception 'FAIL: clique loyalty: scenario 6 (2 weeks away): %', r -> 0;
  end if;
  if r2 -> 0 #>> '{boost,status}' <> 'introductory' or (r2 -> 0 ->> 'total')::int <> 6 or (r2 -> 0 #>> '{progress,credits}')::int <> 3 then
    raise exception 'FAIL: clique loyalty: scenario 6 (4 weeks away): %', r2 -> 0;
  end if;
  insert into c56_results values (6, 'Returning member: 5 weeks, 2 weeks away, back (and a 4-week absence)', 12, 12, 24,
    'boost kept after 2 weeks (grace); after 4 weeks credits 5 to 3, introductory, not reset', 'none', 'earned_with_points_boost');
  raise notice 'PASS: clique loyalty: scenario 6: two weeks away keeps the boost (grace); four weeks away decays to the introductory benefit, never back to the start';
end $$;

-- Scenario 7: repeatedly replacing Clique creators (a test configuration with 3 earning slots).
select pg_temp.config('loyalty-test-slots', '{"max_earning_creators": 3}');
select pg_temp.use_config('loyalty-test-slots');
do $$
declare r jsonb; p uuid;
begin
  -- An ordinary removal at week 1 cools one slot for 14 days.
  update social.clique_members set removed_at = pg_temp.at(1), removal_reason = 'removed'
  where fan_id = pg_temp.u('0008') and creator_id = pg_temp.u('0112') and removed_at is null;
  perform pg_temp.join_clique('0008', '0113', 1.1);
  r := pg_temp.view('0008', pg_temp.post('0113', 1.2), 1.25);
  if r ->> 'status' <> 'not_awarded' or r ->> 'reason' <> 'clique_slot_cooling' or r ->> 'explanation_key' <> 'next_available_clique_slot'
     or (r ->> 'next_slot_at')::timestamptz <> pg_temp.at(3) or (r ->> 'total')::int <> 0 then
    raise exception 'FAIL: clique loyalty: scenario 7 cooling slot: %', r;
  end if;
  r := pg_temp.view('0008', pg_temp.post('0113', 3.1), 3.15);
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 7 after the cooldown: %', r;
  end if;
  -- A removal for safety (the member reported the creator) never cools a slot; the new creator starts from the beginning.
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority)
  values (pg_temp.u('0008'), 'profile', pg_temp.u('0111'), pg_temp.u('0111'), 'harassment', false);
  update social.clique_members set removed_at = pg_temp.at(4), removal_reason = 'removed'
  where fan_id = pg_temp.u('0008') and creator_id = pg_temp.u('0111') and removed_at is null;
  perform pg_temp.join_clique('0008', '0114', 4.1);
  r := pg_temp.view('0008', pg_temp.post('0114', 4.2), 4.25);
  if r ->> 'status' <> 'issued' or r #>> '{boost,status}' <> 'building' then
    raise exception 'FAIL: clique loyalty: scenario 7 safety removal: %', r;
  end if;
  -- A fourth earning creator is beyond the slots.
  perform pg_temp.join_clique('0008', '0115', 4.3);
  r := pg_temp.view('0008', pg_temp.post('0115', 4.4), 4.45);
  if r ->> 'reason' <> 'beyond_clique_limit' or r ->> 'explanation_key' <> 'clique_earning_limit_reached' then
    raise exception 'FAIL: clique loyalty: scenario 7 beyond the slots: %', r;
  end if;
  -- Removal is never blocked while the engine is on.
  r := pg_temp.call('0008', format('select jsonb_build_object(''ok'', true) from (select public.app_clique_remove(%L)) x', pg_temp.u('0115')));
  if r ->> 'error' is not null or exists (select 1 from social.clique_members where fan_id = pg_temp.u('0008') and creator_id = pg_temp.u('0115') and removed_at is null) then
    raise exception 'FAIL: clique loyalty: scenario 7: removing a creator failed: %', r;
  end if;
  insert into c56_results
  select 7, 'Member repeatedly replacing Clique creators (3 earning slots for the test)', sum(base_points), sum(bonus_points), sum(base_points + bonus_points),
    'a new creator starts at building (status never transfers)', 'slot cooling 14 days after an ordinary removal; none after a safety removal',
    'next_available_clique_slot; clique_earning_limit_reached'
  from sim.loyalty_awards where member_id = pg_temp.u('0008');
  raise notice 'PASS: clique loyalty: scenario 7: after an ordinary removal the replacement waits for the Next available Clique slot (14 days); a removal for safety costs no slot; status never transfers; beyond the slots nothing is earned; removal is never blocked';
end $$;
select pg_temp.use_config('loyalty-v0');

-- Scenario 8: repeatedly opening the same post: one award, every later answer is the same.
do $$
declare p uuid := (select id from social.posts where author_id = pg_temp.u('0116')); r jsonb; first jsonb;
begin
  first := pg_temp.award('0009', p);
  for i in 1..3 loop
    r := pg_temp.award('0009', p);
    if (r ->> 'replayed')::boolean is not true or (r ->> 'total')::int <> 4 or r ->> 'award' <> first ->> 'award' then
      raise exception 'FAIL: clique loyalty: scenario 8 replay %: %', i, r;
    end if;
  end loop;
  if (select count(*) from sim.loyalty_awards where member_id = pg_temp.u('0009')) <> 1
     or (select count(*) from sim.loyalty_ledger where member_id = pg_temp.u('0009')) <> 1 then
    raise exception 'FAIL: clique loyalty: scenario 8: more than one award';
  end if;
  begin
    insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, config_version)
    values (pg_temp.u('0009'), p, p, pg_temp.u('0116'), now(), 'not_awarded', 'already_counted', 'loyalty-v0');
    raise exception 'FAIL: clique loyalty: scenario 8: a second award row for the same member and canonical post was accepted';
  exception when unique_violation then null;
  end;
  insert into c56_results values (8, 'Account repeatedly opening the same post', 4, 0, 4, 'unchanged', 'one award per member and canonical post (unique)',
    'the same answer again (replayed)');
  raise notice 'PASS: clique loyalty: scenario 8: one award per member and canonical post (unique constraint); repeated calls answer the same award and add nothing';
end $$;

-- Scenario 9: a creator publishing repetitive content: exact duplicates count once; a near duplicate is held for review.
do $$
declare a jsonb := '[]'; r jsonb; p uuid; sig bigint;
begin
  a := a || pg_temp.view('0017', pg_temp.post('0117', 0.1, 'Same words every time'), 0.11);
  a := a || pg_temp.view('0017', pg_temp.post('0117', 0.2, 'Same words every time'), 0.21);
  a := a || pg_temp.view('0017', pg_temp.post('0117', 0.3, 'same words, every time!'), 0.31);
  if a -> 0 ->> 'status' <> 'issued' or a -> 1 ->> 'reason' <> 'already_counted' or a -> 2 ->> 'reason' <> 'already_counted'
     or a -> 1 ->> 'explanation_key' <> 'already_earned_for_this_post' or (a -> 1 ->> 'recorded')::boolean
     or a -> 1 ->> 'canonical_post' <> a -> 0 ->> 'post' then
    raise exception 'FAIL: clique loyalty: scenario 9 exact duplicates: %', a;
  end if;
  -- Duplicates are one post for consistency too: week 0 had one canonical post, enjoyed.
  p := pg_temp.post('0117', 1.1, 'Same words every single time');
  sig := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, null, null, %L, %L))', 'near_duplicate', p,
                                      'Looks like a near duplicate of last week')))::text::bigint;
  r := pg_temp.view('0017', p, 1.11);
  if r ->> 'status' <> 'pending_review' or (r ->> 'pending')::boolean is not true or (r ->> 'pending_points')::int <> 6 or (r ->> 'total')::int <> 0
     or r ->> 'explanation_key' <> 'points_pending_review' or r::text ~ 'near_duplicate' then
    raise exception 'FAIL: clique loyalty: scenario 9 near duplicate held: %', r;
  end if;
  if (pg_temp.call('0017', 'select public.app_loyalty_summary()') #>> '{points,pending}')::int <> 6 then
    raise exception 'FAIL: clique loyalty: scenario 9: the summary does not show the pending points';
  end if;
  insert into c56_results values (9, 'Creator publishing repetitive content (3 exact copies, 1 near copy)', 4, 0, 4,
    'duplicates count once toward consistency', 'exact copies: one award; near copy: held for review (6 pending)',
    'already_earned_for_this_post; points_pending_review');
  raise notice 'PASS: clique loyalty: scenario 9: exact duplicates (same normalized text) count once for awards and consistency; a near-duplicate review signal holds the award, reported accurately as pending without naming the signal';
end $$;

-- Scenario 10: coordinated creator-member farming: an integrity flag holds; the founder decides; the decision is a ledger row.
do $$
declare a jsonb; r jsonb; sig bigint; avail int;
begin
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail, created_at)
  values ('reciprocal_engagement', pg_temp.u('0010'), pg_temp.u('0118'), (pg_temp.at(0.9))::date, '{}', pg_temp.at(0.9));
  a := pg_temp.burst('0010', '0118', 1, 3);
  if exists (select 1 from jsonb_array_elements(a) x where x ->> 'status' <> 'pending_review') or pg_temp.tot(a, 'pending_points') <> 12
     or pg_temp.tot(a, 'total') <> 0 then
    raise exception 'FAIL: clique loyalty: scenario 10 holds: %', a;
  end if;
  if pg_temp.call('0010', format('select public.app_founder_loyalty_decide(%s, false, %L)', a -> 0 ->> 'award', 'Confirmed collusion')) ->> 'error' is null then
    raise exception 'FAIL: clique loyalty: scenario 10: a member decided a held award';
  end if;
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_decide(%s, false, %L)', a -> 0 ->> 'award', 'Confirmed collusion'));
  if r ->> 'state' <> 'rejected' or pg_temp.award('0010', (a -> 0 ->> 'post')::uuid) ->> 'explanation_key' <> 'points_not_confirmed' then
    raise exception 'FAIL: clique loyalty: scenario 10 decline: %', r;
  end if;
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_decide(%s, true, %L)', a -> 1 ->> 'award', 'Reviewed: genuine'));
  if r ->> 'state' <> 'issued' or (pg_temp.award('0010', (a -> 1 ->> 'post')::uuid) ->> 'total')::int <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 10 confirm: %', r;
  end if;
  avail := (pg_temp.call('0010', 'select public.app_loyalty_summary()') #>> '{points,available}')::int;
  if avail <> 4 or (pg_temp.call('0010', 'select public.app_loyalty_summary()') #>> '{points,pending}')::int <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 10 balance %', avail;
  end if;
  if not exists (select 1 from sim.loyalty_ledger where status = 'rejected' and points = -4 and reason = 'Confirmed collusion')
     or not exists (select 1 from sim.loyalty_ledger where status = 'approved' and points = 0 and reason = 'Reviewed: genuine') then
    raise exception 'FAIL: clique loyalty: scenario 10: the decisions are not ledger rows';
  end if;
  insert into c56_results values (10, 'Coordinated creator-member farming (integrity flag)', 4, 0, 4, 'building', 'all 3 held; founder declined 1, confirmed 1, 1 still pending',
    'points_pending_review; points_not_confirmed');
  raise notice 'PASS: clique loyalty: scenario 10: an integrity flag holds every award (pending, accurately reported); the founder declines or confirms with a reason, recorded as ledger rows';
end $$;

-- Scenario 11: several fake accounts farming one creator: the per-creator emergency ceiling holds, then declines; aggregate hold.
do $$
declare a jsonb := '[]'; r jsonb; p uuid;
begin
  perform ops.set_loyalty_emergency('loyalty-test', 'Test of the per-creator ceiling', false, null, 20, 'hold');
  for i in 1..3 loop
    p := pg_temp.post('0119', 2 + i * 0.01);
    a := a || pg_temp.view('0011', p, 2.04) || pg_temp.view('0012', p, 2.041) || pg_temp.view('0013', p, 2.042);
  end loop;
  if (select count(*) from jsonb_array_elements(a) x where x ->> 'status' = 'issued') <> 5
     or (select count(*) from jsonb_array_elements(a) x where x ->> 'status' = 'pending_review') <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 11 ceiling (hold): %', a;
  end if;
  perform ops.set_loyalty_emergency('loyalty-test', 'Test of decline', false, null, 20, 'decline');
  r := pg_temp.view('0011', pg_temp.post('0119', 2.045), 2.046);
  if r ->> 'reason' <> 'emergency_limit' or r ->> 'explanation_key' <> 'points_temporarily_unavailable' then
    raise exception 'FAIL: clique loyalty: scenario 11 ceiling (decline): %', r;
  end if;
  perform ops.set_loyalty_emergency('loyalty-test', 'Test of holding all issuance', true, null, null, 'hold');
  r := pg_temp.view('0012', pg_temp.post('0119', 3.1), 3.11);
  if r ->> 'status' <> 'pending_review' or not exists (select 1 from sim.loyalty_awards where id = (r ->> 'award')::bigint and 'emergency_hold' = any (hold_reasons)) then
    raise exception 'FAIL: clique loyalty: scenario 11 hold all: %', r;
  end if;
  perform ops.set_loyalty_emergency('loyalty-test', 'Back to normal', false, null, null, 'hold');
  if (select count(*) from sim.loyalty_control_events where setting = 'emergency' and actor = 'loyalty-test') <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 11: emergency changes are not recorded';
  end if;
  insert into c56_results values (11, 'Three fake accounts farming one creator in a day (emergency ceiling 20 a creator for the test)', 20, 0, 20,
    'building', 'per-creator ceiling: 5 issued, 4 held; decline mode refuses; hold-all holds',
    'points_pending_review; points_temporarily_unavailable');
  raise notice 'PASS: clique loyalty: scenario 11: the per-creator emergency ceiling holds (or declines) awards past it, and holding all issuance holds every new award; ordinary members are untouched while the controls are off; changes are recorded';
end $$;

-- Scenario 12: a member reaching the bonus limit keeps earning base points (the founder's example: 52 points).
do $$
declare a jsonb := '[]'; s jsonb;
begin
  for wk in 0..3 loop
    perform pg_temp.burst('0014', '0120', wk, 1);
  end loop;
  a := pg_temp.burst('0014', '0120', 4, 10);
  if pg_temp.tot(a, 'total') <> 52 or pg_temp.tot(a, 'bonus') <> 12 or a -> 0 #>> '{boost,status}' <> 'boosted'
     or a -> 2 ->> 'explanation_key' <> 'earned_with_points_boost' or (a -> 2 #>> '{boost,bonus_remaining}')::int <> 0
     or exists (select 1 from jsonb_array_elements(a) with ordinality x(v, i)
                where i > 3 and (v ->> 'explanation_key' <> 'bonus_used_up_still_earning_base' or (v ->> 'base')::int <> 4 or (v ->> 'bonus')::int <> 0)) then
    raise exception 'FAIL: clique loyalty: scenario 12: %', a;
  end if;
  s := pg_temp.call('0014', 'select public.app_loyalty_summary()');
  if (s #>> '{points,available}')::int <> 52 + 4 + 6 * 3 or s -> 'creators' -> 0 #>> '{progress,status}' <> 'boosted' then
    raise exception 'FAIL: clique loyalty: scenario 12 summary: %', s;
  end if;
  insert into c56_results values (12, 'Member reaching the bonus limit (boosted, 10 eligible posts in a week)', 40, 12, 52,
    'boosted', 'none', 'earned_with_points_boost x3, then bonus_used_up_still_earning_base x7');
  raise notice 'PASS: clique loyalty: scenario 12: 10 eligible posts with a 2x boost on the first 3 earn 52 points, not 24; after the bonus allocation every answer says bonus used up, still earning base';
end $$;

-- ---------------------------------------------------------------------------
-- Each structure is configured independently: diminishing rate, periodic bonus, no bonus, base cap, ordinary limits, bonus budget.
select pg_temp.config('loyalty-test-dim', '{"bonus_mechanism": "diminishing_rate", "diminishing_rates": [1, 0.5, 0.25]}');
select pg_temp.config('loyalty-test-periodic', '{"bonus_mechanism": "periodic_consistency", "periodic_bonus_intro": 5, "periodic_bonus_boosted": 10}');
select pg_temp.config('loyalty-test-none', '{"bonus_mechanism": "none"}');
select pg_temp.config('loyalty-test-basecap', '{"base_cap_enabled": true, "base_cap_posts_per_creator": 2, "base_cap_period_days": 7}');
select pg_temp.config('loyalty-test-ordinary', '{"ordinary_limits_enabled": true, "ordinary_member_daily_points": 10}');
select pg_temp.config('loyalty-test-budget', '{"member_bonus_budget": 6}');
do $$
declare a jsonb;
begin
  for wk in 0..3 loop
    perform pg_temp.burst('0018', '0121', wk, 1);
  end loop;
  perform pg_temp.use_config('loyalty-test-dim');
  a := pg_temp.burst('0018', '0121', 4, 5);
  if (select jsonb_agg((x ->> 'bonus')::int) from jsonb_array_elements(a) x) <> '[4, 2, 1, 0, 0]'::jsonb
     or a -> 4 ->> 'explanation_key' <> 'bonus_used_up_still_earning_base' then
    raise exception 'FAIL: clique loyalty: diminishing rate: %', a;
  end if;
  perform pg_temp.use_config('loyalty-test-periodic');
  a := pg_temp.burst('0018', '0121', 5, 3);
  if (select jsonb_agg((x ->> 'bonus')::int) from jsonb_array_elements(a) x) <> '[10, 0, 0]'::jsonb then
    raise exception 'FAIL: clique loyalty: periodic consistency bonus: %', a;
  end if;
  perform pg_temp.use_config('loyalty-test-none');
  a := pg_temp.burst('0018', '0121', 6, 2);
  if pg_temp.tot(a, 'bonus') <> 0 or a -> 0 ->> 'explanation_key' <> 'earned_base_points' or a -> 0 #>> '{boost,bonus_state}' <> 'none' then
    raise exception 'FAIL: clique loyalty: no bonus: %', a;
  end if;
  perform pg_temp.use_config('loyalty-test-basecap');
  a := pg_temp.burst('0018', '0121', 7, 3);
  if a -> 0 ->> 'status' <> 'issued' or a -> 1 ->> 'status' <> 'issued' or a -> 2 ->> 'reason' <> 'base_limit_reached'
     or a -> 2 ->> 'explanation_key' <> 'points_limit_reached' then
    raise exception 'FAIL: clique loyalty: base cap: %', a;
  end if;
  perform pg_temp.use_config('loyalty-test-ordinary');
  -- Two posts on the same day.
  a := jsonb_build_array(pg_temp.view('0018', pg_temp.post('0121', 8.01), 8.03), pg_temp.view('0018', pg_temp.post('0121', 8.02), 8.031));
  if (a -> 0 ->> 'total')::int <> 8 or a -> 1 ->> 'reason' <> 'ordinary_limit' then
    raise exception 'FAIL: clique loyalty: ordinary limit: %', a;
  end if;
  perform pg_temp.use_config('loyalty-test-budget');
  a := pg_temp.burst('0018', '0121', 9, 3);
  if (select jsonb_agg((x ->> 'bonus')::int) from jsonb_array_elements(a) x) <> '[4, 2, 0]'::jsonb then
    raise exception 'FAIL: clique loyalty: member bonus budget: %', a;
  end if;
  perform pg_temp.use_config('loyalty-v0');
  if (select count(*) from sim.loyalty_control_events where setting = 'config_version') <> 9 then
    raise exception 'FAIL: clique loyalty: configuration changes are not recorded';
  end if;
  raise notice 'PASS: clique loyalty: configurable: a diminishing rate (4, 2, 1, then base only), a periodic consistency bonus (10 once a week), no bonus, a base cap, ordinary limits and a member bonus budget each change only their own part; every change of version is recorded';
end $$;

-- Configuration rows are append-only and validated.
do $$
begin
  begin
    update sim.loyalty_configs set base_points = 5 where version = 'loyalty-v0';
    raise exception 'FAIL: clique loyalty: a configuration was edited';
  exception when sqlstate 'P0001' then
    if sqlerrm not like '%append-only%' then raise; end if;
  end;
  begin
    perform pg_temp.config('loyalty-test-bad', '{"bonus_mechanism": "diminishing_rate", "diminishing_rates": null}');
    raise exception 'FAIL: clique loyalty: a diminishing configuration without rates was accepted';
  exception when check_violation then null;
  end;
  begin
    perform pg_temp.use_config('loyalty-missing');
    raise exception 'FAIL: clique loyalty: an unknown version was put in force';
  exception when sqlstate 'P0001' then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'PASS: clique loyalty: configurations are append-only and checked (each mechanism needs its own values); an unknown version cannot be put in force';
end $$;

-- ---------------------------------------------------------------------------
-- A hidden post reverses its awards; unhiding restores them; the activity shows both.
do $$
declare p uuid := (select post_id from sim.loyalty_awards where member_id = pg_temp.u('0002') order by qualified_at desc limit 1);
  before int; mid int; after int; act jsonb;
begin
  before := (pg_temp.call('0002', 'select public.app_loyalty_summary()') #>> '{points,available}')::int;
  update social.posts set hidden_at = now(), deleted_at = now() where id = p;
  mid := (pg_temp.call('0002', 'select public.app_loyalty_summary()') #>> '{points,available}')::int;
  if pg_temp.award('0002', p) ->> 'status' <> 'reversed' or pg_temp.award('0002', p) ->> 'explanation_key' <> 'points_reversed' then
    raise exception 'FAIL: clique loyalty: a hidden post''s award is not reversed';
  end if;
  update social.posts set hidden_at = null, deleted_at = null where id = p;
  after := (pg_temp.call('0002', 'select public.app_loyalty_summary()') #>> '{points,available}')::int;
  act := pg_temp.call('0002', 'select public.app_loyalty_activity(null, 5)');
  if before <> 114 or mid <> 106 or after <> 114 or jsonb_array_length(act) <> 5
     or act -> 0 ->> 'explanation_key' <> 'points_restored' or act -> 2 ->> 'explanation_key' <> 'points_reversed' then
    raise exception 'FAIL: clique loyalty: hide and restore: % % % %', before, mid, after, act;
  end if;
  raise notice 'PASS: clique loyalty: hiding a post reverses its base and bonus entries (new rows), unhiding restores them; Points activity shows each';
end $$;

-- Founder reversal after a confirmed finding.
do $$
declare aw bigint := (select id from sim.loyalty_awards where member_id = pg_temp.u('0003') order by id limit 1); r jsonb;
begin
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_reverse(%s, %L)', aw, 'Confirmed automated viewing'));
  if r ->> 'state' <> 'reversed' or (pg_temp.call('0003', 'select public.app_loyalty_summary()') #>> '{points,available}')::int <> 34 then
    raise exception 'FAIL: clique loyalty: founder reversal: %', r;
  end if;
  if pg_temp.call('0001', format('select public.app_founder_loyalty_reverse(%s, %L)', aw, 'Again')) ->> 'error' <> 'not_found' then
    raise exception 'FAIL: clique loyalty: an award was reversed twice';
  end if;
  raise notice 'PASS: clique loyalty: the founder reverses an award once, with a reason, as new ledger rows';
end $$;

-- ---------------------------------------------------------------------------
-- Immediate server-confirmed feedback through a real reading session.
do $$
declare p uuid; s uuid; r jsonb;
begin
  update ops.feature_switches set enabled = true where feature = 'reading_sessions';
  insert into social.posts (author_id, body) values (pg_temp.u('0122'), 'A fresh post for the end to end test') returning id into p;
  s := (pg_temp.call('0019', format('select public.app_reading_session_start(%L, %L)', p, gen_random_uuid())) ->> 'session')::uuid;
  update sim.reading_sessions set started_at = now() - interval '12 seconds' where id = s;
  r := pg_temp.call('0019', format('select public.app_reading_session_report(%L, %L, %L)', s, gen_random_uuid(), '[[0, 11000]]'));
  if (r ->> 'qualified')::boolean is not true then
    raise exception 'FAIL: clique loyalty: end to end: the view did not qualify: %', r;
  end if;
  r := pg_temp.award('0019', p);
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 or (r ->> 'replayed')::boolean is not true
     or r #>> '{boost,status}' <> 'building' or r -> 'progress' -> 'this_period' ->> 'enjoyed' <> '1' or (r ->> 'simulated')::boolean is not true
     or (r ->> 'config_approved')::boolean then
    raise exception 'FAIL: clique loyalty: end to end answer: %', r;
  end if;
  update ops.feature_switches set enabled = false where feature = 'reading_sessions';
  raise notice 'PASS: clique loyalty: a reading session that qualifies is awarded at once by the server; the member''s call answers base, bonus, total, boost status and progress (config not approved, simulated)';
end $$;

-- ---------------------------------------------------------------------------
-- Own data only; founder only; legacy ledger and reward controls untouched; switch off again; deletion.
do $$
declare r jsonb;
begin
  r := pg_temp.call('0002', 'select public.app_loyalty_summary()');
  if r::text ~ pg_temp.u('0003')::text or jsonb_array_length(r -> 'creators') <> 1 or r -> 'creators' -> 0 ->> 'creator' <> pg_temp.u('0101')::text
     or (r ->> 'simulated')::boolean is not true or (r ->> 'redeemable')::boolean then
    raise exception 'FAIL: clique loyalty: the summary: %', r;
  end if;
  if exists (select 1 from jsonb_array_elements(pg_temp.call('0002', 'select public.app_loyalty_activity(null, 200)')) x
             where x ->> 'creator' <> pg_temp.u('0101')::text) then
    raise exception 'FAIL: clique loyalty: the activity shows another member''s entries';
  end if;
  if pg_temp.call('0002', 'select public.app_founder_loyalty_overview()') ->> 'error' is null
     or pg_temp.call('0002', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))', 'other', pg_temp.u('0003'), 'not allowed')) ->> 'error' is null then
    raise exception 'FAIL: clique loyalty: a member reached a founder function';
  end if;
  r := pg_temp.call('0001', 'select public.app_founder_loyalty_overview(now() - interval ''1 year'', now() + interval ''1 day'')');
  if (r ->> 'switch_on')::boolean is not true or r #>> '{config,version}' <> 'loyalty-v0' or (r #>> '{config,approved}')::boolean
     or jsonb_array_length(r -> 'pending_review') < 1 or jsonb_array_length(r -> 'open_signals') <> 1 or (r #>> '{issued,base}')::int <= 0 then
    raise exception 'FAIL: clique loyalty: the founder overview: %', r;
  end if;
  if (select to_jsonb(s) - 'updated_at' - 'updated_by' from sim.reward_settings s where s.id) <> (select settings from c56_snap)
     or (select count(*) from sim.point_rules) <> (select rules from c56_snap)
     or (select count(*) from sim.connection_rules) <> (select connection_rules from c56_snap)
     or exists (select 1 from sim.points_ledger where source_key like 'loyalty%' or rule_version like 'loyalty%') then
    raise exception 'FAIL: clique loyalty: the legacy ledger or a reward control changed';
  end if;
  raise notice 'PASS: clique loyalty: members read only their own account and activity; founder functions are founder only; the overview shows the configuration (not approved), the review queue and signals; sim.reward_settings, the point rules and the legacy ledger are untouched';
end $$;

select pg_temp.set_switch(false);
do $$
declare p uuid;
begin
  p := pg_temp.post('0101', 19.5);
  if pg_temp.view('0002', p, 19.51) ->> 'error' <> 'not_available' or exists (select 1 from sim.loyalty_awards where post_id = p) then
    raise exception 'FAIL: clique loyalty: switched off again, a qualification was awarded';
  end if;
  delete from auth.users where id = pg_temp.u('0013');
  if exists (select 1 from sim.loyalty_awards where member_id = pg_temp.u('0013')) or exists (select 1 from sim.loyalty_ledger where member_id = pg_temp.u('0013')) then
    raise exception 'FAIL: clique loyalty: rows survived the account deletion';
  end if;
  raise notice 'PASS: clique loyalty: switched off again nothing is awarded; a deleted account takes its awards and entries with it';
end $$;

-- The founder scenarios, as a table for the report (base, bonus, total, progression, intervention, explanation).
do $$
declare r record;
begin
  if (select count(*) from c56_results) <> 12 then
    raise exception 'FAIL: clique loyalty: not every founder scenario ran';
  end if;
  for r in select * from c56_results order by n loop
    raise notice 'SCENARIO % | % | base % | bonus % | total % | % | % | %', r.n, r.scenario, r.base, r.bonus, r.total, r.progression, r.intervention, r.explanation;
  end loop;
  raise notice 'PASS: clique loyalty: the twelve founder scenarios (direction Dec 3, 7.10) ran at database level';
end $$;

rollback;
\o
