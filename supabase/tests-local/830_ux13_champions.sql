-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 — Engagement & Experience Update, S7 Community Champions
-- (20270126500000). One transaction, rolled back. Proves:
--   * switch: with community_champions off both member functions refuse (not_available) and the refresh does nothing;
--   * AC-7.3-1: the opt-in defaults to off and is the member's own choice;
--   * AC-7.3-2 and 3: counted are confirmed Clique (base) and Boost (bonus) points, approved qualified and
--     own-audience referral points under the current rules and issued feedback recognition points; not counted are
--     pending, rejected, reversed, held, earlier-rule and retired engagement points; a reversal drops out at the next
--     refresh;
--   * AC-7.3-4: sample, synthetic, official, team (founder, tester), restricted, held and under-review accounts are
--     never counted nor shown;
--   * AC-7.3-5: weekly (Monday to Sunday) and monthly periods in Toronto time (across DST), all-time from launch;
--     points count in the period they were confirmed;
--   * AC-7.3-6: the refresh never writes a ledger, redeemable or fan pool flag;
--   * the fraud safeguard: a week above the multiple of the member's median week is held until the founder releases it;
--   * P1 (AC-7.3-P1 to P6), each on the very next call, with stale totals rows deliberately present and NO refresh:
--     opt-out, block (both directions), unblock, restriction, the caller's own preference, account deletion through
--     the real deletion path (preference, totals and hold rows gone); direct table access refused for anon and
--     authenticated; only display name, position and points, positions recomputed without gaps; the response is
--     marked Cache-Control: no-store (AC-7.3-P7, database half).
--
--   F 01 founder  A 02  B 03  C 04  D 05  E 06 (viewer)  S 07 sample  Y 08 synthetic  O 09 official  R 10 restricted
--   H 11 big week  V 12 under loyalty review  T 13 tester  Z 14 account hold  N 15 never opted in
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d13700' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if m is null then
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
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
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
-- The ranking a member sees: [[position, name, points], ...] (or the error).
create function pg_temp.board(m text, period text default 'week') returns jsonb language plpgsql as $$
declare r jsonb := pg_temp.q(m, format('select public.app_champions(%L)', period));
begin
  if r ? 'error' then return r; end if;
  return coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::bigint) order by (x ->> 'position')::int)
                   from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb);
end $$;
-- One loyalty entry (an award and its ledger row); returns the ledger id.
create function pg_temp.loy(m text, p_component text, p_status text, p_points int, at timestamptz) returns bigint language plpgsql as $$
declare a bigint; l bigint;
begin
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), at,
          case when p_status = 'pending_review' then 'pending_review' else 'issued' end,
          case when p_status = 'pending_review' then 'pending_review' end, p_points, 0, 'loyalty-eb2',
          case when p_status = 'pending_review' then 'suspicious' else 'legitimate_high_volume' end,
          case when p_status = 'pending_review' then at + interval '7 days' end)
  returning id into a;
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, p_component, p_status, p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), at)
  returning id into l;
  return l;
end $$;
-- A later decision on a loyalty entry (approved 0, rejected or reversal negative).
create function pg_temp.loy_then(e bigint, p_status text, at timestamptz) returns void language sql as $$
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, reverses, reason, actor, created_at)
  select l.member_id, l.award_id, l.component, p_status, case when p_status = 'approved' then 0 else -l.points end, l.config_version,
         'loyalty:test:' || gen_random_uuid(), l.id, 'test decision', 'engine', at
  from sim.loyalty_ledger l where l.id = e;
$$;
-- One points_ledger entry; returns its id.
create function pg_temp.pts(m text, p_action text, p_points int, p_status text, p_economy boolean, at timestamptz) returns bigint language sql as $$
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u(m), p_action, p_points, p_action = 'qualified_referral', p_status, 'gam2-v1', 'test:' || gen_random_uuid(), p_economy, at)
  returning id;
$$;
create function pg_temp.pts_then(e bigint, p_status text, at timestamptz) returns void language sql as $$
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses, economy, created_at)
  select l.member_id, l.action, case when p_status = 'approved' then 0 else -l.points end, l.redeemable, p_status, l.rule_version,
         'test:' || gen_random_uuid(), l.id, l.economy, at
  from sim.points_ledger l where l.id = e;
