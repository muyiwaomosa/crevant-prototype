-- TEST ONLY (throwaway databases). SP-PRODUCT-005I revised (20270130000000): the revised Connection Points engine,
-- behind live_points (engine 'revised', the default). One transaction, rolled back at the end. Qualified views are
-- written straight into sim.reading_qualifications with a server time in the past (as 998 does); the engine's trigger
-- awards them. Days are counted from t0, 400 days ago at 15:00 UTC (10:00 in Toronto).
--
-- Proves:
--   0. the migration: live_points off, the revised defaults (1 CP; 1 / 1.5 / 2 / 2.5 / 3.75x at 1 / 2 / 4 / 8 / 12
--      active months; 3 days in a rolling 30-day period; 14-day rejoin cooldown; qualification 500 in each member's
--      first 60 days; review thresholds on, ceilings off), points exact to thousandths (never rounded), nothing
--      recorded, nothing member reachable but the two My Split views (behind split_journey);
--   A. switch off: loyalty-eb2-a exactly as before (4 CP, component base, nothing for the creator, no revised record);
--      the pair's earlier Clique awards count as relationship history once the switch is on; engagement in the 14
--      days after rejoining a Clique counts toward no active month;
--   B. switch on: 1 CP to the viewer and 1 CP to the creator (supporter and creator rows) times the relationship
--      multiplier by active months: 1, 1.5, 1.5, 2, (a month missed: paused, never erased) 2, 2, 2, 2.5 x4, 3.75;
--      no Boost; duplicates and replays add nothing; both awards in the one balance and the activity; the adaptive
--      rule for infrequent posters (a creator publishing on 2 days of a period: engagement on both days credits it);
--   C. reactions at every multiplier: the creator side 50/50 between the reaction author (reaction_author_share) and
--      the original creator (reaction_original_share), the multiplier from the viewer's relationship with the
--      reaction author; original voluntarily deleted or its account deleted: 100% to the author; removed by moderation:
--      the original's half withheld; restored: 50/50 for later awards only; a new relationship: 1x; exact thousandths
--      (1.875 = 1875 thousandths, never rounded);
--   D. referral: exactly 10 CP once, never multiplied;
--   E. fraud and reversal: a confirmed finding earns nothing; the founder's reversal reverses every linked row and the
--      reversed engagement no longer counts toward the relationship;
--   F. the closed cluster rule: a group of five that all view each other, and three that view each other and an
--      outside creator, are flagged and every further award either side of them is held (the view ring rule sees
--      neither); a genuine small friend group that mostly engages outside is not; holds are never released by their
--      due date; only the founder clears a flag (no automatic release or reversal); the founder's release and decline;
--      the risk report's flags and false-positive rate;
--   G. issuance controls in qualified engagements (never CP): review thresholds alert and hold nothing; emergency
--      ceilings refuse and record nothing (pair, viewer, platform);
--   H. the member views: app_my_connections, app_my_qualification, points by source, leaderboard category totals, the
--      pool simulation (research only);
--   I. the shadow reconciliation agrees with the live path (and finds a tampered row), sim.loyalty_reconcile holds;
--      switching the engine off keeps every balance and returns to EB2 exactly.
--
--   00000a95 + 0001 founder; 0002..0032 members
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000a95' || n)::uuid $$;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
grant execute on function pg_temp.u(text) to authenticated;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: sp005 revised engine: %', what; end if;
end $$;

create temp table rv_t0 as
select (date_trunc('day', now() at time zone 'UTC') - interval '400 days' + interval '15 hours') at time zone 'UTC' as t0;
create function pg_temp.at(d numeric) returns timestamptz language sql stable as $$ select t0 + make_interval(secs => d * 86400) from rv_t0 $$;
create function pg_temp.join_clique(fan text, creator text, d numeric) returns void language sql as $$
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(d) - interval '1 hour')
  on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(d)) $$;
create function pg_temp.post(creator text, d numeric, body text default null) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at) values (pg_temp.u(creator), coalesce(body, 'Revised ' || gen_random_uuid()::text), pg_temp.at(d)) returning id $$;
-- A reaction post by `author` on `original` on day d.
create function pg_temp.take(author text, original uuid, d numeric) returns uuid language plpgsql as $$
declare p uuid;
begin
  p := pg_temp.post(author, d);
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id, created_at)
  select p, pg_temp.u(author), o.id, o.author_id, pg_temp.at(d) from social.posts o where o.id = original;
  return p;
end $$;
-- A server-confirmed qualified view on day d (the engine's trigger awards it); the award row.
create function pg_temp.view(m text, post uuid, d numeric) returns sim.loyalty_awards language plpgsql as $$
declare a sim.loyalty_awards;
begin
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select pg_temp.u(m), s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v3', 4000, 4000, pg_temp.at(d)
  from social.posts s where s.id = post;
  select * into a from sim.loyalty_awards x where x.member_id = pg_temp.u(m) and x.post_id = post;
  return a;
end $$;
-- A post by creator on day d, viewed by m an hour later.
create function pg_temp.pv(m text, creator text, d numeric) returns sim.loyalty_awards language sql as $$
  select pg_temp.view(m, pg_temp.post(creator, d), d + 1.0 / 24) $$;
-- Points of an award's issuance rows by component and member.
create function pg_temp.rows(aw bigint) returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(l.component || ':' || right(l.member_id::text, 4), l.points), '{}'::jsonb)
  from sim.loyalty_ledger l where l.award_id = aw and l.reverses is null $$;
create function pg_temp.sw(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f $$;
create function pg_temp.bal(n text) returns jsonb language sql stable as $$ select sim.loyalty_points_balance(pg_temp.u(n)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(g::text, 4, '0')), 'rv-' || g || '@example.test', now() - interval '420 days', '{}', now() - interval '420 days'
from generate_series(1, 32) g;
reset role;
update public.profiles p set username = 'rv_' || right(p.id::text, 4), display_name = 'Revised ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-00000a95%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.set_external_access('rv-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'rv-test');
select ops.grant_member_access(pg_temp.u(lpad(g::text, 4, '0')), 'fan', 'rv-test') from generate_series(2, 32) g;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(g::text, 4, '0')), 'adult-v1', 'test' from generate_series(1, 32) g on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'rv test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'rv test: none required');
update sim.reward_settings set paused = false where id;
-- As on Staging: clique_loyalty on (the handover is recorded), loyalty-eb2-a in force, reading-v3.
update ops.feature_switches set enabled = true where feature = 'clique_loyalty';
select ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'rv test: the approved EB2 copy in force');

