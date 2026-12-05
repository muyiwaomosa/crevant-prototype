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
-- and restorations are ledger rows; integrity holds need corroboration
-- (reciprocal engagement and pair concentration alone never hold; a highly
-- active genuine member and mutually connected creators earn with no hold),
-- each award is classified with its evidence, and the founder resolves holds
-- and confirms findings; emergency controls pause earning with an accurate
-- status, nothing pending, confirmed awards kept; one member-facing balance
-- over the legacy and loyalty ledgers reconciles with no double counting;
-- EB2 is expressible (loyalty-eb2, not approved); immediate feedback through
-- a reading session; members see only their own account; founder functions
-- are founder only; the legacy ledger and reward settings are untouched;
-- deletion cascades.
--
--   Members 00000c56 0001 founder, 0002..0024 viewers; creators 0101..0141 (one per scenario)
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
-- Round 3 (20270113000000): the controls take the founder or a delegate, and the staging candidate (loyalty-eb2)
-- goes in force only with its typed phrase. The founder delegates both scopes to this test's actor for a day.
do $$
begin
  if to_regprocedure('ops.set_loyalty_delegate(text, text, text, integer, text)') is not null then
    execute 'select ops.set_loyalty_delegate(''founder'', ''loyalty-test'', ''all'', 1, ''Test delegate (rolled back)'')';
  end if;
end $$;
create function pg_temp.use_config(v text) returns void language plpgsql as $$
begin
  if v = 'loyalty-eb2' and to_regprocedure('ops.set_loyalty_candidate_in_force(text, text, text)') is not null then
    execute format('select ops.set_loyalty_candidate_in_force(%L, %L, %L)', 'loyalty-test', 'Test of a configuration', 'PUT loyalty-eb2 IN FORCE');
  else
    perform ops.set_loyalty_config(v, 'loyalty-test', 'Test of a configuration');
  end if;
end $$;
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
     or (select e.earning_paused or e.bonus_paused or e.aggregate_daily_points is not null or e.creator_daily_points is not null
                or e.thresholds_approved from sim.loyalty_emergency e) then
    raise exception 'FAIL: clique loyalty: the seeded configuration claims approval, or a cap, limit or emergency control is on';
  end if;
  raise notice 'PASS: clique loyalty: clique_loyalty exists, off, set by the migration; loyalty-v0 is not approved; base uncapped, ordinary limits and emergency controls off';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'cl-' || n || '@example.test', now(), '{}'
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 24) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 141) g) x;
reset role;
update public.profiles p set username = 'cl_' || x.n, display_name = 'Cl ' || x.n
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 24) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 141) g) x where p.id = pg_temp.u(x.n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'cl-test');
select ops.grant_member_access(pg_temp.u(x.n), 'fan', 'cl-test')
from (select lpad(g::text, 4, '0') n from generate_series(2, 24) g union all select lpad(g::text, 4, '0') from generate_series(101, 141) g) x;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(x.n), 'adult-v1', 'test'
from (select '0001' n union all select lpad(g::text, 4, '0') from generate_series(2, 24) g
      union all select lpad(g::text, 4, '0') from generate_series(101, 141) g) x
on conflict do nothing;