$$;
create function pg_temp.ledgers() returns text language sql as $$
  select (select count(*) || md5(coalesce(string_agg(id || status || points || redeemable || economy, ',' order by id), '')) from sim.points_ledger)
      || '|' || (select count(*) || md5(coalesce(string_agg(id || status || points || financial_eligibility, ',' order by id), '')) from sim.loyalty_ledger)
      || '|' || (select count(*) from sim.settlement_entries) || '|' || (select count(*) from sim.award_holds);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'ux13c-' || n || '@example.test', now() - interval '300 days', '{}'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) n;
reset role;
update public.profiles p set username = 'champ_' || right(p.id::text, 2),
  display_name = case right(p.id::text, 2) when '02' then 'Adaeze N.' when '03' then 'Marcus H.' when '04' then 'Priya S.'
                                            when '05' then 'Tomás R.' when '06' then 'Ezra V.' when '11' then 'Hannah K.'
                                            else 'Member ' || right(p.id::text, 2) end
where p.id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('ux13-champions-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ux13-champions-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ux13-champions-test')
from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '14', '15']) n;
select ops.grant_member_access(pg_temp.u('13'), 'tester', 'ux13-champions-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) n
on conflict do nothing;
select ops.set_policy_requirements(c, null, null, null, null, 'ux13 champions test: none required') from unnest(array['fan', 'founder', 'tester']) c;
-- Since 20270129550000 (founder decision Dec 18, 2026) Champions shows, and answers, only members who accepted a privacy
-- notice version the founder approved for the leaderboard (tested in 995). Every member here accepted the version
-- approved for this test, so every case below reads as before; every total below is a multiple of 10, so the rounding
-- of other members' points (also 20270129550000) changes none of them.
do $$
begin
  if to_regprocedure('ops.set_champions_privacy_versions(text, text[], text)') is not null then
    perform ops.set_champions_privacy_versions('founder:ux13c', array['1.6-interim'], 'ux13 champions test: the approved notice');
    insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
    select pg_temp.u(n), 'privacy', '1.6-interim', 'ux13c-test', now(), 'in_app'
    from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) n;
  end if;
end $$;