\o
-- ---------------------------------------------------------------------------
-- 0. The migration.
do $$
declare s sim.loyalty_cp_settings := sim.loyalty_cp_settings_current(); r jsonb;
begin
  perform pg_temp.ok(not ops.feature_on('live_points') and not sim.loyalty_cp_in_force(), 'live_points is off');
  perform pg_temp.ok(s.engine = 'revised' and s.base_points = 1 and s.version = 1
                     and s.tier_names = array['New connection', 'Growing', 'Connected', 'Loyal', 'Deep connection']
                     and s.tier_start_months = array[1, 2, 4, 8, 12] and s.tier_multipliers = array[1, 1.5, 2, 2.5, 3.75]::numeric[]
                     and s.active_day_minimum = 3 and s.period_basis = 'rolling_30_days' and s.period_days = 30 and s.time_zone = 'America/Toronto'
                     and s.rejoin_cooldown_days = 14 and s.history_since is null and s.qualification_threshold = 500
                     and s.qualification_window_days = 60 and not s.qualify_within_window_only
                     and s.adaptive_infrequent and s.cluster_enabled and s.cluster_lookback_days = 14 and s.cluster_min_engagements = 20
                     and s.cluster_min_return = 3 and s.cluster_min_reciprocal = 0.6 and s.cluster_min_closure = 0.6
                     and s.ceiling_viewer_daily = 150 and s.ceiling_pair_daily = 50 and s.ceiling_platform_multiple = 3 and s.baseline_days = 28
                     and s.review_viewer_daily = 40 and s.review_pair_daily = 12 and s.review_creator_multiple = 3,
                     'the defaults: ' || to_jsonb(s)::text);
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_cp_awards) and not exists (select 1 from sim.loyalty_cp_setting_events),
                     'nothing is recorded by the migration');
  perform pg_temp.ok((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'points') = 'numeric'
                     and (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'sim.loyalty_awards'::regclass and attname = 'base_points') = 'numeric',
                     'points are exact numbers');
  foreach r in array array[
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_cp_settings'),
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_cp_awards'),
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_cp_setting_events'),
      pg_temp.call('0002', 'select ops.set_loyalty_cp_settings(''founder'', ''member try'', ''{"base_points": 5}'')'),
      pg_temp.call('0001', 'select ops.set_loyalty_cp_settings(''founder'', ''founder app try'', ''{"base_points": 5}'')'),
      pg_temp.call('0002', 'select sim.loyalty_cp_reconcile()'),
      pg_temp.call('0002', 'select sim.loyalty_cp_risk_report(28)'),
      pg_temp.call('0002', 'select sim.loyalty_cp_pool_simulation()'),
      pg_temp.call('0002', 'select sim.loyalty_cp_category_totals(pg_temp.u(''0002''))'),
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_cp_leaderboard_totals()'),
      pg_temp.call('0002', 'select sim.loyalty_cp_qualification(pg_temp.u(''0003''))'),
      pg_temp.call('0002', 'select sim.loyalty_cp_relationship(sim.loyalty_cp_settings_current(), pg_temp.u(''0002''), pg_temp.u(''0003''), now())')] loop
    perform pg_temp.ok(r ? 'error', 'a member reached a revised engine table or function: ' || r::text);
  end loop;
  -- The two member views exist and are behind split_journey (off).
  perform pg_temp.ok(pg_temp.call('0002', 'select public.app_my_connections()') ->> 'error' = 'not_available'
                     and pg_temp.call('0002', 'select public.app_my_qualification()') ->> 'error' = 'not_available', 'the member views are not behind split_journey');
  perform pg_temp.ok((select base_points from sim.loyalty_cp_settings) = 1, 'a member changed the configuration');
  -- Configuration: the founder's actor only; a delegate is refused; a bad change is refused.
  begin
    perform ops.set_loyalty_cp_settings('someone', 'not the founder', '{"base_points": 2}');
    raise exception 'FAIL: sp005 revised engine: an unknown actor changed the configuration';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'not_authorized', 'refusal: ' || sqlerrm);
  end;
  begin
    perform ops.set_loyalty_cp_settings('founder', 'falling multipliers', '{"tier_multipliers": [1, 2, 1.5, 2.5, 3.75]}');
    raise exception 'FAIL: sp005 revised engine: falling multipliers were accepted';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'invalid_request', 'falling multipliers: ' || sqlerrm);
  end;
  begin
    perform ops.set_loyalty_cp_settings('founder', 'an unknown key', '{"weekly_boost": 4}');
    raise exception 'FAIL: sp005 revised engine: an unknown setting was accepted';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'invalid_request', 'unknown setting: ' || sqlerrm);
  end;
  raise notice 'PASS: sp005 revised engine: 0 the migration: live_points off; defaults 1 CP, 1/1.5/2/2.5/3.75x at 1/2/4/8/12 active months, 3 days in rolling 30, rejoin cooldown 14, threshold 500 in 60 days, the founder-adopted Staging defaults (adaptive rule and closed cluster rule on; ceilings 150 a viewer, 50 a pair, 3x the platform average; alerts 40, 12, 3x a creator''s average); nothing recorded; members reach no revised table or function; the member views behind split_journey; configuration founder only, validated';
end $$;

-- ---------------------------------------------------------------------------
-- A. Switch off exactly as before; relationship history; the rejoin cooldown.
\o /dev/null
select pg_temp.join_clique('0009', '0003', -1);
select pg_temp.join_clique('0002', '0003', -1);
\o
create temp table rv_hist (k text primary key, award bigint);
do $$
declare a sim.loyalty_awards; d integer;
begin
  for d in 0..2 loop
    a := pg_temp.pv('0009', '0003', d + 0.1);
    perform pg_temp.ok(a.outcome = 'issued' and a.base_points = 4 and pg_temp.rows(a.id) ? 'base:0009' and not (pg_temp.rows(a.id) ? 'supporter:0009')
                       and not (a.detail ? 'connection_points'), format('switch off, day %s: %s %s', d, to_jsonb(a), pg_temp.rows(a.id)));
  end loop;
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_ledger where member_id = pg_temp.u('0003')), 'switch off: the creator earned');
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_cp_awards), 'switch off: a revised award was recorded');
  -- Never silently rounded: a fourth decimal is refused by the exact-points check (a row otherwise valid).
  begin
    insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key)
    select x.member_id, x.id, 'supporter', 'recognized', 1.0005, x.config_version, 'loyalty:' || x.id || ':supporter'
    from sim.loyalty_awards x where x.id = a.id;
    raise exception 'FAIL: sp005 revised engine: a fourth decimal was stored';
  exception when others then
    perform pg_temp.ok(sqlerrm ~ 'loyalty_ledger_points_exact', 'precision refusal: ' || sqlerrm);
  end;
  -- The switch on: the EB2 period counts as the pair's first active month (three days): 1.5x.
  perform pg_temp.sw('live_points', true);
  for d in 30..32 loop
    a := pg_temp.pv('0009', '0003', d + 0.1);
    perform pg_temp.ok(a.base_points = 1.5 and pg_temp.rows(a.id) = jsonb_build_object('supporter:0009', 1.5, 'creator:0003', 1.5)
                       and a.detail #>> '{connection_points,relationship}' = 'Growing' and (a.detail #>> '{connection_points,active_months}')::int = 2,
                       format('relationship history, day %s: %s %s', d, to_jsonb(a), pg_temp.rows(a.id)));
  end loop;
  raise notice 'PASS: sp005 revised engine: A switch off: EB2 exactly as before (4 CP, component base, nothing for the creator, no revised record); a fourth decimal is refused (exact thousandths, never rounded); switched on, the pair''s earlier Clique awards are relationship history (first month active: Growing, 1.5x for both)';
end $$;