-- Clique memberships (one creator per scenario, so no scenario changes another's cadence).
select pg_temp.join_clique(f, c, -0.1) from (values
  ('0002', '0101'), ('0003', '0102'), ('0004', '0103'), ('0004', '0104'), ('0005', '0105'), ('0005', '0106'),
  ('0006', '0107'), ('0007', '0108'), ('0016', '0109'), ('0008', '0110'), ('0008', '0111'), ('0008', '0112'),
  ('0009', '0116'), ('0017', '0117'), ('0010', '0118'), ('0011', '0119'), ('0012', '0119'), ('0013', '0119'),
  ('0014', '0120'), ('0018', '0121'), ('0019', '0122'),
  -- false positives (a highly active member; mutually connected creators), the emergency pause, EB2
  ('0020', '0123'), ('0021', '0123'), ('0124', '0125'), ('0125', '0124'),
  ('0022', '0126'), ('0022', '0127'), ('0023', '0128')) v(f, c);
select pg_temp.join_clique('0024', lpad(g::text, 4, '0'), -0.1) from generate_series(131, 141) g;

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
     or pg_temp.call('0009', 'select public.app_points_balance()') <> '{"available": false}'::jsonb
     or pg_temp.call('0009', 'select public.app_points_activity()') <> '[]'::jsonb then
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
  -- The report is made at the time of the removal (an hour before it), as a member reporting and removing would.
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, created_at)
  values (pg_temp.u('0008'), 'profile', pg_temp.u('0111'), pg_temp.u('0111'), 'harassment', false, pg_temp.at(4) - interval '1 hour');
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
    insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, config_version, integrity_class)
    values (pg_temp.u('0009'), p, p, pg_temp.u('0116'), now(), 'not_awarded', 'already_counted', 'loyalty-v0', 'legitimate_high_volume');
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
     or r ->> 'explanation_key' <> 'points_pending_review' or r::text ~ 'near_duplicate|suspicious|integrity'
     or r #>> '{review,status}' <> 'pending' or r #>> '{review,due_at}' is null then
    raise exception 'FAIL: clique loyalty: scenario 9 near duplicate held: %', r;
  end if;
  if (select integrity_class || ':' || (integrity ->> 'rule') from sim.loyalty_awards where id = (r ->> 'award')::bigint) <> 'suspicious:strong_signal' then
    raise exception 'FAIL: clique loyalty: scenario 9: the held award is not classified suspicious by a strong signal';
  end if;
  if (pg_temp.call('0017', 'select public.app_loyalty_summary()') #>> '{points,pending}')::int <> 6 then
    raise exception 'FAIL: clique loyalty: scenario 9: the summary does not show the pending points';
  end if;
  insert into c56_results values (9, 'Creator publishing repetitive content (3 exact copies, 1 near copy)', 4, 0, 4,
    'duplicates count once toward consistency', 'exact copies: one award; near copy: held for review (6 pending)',
    'already_earned_for_this_post; points_pending_review');
  raise notice 'PASS: clique loyalty: scenario 9: exact duplicates (same normalized text) count once for awards and consistency; a near-duplicate review signal holds the award, reported accurately as pending without naming the signal';
end $$;

-- Scenario 10: coordinated creator-member farming. Reciprocal engagement and pair concentration (one family: a
-- relationship) never hold on their own; with independent corroboration (a referral lockstep) the awards are held for
-- a temporary review, and the founder releases or declines each with a reason, as audited ledger rows.
do $$
declare a jsonb; r jsonb; one jsonb; s jsonb;
begin
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail, created_at)
  values ('reciprocal_engagement', pg_temp.u('0010'), pg_temp.u('0118'), (pg_temp.at(0.9))::date, '{}', pg_temp.at(0.9)),
         ('pair_concentration', pg_temp.u('0010'), pg_temp.u('0118'), (pg_temp.at(0.9))::date, '{}', pg_temp.at(0.9));
  one := pg_temp.view('0010', pg_temp.post('0118', 1.0), 1.01);
  if one ->> 'status' <> 'issued' or (one ->> 'total')::int <> 4
     or (select integrity_class || ':' || (integrity ->> 'rule') from sim.loyalty_awards where id = (one ->> 'award')::bigint)
        <> 'legitimate_reciprocal:relationship_signal_uncorroborated' then
    raise exception 'FAIL: clique loyalty: scenario 10: relationship signals alone held or misclassified an award: %', one;
  end if;
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail, created_at)
  values ('referral_lockstep', pg_temp.u('0010'), pg_temp.u('0118'), (pg_temp.at(1.05))::date, '{}', pg_temp.at(1.05));
  a := pg_temp.burst('0010', '0118', 1, 3);
  if exists (select 1 from jsonb_array_elements(a) x where x ->> 'status' <> 'pending_review' or x #>> '{review,status}' <> 'pending')
     or pg_temp.tot(a, 'pending_points') <> 12 or pg_temp.tot(a, 'total') <> 0 then
    raise exception 'FAIL: clique loyalty: scenario 10 holds: %', a;
  end if;
  if (select array_agg(distinct integrity ->> 'rule') from sim.loyalty_awards where id in (select (x ->> 'award')::bigint from jsonb_array_elements(a) x))
       <> array['corroborated_signals']
     or (select hold_reasons from sim.loyalty_awards where id = (a -> 0 ->> 'award')::bigint)
       @> array['reciprocal_engagement', 'pair_concentration', 'referral_lockstep'] is not true then
    raise exception 'FAIL: clique loyalty: scenario 10: the hold does not record its corroborating evidence';
  end if;
  if pg_temp.call('0010', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', a -> 0 ->> 'award', 'decline', 'Confirmed collusion')) ->> 'error' is null then
    raise exception 'FAIL: clique loyalty: scenario 10: a member resolved a held award';
  end if;
  if pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', a -> 0 ->> 'award', 'later', 'Confirmed collusion')) ->> 'error' <> 'reason_required' then
    raise exception 'FAIL: clique loyalty: scenario 10: an unknown decision was accepted';
  end if;
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', a -> 0 ->> 'award', 'decline', 'Confirmed collusion'));
  if r ->> 'status' <> 'rejected' or r #>> '{review,status}' <> 'declined'
     or pg_temp.award('0010', (a -> 0 ->> 'post')::uuid) ->> 'explanation_key' <> 'points_not_confirmed' then
    raise exception 'FAIL: clique loyalty: scenario 10 decline: %', r;
  end if;
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', a -> 1 ->> 'award', 'release', 'Reviewed: genuine'));
  if r ->> 'status' <> 'issued' or r #>> '{review,status}' <> 'released' or (pg_temp.award('0010', (a -> 1 ->> 'post')::uuid) ->> 'total')::int <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 10 release: %', r;
  end if;
  s := pg_temp.call('0010', 'select public.app_loyalty_summary()');
  if (s #>> '{points,available}')::int <> 8 or (s #>> '{points,pending}')::int <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 10 balance %', s -> 'points';
  end if;
  if not exists (select 1 from sim.loyalty_ledger where status = 'rejected' and points = -4 and reason = 'Confirmed collusion' and actor = 'founder:' || pg_temp.u('0001'))
     or not exists (select 1 from sim.loyalty_ledger where status = 'approved' and points = 0 and reason = 'Reviewed: genuine' and actor = 'founder:' || pg_temp.u('0001')) then
    raise exception 'FAIL: clique loyalty: scenario 10: the decisions are not audited ledger rows';
  end if;
  insert into c56_results values (10, 'Coordinated creator-member farming (relationship signals, then a corroborating signal)', 8, 0, 8, 'building',
    'relationship signals alone: earned (legitimate reciprocal); corroborated: 3 held, founder declined 1, released 1, 1 still pending',
    'earned_base_points; points_pending_review; points_not_confirmed');
  raise notice 'PASS: clique loyalty: scenario 10: reciprocal engagement and pair concentration alone never hold (legitimate reciprocal); corroborated by an independent signal the awards are held for a temporary review with a date; the founder releases or declines with a reason, audited ledger rows';
end $$;

-- Scenario 11: several fake accounts farming one creator: an account integrity signal (strong) holds each account's
-- awards; a confirmed finding declines the held points and earns nothing more; a cleared one releases them.
do $$
declare a jsonb := '[]'; r jsonb; p uuid; sig jsonb := '{}'; m text;
begin
  foreach m in array array['0011', '0012', '0013'] loop
    sig := sig || jsonb_build_object(m, pg_temp.call('0001', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))',
                                                                    'account_integrity', pg_temp.u(m), 'Account check: likely a fake account')));
  end loop;
  for i in 1..3 loop
    p := pg_temp.post('0119', 2 + i * 0.01);
    a := a || pg_temp.view('0011', p, 2.04) || pg_temp.view('0012', p, 2.041) || pg_temp.view('0013', p, 2.042);
  end loop;
  if exists (select 1 from jsonb_array_elements(a) x where x ->> 'status' <> 'pending_review') or pg_temp.tot(a, 'pending_points') <> 36 then
    raise exception 'FAIL: clique loyalty: scenario 11 holds: %', a;
  end if;
  -- 0011: confirmed. Its held awards are declined and its later awards earn nothing.
  if pg_temp.call('0001', format('select jsonb_build_object(%L, true) from (select public.app_founder_loyalty_resolve_signal(%s, %L, %L)) x',
                                 'ok', sig ->> '0011', 'confirmed', 'Confirmed fake account')) ->> 'error' is not null then
    raise exception 'FAIL: clique loyalty: scenario 11: the founder could not resolve a signal';
  end if;
  for r in select x from jsonb_array_elements(a) x where x ->> 'award' in (select id::text from sim.loyalty_awards where member_id = pg_temp.u('0011')) loop
    perform pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', r ->> 'award', 'decline', 'Confirmed fake account'));
  end loop;
  -- 0012: cleared. Its held awards are released.
  if pg_temp.call('0001', format('select jsonb_build_object(%L, true) from (select public.app_founder_loyalty_resolve_signal(%s, %L, %L)) x',
                                 'ok', sig ->> '0012', 'cleared', 'Account check passed')) ->> 'error' is not null then
    raise exception 'FAIL: clique loyalty: scenario 11: the founder could not resolve a signal';
  end if;
  for r in select x from jsonb_array_elements(a) x where x ->> 'award' in (select id::text from sim.loyalty_awards where member_id = pg_temp.u('0012')) loop
    perform pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', r ->> 'award', 'release', 'Account check passed'));
  end loop;
  p := pg_temp.post('0119', 2.5);
  r := pg_temp.view('0011', p, 2.51);
  if r ->> 'status' <> 'not_awarded' or r ->> 'reason' <> 'integrity_confirmed' or r ->> 'explanation_key' <> 'not_earned_after_review'
     or (r ->> 'pending_points')::int <> 0
     or (select integrity_class from sim.loyalty_awards where id = (r ->> 'award')::bigint) <> 'confirmed_duplicate_or_fraud' then
    raise exception 'FAIL: clique loyalty: scenario 11: a confirmed finding still earned: %', r;
  end if;
  r := pg_temp.view('0012', p, 2.511);
  if r ->> 'status' <> 'issued' or (r ->> 'total')::int <> 4 then
    raise exception 'FAIL: clique loyalty: scenario 11: a cleared account did not earn: %', r;
  end if;
  if (pg_temp.call('0011', 'select public.app_loyalty_summary()') #>> '{points,available}')::int <> 0
     or (pg_temp.call('0012', 'select public.app_loyalty_summary()') #>> '{points,available}')::int <> 16
     or (pg_temp.call('0013', 'select public.app_loyalty_summary()') #>> '{points,pending}')::int <> 12 then
    raise exception 'FAIL: clique loyalty: scenario 11 balances';
  end if;
  insert into c56_results values (11, 'Three fake accounts farming one creator (account integrity signals)', 16, 0, 16, 'building',
    'strong signal: all 9 held; confirmed account: declined, then earns nothing; cleared account: released (16); third still pending',
    'points_pending_review; points_not_confirmed; not_earned_after_review');
  raise notice 'PASS: clique loyalty: scenario 11: a strong signal (account integrity) holds; a confirmed finding declines the held points and earns nothing more (confirmed duplicate or fraud); a cleared finding releases them';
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
-- Emergency earning pauses (economic or operational, not integrity holds): the member sees earning paused, nothing is
-- pending or owed, confirmed awards are kept; a bonus pause keeps base; a creator ceiling stops earning past it.
do $$
declare r jsonb; s jsonb; b0 jsonb; b1 jsonb; n_ledger bigint;
begin
  r := pg_temp.view('0021', pg_temp.post('0123', 12.0), 12.01);
  if r ->> 'status' <> 'issued' then
    raise exception 'FAIL: clique loyalty: emergency: the first award: %', r;
  end if;
  b0 := pg_temp.call('0021', 'select public.app_points_balance()');
  perform ops.set_loyalty_emergency('loyalty-test', 'Test of an earning pause', true, false, null, null);
  s := pg_temp.call('0021', 'select public.app_loyalty_summary()');
  if s ->> 'earning_status' <> 'earning_paused' or s ->> 'earning_status_explanation_key' <> 'earning_paused' then
    raise exception 'FAIL: clique loyalty: emergency: the member is not told earning is paused: %', s;
  end if;
  n_ledger := (select count(*) from sim.loyalty_ledger);
  r := pg_temp.view('0021', pg_temp.post('0123', 12.02), 12.03);
  b1 := pg_temp.call('0021', 'select public.app_points_balance()');
  if r ->> 'status' <> 'not_awarded' or r ->> 'reason' <> 'earning_paused' or r ->> 'explanation_key' <> 'earning_paused'
     or (r ->> 'pending')::boolean or (r ->> 'pending_points')::int <> 0 or r #>> '{review,status}' <> 'none'
     or (select count(*) from sim.loyalty_ledger) <> n_ledger
     or b1 ->> 'balance' <> b0 ->> 'balance' or (b1 ->> 'pending')::int <> 0 then
    raise exception 'FAIL: clique loyalty: emergency pause: % (balance % then %)', r, b0, b1;
  end if;
  -- A pause ends; nothing was owed, so the paused post stays not earned, and earning resumes.
  perform ops.set_loyalty_emergency('loyalty-test', 'Pause lifted', false, false, null, null);
  if pg_temp.award('0021', (r ->> 'post')::uuid) ->> 'reason' <> 'earning_paused'
     or pg_temp.view('0021', pg_temp.post('0123', 12.04), 12.05) ->> 'status' <> 'issued' then
    raise exception 'FAIL: clique loyalty: emergency: after the pause';
  end if;
  -- A bonus pause: base continues, the bonus does not, and the member is told so.
  perform ops.set_loyalty_emergency('loyalty-test', 'Test of a bonus pause', false, true, null, null);
  r := pg_temp.view('0014', pg_temp.post('0120', 5.1), 5.11);
  if r ->> 'status' <> 'issued' or (r ->> 'base')::int <> 4 or (r ->> 'bonus')::int <> 0 or r ->> 'explanation_key' <> 'bonus_paused_still_earning_base'
     or pg_temp.call('0014', 'select public.app_loyalty_summary()') ->> 'earning_status' <> 'bonus_paused' then
    raise exception 'FAIL: clique loyalty: emergency bonus pause: %', r;
  end if;
  -- A per-creator daily ceiling of 8: past it, earning is paused for that award (not held).
  perform ops.set_loyalty_emergency('loyalty-test', 'Test of a creator ceiling', false, false, null, 8);
  r := pg_temp.view('0020', pg_temp.post('0123', 12.06), 12.07);
  if r ->> 'status' <> 'not_awarded' or r ->> 'reason' <> 'emergency_limit' or r ->> 'explanation_key' <> 'earning_paused' or (r ->> 'pending')::boolean then
    raise exception 'FAIL: clique loyalty: emergency ceiling: %', r;
  end if;
  perform ops.set_loyalty_emergency('loyalty-test', 'Back to normal', false, false, null, null);
  -- Confirmed awards are preserved throughout.
  if exists (select 1 from sim.loyalty_ledger where status in ('reversal', 'rejected') and actor = 'engine')
     or (pg_temp.call('0021', 'select public.app_points_balance()') ->> 'balance')::int <> (b0 ->> 'balance')::int + 4
     or (select count(*) from sim.loyalty_control_events where setting = 'emergency' and actor = 'loyalty-test') <> 5
     or exists (select 1 from sim.loyalty_awards where 'emergency_hold' = any (hold_reasons) or 'emergency_limit' = any (hold_reasons)) then
    raise exception 'FAIL: clique loyalty: emergency: a confirmed award changed, a change was not recorded, or a pause held an award';
  end if;
  raise notice 'PASS: clique loyalty: emergency controls are earning pauses, not holds: the member sees earning paused, nothing is pending or owed, confirmed awards are kept; a bonus pause keeps base; a creator ceiling stops earning past it; every change is recorded';
end $$;

-- ---------------------------------------------------------------------------
-- False positives: a highly active genuine member and mutually connected creators earn with no hold.
do $$
declare a jsonb := '[]'; b jsonb := '[]'; p uuid;
begin
  -- 40 eligible posts in a week, every one enjoyed, with a consumption velocity flag: volume is never evidence.
  insert into sim.integrity_flags (kind, member_id, day, detail, created_at)
  values ('consumption_velocity', pg_temp.u('0020'), (pg_temp.at(10))::date, '{}', pg_temp.at(10));
  a := pg_temp.burst('0020', '0123', 10, 40);
  if exists (select 1 from jsonb_array_elements(a) x where x ->> 'status' <> 'issued') or pg_temp.tot(a, 'total') <> 160
     or exists (select 1 from sim.loyalty_awards where member_id = pg_temp.u('0020') and integrity_class <> 'legitimate_high_volume') then
    raise exception 'FAIL: clique loyalty: false positive: a highly active genuine member was held or misclassified: %', a;
  end if;
  -- Two creators in each other's Clique, enjoying each other's posts, flagged reciprocal and concentrated both ways.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail, created_at)
  select k, pg_temp.u(m), pg_temp.u(o), (pg_temp.at(10))::date, '{}', pg_temp.at(10)
  from unnest(array['reciprocal_engagement', 'pair_concentration']) k, (values ('0124', '0125'), ('0125', '0124')) v(m, o);
  for i in 1..4 loop
    p := pg_temp.post('0125', 10 + i * 0.1);
    b := b || pg_temp.view('0124', p, 10 + i * 0.1 + 0.01);
    p := pg_temp.post('0124', 10 + i * 0.1 + 0.02);
    b := b || pg_temp.view('0125', p, 10 + i * 0.1 + 0.03);
  end loop;
  if exists (select 1 from jsonb_array_elements(b) x where x ->> 'status' <> 'issued') or pg_temp.tot(b, 'total') <> 32
     or exists (select 1 from sim.loyalty_awards where member_id in (pg_temp.u('0124'), pg_temp.u('0125')) and integrity_class <> 'legitimate_reciprocal') then
    raise exception 'FAIL: clique loyalty: false positive: mutually connected creators were held or misclassified: %', b;
  end if;
  raise notice 'PASS: clique loyalty: false positives: a highly active genuine member (40 posts in a week, velocity flag) earns every point, legitimate high volume; mutually connected creators in each other''s Clique, flagged reciprocal and concentrated, earn with no hold, legitimate reciprocal';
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
  -- The founder's moderation rule (Dec 5, 20270117000000): once the handover is recorded (it is here: clique_loyalty
  -- is on), a hide no longer takes back fans' confirmed points. 660 proves that rule in both states, and that a
  -- restore still gives back what an earlier hide reversed.
  if to_regprocedure('sim.loyalty_confirmed_points(uuid)') is not null and sim.legacy_content_retired() then
    update social.posts set hidden_at = null, deleted_at = null where id = p;
    after := (pg_temp.call('0002', 'select public.app_loyalty_summary()') #>> '{points,available}')::int;
    if before <> 114 or mid <> 114 or after <> 114 or pg_temp.award('0002', p) ->> 'status' <> 'issued' then
      raise exception 'FAIL: clique loyalty: after the handover a hide keeps the fan''s points: % % %', before, mid, after;
    end if;
    raise notice 'PASS: clique loyalty: after the handover (20270117000000) hiding a post keeps the fan''s confirmed points';
    return;
  end if;
  if pg_temp.award('0002', p) ->> 'status' <> 'reversed' or pg_temp.award('0002', p) ->> 'explanation_key' <> 'points_reversed' then
    raise exception 'FAIL: clique loyalty: a hidden post''s award is not reversed';
  end if;
  update social.posts set hidden_at = null, deleted_at = null where id = p;
  after := (pg_temp.call('0002', 'select public.app_loyalty_summary()') #>> '{points,available}')::int;
  act := pg_temp.call('0002', 'select public.app_points_activity(null, 5)');
  if before <> 114 or mid <> 106 or after <> 114 or jsonb_array_length(act) <> 5
     or act -> 0 ->> 'explanation_key' <> 'points_restored' or act -> 2 ->> 'explanation_key' <> 'points_reversed'
     or act -> 2 ->> 'source' <> 'clique_loyalty' or act -> 2 ->> 'rule_version' <> 'loyalty-v0' or act -> 2 ->> 'actor' is not null
     or act -> 2 ->> 'financial_eligibility' <> 'simulated_not_redeemable' or act -> 2 ->> 'funding_class' <> 'unfunded_simulated' then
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
-- One member-facing balance over the legacy gam2-v1 ledger and the loyalty ledger, reconciled with no double counting.
-- Legacy fixture for 0002 (written as the owner, test only): recognized 3; pending 5; approved 7; reversed 2; settled 6.
-- The member's earlier legacy entries (from ordinary activity in this test) stay as they are.
create temp table c56_legacy as
select coalesce(sum(l.points) filter (where l.reverses is null and sim.award_state(l.id) in ('recognized', 'approved')), 0)::int as confirmed,
       coalesce(sum(l.points) filter (where l.reverses is null and sim.award_state(l.id) = 'pending_review'), 0)::int as pending
from sim.points_ledger l where l.member_id = pg_temp.u('0002');
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
values (pg_temp.u('0002'), 'like', 3, false, 'recognized', 'gam2-v1', 'c56:l1'),
       (pg_temp.u('0002'), 'comment', 5, true, 'pending_review', 'gam2-v1', 'c56:l2'),
       (pg_temp.u('0002'), 'comment', 7, true, 'pending_review', 'gam2-v1', 'c56:l3'),
       (pg_temp.u('0002'), 'like', 2, false, 'recognized', 'gam2-v1', 'c56:l4'),
       (pg_temp.u('0002'), 'comment', 6, true, 'pending_review', 'gam2-v1', 'c56:l5');
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses)
select pg_temp.u('0002'), l.action, x.pts, l.redeemable, x.st, 'gam2-v1', 'c56:d:' || x.k, l.id
from (values ('c56:l3', 0, 'approved', 1), ('c56:l4', -2, 'reversal', 2), ('c56:l5', 0, 'approved', 3)) x(src, pts, st, k)
join sim.points_ledger l on l.source_key = x.src;
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses)
select pg_temp.u('0002'), l.action, -6, true, 'settled', 'gam2-v1', 'c56:settle', l.id from sim.points_ledger l where l.source_key = 'c56:l5';
do $$
declare b jsonb; s jsonb; act jsonb; r jsonb; legacy_before jsonb;
begin
  legacy_before := (select jsonb_agg(to_jsonb(l) order by l.id) from sim.points_ledger l where l.member_id = pg_temp.u('0002'));
  b := pg_temp.call('0002', 'select public.app_points_balance()');
  s := pg_temp.call('0002', 'select public.app_loyalty_summary()');
  if (b ->> 'available')::boolean is not true
     or (b ->> 'balance')::int <> (select confirmed from c56_legacy) + 10 + (s #>> '{points,available}')::int
     or (b ->> 'pending')::int <> (select pending from c56_legacy) + 5 + (s #>> '{points,pending}')::int
     or (b ->> 'redeemable')::boolean or b ->> 'valuation' <> 'none' or b ->> 'currency' <> 'connection_points'
     or b #>> '{sources,0,source}' <> 'gam2-v1' or (b #>> '{sources,0,confirmed}')::int <> (select confirmed from c56_legacy) + 10 or (b #>> '{sources,0,settled_simulated}')::int <> 6
     or b #>> '{sources,1,source}' <> 'clique_loyalty' or b #>> '{sources,1,financial_eligibility}' <> 'simulated_not_redeemable'
     or b #>> '{sources,1,rule_versions}' !~ 'loyalty-v0' or b #>> '{sources,0,rule_versions}' !~ 'gam2-v1' then
    raise exception 'FAIL: clique loyalty: the one balance: % (summary %)', b, s -> 'points';
  end if;
  act := pg_temp.call('0002', 'select public.app_points_activity(null, 200)');
  if (select sum((x ->> 'points')::int) filter (where (x ->> 'counts_in_balance')::boolean) from jsonb_array_elements(act) x) <> (b ->> 'balance')::int
     or not exists (select 1 from jsonb_array_elements(act) x where x ->> 'source' = 'gam2-v1' and x ->> 'explanation_key' = 'points_settled_simulated')
     or exists (select 1 from jsonb_array_elements(act) x where x ->> 'explanation_key' is null or x ->> 'rule_version' is null
                or x ->> 'funding_class' is null or x ->> 'financial_eligibility' is null) then
    raise exception 'FAIL: clique loyalty: Points activity does not explain the balance';
  end if;
  r := sim.loyalty_reconcile();
  if (r ->> 'ok')::boolean is not true or (r ->> 'displayed_total')::bigint <> (r ->> 'legacy_total')::bigint + (r ->> 'loyalty_total')::bigint then
    raise exception 'FAIL: clique loyalty: reconciliation: %', r;
  end if;
  if (pg_temp.call('0001', 'select public.app_founder_loyalty_reconciliation()') ->> 'ok')::boolean is not true
     or pg_temp.call('0002', 'select public.app_founder_loyalty_reconciliation()') ->> 'error' is null then
    raise exception 'FAIL: clique loyalty: the founder reconciliation';
  end if;
  -- An award can't be issued twice, and a key in both ledgers is caught.
  begin
    insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key)
    select member_id, award_id, component, status, points, config_version, source_key || ':again' from sim.loyalty_ledger
    where reverses is null and member_id = pg_temp.u('0002') limit 1;
    raise exception 'FAIL: clique loyalty: an award component was issued twice';
  exception when unique_violation then null;
  end;
  begin
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
    select pg_temp.u('0002'), 'like', 1, false, 'recognized', 'gam2-v1', source_key from sim.loyalty_ledger limit 1;
    r := sim.loyalty_reconcile();
    if (r ->> 'ok')::boolean or r -> 'failures' -> 0 ->> 'check' <> 'source_keys' then
      raise exception 'FAIL: clique loyalty: reconciliation missed a key in both ledgers: %', r;
    end if;
    raise exception 'c56 undo';
  exception when raise_exception then
    if sqlerrm <> 'c56 undo' then raise; end if;
  end;
  if (select jsonb_agg(to_jsonb(l) order by l.id) from sim.points_ledger l where l.member_id = pg_temp.u('0002')) <> legacy_before then
    raise exception 'FAIL: clique loyalty: reading the balance changed the legacy ledger';
  end if;
  raise notice 'PASS: clique loyalty: one balance: legacy gam2-v1 confirmed (read only; pending and settled apart) plus loyalty confirmed, simulated and never redeemable, with each source''s rule versions, funding and eligibility; Points activity explains every entry and adds up to the balance; the reconciliation proves no double counting and catches a key in both ledgers; an award component cannot be issued twice';
end $$;

-- EB2 (06-LOYALTY-REWARDS.md Part 1, R8 to R11) is expressible as configuration (loyalty-eb2, not approved).
do $$
declare c sim.loyalty_configs; a jsonb := '[]'; w jsonb; r jsonb; bon jsonb := '[]';
begin
  select * into c from sim.loyalty_configs where version = 'loyalty-eb2';
  if c.approved or c.base_points <> 4 or c.base_cap_enabled or c.bonus_mechanism <> 'periodic_consistency' or c.bonus_period_days <> 7
     or c.periodic_bonus_intro <> 4 or c.periodic_bonus_boosted <> 10 or c.member_bonus_budget <> 100 or c.intro_credits <> 1 or c.boost_credits <> 4
     or c.member_absence_pause_periods <> 2 or c.member_absence_pause_window_periods <> 12 or c.max_earning_creators <> 25
     or c.replacement_cooldown_hours <> 336 or c.ordinary_limits_enabled then
    raise exception 'FAIL: clique loyalty: loyalty-eb2 is not EB2 or claims approval: %', to_jsonb(c);
  end if;
  perform pg_temp.use_config('loyalty-eb2');
  -- Weekly consistency bonus per creator: Connected (base only), Boost after 1 credited week (+4 a week), Boost Plus after 4 (+10).
  for wk in 0..5 loop
    w := pg_temp.burst('0022', '0126', wk, 3);
    a := a || w;
    bon := bon || to_jsonb(pg_temp.tot(w, 'bonus'));
  end loop;
  if bon <> '[0, 4, 4, 4, 10, 10]'::jsonb or pg_temp.tot(a, 'base') <> 72 or a -> 12 #>> '{boost,status}' <> 'boosted' then
    raise exception 'FAIL: clique loyalty: EB2 weekly bonus: % %', bon, a -> 12;
  end if;
  -- A creator going quiet costs nothing: weeks 0 and 1 enjoyed, week 2 silent, week 3 still 2 credits (Boost).
  perform pg_temp.burst('0022', '0127', 0, 2);
  perform pg_temp.burst('0022', '0127', 1, 2);
  r := pg_temp.burst('0022', '0127', 3, 1) -> 0;
  if (r #>> '{progress,credits}')::int <> 2 or r #>> '{boost,status}' <> 'introductory' or (r ->> 'bonus')::int <> 4 then
    raise exception 'FAIL: clique loyalty: EB2: a quiet creator cost progress: %', r;
  end if;
  -- A member who is away is paused: 5 weeks enjoyed, 3 weeks away from Splitpost while the creator posts, back as Boost Plus.
  for wk in 0..4 loop
    perform pg_temp.burst('0023', '0128', wk, 2);
  end loop;
  for wk in 5..7 loop
    perform pg_temp.burst('0023', '0128', wk, 2, 0);
  end loop;
  r := pg_temp.burst('0023', '0128', 8, 1) -> 0;
  if r #>> '{boost,status}' <> 'boosted' or (r ->> 'bonus')::int <> 10 or (r #>> '{progress,paused_periods}')::int <> 2 then
    raise exception 'FAIL: clique loyalty: EB2: time away cost progress: %', r;
  end if;
  -- The member bonus budget of 100 a week: 11 creators at Boost Plus pay 10 each until 100; base never stops.
  for wk in 0..3 loop
    for g in 131..141 loop
      perform pg_temp.burst('0024', lpad(g::text, 4, '0'), wk, 1);
    end loop;
  end loop;
  a := '[]';
  for g in 131..141 loop
    a := a || pg_temp.burst('0024', lpad(g::text, 4, '0'), 4, 1);
  end loop;
  if pg_temp.tot(a, 'bonus') <> 100 or pg_temp.tot(a, 'base') <> 44 or a -> 10 ->> 'explanation_key' <> 'bonus_used_up_still_earning_base'
     or (a -> 10 ->> 'base')::int <> 4 then
    raise exception 'FAIL: clique loyalty: EB2 bonus budget: %', a;
  end if;
  perform pg_temp.use_config('loyalty-v0');
  raise notice 'PASS: clique loyalty: EB2 is expressible and not approved: base 4 uncapped; +4 a week at Boost (1 credited week), +10 at Boost Plus (4); a quiet creator costs nothing; a member away is paused; a 100 a week bonus budget while base continues';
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
  if exists (select 1 from jsonb_array_elements(pg_temp.call('0002', 'select public.app_points_activity(null, 200)')) x
             where x ->> 'source' = 'clique_loyalty' and x ->> 'creator' <> pg_temp.u('0101')::text) then
    raise exception 'FAIL: clique loyalty: the activity shows another member''s entries';
  end if;
  if pg_temp.call('0002', 'select public.app_founder_loyalty_overview()') ->> 'error' is null
     or pg_temp.call('0002', format('select to_jsonb(public.app_founder_loyalty_signal(%L, %L, null, null, %L))', 'other', pg_temp.u('0003'), 'not allowed')) ->> 'error' is null then
    raise exception 'FAIL: clique loyalty: a member reached a founder function';
  end if;
  r := pg_temp.call('0001', 'select public.app_founder_loyalty_overview(now() - interval ''1 year'', now() + interval ''1 day'')');
  if (r ->> 'switch_on')::boolean is not true or r #>> '{config,version}' <> 'loyalty-v0' or (r #>> '{config,approved}')::boolean
     or jsonb_array_length(r -> 'pending_review') < 1 or jsonb_array_length(r -> 'open_signals') <> 2 or (r #>> '{issued,base}')::int <= 0
     or (r #>> '{integrity_classes,legitimate_reciprocal}')::int < 1 or r -> 'pending_review' -> 0 -> 'integrity' ->> 'rule' is null then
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