-- ===========================================================================
-- Points, all confirmed now (this Toronto week and month) unless stated.
do $$
declare e bigint;
begin
  -- A: Clique 40 and Boost 20 recognized, 20 approved after review = 80. Not counted: pending 100, 30 reversed, 25 rejected.
  perform pg_temp.loy('02', 'base', 'recognized', 40, now());
  perform pg_temp.loy('02', 'bonus', 'recognized', 20, now());
  e := pg_temp.loy('02', 'base', 'pending_review', 20, now() - interval '1 minute'); perform pg_temp.loy_then(e, 'approved', now());
  perform pg_temp.loy('02', 'base', 'pending_review', 100, now());
  e := pg_temp.loy('02', 'base', 'recognized', 30, now()); perform pg_temp.loy_then(e, 'reversal', now());
  e := pg_temp.loy('02', 'base', 'pending_review', 25, now()); perform pg_temp.loy_then(e, 'rejected', now());
  -- B: qualified referral approved 10, own-audience 10, feedback recognition 50 = 70. Not counted: a pending referral,
  -- an earlier-rule referral (economy false), a retired engagement action, a held award, a rejected referral.
  e := pg_temp.pts('03', 'qualified_referral', 10, 'pending_review', true, now()); perform pg_temp.pts_then(e, 'approved', now());
  perform pg_temp.pts('03', 'own_audience_referral', 10, 'recognized', true, now());
  perform pg_temp.pts('03', 'feedback_recognition', 50, 'recognized', false, now());
  perform pg_temp.pts('03', 'qualified_referral', 10, 'pending_review', true, now());
  e := pg_temp.pts('03', 'qualified_referral', 100, 'pending_review', false, now()); perform pg_temp.pts_then(e, 'approved', now());
  perform pg_temp.pts('03', 'meaningful_comment', 3, 'recognized', false, now());
  e := pg_temp.pts('03', 'own_audience_referral', 10, 'recognized', true, now());
  insert into sim.award_holds (award_id, reason, placed_by) values (e, 'test fraud hold', 'test');
  e := pg_temp.pts('03', 'qualified_referral', 10, 'pending_review', true, now()); perform pg_temp.pts_then(e, 'rejected', now());
  -- Since 20270130100000 (founder decision Dec 18, 2026) referral points count on no leaderboard board (tested below and
  -- in 9991): B's 20 approved referral points leave every board, so B also earns 20 Clique points and the cases below read
  -- as before.
  if to_regclass('sim.champions_source_categories') is not null then
    perform pg_temp.loy('03', 'base', 'recognized', 20, now());
  end if;
  -- C: 60 now, 15 a week ago (all-time and maybe this month, never this week), 500 before launch (never).
  perform pg_temp.loy('04', 'base', 'recognized', 60, now());
  perform pg_temp.loy('04', 'base', 'recognized', 15, now() - interval '7 days');
  perform pg_temp.loy('04', 'base', 'recognized', 500, now() - interval '300 days');
  -- D 50, E 30.
  perform pg_temp.loy('05', 'base', 'recognized', 50, now());
  perform pg_temp.loy('06', 'base', 'recognized', 30, now());
  -- Excluded accounts, each with more points than anyone shown.
  perform pg_temp.loy('07', 'base', 'recognized', 90, now());
  perform pg_temp.loy('08', 'base', 'recognized', 95, now());
  perform pg_temp.loy('09', 'base', 'recognized', 85, now());
  perform pg_temp.loy('10', 'base', 'recognized', 75, now());
  perform pg_temp.loy('12', 'base', 'recognized', 65, now());
  perform pg_temp.loy('13', 'base', 'recognized', 66, now());
  perform pg_temp.loy('14', 'base', 'recognized', 67, now());
  perform pg_temp.loy('15', 'base', 'recognized', 999, now());
  -- H: 8 a week for four weeks, then 100 this week (above 3 x the median of 8).
  perform pg_temp.loy('11', 'base', 'recognized', 8, now() - make_interval(days => 7 * k)) from generate_series(1, 4) k;
  perform pg_temp.loy('11', 'base', 'recognized', 100, now());
end $$;
-- The excluded accounts (marked after their points were recorded, as when an account changes later).
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) values (pg_temp.u('07'), 'sample_creator', 'int.food', 'Sample', 'test');
insert into ops.synthetic_accounts (user_id, run_label) values (pg_temp.u('08'), 'ux13 champions test');
delete from social.official_account;
insert into social.official_account (user_id, set_up_by) values (pg_temp.u('09'), 'test');
insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('10'), 'restriction', 'spam', now() + interval '7 days');
insert into sim.loyalty_review_signals (kind, member_id, source) values ('automation', pg_temp.u('12'), 'ux13 test');
insert into sim.financial_holds (member_id, scope, reason, justification, member_message, placed_by)
values (pg_temp.u('14'), 'account', 'test hold', 'A test account hold for review.', 'Your account is under review.', 'test');
update sim.champions_settings set launched_on = (now() at time zone 'America/Toronto')::date - 200 where id;

-- ===========================================================================
-- 1. Switch off: refused, nothing done.
do $$
begin
  perform pg_temp.ok((select enabled from ops.feature_switches where feature = 'community_champions') is false, 'community_champions starts off');
  perform pg_temp.ok(pg_temp.q('06', 'select public.app_champions(''week'')') ->> 'error' = 'not_available', 'app_champions refused while off');
  perform pg_temp.ok(pg_temp.q('06', 'select public.app_champions_set_show(true)') ->> 'error' = 'not_available', 'app_champions_set_show refused while off');
  perform pg_temp.ok(sim.champions_refresh() = '{"reason": "switch_off", "refreshed": false}'::jsonb, 'the refresh does nothing while off');
  perform pg_temp.ok(not exists (select 1 from sim.champions_totals) and not exists (select 1 from social.champion_preferences), 'nothing written while off');
  perform pg_temp.ok(pg_temp.q(null, 'select public.app_champions(''week'')') ? 'error' and pg_temp.q(null, 'select public.app_champions_set_show(true)') ? 'error',
                     'visitors cannot call either function');
  raise notice 'PASS: ux13 champions: with community_champions off both member functions refuse (not_available), visitors are refused, the refresh does nothing';