-- The rejoin cooldown: 0009 leaves 0003's Clique on day 59 and rejoins on day 59.5; engagement on days 60 to 62 (in
-- the cooldown) earns but makes no active month; day 90 is then the third month (1.5x), not the fourth (2x).
\o /dev/null
update social.clique_members set removed_at = pg_temp.at(59), removal_reason = 'removed'
where fan_id = pg_temp.u('0009') and creator_id = pg_temp.u('0003') and removed_at is null;
insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u('0009'), pg_temp.u('0003'), pg_temp.at(59.5));
\o
do $$
declare a sim.loyalty_awards; d integer; res text := '';
begin
  for d in 60..62 loop
    a := pg_temp.pv('0009', '0003', d + 0.1);
    res := res || coalesce(a.outcome, 'none') || ':' || coalesce(a.base_points::text, '-') || ' ';
  end loop;
  a := pg_temp.pv('0009', '0003', 90.1);
  perform pg_temp.ok(a.base_points = 1.5 and (a.detail #>> '{connection_points,active_months}')::int = 3,
                     format('the rejoin cooldown made an active month (%s): %s', res, to_jsonb(a)));
  raise notice 'PASS: sp005 revised engine: A engagement in the 14 days after rejoining a Clique counts toward no active month (%; day 90: credited 2, 1.5x)', btrim(res);
end $$;

-- ---------------------------------------------------------------------------
-- B. Monthly progression: 0002 views 0003 on three days of each 30-day period, period 4 missed.
create temp table rv_prog (k integer, award bigint, points numeric, name text, months integer);
do $$
declare a sim.loyalty_awards; k integer; j integer; res text := ''; expected numeric[] := array[1, 1.5, 1.5, 2, null, 2, 2, 2, 2.5, 2.5, 2.5, 2.5, 3.75];
begin
  for k in 0..12 loop
    continue when k = 4;
    for j in 0..2 loop
      a := pg_temp.pv('0002', '0003', 30 * k + j + 0.1);
      insert into rv_prog values (k, a.id, a.base_points, a.detail #>> '{connection_points,relationship}', (a.detail #>> '{connection_points,active_months}')::int);
      perform pg_temp.ok(a.outcome = 'issued' and a.base_points = expected[k + 1] and a.bonus_points = 0
                         and pg_temp.rows(a.id) = jsonb_build_object('supporter:0002', expected[k + 1], 'creator:0003', expected[k + 1]),
                         format('period %s view %s: expected %s, %s %s', k, j, expected[k + 1], to_jsonb(a), pg_temp.rows(a.id)));
    end loop;
    res := res || k || ':' || a.base_points || ' ';
  end loop;
  perform pg_temp.ok((select string_agg(distinct name || '@' || months, ',' order by name || '@' || months) from rv_prog)
                     = 'Connected@4,Connected@5,Connected@6,Connected@7,Deep connection@12,Growing@2,Growing@3,Loyal@10,Loyal@11,Loyal@8,Loyal@9,New connection@1',
                     'tier names by active months: ' || (select string_agg(distinct name || '@' || months, ',') from rv_prog));
  perform pg_temp.ok((select sum(points) from rv_prog) = 77.25, 'the viewer''s total: ' || (select sum(points) from rv_prog));
  -- No Boost, every row exact, the viewer's and creator's rows carry their sources.
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_awards x join sim.loyalty_cp_awards c on c.award_id = x.id where x.bonus_points <> 0),
                     'a Boost under the revised engine');
  perform pg_temp.ok((select array_agg(distinct l.earning_source order by l.earning_source) from sim.loyalty_ledger l join rv_prog p on p.award = l.award_id)
                     = array['creator', 'supporter'], 'earning sources');
  raise notice 'PASS: sp005 revised engine: B 1 CP each to the viewer and the creator times the relationship multiplier by active months: % (period 4 missed: paused, not erased); New connection, Growing, Connected, Loyal, Deep connection; total 77.25 exact; no Boost', btrim(res);
end $$;

-- The adaptive rule for infrequent posters: 0032 publishes on two days of the pair's first period and 0031 engages on
-- both: the period is credited (1.5x in the next); with the rule off it would not be (1x).
\o /dev/null
select pg_temp.join_clique('0031', '0032', -1);
\o
do $$
declare a sim.loyalty_awards;
begin
  perform pg_temp.pv('0031', '0032', 0.1);
  perform pg_temp.pv('0031', '0032', 5.1);
  a := pg_temp.pv('0031', '0032', 31.1);
  perform pg_temp.ok(a.base_points = 1.5 and pg_temp.rows(a.id) = jsonb_build_object('supporter:0031', 1.5, 'creator:0032', 1.5)
                     and (sim.loyalty_cp_relationship(sim.loyalty_cp_settings_current(), pg_temp.u('0031'), pg_temp.u('0032'), a.qualified_at) ->> 'adaptive_months')::int = 1,
                     'the adaptive rule: ' || to_jsonb(a)::text);
  perform pg_temp.ok(sim.loyalty_cp_relationship(jsonb_populate_record(sim.loyalty_cp_settings_current(), '{"adaptive_infrequent": false}'),
                                                 pg_temp.u('0031'), pg_temp.u('0032'), pg_temp.at(31.2)) ->> 'multiplier' = '1',
                     'without the adaptive rule the period is not credited');
  raise notice 'PASS: sp005 revised engine: B the adaptive rule for infrequent posters: a creator publishing on 2 days of a period, the viewer engaging on both: credited (1.5x next period; 1x with the rule off)';
end $$;

-- Duplicates: a replay and an exact duplicate add nothing; both balances and activities carry the awards.
do $$
declare p uuid; p2 uuid; a sim.loyalty_awards; n bigint; r jsonb; b2 jsonb; b3 jsonb;
begin
  p := pg_temp.post('0003', 363.1, 'Exactly these words, posted twice');
  a := pg_temp.view('0002', p, 363.2);
  n := (select count(*) from sim.loyalty_ledger);
  r := pg_temp.call('0002', format('select public.app_loyalty_award(%L)', p));
  perform pg_temp.ok(a.outcome = 'issued' and (r ->> 'replayed')::boolean and (select count(*) from sim.loyalty_ledger) = n, 'a replay: ' || r::text);
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  values (pg_temp.u('0002'), p, pg_temp.u('0003'), 'text', 'reading', gen_random_uuid(), 'reading-v3', 4000, 4000, pg_temp.at(363.3))
  on conflict do nothing;
  perform pg_temp.ok((select count(*) from sim.loyalty_ledger) = n and (select count(*) from sim.loyalty_awards where member_id = pg_temp.u('0002') and post_id = p) = 1,
                     'a second qualification of the same post earned');
  p2 := pg_temp.post('0003', 363.4, 'Exactly these words, posted twice');
  a := pg_temp.view('0002', p2, 363.5);
  perform pg_temp.ok(a.id is null and (select count(*) from sim.loyalty_ledger) = n, 'an exact duplicate earned');
  b2 := pg_temp.call('0002', 'select public.app_points_balance()');
  b3 := pg_temp.call('0003', 'select public.app_points_balance()');
  perform pg_temp.ok((b2 ->> 'balance')::numeric = 77.25 + 3.75 and not (b2 ->> 'redeemable')::boolean, 'the viewer''s balance: ' || b2::text);
  perform pg_temp.ok((b3 ->> 'balance')::numeric = (select sum(points) from sim.loyalty_ledger where member_id = pg_temp.u('0003') and status = 'recognized')
                     and (b3 ->> 'balance')::numeric >= 81, 'the creator''s balance: ' || b3::text);
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(pg_temp.call('0002', 'select public.app_points_activity()')) e where e ->> 'explanation_key' = 'supporter_points')
                     and exists (select 1 from jsonb_array_elements(pg_temp.call('0003', 'select public.app_points_activity()')) e where e ->> 'explanation_key' = 'creator_points'),
                     'the activity does not explain supporter and creator points: ' || pg_temp.call('0003', 'select public.app_points_activity()')::text);
  raise notice 'PASS: sp005 revised engine: B duplicates (a replay, a second qualification, an exact duplicate) add nothing; both awards in the one balance (viewer %, never redeemable) and the activity (supporter_points, creator_points)', b2 ->> 'balance';
end $$;

-- ---------------------------------------------------------------------------
-- C. Reactions at every multiplier: 0004 views 0005 (two posts and one reaction on an original by 0006 each period).
\o /dev/null
select pg_temp.join_clique('0004', '0005', -1);
select pg_temp.join_clique('0008', '0005', -1);
\o
do $$
declare a sim.loyalty_awards; k integer; j integer; o uuid; m numeric; h numeric; c sim.loyalty_cp_awards; res text := '';
        expected numeric[] := array[1, 1.5, 1.5, 2, null, 2, 2, 2, 2.5, 2.5, 2.5, 2.5, 3.75];