end $$;

-- ===========================================================================
-- 2. Periods (AC-7.3-5): Toronto weeks Monday to Sunday and calendar months, across the DST change.
do $$
begin
  perform pg_temp.ok(sim.champions_week_of('2027-03-01 04:30+00') = '2027-02-22', 'Sunday 23:30 Toronto (EST) belongs to the week of Monday Feb 22');
  perform pg_temp.ok(sim.champions_week_of('2027-03-01 05:30+00') = '2027-03-01', 'Monday 00:30 Toronto starts the week of Mar 1');
  perform pg_temp.ok(sim.champions_month_of('2027-03-01 04:30+00') = '2027-02-01', 'Feb 28 23:30 Toronto counts in February');
  perform pg_temp.ok(sim.champions_month_of('2027-03-01 05:30+00') = '2027-03-01', 'Mar 1 00:30 Toronto counts in March');
  perform pg_temp.ok(sim.champions_week_of('2027-03-15 03:59+00') = '2027-03-08', 'Sunday 23:59 Toronto (EDT, after DST) is still the week of Mar 8');
  perform pg_temp.ok(sim.champions_week_of('2027-03-15 04:00+00') = '2027-03-15', 'Monday 00:00 Toronto (EDT) starts the week of Mar 15');
  raise notice 'PASS: ux13 champions: weekly periods run Monday to Sunday and monthly by calendar month in Toronto time, across DST';
end $$;

-- ===========================================================================
-- 3. Opt-in and the refresh: counted categories, exclusions, the fraud hold.
select pg_temp.switch('community_champions', true);
do $$
declare
  before text := pg_temp.ledgers();
  r jsonb;
  n text;