begin
  for k in 0..12 loop
    continue when k = 4;
    m := expected[k + 1];
    h := m / 2;
    for j in 0..1 loop
      a := pg_temp.pv('0004', '0005', 30 * k + j + 0.1);
      perform pg_temp.ok(a.base_points = m, format('period %s post: %s', k, to_jsonb(a)));
    end loop;
    o := pg_temp.post('0006', 30 * k + 1.9);
    a := pg_temp.view('0004', pg_temp.take('0005', o, 30 * k + 2.0), 30 * k + 2.1);
    select * into c from sim.loyalty_cp_awards where award_id = a.id;
    perform pg_temp.ok(a.base_points = m and c.attribution = 'reaction_active' and c.withheld_milli = 0
                       and pg_temp.rows(a.id) = jsonb_build_object('supporter:0004', m, 'reaction_author_share:0005', h, 'reaction_original_share:0006', h),
                       format('period %s reaction at %sx: %s %s', k, m, to_jsonb(c), pg_temp.rows(a.id)));
    res := res || m || '=' || trim_scale(h) || '+' || trim_scale(h) || ' ';
  end loop;
  raise notice 'PASS: sp005 revised engine: C a reaction''s creator side 50/50 at every multiplier, by the viewer''s relationship with the reaction author: %', btrim(res);
end $$;

-- Original states (all in period 12, 3.75x): voluntarily deleted, account deleted, removed by moderation, restored.
create temp table rv_orig (k text primary key, original uuid, take uuid, award bigint);
insert into rv_orig select x, pg_temp.post(case when x = 'gone' then '0007' else '0006' end, 362.2), null, null
from unnest(array['deleted', 'gone', 'moderated']) x;
update rv_orig set take = pg_temp.take('0005', original, 362.3);
do $$
declare a sim.loyalty_awards; c sim.loyalty_cp_awards; first_c jsonb; first_rows jsonb;
begin
  -- Voluntarily deleted: 100% of the creator side to the reaction author.
  update social.posts set deleted_at = pg_temp.at(362.35) where id = (select original from rv_orig where k = 'deleted');
  a := pg_temp.view('0004', (select take from rv_orig where k = 'deleted'), 362.4);
  select * into c from sim.loyalty_cp_awards where award_id = a.id;
  perform pg_temp.ok(c.attribution = 'original_deleted' and pg_temp.rows(a.id) = jsonb_build_object('supporter:0004', 3.75, 'reaction_author_share:0005', 3.75),
                     format('original voluntarily deleted: %s %s', to_jsonb(c), pg_temp.rows(a.id)));
  -- The original creator's account deleted: 100% to the reaction author.
  delete from auth.users where id = pg_temp.u('0007');
  a := pg_temp.view('0004', (select take from rv_orig where k = 'gone'), 362.4);
  select * into c from sim.loyalty_cp_awards where award_id = a.id;
  perform pg_temp.ok(c.creator_milli = 3750 and c.original_milli = 0 and c.withheld_milli = 0
                     and pg_temp.rows(a.id) - 'supporter:0004' in (jsonb_build_object('creator:0005', 3.75), jsonb_build_object('reaction_author_share:0005', 3.75)),
                     format('original account deleted: %s %s', to_jsonb(c), pg_temp.rows(a.id)));
  -- Removed by moderation: the author's half paid, the original's half withheld (paid to nobody).
  update social.posts set hidden_at = pg_temp.at(362.35), deleted_at = pg_temp.at(362.35) where id = (select original from rv_orig where k = 'moderated');
  a := pg_temp.view('0004', (select take from rv_orig where k = 'moderated'), 362.4);
  select * into c from sim.loyalty_cp_awards where award_id = a.id;
  first_c := to_jsonb(c);
  first_rows := pg_temp.rows(a.id);
  perform pg_temp.ok(c.attribution = 'original_removed_by_moderation' and c.withheld_milli = 1875 and c.withheld_reason = 'original_removed_by_moderation'
                     and first_rows = jsonb_build_object('supporter:0004', 3.75, 'reaction_author_share:0005', 1.875),
                     format('removed by moderation: %s %s', first_c, first_rows));
  -- Restored: 50/50 again for later awards; the earlier award never changes.
  update social.posts set hidden_at = null, deleted_at = null where id = (select original from rv_orig where k = 'moderated');
  -- Restored: 50/50 again for later awards (here a new relationship with the reaction author: 1x, so 1 / 0.5 / 0.5);
  -- the earlier award never changes.
  a := pg_temp.view('0008', (select take from rv_orig where k = 'moderated'), 362.6);
  perform pg_temp.ok(pg_temp.rows(a.id) = jsonb_build_object('supporter:0008', 1, 'reaction_author_share:0005', 0.5, 'reaction_original_share:0006', 0.5),
                     'restored, a new relationship: ' || pg_temp.rows(a.id)::text);
  perform pg_temp.ok((select to_jsonb(x) from sim.loyalty_cp_awards x where x.award_id = (first_c ->> 'award_id')::bigint) = first_c
                     and pg_temp.rows((first_c ->> 'award_id')::bigint) = first_rows, 'the earlier award changed after the restore');
  raise notice 'PASS: sp005 revised engine: C original voluntarily deleted and account deleted: 100%% to the reaction author; removed by moderation: 1.875 withheld; restored: 50/50 for later awards (a new relationship: 1x, 1 / 0.5 / 0.5), the earlier award unchanged';
end $$;

-- ---------------------------------------------------------------------------
-- D. Referral: exactly 10 CP once, not multiplied.
\o /dev/null
insert into ops.registrations (user_id, kind, referrer_id, creator_id, cohort, account_created_at)
values (pg_temp.u('0011'), 'referral', pg_temp.u('0002'), pg_temp.u('0003'), 'fan', now());
insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u('0011'), pg_temp.u('0003'), 'followed');
insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u('0011'), pg_temp.u('0002'), 'followed');
\o
do $$
declare r sim.points_ledger;
begin
  select * into r from sim.points_ledger where source_key = 'referral:' || pg_temp.u('0011');
  perform pg_temp.ok(r.action = 'qualified_referral' and r.points = 10 and r.member_id = pg_temp.u('0002'), 'the referral: ' || to_jsonb(r)::text);
  perform pg_temp.ok((select count(*) from sim.points_ledger where member_id = pg_temp.u('0002') and reverses is null) = 1, 'the referrer earned more than once');
  raise notice 'PASS: sp005 revised engine: D a referral is exactly 10 CP once (the referrer at Deep connection with the referred''s creator: still 10)';
end $$;

-- ---------------------------------------------------------------------------
-- E. Fraud and reversal.
\o /dev/null
select pg_temp.join_clique('0019', '0003', 299);
\o
do $$
declare a sim.loyalty_awards; sig bigint; r jsonb; n_before integer; n_after integer; b5 numeric; b6 numeric; aw bigint;
begin
  -- A confirmed finding: nothing at all, no creator side.
  sig := sim.loyalty_raise_signal('automation', pg_temp.u('0019'), null, null, '{}'::jsonb, 'rv_test');
  insert into sim.loyalty_signal_resolutions (signal_id, outcome, reason, resolved_by) values (sig, 'confirmed', 'rv test finding', 'rv-test');
  a := pg_temp.pv('0019', '0003', 300.1);
  perform pg_temp.ok(a.outcome = 'not_awarded' and pg_temp.rows(a.id) = '{}'::jsonb and not exists (select 1 from sim.loyalty_cp_awards where award_id = a.id),
                     'a confirmed finding earned: ' || to_jsonb(a)::text);
  -- The founder's reversal of a reaction award: every linked row (viewer, author, original) reversed together.
  aw := (select c.award_id from sim.loyalty_cp_awards c where c.viewer_id = pg_temp.u('0004') and c.attribution = 'reaction_active' and c.multiplier = 3.75
         order by c.award_id limit 1);
  b5 := (pg_temp.bal('0005') ->> 'balance')::numeric;
  b6 := (pg_temp.bal('0006') ->> 'balance')::numeric;
  n_before := (select count(*) from sim.loyalty_cp_engagements(sim.loyalty_cp_settings_current(), pg_temp.u('0004'), pg_temp.u('0005'), now()));
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_reverse(%s, ''rv test: a reversal'')', aw));
  perform pg_temp.ok(not (r ? 'error') and sim.loyalty_award_state(aw) = 'reversed'
                     and (select count(*) from sim.loyalty_ledger where reverses in (select id from sim.loyalty_ledger where award_id = aw and reverses is null)) = 3,
                     'the reversal: ' || r::text);
  perform pg_temp.ok((pg_temp.bal('0005') ->> 'balance')::numeric = b5 - 1.875 and (pg_temp.bal('0006') ->> 'balance')::numeric = b6 - 1.875,
                     'the linked sides were not reversed: ' || pg_temp.bal('0005')::text || pg_temp.bal('0006')::text);
  n_after := (select count(*) from sim.loyalty_cp_engagements(sim.loyalty_cp_settings_current(), pg_temp.u('0004'), pg_temp.u('0005'), now()));
  perform pg_temp.ok(n_after = n_before - 1, format('the reversed engagement still counts: %s then %s', n_before, n_after));
  raise notice 'PASS: sp005 revised engine: E a confirmed finding earns nothing; the founder''s reversal reverses the viewer''s, the author''s and the original''s rows together and the engagement no longer counts toward the relationship';