begin
  -- AC-7.3-1: default off.
  r := pg_temp.q('06', 'select public.app_champions(''week'')');
  perform pg_temp.ok(r ->> 'show_in_champions' = 'false' and r -> 'me' = 'null'::jsonb, 'the opt-in defaults to off: ' || r::text);
  foreach n in array array['02', '03', '04', '05', '07', '08', '09', '10', '11', '12', '13', '14'] loop
    r := pg_temp.q(n, 'select public.app_champions_set_show(true)');
    perform pg_temp.ok(r = '{"show_in_champions": true}'::jsonb, 'member ' || n || ' opts in: ' || r::text);
  end loop;
  -- Nothing is shown before a refresh (no totals), whoever has opted in.
  perform pg_temp.ok(pg_temp.board('06') = '[]'::jsonb, 'nothing before the first refresh');

  r := sim.champions_refresh();
  perform pg_temp.ok((r ->> 'refreshed')::boolean and (r ->> 'weeks_held')::int = 1, 'the refresh ran and held one week: ' || r::text);
  -- AC-7.3-6: the refresh only reads the ledgers.
  perform pg_temp.ok(pg_temp.ledgers() = before, 'the refresh wrote no ledger row, redeemable or fan pool flag, hold or settlement');

  -- AC-7.3-2, 3, 4: exactly the counted points of the eligible, opted-in members.
  r := pg_temp.board('06');
  perform pg_temp.ok(r = '[[1, "Adaeze N.", 80], [2, "Marcus H.", 70], [3, "Priya S.", 60], [4, "Tomás R.", 50]]'::jsonb,
                     'this week: confirmed Clique, Boost, approved referrals and feedback recognition only; excluded accounts and the held week absent: ' || r::text);
  -- 20270130100000: approved referral points are counted by no board (founder decision Dec 18, 2026); before it they were.
  perform pg_temp.ok(exists (select 1 from sim.champions_counted_entries(now() - interval '1 day') x
                             where x.member_id = pg_temp.u('03') and x.category in ('qualified_referral', 'own_audience_referral'))
                     = (to_regclass('sim.champions_source_categories') is null),
                     'approved referral points count on the board exactly while 20270130100000 is not applied');
  perform pg_temp.ok((select points from sim.champions_totals where period = 'all' and member_id = pg_temp.u('04')) = 75,
                     'all-time from launch: C''s 15 from last week counts, the 500 from before launch does not');
  perform pg_temp.ok((select points from sim.champions_totals where period = 'month' and member_id = pg_temp.u('04'))
                     = 60 + case when sim.champions_month_of(now() - interval '7 days') = sim.champions_month_of(now()) then 15 else 0 end,
                     'this month: C''s points in the month they were confirmed');
  perform pg_temp.ok(not exists (select 1 from sim.champions_totals where member_id in
                       (select pg_temp.u(x) from unnest(array['07', '08', '09', '10', '12', '13', '14']) x)),
                     'sample, synthetic, official, restricted, under-review, tester and held accounts get no totals');
  perform pg_temp.ok((select points from sim.champions_totals where period = 'week' and member_id = pg_temp.u('15')) = 999,
                     'N, never opted in, has a total (numbers only) ...');
  perform pg_temp.ok(not (pg_temp.board('06') @> '[[1, "Member 15", 999]]'::jsonb), '... but is never shown');

  -- The fraud safeguard: H's week is held until the founder releases it.
  perform pg_temp.ok((select decision is null and points = 100 and median_points = 8 from sim.champions_week_holds where member_id = pg_temp.u('11')),
                     'H''s week of 100 (median 8) is held');
  perform pg_temp.ok(not exists (select 1 from sim.champions_totals where member_id = pg_temp.u('11') and period = 'week')
                     and (select points from sim.champions_totals where member_id = pg_temp.u('11') and period = 'all') = 32
                     and coalesce((select points from sim.champions_totals where member_id = pg_temp.u('11') and period = 'month'), 0)
                         = 8 * (select count(*) from generate_series(1, 4) k
                                where sim.champions_month_of(now() - make_interval(days => 7 * k)) = sim.champions_month_of(now())),
                     'the held week appears nowhere: not this week, month or all time (only the earlier weeks count)');
  begin
    perform sim.champions_review_week(pg_temp.u('11'), sim.champions_week_of(now()), true, '', 'x');
    raise exception 'FAIL: a review without an actor and a reason was accepted';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'invalid_request', 'a review needs an actor and a reason: ' || sqlerrm);
  end;
  perform sim.champions_review_week(pg_temp.u('11'), sim.champions_week_of(now()), true, 'founder:test', 'Checked: a real busy week.');
  perform sim.champions_refresh();
  r := pg_temp.board('06');
  perform pg_temp.ok(r -> 0 = '[1, "Hannah K.", 100]'::jsonb, 'once released, the week appears at the next refresh: ' || r::text);
  perform pg_temp.ok((select count(*) from sim.champions_week_holds) = 1, 'a released week is not held again');

  -- A reversal drops out at the next refresh.
  perform pg_temp.loy_then((select l.id from sim.loyalty_ledger l where l.member_id = pg_temp.u('05') and l.reverses is null), 'reversal', now());
  perform sim.champions_refresh();
  perform pg_temp.ok(not (pg_temp.board('06') @> '[[5, "Tomás R.", 50]]'::jsonb) and not exists (select 1 from sim.champions_totals where member_id = pg_temp.u('05')),
                     'D''s reversed points dropped out at the next refresh');
  -- D earns again (for the privacy cases below).
  perform pg_temp.loy('05', 'base', 'recognized', 50, now());
  perform sim.champions_refresh();
  perform pg_temp.ok(pg_temp.board('06') = '[[1, "Hannah K.", 100], [2, "Adaeze N.", 80], [3, "Marcus H.", 70], [4, "Priya S.", 60], [5, "Tomás R.", 50]]'::jsonb,
                     'the board before the privacy cases');
  raise notice 'PASS: ux13 champions: opt-in defaults to off; counted are confirmed Clique and Boost, approved current-rule referrals (qualified and own-audience) and issued feedback recognition, in the Toronto week, month and all-time since launch; pending, rejected, reversed, held, earlier-rule and retired engagement points never count and reversals drop out at the next refresh; sample, synthetic, official, team, restricted, under-review and held accounts never appear; the refresh only reads the ledgers; a week far above the median is held until released';
end $$;