end $$;

-- ---------------------------------------------------------------------------
-- F. Fraud: the closed cluster rule (with the view ring rule of 20270129300000, unchanged).
\o /dev/null
select pg_temp.join_clique(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 199)
from generate_series(10, 14) f, generate_series(10, 14) c where f <> c;
-- 0015, 0016, 0017 all view each other and also an outside creator, 0018.
select pg_temp.join_clique(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 199)
from generate_series(15, 17) f, generate_series(15, 18) c where f <> c;
-- A genuine small friend group: 0023, 0024, 0025 view each other, and mostly creators outside it (0026, 0027, 0028),
-- whose posts are viewed by many others (0029, 0030).
select pg_temp.join_clique(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 199)
from generate_series(23, 30) f, generate_series(23, 28) c where f <> c and not (f in (26, 27, 28) and c in (26, 27, 28));
\o
create temp table rv_ring (k text, award bigint);
do $$
declare a sim.loyalty_awards; r integer; f integer; c integer; i integer; fl sim.loyalty_cp_cluster_flags;
begin
  -- The group of five: rounds in which each views each of the others (4 a round); once an account has given 20 (its
  -- fifth round: every partner viewing back, all received from inside) it is flagged and every further award either
  -- side of it is held (so in round five, from the second account on).
  for r in 1..5 loop
    for f in 10..14 loop
      for c in 10..14 loop
        continue when f = c;
        a := pg_temp.pv(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 200 + r * 0.15 + (f - 10) * 0.02 + (c - 10) * 0.004);
        perform pg_temp.ok(a.outcome = 'issued' or (r = 5 and f > 10), format('the group of five, round %s, %s to %s, held early: %s', r, f, c, to_jsonb(a)));
      end loop;
    end loop;
  end loop;
  a := pg_temp.pv('0010', '0011', 200.95);
  insert into rv_ring values ('five', a.id);
  select * into fl from sim.loyalty_cp_cluster_flags where account_id = pg_temp.u('0010') and cleared_at is null;
  perform pg_temp.ok(a.outcome = 'pending_review' and 'closed_cluster' = any (a.hold_reasons) and not ('view_ring' = any (a.hold_reasons))
                     and a.integrity_class = 'suspicious' and (fl.evidence ->> 'accounts')::int = 5 and (fl.evidence ->> 'reciprocal_share')::numeric = 1
                     and (fl.evidence ->> 'closure')::numeric = 1 and (fl.evidence ->> 'given')::int = 20
                     and (select bool_and(status = 'pending_review') from sim.loyalty_ledger where award_id = a.id)
                     and pg_temp.rows(a.id) = jsonb_build_object('supporter:0010', 1, 'creator:0011', 1)
                     and sim.loyalty_live_ring(sim.loyalty_live_settings_current(), pg_temp.u('0010'), pg_temp.u('0011'), a.qualified_at) is null,
                     format('the group of five: %s %s flag %s', to_jsonb(a), pg_temp.rows(a.id), to_jsonb(fl)));
  -- Every further award either side of a flagged account takes part in is held: 0012 viewing 0010.
  a := pg_temp.pv('0012', '0010', 200.96);
  perform pg_temp.ok(a.outcome = 'pending_review' and 'closed_cluster' = any (a.hold_reasons), 'the flagged account as creator: ' || to_jsonb(a)::text);
  -- Three that view each other and an outside creator: each round each views the two others twice and the outside
  -- creator twice (reciprocal share 2/3, every engagement received from inside the group).
  for r in 1..4 loop
    for f in 15..17 loop
      for c in 15..18 loop
        continue when f = c;
        for i in 1..2 loop
          a := pg_temp.pv(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 210 + r * 0.2 + (f - 15) * 0.05 + (c - 15) * 0.01 + i * 0.002);
        end loop;
      end loop;
    end loop;
  end loop;
  a := pg_temp.pv('0015', '0016', 210.99);
  insert into rv_ring values ('three', a.id);
  select * into fl from sim.loyalty_cp_cluster_flags where account_id = pg_temp.u('0015') and cleared_at is null;
  perform pg_temp.ok(a.outcome = 'pending_review' and 'closed_cluster' = any (a.hold_reasons) and (fl.evidence ->> 'accounts')::int = 3
                     and (fl.evidence ->> 'reciprocal_share')::numeric between 0.6 and 0.7 and (fl.evidence ->> 'closure')::numeric = 1
                     and sim.loyalty_live_ring(sim.loyalty_live_settings_current(), pg_temp.u('0015'), pg_temp.u('0016'), a.qualified_at) is null,
                     format('three with an outside creator: %s flag %s', to_jsonb(a), to_jsonb(fl)));
  -- Viewing the outside creator, a flagged viewer is held too; the outside creator itself is not flagged.
  a := pg_temp.pv('0016', '0018', 210.995);
  perform pg_temp.ok(a.outcome = 'pending_review' and 'closed_cluster' = any (a.hold_reasons)
                     and not exists (select 1 from sim.loyalty_cp_cluster_flags where account_id = pg_temp.u('0018')), 'the outside creator: ' || to_jsonb(a)::text);
  -- The genuine friend group: 0023..0025 view the outside creators 0026..0028 5 times each and each other 3 times each
  -- (reciprocal share 6/21 < 60%); 0029 and 0030 view everyone. Nobody is flagged; nothing is held. (The view ring
  -- rule of 20270129300000 still holds a lone mutual pair or trio with no other engagement, as before.)
  for f in 23..25 loop
    for c in 26..28 loop
      for i in 1..5 loop perform pg_temp.pv(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 220 + (f - 23) * 0.1 + (c - 26) * 0.02 + i * 0.003); end loop;
    end loop;
    for c in 23..25 loop
      continue when f = c;
      for i in 1..3 loop perform pg_temp.pv(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 220.4 + (f - 23) * 0.1 + (c - 23) * 0.02 + i * 0.003); end loop;
    end loop;
  end loop;
  for f in 29..30 loop
    for c in 23..28 loop
      for i in 1..3 loop perform pg_temp.pv(lpad(f::text, 4, '0'), lpad(c::text, 4, '0'), 220.8 + (f - 29) * 0.05 + (c - 23) * 0.006 + i * 0.001); end loop;
    end loop;
  end loop;
  a := pg_temp.pv('0023', '0024', 220.95);
  perform pg_temp.ok(a.outcome = 'issued' and a.hold_reasons = '{}', 'the friend group''s award was held: ' || to_jsonb(a)::text);
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_cp_cluster_flags x where x.account_id in (select pg_temp.u(lpad(n::text, 4, '0')) from generate_series(23, 30) n)),
                     'a genuine friend group was flagged');
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_awards x where x.member_id in (select pg_temp.u(lpad(n::text, 4, '0')) from generate_series(23, 30) n)
                                 and x.outcome = 'pending_review'), 'a genuine friend group''s award was held: ' || (select string_agg(right(x.member_id::text, 4) || '>' || right(x.creator_id::text, 4) || ':' || array_to_string(x.hold_reasons, '+') || ':' || coalesce(x.integrity ->> 'rule', '?'), ', ') from sim.loyalty_awards x where x.member_id in (select pg_temp.u(lpad(n::text, 4, '0')) from generate_series(23, 30) n) and x.outcome = 'pending_review'));
  raise notice 'PASS: sp005 revised engine: F the closed cluster rule flags the group of five (20 given, reciprocal share 1, closure 1) and the three that also view an outside creator (reciprocal 2/3, closure 1) and holds every further award either side of a flagged account (the view ring rule sees neither); a genuine small friend group that mostly engages outside is not flagged';