-- ===========================================================================
-- 4. P1: immediate privacy, every case on the very next call, NO refresh, stale totals deliberately present.
--    Stale rows: a sample account and a never-opted-in member with big totals this week.
insert into sim.champions_totals (period, period_start, member_id, points)
values ('week', sim.champions_week_of(now()), pg_temp.u('07'), 5000)
on conflict (period, period_start, member_id) do update set points = excluded.points;
update sim.champions_totals set points = 4000 where period = 'week' and member_id = pg_temp.u('15');
do $$
declare
  full_ jsonb := '[[1, "Hannah K.", 100], [2, "Adaeze N.", 80], [3, "Marcus H.", 70], [4, "Priya S.", 60], [5, "Tomás R.", 50]]';
  r jsonb;
begin
  perform pg_temp.ok(pg_temp.board('06') = full_, 'stale rows for a sample account and a member who never opted in are never shown');

  -- AC-7.3-P1: opt-out.
  perform pg_temp.q('05', 'select public.app_champions_set_show(false)');
  perform pg_temp.ok(pg_temp.board('06') = '[[1, "Hannah K.", 100], [2, "Adaeze N.", 80], [3, "Marcus H.", 70], [4, "Priya S.", 60]]'::jsonb,
                     'P1: D opted out and is gone on the very next call');
  perform pg_temp.ok(pg_temp.board('02') = pg_temp.board('06') and pg_temp.board('05') = pg_temp.board('06'), 'P1: for every member, D included');
  perform pg_temp.ok(pg_temp.q('05', 'select public.app_champions(''week'')') -> 'me' = 'null'::jsonb, 'P1: D''s own position is gone too');
  perform pg_temp.q('05', 'select public.app_champions_set_show(true)');
  perform pg_temp.ok(pg_temp.board('06') = full_, 'opting back in shows D on the next call');

  -- AC-7.3-P2: A blocks C. Positions close up: no gap reveals the block.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('04'));
  perform pg_temp.ok(pg_temp.board('02') = '[[1, "Hannah K.", 100], [2, "Adaeze N.", 80], [3, "Marcus H.", 70], [4, "Tomás R.", 50]]'::jsonb,
                     'P2: the blocker no longer sees C, and D moves up to 4 (no gap): ' || pg_temp.board('02')::text);
  perform pg_temp.ok(pg_temp.board('04') = '[[1, "Hannah K.", 100], [2, "Marcus H.", 70], [3, "Priya S.", 60], [4, "Tomás R.", 50]]'::jsonb,
                     'P2: the blocked member no longer sees A, and their own position closes up: ' || pg_temp.board('04')::text);
  perform pg_temp.ok(pg_temp.q('04', 'select public.app_champions(''week'')') -> 'me' = '{"points": 60, "position": 3}'::jsonb, 'P2: C''s own position, over what C may see');
  perform pg_temp.ok(pg_temp.board('06') = full_, 'P2: a third member still sees both');
  perform pg_temp.ok(pg_temp.board('02', 'all')::text !~ 'Priya' and pg_temp.board('04', 'month')::text !~ 'Adaeze', 'P2: in every period');

  -- AC-7.3-P3: unblock: visibility returns on the next call, without a refresh.
  delete from social.blocks where blocker_id = pg_temp.u('02') and blocked_id = pg_temp.u('04');
  perform pg_temp.ok(pg_temp.board('02') = full_ and pg_temp.board('04') = full_, 'P3: after the unblock both see each other again on the next call');

  -- Restriction (account status), live.
  insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('03'), 'restriction', 'spam', now() + interval '3 days');
  perform pg_temp.ok(pg_temp.board('06') = '[[1, "Hannah K.", 100], [2, "Adaeze N.", 80], [3, "Priya S.", 60], [4, "Tomás R.", 50]]'::jsonb,
                     'a restricted member is gone on the next call, ranks closed up');
  insert into ops.enforcement_lifts (enforcement_id, actor_id, via, note)
  select e.id, pg_temp.u('01'), 'moderator', 'test lift' from ops.enforcements e where e.member_id = pg_temp.u('03');
  perform pg_temp.ok(pg_temp.board('06') = full_, 'once the restriction is lifted, B is back on the next call');
  -- Held for review (an account hold), live.
  insert into sim.financial_holds (member_id, scope, reason, justification, member_message, placed_by)
  values (pg_temp.u('02'), 'account', 'test hold', 'A test account hold for review.', 'Your account is under review.', 'test');
  perform pg_temp.ok(pg_temp.board('06')::text !~ 'Adaeze', 'a member held for review is gone on the next call');
  insert into sim.financial_hold_releases (hold_id, reason, released_by)
  select h.id, 'test release', 'test' from sim.financial_holds h where h.member_id = pg_temp.u('02');
  -- A live account is required.
  update ops.member_access set status = 'revoked', revoked_at = now() where user_id = pg_temp.u('03');
  perform pg_temp.ok(pg_temp.board('06')::text !~ 'Marcus' and pg_temp.board('06')::text ~ 'Adaeze', 'without a live account B is gone; A is back after the release');
  update ops.member_access set status = 'active', revoked_at = null where user_id = pg_temp.u('03');
  perform pg_temp.ok(pg_temp.board('06') = full_, 'all back');

  -- The caller's own preference: E appears only once opted in, and leaves at once.
  r := pg_temp.q('06', 'select public.app_champions_set_show(true)');
  r := pg_temp.q('06', 'select public.app_champions(''week'')');
  perform pg_temp.ok(r -> 'me' = '{"points": 30, "position": 6}'::jsonb and r ->> 'show_in_champions' = 'true', 'E opted in: their own position: ' || r::text);
  perform pg_temp.ok(pg_temp.board('02') -> 5 = '[6, "Ezra V.", 30]'::jsonb, 'and others see E');
  perform pg_temp.q('06', 'select public.app_champions_set_show(false)');
  r := pg_temp.q('06', 'select public.app_champions(''week'')');
  perform pg_temp.ok(r -> 'me' = 'null'::jsonb and r ->> 'show_in_champions' = 'false' and pg_temp.board('02') = full_, 'E opted out: gone for everyone at once');
  -- A restricted caller sees nobody.
  perform pg_temp.ok(pg_temp.board('10') = '[]'::jsonb, 'a restricted caller is shown no ranking');

  -- AC-7.3-P6: display name, position and points only.
  r := pg_temp.q('06', 'select public.app_champions(''week'')');
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r) k) = array['me', 'period', 'rows', 'show_in_champions'], 'top level: period, the caller''s own preference and position, rows');
  perform pg_temp.ok((select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['display_name', 'points', 'position'])
                      from jsonb_array_elements(r -> 'rows') x), 'each row: display name, position and points only');
  perform pg_temp.ok(r::text !~ '0000d137|champ_|username|member_id|cents|referral', 'no id, username, link, amount or referral detail');
  perform pg_temp.ok((select array_agg((x ->> 'position')::int order by (x ->> 'position')::int) from jsonb_array_elements(r -> 'rows') x) = array[1, 2, 3, 4, 5],
                     'positions run 1..n with no gap');
  perform pg_temp.ok(pg_temp.q('06', 'select public.app_champions(''year'')') ->> 'error' = 'invalid_request'
                     and pg_temp.q('06', 'select public.app_champions(null)') ->> 'error' = 'invalid_request'
                     and pg_temp.q('06', 'select public.app_champions_set_show(null)') ->> 'error' = 'invalid_request', 'bad arguments refused');

  -- AC-7.3-P5: no direct access to the tables, for members or visitors.
  perform pg_temp.ok(pg_temp.q('06', 'select to_jsonb(count(*)) from sim.champions_totals') ->> 'error' ~ 'permission denied', 'a member cannot select the totals');
  perform pg_temp.ok(pg_temp.q(null, 'select to_jsonb(count(*)) from sim.champions_totals') ->> 'error' ~ 'permission denied', 'a visitor cannot select the totals');
  perform pg_temp.ok(pg_temp.q('06', 'select to_jsonb(count(*)) from social.champion_preferences') ->> 'error' ~ 'permission denied', 'a member cannot select the preferences');
  perform pg_temp.ok(pg_temp.q(null, 'select to_jsonb(count(*)) from social.champion_preferences') ->> 'error' ~ 'permission denied', 'a visitor cannot select the preferences');
  perform pg_temp.ok(pg_temp.q('01', 'select to_jsonb(count(*)) from sim.champions_week_holds') ? 'error'
                     and pg_temp.q('01', 'select to_jsonb(count(*)) from sim.champions_settings') ? 'error', 'nor the holds or settings, even the founder');
  perform pg_temp.ok(pg_temp.q('06', 'select to_jsonb(sim.champions_refresh())') ? 'error'
                     and pg_temp.q('01', format('select to_jsonb(sim.champions_review_week(%L, current_date, true, ''x'', ''xyz''))', pg_temp.u('11'))) ? 'error'
                     and pg_temp.q('06', 'select to_jsonb(count(*)) from sim.champions_counted_entries(now())') ? 'error',
                     'members cannot refresh, review or read the counted entries');
  perform pg_temp.ok(not exists (select 1 from unnest(array['sim.champions_totals', 'social.champion_preferences', 'sim.champions_week_holds', 'sim.champions_settings']) t
                                 where not (select relrowsecurity from pg_class where oid = t::regclass)
                                    or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE')
                                    or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')),
                     'row-level security on, no grant to anon or authenticated, on every table');
  raise notice 'PASS: ux13 champions (P1): opt-out, block, blocked-by, unblock, restriction, account hold, live account and the caller''s own choice each take effect on the very next call with stale totals present and no refresh; positions close up with no gap; only display name, position and points; direct access to every table refused for members and visitors';
end $$;

-- AC-7.3-P7 (database half): the response carries Cache-Control: no-store.
select set_config('response.headers', '', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('06'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_champions('week');
reset role;
do $$
begin
  perform pg_temp.ok(current_setting('response.headers', true)::jsonb = '[{"Cache-Control": "no-store"}]'::jsonb,
                     'the function sets Cache-Control: no-store for PostgREST: ' || coalesce(current_setting('response.headers', true), 'null'));
  raise notice 'PASS: ux13 champions: every response is marked Cache-Control: no-store';
end $$;

-- ===========================================================================
-- 5. AC-7.3-P4: account deletion through the real path removes the preference, totals and hold rows in the same
--    transaction; the member is never returned.
do $$
declare
  req bigint;
  r jsonb;
begin
  -- H (with a decided hold row) asks for deletion; the founder deletes the account.
  insert into ops.member_requests (member_id, kind) values (pg_temp.u('11'), 'deletion') returning id into req;
  perform pg_temp.ok(exists (select 1 from sim.champions_week_holds where member_id = pg_temp.u('11'))
                     and exists (select 1 from sim.champions_totals where member_id = pg_temp.u('11'))
                     and exists (select 1 from social.champion_preferences where member_id = pg_temp.u('11')), 'H has a preference, totals and a hold row');
  r := pg_temp.q('01', format('select public.app_founder_delete_member(%s, %L)', req, 'champ_11'));
  perform pg_temp.ok(not (r ? 'error'), 'the founder deleted the account: ' || r::text);
  perform pg_temp.ok(not exists (select 1 from social.champion_preferences where member_id = pg_temp.u('11'))
                     and not exists (select 1 from sim.champions_totals where member_id = pg_temp.u('11'))
                     and not exists (select 1 from sim.champions_week_holds where member_id = pg_temp.u('11')),
                     'P4: the preference, totals and hold rows are gone in the deletion transaction');
  perform pg_temp.ok(pg_temp.board('06') = '[[1, "Adaeze N.", 80], [2, "Marcus H.", 70], [3, "Priya S.", 60], [4, "Tomás R.", 50]]'::jsonb,
                     'P4: never returned, ranks closed up: ' || pg_temp.board('06')::text);
  perform pg_temp.ok(pg_temp.board('06', 'all')::text !~ 'Hannah', 'P4: in no period');
  raise notice 'PASS: ux13 champions (P4): account deletion (app_founder_delete_member) removes the preference, totals and hold rows in the same transaction, and the member is never returned';
end $$;

-- Switching off again hides everything at once.
select pg_temp.switch('community_champions', false);
do $$
begin
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_champions(''week'')') ->> 'error' = 'not_available', 'off again: refused');
  raise notice 'PASS: ux13 champions: switching community_champions off refuses on the next call';
end $$;

rollback;