end $$;

do $$
declare five bigint := (select award from rv_ring where k = 'five'); three bigint := (select award from rv_ring where k = 'three'); r jsonb; a sim.loyalty_awards;
begin
  -- Never released by its due date.
  alter table sim.loyalty_awards disable trigger loyalty_awards_append_only;
  update sim.loyalty_awards set review_due_at = now() - interval '1 second' where id in (five, three);
  alter table sim.loyalty_awards enable trigger loyalty_awards_append_only;
  perform sim.loyalty_expire_holds(null);
  perform pg_temp.ok(sim.loyalty_award_state(five) = 'pending_review' and sim.loyalty_award_state(three) = 'pending_review',
                     'a closed cluster hold was released by its due date');
  -- The founder treats 0015 as a false positive: clears its flag (no automatic release or reversal) and releases the
  -- award (both sides approved); declines the group of five's (both sides rejected).
  begin
    perform ops.clear_loyalty_cp_cluster_flag('someone', pg_temp.u('0015'), 'not the founder');
    raise exception 'FAIL: sp005 revised engine: an unknown actor cleared a flag';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'not_authorized', 'clear refusal: ' || sqlerrm);
  end;
  perform ops.clear_loyalty_cp_cluster_flag('founder', pg_temp.u('0015'), 'rv test: reviewed, friends');
  perform pg_temp.ok(sim.loyalty_award_state(three) = 'pending_review', 'clearing a flag released an award');
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, ''release'', ''rv test: reviewed, genuine'')', three));
  perform pg_temp.ok(not (r ? 'error') and sim.loyalty_award_state(three) = 'issued'
                     and (select count(*) from sim.loyalty_ledger where award_id = three and status = 'approved') = 2, 'the release: ' || r::text);
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, ''decline'', ''rv test: reviewed, a cluster'')', five));
  perform pg_temp.ok(not (r ? 'error') and sim.loyalty_award_state(five) = 'rejected'
                     and (select count(*) from sim.loyalty_ledger where award_id = five and status = 'rejected') = 2, 'the decline: ' || r::text);
  -- Cleared: the reviewed window does not flag 0015 again at once.
  a := pg_temp.pv('0015', '0018', 211.2);
  perform pg_temp.ok(not ('closed_cluster' = any (a.hold_reasons)) or exists (select 1 from sim.loyalty_cp_cluster_flags where account_id = pg_temp.u('0016') and cleared_at is null),
                     'a cleared account was flagged again: ' || to_jsonb(a)::text);
  r := sim.loyalty_cp_risk_report(3660);
  perform pg_temp.ok((r #>> '{by_kind,closed_cluster,released}')::int >= 1 and (r #>> '{by_kind,closed_cluster,declined}')::int >= 1
                     and (r #>> '{by_kind,closed_cluster,false_positive_rate}')::numeric > 0 and (r #>> '{by_kind,closed_cluster,false_positive_rate}')::numeric < 1
                     and r ? 'genuine_false_positive_rate' and (r #>> '{cluster_flags,cleared}')::int = 1 and (r #>> '{cluster_flags,open}')::int >= 6,
                     'the risk report: ' || r::text);
  raise notice 'PASS: sp005 revised engine: F closed cluster holds are never released by their due date; only the founder clears a flag (recorded, no automatic release or reversal); the release approves both linked sides, the decline rejects both; the risk report gives the flags and the false-positive rate (%)', r #>> '{by_kind,closed_cluster,false_positive_rate}';
end $$;

-- ---------------------------------------------------------------------------
-- G. Issuance controls, in qualified engagements a day.
\o /dev/null
select pg_temp.join_clique('0021', '0022', 239);
select pg_temp.join_clique('0020', '0022', 239);
\o
do $$
declare a sim.loyalty_awards; i integer; res text := ''; n bigint;
begin
  perform ops.set_loyalty_cp_settings('founder', 'rv test: low limits', '{"review_viewer_daily": 2, "ceiling_pair_daily": 3}');
  for i in 1..3 loop
    a := pg_temp.pv('0021', '0022', 240 + i * 0.05);
    res := res || a.outcome || ' ';
  end loop;
  -- A review threshold alerts once and holds nothing.
  perform pg_temp.ok(res = 'issued issued issued ' and a.hold_reasons = '{}'
                     and (select count(*) from sim.loyalty_cp_alerts where kind = 'viewer_daily' and account_id = pg_temp.u('0021')) = 1
                     and (select award_id from sim.loyalty_cp_alerts where kind = 'viewer_daily' and account_id = pg_temp.u('0021')) = a.id,
                     'the viewer review threshold: ' || res || to_jsonb(a)::text);
  -- The pair ceiling refuses the fourth and records nothing.
  n := (select count(*) from sim.loyalty_ledger);
  a := pg_temp.pv('0021', '0022', 240.3);
  perform pg_temp.ok(a.outcome = 'not_awarded' and a.reason = 'emergency_limit' and a.integrity #>> '{issuance,ceiling}' = 'pair_daily'
                     and (a.integrity #>> '{issuance,pair}')::int = 4
                     and (select count(*) from sim.loyalty_ledger) = n and not exists (select 1 from sim.loyalty_cp_awards where award_id = a.id),
                     'the pair ceiling: ' || to_jsonb(a)::text);
  -- Counted in engagements, never CP: a 3.75x viewer (0004, Deep connection with 0005) is limited by engagements.
  perform ops.set_loyalty_cp_settings('founder', 'rv test: a viewer ceiling', '{"ceiling_pair_daily": 50, "ceiling_viewer_daily": 2, "review_viewer_daily": 40}');
  res := '';
  for i in 1..3 loop
    a := pg_temp.pv('0004', '0005', 364 + i * 0.05);
    res := res || a.outcome || ':' || coalesce(a.base_points::text, '-') || ' ';
  end loop;
  perform pg_temp.ok(res = 'issued:3.75 issued:3.75 not_awarded:0 ' and a.integrity #>> '{issuance,ceiling}' = 'viewer_daily',
                     'the viewer ceiling in engagements: ' || res);
  -- A creator receiving above 3 times its own trailing average (here at least 1): an alert, nothing held.
  perform ops.set_loyalty_cp_settings('founder', 'rv test: a creator alert', '{"ceiling_viewer_daily": 150, "review_creator_floor": 3}');
  a := pg_temp.pv('0020', '0022', 240.4);
  perform pg_temp.ok(a.outcome = 'issued' and exists (select 1 from sim.loyalty_cp_alerts where kind = 'creator_received' and account_id = pg_temp.u('0022') and award_id = a.id),
                     'the creator alert: ' || to_jsonb(a)::text);
  -- The platform ceiling: its trailing 28-day average times the multiple (here a tiny multiple and floor 1).
  perform ops.set_loyalty_cp_settings('founder', 'rv test: a platform ceiling', '{"ceiling_platform_multiple": 0.01, "ceiling_platform_floor": 1}');
  a := pg_temp.pv('0020', '0022', 240.45);
  perform pg_temp.ok(a.outcome = 'not_awarded' and a.integrity #>> '{issuance,ceiling}' = 'platform_daily', 'the platform ceiling: ' || to_jsonb(a)::text);
  perform ops.set_loyalty_cp_settings('founder', 'rv test: back to the defaults', '{"ceiling_platform_multiple": 3, "ceiling_platform_floor": 1000, "review_creator_floor": 20}');
  perform pg_temp.ok((select (ceiling_viewer_daily, ceiling_pair_daily, ceiling_platform_multiple, ceiling_platform_floor, review_viewer_daily, review_pair_daily,
                              review_creator_multiple, review_creator_floor) = (150, 50, 3::numeric, 1000, 40, 12, 3::numeric, 20) from sim.loyalty_cp_settings)
                     and (select count(*) from sim.loyalty_cp_setting_events) = 5 and (select version from sim.loyalty_cp_settings) = 6,
                     'the configuration is recorded');
  perform pg_temp.ok((sim.loyalty_cp_risk_report(3660) #>> '{ceiling_refusals,pair_daily}')::int = 1
                     and (sim.loyalty_cp_risk_report(3660) #>> '{alerts,by_kind,viewer_daily}')::int >= 1, 'the refusals and alerts are reported');
  raise notice 'PASS: sp005 revised engine: G counted in qualified engagements (never CP): review thresholds alert the founder once and hold nothing (viewer, creator received); emergency ceilings refuse and record nothing (pair, viewer at 3.75x, platform); every change recorded';
end $$;

-- ---------------------------------------------------------------------------
-- H. The member views (split_journey on), leaderboard data and the simulated pool.
do $$
declare r jsonb; rel jsonb; q jsonb; t jsonb; n bigint;
        -- The referral counts once confirmed (a referral is held for its review period first).
        ref numeric := (select case when sim.award_state(l.id) in ('recognized', 'approved') then 10 else 0 end
                        from sim.points_ledger l where l.source_key = 'referral:' || pg_temp.u('0011'));
begin
  perform pg_temp.sw('split_journey', true);
  r := pg_temp.call('0002', 'select public.app_my_connections()');
  select e into rel from jsonb_array_elements(r -> 'relationships') e where e ->> 'creator_id' = pg_temp.u('0003')::text;
  perform pg_temp.ok((r ->> 'in_force')::boolean and r ->> 'period_basis' = 'rolling_30_days' and (r ->> 'active_day_minimum')::int = 3
                     and jsonb_array_length(r -> 'tiers') = 5 and r #> '{tiers,4}' = '{"tier": 5, "name": "Deep connection", "start_months": 12, "multiplier": 3.75}'
                     and rel ->> 'name' = 'Deep connection' and (rel ->> 'multiplier')::numeric = 3.75 and (rel ->> 'multiplier_milli')::int = 3750
                     and (rel ->> 'earn_per_engagement')::numeric = 3.75 and rel -> 'next' = 'null'::jsonb and rel ->> 'username' = 'rv_0003'
                     and rel #> '{period,days_needed}' is not null and not (r ->> 'redeemable')::boolean,
                     'app_my_connections: ' || r::text);
  rel := (select e from jsonb_array_elements(pg_temp.call('0008', 'select public.app_my_connections()') -> 'relationships') e limit 1);
  -- 0008 engaged with 0005 once, on a day of a period in which 0005 published on one day: the adaptive rule credits it.
  perform pg_temp.ok(rel ->> 'name' = 'Growing' and (rel ->> 'credited_months')::int = 1 and rel #>> '{next,name}' = 'Connected'
                     and (rel #>> '{next,months_to_next}')::int = 2, 'a new connection: ' || rel::text);
  q := pg_temp.call('0002', 'select public.app_my_qualification()');
  perform pg_temp.ok((q ->> 'threshold')::int = 500 and (q ->> 'provisional')::boolean and (q ->> 'points')::numeric = 81 + ref
                     and (q ->> 'remaining')::numeric = 500 - 81 - ref and not (q ->> 'qualified')::boolean and not (q #>> '{checks,points}')::boolean
                     and (q #>> '{checks,account_age}')::boolean and (q #>> '{checks,verified}')::boolean and (q #>> '{window,days}')::int = 60
                     and q ->> 'valuation' = 'none' and not (q ->> 'redeemable')::boolean,
                     'app_my_qualification: ' || q::text);
  perform pg_temp.ok(pg_temp.call('0002', 'select public.app_my_points_by_source()')
                     = case when ref > 0 then '{"sources": [{"key": "qualified_referral", "label": "Referrals", "side": "other", "points": 10}, {"key": "supporter", "label": "Supporting creators", "side": "audience", "points": 81}]}'::jsonb
                            else '{"sources": [{"key": "supporter", "label": "Supporting creators", "side": "audience", "points": 81}]}'::jsonb end,
                     'points by source: ' || pg_temp.call('0002', 'select public.app_my_points_by_source()')::text);
  perform pg_temp.ok(pg_temp.call('0006', 'select public.app_my_points_by_source()') -> 'sources' @> '[{"key": "reaction_original_share", "side": "creator"}]'
                     and pg_temp.call('0005', 'select public.app_my_points_by_source()') -> 'sources' @> '[{"key": "reaction_author_share", "side": "creator"}, {"key": "creator", "side": "creator"}]',
                     'reaction sources: ' || pg_temp.call('0005', 'select public.app_my_points_by_source()')::text);
  t := sim.loyalty_cp_category_totals(pg_temp.u('0002'));
  -- Referral points count on no board, Overall included (founder decision Dec 18, 2026).
  perform pg_temp.ok(t = jsonb_build_object('overall', 81, 'supporters', 81, 'creators', 0, 'other', 0), 'category totals: ' || t::text);
  perform pg_temp.ok((select (overall, supporters, creators) = (81::numeric, 81::numeric, 0::numeric) from sim.loyalty_cp_leaderboard_totals() where member_id = pg_temp.u('0002'))
                     and (select creators > 0 and supporters = 0 from sim.loyalty_cp_leaderboard_totals() where member_id = pg_temp.u('0003')),
                     'leaderboard totals');
  -- Leaderboard categories, explicit and fail closed: every source has exactly one category; an unknown one has none.
  perform pg_temp.ok((select bool_and(sim.loyalty_cp_source_category(k) = c) from (values
                        ('view', 'supporter'), ('supporter', 'supporter'), ('clique', 'supporter'), ('clique_views', 'supporter'),
                        ('progression', 'supporter'), ('boost', 'supporter'), ('creator_share', 'creator'), ('reaction_share', 'creator'),
                        ('creator', 'creator'), ('creator_views', 'creator'), ('reaction_attribution', 'creator'),
                        ('reaction_author_share', 'creator'), ('reaction_original_share', 'creator'), ('qualified_referral', 'excluded'),
                        ('own_audience_referral', 'excluded'), ('referral', 'excluded'), ('feedback_recognition', 'other'), ('legacy', 'other')) v(k, c))
                     and sim.loyalty_cp_source_category('mystery') is null and sim.loyalty_cp_source_category(null) is null,
                     'the source categories');
  -- A confirmed referral award (approved, and a recognized own-audience one) changes no board total, but counts in the
  -- member's own balance and history.
  t := sim.loyalty_cp_category_totals(pg_temp.u('0002'));
  r := (select to_jsonb(x) from sim.loyalty_cp_leaderboard_totals() x where x.member_id = pg_temp.u('0002'));
  q := pg_temp.call('0002', 'select public.app_my_qualification()');
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u('0002'), 'own_audience_referral', 10, false, 'recognized', 'gam2-v1', 'test:rv-referral-board', true, now());
  if ref = 0 then
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses, economy, created_at)
    select l.member_id, l.action, 0, l.redeemable, 'approved', l.rule_version, 'test:rv-referral-approve', l.id, l.economy, now()
    from sim.points_ledger l where l.source_key = 'referral:' || pg_temp.u('0011');
  end if;
  perform pg_temp.ok(sim.loyalty_cp_category_totals(pg_temp.u('0002')) = t
                     and (select to_jsonb(x) from sim.loyalty_cp_leaderboard_totals() x where x.member_id = pg_temp.u('0002')) = r
                     and (pg_temp.call('0002', 'select public.app_my_qualification()') ->> 'points')::numeric = (q ->> 'points')::numeric + 10 + case when ref = 0 then 10 else 0 end
                     and pg_temp.call('0002', 'select public.app_my_points_by_source()') -> 'sources' @> '[{"key": "qualified_referral", "points": 20}]',
                     'a referral award reached a board, or left the balance: ' || sim.loyalty_cp_category_totals(pg_temp.u('0002'))::text
                     || ' ' || (pg_temp.call('0002', 'select public.app_my_qualification()') ->> 'points'));
  -- Champions' counted entries: the revised components by their own names (never Boost), exact, and the creator side of
  -- a member equal to their creator total.
  perform pg_temp.ok(exists (select 1 from sim.champions_counted_entries('-infinity') e
                             where e.member_id = pg_temp.u('0005') and e.category = 'reaction_author_share' and e.points = 1.875)
                     and not exists (select 1 from sim.champions_counted_entries('-infinity') e
                                     join sim.loyalty_ledger l on l.member_id = e.member_id and l.points = e.points
                                                              and sim.loyalty_confirmed_at(l.id) = e.confirmed_at
                                     where l.component in ('supporter', 'creator', 'reaction_author_share', 'reaction_original_share')
                                       and e.category = 'boost')
                     and (select sum(e.points) from sim.champions_counted_entries('-infinity') e
                          where e.member_id = pg_temp.u('0005') and sim.loyalty_cp_source_category(e.category) = 'creator')
                         = (sim.loyalty_cp_category_totals(pg_temp.u('0005')) ->> 'creators')::numeric,
                     'champions counted entries');
  -- Champions totals: whole CP, rounded down at each member's total, never per entry.
  perform pg_temp.sw('community_champions', true);
  update sim.champions_settings set launched_on = (now() - interval '410 days')::date, week_hold_min_weeks = 52, week_hold_multiple = 100;
  perform sim.champions_refresh();
  perform pg_temp.ok(exists (select 1 from sim.champions_totals t where t.period = 'all')
                     and not exists (
                       select 1 from (select e.member_id, sum(e.points) as pts
                                      from sim.champions_counted_entries((select (launched_on::timestamp) at time zone 'America/Toronto' from sim.champions_settings)) e
                                      where not ops.champions_excluded(e.member_id) group by e.member_id) x
                       full join (select * from sim.champions_totals where period = 'all') t on t.member_id = x.member_id
                       where t.points is distinct from case when x.pts >= 1 then floor(x.pts)::bigint end)
                     and exists (select 1 from sim.champions_counted_entries('-infinity') e group by e.member_id having sum(e.points) <> floor(sum(e.points))),
                     'champions totals: ' || (select jsonb_agg(t.points) from sim.champions_totals t where t.period = 'all')::text);
  perform pg_temp.sw('community_champions', false);
  n := (select count(*) from sim.loyalty_cp_awards c where sim.loyalty_award_state(c.award_id) = 'issued');
  r := sim.loyalty_cp_pool_simulation();
  perform pg_temp.ok((r ->> 'qualified_engagements')::bigint = n and (r ->> 'pool_cents')::numeric = round(n * 0.3, 2)
                     and (r ->> 'supporter_pool_cents')::numeric = (r ->> 'creator_pool_cents')::numeric and (r ->> 'research_only')::boolean
                     and not (r ->> 'redeemable')::boolean and (r ->> 'average_multiplier')::numeric > 1, 'the pool simulation: ' || r::text);
  raise notice 'PASS: sp005 revised engine: H app_my_connections (tiers, Deep connection 3.75x, next tier, the period), app_my_qualification (500 provisional, the confirmed points, checks, no valuation), points by source (supporter, creator, reaction shares), category totals and leaderboard data (every source in exactly one category, referral points on no board, Overall included, while still in the member balance and history, an unknown source in none; Champions entries exact and never Boost, totals rounded down at the member total), the simulated pool (% engagements, % cents, research only)', n, r ->> 'pool_cents';
end $$;

-- ---------------------------------------------------------------------------
-- I. Reconciliation; switching the engine off keeps every balance.
do $$
declare r jsonb; a sim.loyalty_awards; tampered bigint;
begin
  r := sim.loyalty_cp_reconcile();
  perform pg_temp.ok((r ->> 'ok')::boolean and (r ->> 'awards_checked')::int = (select count(*) from sim.loyalty_cp_awards) and (r ->> 'awards_checked')::int > 100,
                     'the shadow reconciliation: ' || r::text);
  r := sim.loyalty_reconcile();
  perform pg_temp.ok((r ->> 'ok')::boolean, 'sim.loyalty_reconcile: ' || (r -> 'failures')::text);
  -- A tampered row is found (undone with the inner block).
  begin
    tampered := (select l.id from sim.loyalty_ledger l join sim.loyalty_cp_awards c on c.award_id = l.award_id where l.component = 'supporter' order by l.id limit 1);
    alter table sim.loyalty_ledger disable trigger loyalty_ledger_append_only;
    update sim.loyalty_ledger set points = points + 0.001 where id = tampered;
    alter table sim.loyalty_ledger enable trigger loyalty_ledger_append_only;
    r := sim.loyalty_cp_reconcile();
    perform pg_temp.ok(not (r ->> 'ok')::boolean and (r ->> 'differences')::int = 1 and r #>> '{first_differences,0,check}' = 'ledger', 'a tampered row: ' || r::text);
    raise exception 'rv-undo';
  exception when others then
    if sqlerrm <> 'rv-undo' then raise; end if;
  end;
  perform pg_temp.ok((sim.loyalty_cp_reconcile() ->> 'ok')::boolean, 'the undo');
  -- Off: every balance kept; EB2 exactly as before.
  create temp table rv_bal as select g, pg_temp.bal(lpad(g::text, 4, '0')) as bal from generate_series(2, 32) g;
  perform pg_temp.sw('live_points', false);
  perform pg_temp.ok(not exists (select 1 from rv_bal where pg_temp.bal(lpad(g::text, 4, '0')) <> bal), 'a balance changed with the switch off');
  a := pg_temp.pv('0002', '0003', 370.1);
  perform pg_temp.ok(a.base_points = 4 and pg_temp.rows(a.id) ? 'base:0002' and not (pg_temp.rows(a.id) ? 'creator:0003')
                     and not exists (select 1 from sim.loyalty_cp_awards where award_id = a.id), 'switch off again: ' || to_jsonb(a)::text || pg_temp.rows(a.id)::text);
  perform pg_temp.ok((pg_temp.call('0002', 'select public.app_my_connections()') ->> 'in_force')::boolean = false, 'in_force with the switch off');
  perform pg_temp.ok((sim.loyalty_cp_reconcile() ->> 'ok')::boolean and (sim.loyalty_reconcile() ->> 'ok')::boolean, 'the reconciliation after the switch off');
  raise notice 'PASS: sp005 revised engine: I the shadow reconciliation recomputes every revised award and agrees (a tampered row is found); sim.loyalty_reconcile holds; off, every balance is kept and EB2 applies exactly as before (4 CP, nothing for the creator, no revised record)';
end $$;

rollback;
