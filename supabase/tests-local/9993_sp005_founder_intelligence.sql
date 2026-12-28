-- TEST ONLY (throwaway databases). SP-PRODUCT-005H founder intelligence (20270129600000). One transaction, rolled
-- back. Proves:
--   * access: app_founder_intelligence answers the founder only; a member, a tester, a sample creator and a visitor are
--     refused, whatever the switch; not_available while founder_intelligence is off; only 7, 28, 90 or 365 days;
--     Cache-Control no-store; the helpers are closed to every client role;
--   * the groups (H11): founder, tester and sample activity and an account under an account hold are reported apart,
--     never in the genuine figures (the seeded founder, tester and sample points change only their own group);
--   * each aggregate on seeded data (as the difference from the same report just before seeding, so whatever an
--     earlier test left in this database cannot matter): issuance with its series and cumulative total (H1),
--     allocations by source and qualified engagements with points by side (H2), reaction attribution with the withheld
--     share (H3), qualification against 2,500 CP and the candidate thresholds (H4), weekly consumers, creators and
--     connections (H5), retention, with the multipliers pending the revised engine and the superseded levels not read
--     (H6), concentration, with the calculation itself checked on known values, fractional ones included (H7), holds,
--     decisions, flags and signals (H8), referrals (H9), the revised economy's simulated pool of CA$3 per 1,000
--     qualified engagements and the value per 1,000 CP it implies (H10);
--   * no member identity in the answer (no id, username or display name), and nothing written by reading it.
--
--   F 01 founder  T 02 tester  S 03 sample creator  A 04, B 05 genuine creators  06..10 genuine viewers
--   M 11 genuine member  H 12 under an account hold (other)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99500' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 founder intelligence: %', what; end if;
end $$;
create function pg_temp.report(m text, days int default 28) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_founder_intelligence(%s)', days));
$$;
-- A number in the answer, by path ('{issuance,confirmed_period}'); 0 when absent.
create function pg_temp.n(r jsonb, path text[]) returns numeric language sql immutable as $$ select coalesce((r #>> path)::numeric, 0) $$;
-- The change of a figure from the baseline (the report just before seeding, and just after).
create temp table baseline (r jsonb);
create temp table after_seed (r jsonb);
create temp table before_read (w text);
create function pg_temp.d(path text[]) returns numeric language sql as $$
  select pg_temp.n((select x.r from after_seed x), path) - pg_temp.n((select x.r from baseline x), path);
$$;
create function pg_temp.award(m text, c text, outcome text, at timestamptz, holds text[] default '{}', reason text default null) returns bigint language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at, hold_reasons, created_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), pg_temp.u(c), at, outcome,
          case outcome when 'pending_review' then 'pending_review' when 'not_awarded' then coalesce(reason, 'not_new_content') end,
          case when outcome = 'not_awarded' then 0 else 4 end, 0, 'loyalty-eb2',
          case when outcome = 'pending_review' then 'suspicious' else 'legitimate_high_volume' end,
          case when outcome = 'pending_review' then now() - interval '1 day' end, holds, at)
  returning id;
$$;
create function pg_temp.led(m text, a bigint, p_component text, p_status text, p_points int, at timestamptz default now()) returns bigint language sql as $$
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, p_component, p_status, p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), at)
  returning id;
$$;
create function pg_temp.pts(m text, p_action text, p_points int, p_status text, at timestamptz default now()) returns bigint language sql as $$
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u(m), p_action, p_points, false, p_status, 'gam2-v1', 'test:' || gen_random_uuid(), true, at)
  returning id;
$$;
create function pg_temp.shadow(m text, kind text, points numeric, c text default null) returns void language sql as $$
  insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, creator_id)
  values (pg_temp.u(m), kind, points, 'shadow:' || kind || ':fi' || replace(gen_random_uuid()::text, '-', ''), (sim.shadow_config_active()).version,
          case when c is not null then pg_temp.u(c) end);
$$;
-- What reading must never change.
create function pg_temp.written() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                   (select count(*) from sim.shadow_ledger), (select count(*) from sim.shadow_pairs), (select count(*) from sim.loyalty_live_shares),
                   (select count(*) from sim.loyalty_review_signals), (select count(*) from sim.financial_holds), (select count(*) from ops.feature_switch_events),
                   (select count(*) from ops.registrations), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'fi-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 12) n;
reset role;
update public.profiles set username = 'fi_user_' || right(id::text, 2), display_name = 'Intel Person ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d99500%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('fi-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:fi', null, null, null, null, 'fi test: none required');
select ops.set_policy_requirements('fan', null, null, null, null, 'fi test: none required');
select ops.set_policy_requirements('tester', null, null, null, null, 'fi test: none required');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'fi-test');
select ops.grant_member_access(pg_temp.u('02'), 'tester', 'fi-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'fi-test') from generate_series(3, 12) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 12) n on conflict do nothing;
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) values (pg_temp.u('03'), 'sample_creator', 'int.food', 'Sample', 'test');

-- ===========================================================================
-- 1. Access, the switch and the period.
do $$
declare w text; r jsonb;
begin
  perform pg_temp.ok(not ops.feature_on('founder_intelligence'), 'founder_intelligence starts off');
  perform pg_temp.ok(pg_temp.report('01') ->> 'error' = 'not_available', 'the founder is refused while the switch is off: ' || pg_temp.report('01')::text);
  foreach w in array array['02', '03', '11'] loop
    perform pg_temp.ok(pg_temp.report(w) ->> 'error' = 'not_founder', format('account %s is refused while off: %s', w, pg_temp.report(w)));
  end loop;
  perform pg_temp.ok(pg_temp.report(null) ->> 'error' ~ 'permission denied', 'a visitor cannot call it: ' || pg_temp.report(null)::text);
  update ops.feature_switches set enabled = true where feature = 'founder_intelligence';
  foreach w in array array['02', '03', '11', '12'] loop
    perform pg_temp.ok(pg_temp.report(w) ->> 'error' = 'not_founder', format('account %s (tester, sample, member, held) is refused: %s', w, pg_temp.report(w)));
  end loop;
  perform pg_temp.ok(pg_temp.report(null) ->> 'error' ~ 'permission denied', 'a visitor cannot call it with the switch on');
  foreach w in array array['0', '1', '30', '366', 'null'] loop
    perform pg_temp.ok(pg_temp.q('01', format('select public.app_founder_intelligence(%s)', w)) ->> 'error' = 'invalid_request', 'a period of ' || w || ' days is refused');
  end loop;
  perform pg_temp.ok(not (pg_temp.q('01', 'select public.app_founder_intelligence()') ? 'error'), 'the founder reads the default 28 days');
  perform set_config('response.headers', '', true);
  r := pg_temp.report('01', 7);
  perform pg_temp.ok(not (r ? 'error') and r ->> 'days' = '7' and r #>> '{issuance,bucket}' = 'day', 'the founder reads 7 days, by day: ' || left(r::text, 200));
  perform pg_temp.ok(current_setting('response.headers', true) = '[{"Cache-Control": "no-store"}]', 'the answer is marked no-store');
  perform pg_temp.ok(pg_temp.report('01', 90) #>> '{issuance,bucket}' = 'week' and pg_temp.report('01', 365) #>> '{issuance,bucket}' = 'month',
                     '90 days by week, 365 by month');
  perform pg_temp.ok(jsonb_array_length(pg_temp.report('01', 7) #> '{issuance,series}') = 8, '7 days: eight daily buckets, today included');
  foreach w in array array['sim.loyalty_founder_intelligence(integer)', 'sim.loyalty_founder_groups()', 'sim.loyalty_founder_entries()',
                           'sim.loyalty_founder_concentration(numeric[])'] loop
    perform pg_temp.ok(not has_function_privilege('authenticated', w, 'execute') and not has_function_privilege('anon', w, 'execute')
                       and not has_function_privilege('service_role', w, 'execute'), w || ' is closed to client roles');
  end loop;
  perform pg_temp.ok(pg_temp.q('01', 'select sim.loyalty_founder_intelligence(28)') ->> 'error' ~ 'permission denied', 'even the founder cannot call the helper directly');
  raise notice 'PASS: sp005 founder intelligence: founder only (member, tester, sample, held and visitor refused), not_available while off, 7/28/90/365 days only, no-store, helpers closed';
end $$;

-- ===========================================================================
-- 2. The calculation of concentration (H7) on known values.
do $$
declare c jsonb;
begin
  c := sim.loyalty_founder_concentration(array[1, 1, 1, 1, 1, 1, 1, 1, 1, 91]::numeric[]);
  perform pg_temp.ok(c = '{"members": 10, "points": 100, "top1_share": 0.9100, "top10_share": 0.9100, "gini": 0.8100}'::jsonb, 'one member with 91 of 100: ' || c::text);
  c := sim.loyalty_founder_concentration(array[5, 5, 5, 5, 0]::numeric[]);
  perform pg_temp.ok(c = '{"members": 4, "points": 20, "top1_share": 0.2500, "top10_share": 0.2500, "gini": 0.0000}'::jsonb, 'equal shares, zero left out: ' || c::text);
  c := sim.loyalty_founder_concentration(array(select 1::numeric from generate_series(1, 150)) || array[350]::numeric[]);
  perform pg_temp.ok((c ->> 'members')::int = 151 and (c ->> 'top1_share')::numeric = round(351 / 500.0, 4) and (c ->> 'top10_share')::numeric = round(365 / 500.0, 4),
                     'top 1% of 151 is two members, top 10% sixteen: ' || c::text);
  c := sim.loyalty_founder_concentration('{}'::numeric[]);
  perform pg_temp.ok(c = '{"members": 0, "points": 0, "top1_share": null, "top10_share": null, "gini": null}'::jsonb, 'nobody: ' || c::text);
  -- Fixed-precision points: fractions are kept exactly, never rounded to whole points.
  c := sim.loyalty_founder_concentration(array[0.5, 1.875, 1.875, 0.75]::numeric[]);
  perform pg_temp.ok((c ->> 'members')::int = 4 and (c ->> 'points')::numeric = 5.000 and (c ->> 'top1_share')::numeric = 0.3750
                     and (c ->> 'top10_share')::numeric = 0.3750, 'fractional points summed exactly: ' || c::text);
  raise notice 'PASS: sp005 founder intelligence: concentration (top 1%%, top 10%%, Gini) on known values';
end $$;

-- ===========================================================================
-- 3. Seeded data, compared with the report just before it.
insert into baseline select pg_temp.report('01', 28);

do $$
declare a1 bigint; a4 bigint; a8 bigint; e4 bigint; l4 bigint;
begin
  -- Genuine views this period: 06 -> A (with a Boost), 07 -> A, 09 -> A (reversed by the founder), 06 -> S (a sample
  -- creator: 06's points are genuine, the pair is not), 07 -> B's reaction (the original removed: half withheld).
  a1 := pg_temp.award('06', '04', 'issued', now());
  perform pg_temp.led('06', a1, 'base', 'recognized', 4);
  perform pg_temp.led('06', a1, 'bonus', 'recognized', 4);
  perform pg_temp.led('07', pg_temp.award('07', '04', 'issued', now()), 'base', 'recognized', 4);
  a4 := pg_temp.award('09', '04', 'issued', now());
  e4 := pg_temp.led('09', a4, 'base', 'recognized', 4);
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, reverses, actor, reason)
  values (pg_temp.u('09'), a4, 'base', 'reversal', -4, 'loyalty-eb2', 'loyalty:test:rev' || e4, e4, 'founder:' || pg_temp.u('01'), 'fi test reversal');
  perform pg_temp.led('06', pg_temp.award('06', '03', 'issued', now()), 'base', 'recognized', 4);
  a8 := pg_temp.award('07', '05', 'issued', now());
  perform pg_temp.led('07', a8, 'base', 'recognized', 4);
  perform pg_temp.led('05', a8, 'reaction_share', 'recognized', 2);
  insert into sim.loyalty_live_shares (award_id, viewer_id, post_id, creator_id, level, level_name, view_points, creator_side, attribution,
                                       original_creator_id, creator_points, original_points, withheld_points, withheld_reason, viewer_class, settings_version)
  values (a8, pg_temp.u('07'), gen_random_uuid(), pg_temp.u('05'), 1, 'New', 4, 4, 'original_removed_by_moderation', pg_temp.u('04'), 2, 0, 2,
          'original_removed_by_moderation', 'actual', 1),
         (a1, pg_temp.u('06'), gen_random_uuid(), pg_temp.u('04'), 2, 'Growing', 4, 4, 'post', null, 4, 0, 0, null, 'actual', 1);
  -- A view ring hold, overdue: 08 -> B.
  perform pg_temp.led('08', pg_temp.award('08', '05', 'pending_review', now(), array['view_ring']), 'base', 'pending_review', 4);
  -- Not awarded: 11 -> A.
  perform pg_temp.award('11', '04', 'not_awarded', now(), '{}', 'not_new_content');
  -- The previous period: 06 -> A (35 days ago, retained) and 10 -> B (40 days ago, not back).
  perform pg_temp.led('06', pg_temp.award('06', '04', 'issued', now() - interval '35 days'), 'base', 'recognized', 4, now() - interval '35 days');
  perform pg_temp.led('10', pg_temp.award('10', '05', 'issued', now() - interval '40 days'), 'base', 'recognized', 4, now() - interval '40 days');
  -- Founder, tester and sample views: their own groups only (the existing sample guard writes no ledger entry for the
  -- sample creator's view: its award is still counted under integrity).
  perform pg_temp.led('01', pg_temp.award('01', '04', 'issued', now()), 'base', 'recognized', 4);
  perform pg_temp.led('02', pg_temp.award('02', '04', 'issued', now()), 'base', 'recognized', 4);
  perform pg_temp.led('03', pg_temp.award('03', '04', 'issued', now()), 'base', 'recognized', 4);
  -- Legacy ledger: A's referral (10, this period) and earlier legacy points that take A past 2,500.
  l4 := pg_temp.pts('04', 'qualified_referral', 10, 'recognized');
  perform pg_temp.pts('04', 'like', 2500, 'recognized', now() - interval '100 days');
  -- Referrals: 11 joined through A (verified), 10 through the founder.
  insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at, claimed_at)
  values (pg_temp.u('11'), 'referral', pg_temp.u('04'), 'fan', now(), now()), (pg_temp.u('10'), 'referral', pg_temp.u('01'), 'fan', now(), now());
  -- The shadow simulation.
  perform pg_temp.shadow('06', 'view', 4, '04');
  perform pg_temp.shadow('04', 'creator', 4, '04');
  perform pg_temp.shadow('05', 'reaction_original', 2, '05');
  perform pg_temp.shadow('07', 'view', 1.5, '05');
  perform pg_temp.shadow('04', 'referral', 20);
  perform pg_temp.shadow('01', 'view', 6, '04');
  insert into sim.shadow_pairs (member_id, creator_id, eff_weeks, last_week, level, config_version)
  values (pg_temp.u('06'), pg_temp.u('04'), 2, 1, 2, (sim.shadow_config_active()).version),
         (pg_temp.u('01'), pg_temp.u('04'), 2, 1, 2, (sim.shadow_config_active()).version);
  insert into sim.shadow_qualifications (member_id, config_version) values (pg_temp.u('04'), (sim.shadow_config_active()).version);
  -- Integrity: a flag, an open review signal, an account hold on H.
  insert into sim.integrity_flags (kind, member_id, other_id, day) values ('reciprocal_engagement', pg_temp.u('06'), pg_temp.u('07'), (now() at time zone 'America/Toronto')::date);
  insert into sim.loyalty_review_signals (kind, member_id, source) values ('coordinated_farming', pg_temp.u('09'), 'fi test');
  insert into sim.financial_holds (member_id, scope, reason, justification, member_message, placed_by)
  values (pg_temp.u('12'), 'account', 'fi test hold', 'fi test justification', 'Your account is under review.', 'founder:test');
end $$;

insert into before_read select pg_temp.written();
insert into after_seed select pg_temp.report('01', 28);

do $$
declare
  r jsonb := (select x.r from after_seed x);
  wk jsonb := (select x.r from after_seed x) #> '{connections,weeks}';
  wk0 jsonb := (select x.r from baseline x) #> '{connections,weeks}';
begin
  perform pg_temp.ok(not (r ? 'error'), 'the report reads: ' || left(r::text, 300));
  -- H11: the groups.
  perform pg_temp.ok((select array_agg(g.grp order by g.member_id) from sim.loyalty_founder_groups() g where g.member_id::text like '00000000-0000-4000-8000-0000d99500%')
                     = array['founder', 'test', 'sample', 'genuine', 'genuine', 'genuine', 'genuine', 'genuine', 'genuine', 'genuine', 'genuine', 'other'],
                     'the groups of the seeded accounts');
  -- Every seeded account existed before the baseline: only H moved, from genuine to other (its account hold).
  perform pg_temp.ok(pg_temp.d('{groups,genuine,accounts}') = -1 and pg_temp.d('{groups,founder,accounts}') = 0 and pg_temp.d('{groups,test,accounts}') = 0
                     and pg_temp.d('{groups,sample,accounts}') = 0 and pg_temp.d('{groups,other,accounts}') = 1, 'accounts by group: ' || (r -> 'groups')::text);
  perform pg_temp.ok(pg_temp.d('{groups,genuine,points_period}') = 32 and pg_temp.d('{groups,founder,points_period}') = 4
                     and pg_temp.d('{groups,test,points_period}') = 4 and pg_temp.d('{groups,sample,points_period}') = 0
                     and pg_temp.d('{groups,other,points_period}') = 0, 'points by group: ' || (r -> 'groups')::text);
  -- H1: issuance.
  perform pg_temp.ok(pg_temp.d('{issuance,confirmed_period}') = 32 and pg_temp.d('{issuance,confirmed_all_time}') = 2540
                     and pg_temp.d('{issuance,members_period}') = 4 and pg_temp.d('{issuance,pending_now}') = 4 and pg_temp.d('{issuance,reversed_period}') = 4,
                     'issuance: ' || ((r -> 'issuance') - 'series')::text);
  perform pg_temp.ok(jsonb_array_length(r #> '{issuance,series}') = 29
                     and (r #> '{issuance,series}' -> -1 ->> 'start') = to_char(now() at time zone 'America/Toronto', 'YYYY-MM-DD')
                     and (r #> '{issuance,series}' -> -1 ->> 'points')::numeric - ((select x.r from baseline x) #> '{issuance,series}' -> -1 ->> 'points')::numeric = 32
                     and (r #> '{issuance,series}' -> -1 ->> 'cumulative')::numeric = (r #>> '{issuance,confirmed_all_time}')::numeric,
                     'the series ends today with the period''s points and the cumulative total: ' || (r #> '{issuance,series}' -> -1)::text);
  -- H2: allocations (A's referral counts on the supporter side: 06, 07 and A).
  perform pg_temp.ok(pg_temp.d('{allocations,live,by_source,view}') = 16 and pg_temp.d('{allocations,live,by_source,boost}') = 4
                     and pg_temp.d('{allocations,live,by_source,reaction_share}') = 2 and pg_temp.d('{allocations,live,by_source,referral}') = 10
                     and pg_temp.d('{allocations,live,by_source,creator_share}') = 0 and pg_temp.d('{allocations,live,by_source,legacy}') = 0
                     and pg_temp.d('{allocations,live,audience_members}') = 3 and pg_temp.d('{allocations,live,creator_members}') = 1
                     and pg_temp.d('{allocations,live,both_members}') = 0, 'live allocations: ' || (r #> '{allocations,live}')::text);
  perform pg_temp.ok(pg_temp.d('{allocations,shadow,by_kind,view}') = 5.5 and pg_temp.d('{allocations,shadow,by_kind,creator}') = 4
                     and pg_temp.d('{allocations,shadow,by_kind,reaction_original}') = 2 and pg_temp.d('{allocations,shadow,by_kind,referral}') = 20
                     and pg_temp.d('{allocations,shadow,audience_members}') = 2 and pg_temp.d('{allocations,shadow,creator_members}') = 2,
                     'shadow allocations, the founder''s shadow view left out: ' || (r #> '{allocations,shadow}')::text);
  -- The revised economy: qualified engagements (genuine pairs, issued and not reversed: 06 -> A, 07 -> A and 07 -> B
  -- this period, two more before it; the reversed, held, not awarded, sample-creator, founder and tester views are not),
  -- points by side (A's referral on the supporter side, the adopted founder default) and the creator share of them; the
  -- multiplier figures are pending the revised engine. Since 20270130200000 the engine is the one the award path selects
  -- (revised by default) and the multipliers stay pending while the revised engine has recorded no award (tested in 9997).
  perform pg_temp.ok(r #>> '{economy,engine}' = case when to_regprocedure('sim.loyalty_founder_side(text)') is null then 'pending' else 'revised' end and pg_temp.d('{economy,qualified_engagements_period}') = 3
                     and pg_temp.d('{economy,qualified_engagements_all_time}') = 5
                     and pg_temp.d('{economy,points_by_side,supporter}') = 30 and pg_temp.d('{economy,points_by_side,creator}') = 2
                     and pg_temp.d('{economy,points_by_side,other}') = 0 and (r #>> '{economy,target_creator_share}')::numeric = 0.5
                     and (r #>> '{economy,creator_share}')::numeric = round((r #>> '{economy,points_by_side,creator}')::numeric
                           / ((r #>> '{economy,points_by_side,creator}')::numeric + (r #>> '{economy,points_by_side,supporter}')::numeric), 4)
                     and (r #>> '{economy,points_per_engagement}')::numeric = round((r #>> '{issuance,confirmed_period}')::numeric / (r #>> '{economy,qualified_engagements_period}')::numeric, 4)
                     and (r #> '{economy,average_multiplier}') = 'null'::jsonb and (r #> '{economy,multiplier_distribution}') = 'null'::jsonb
                     and (r #> '{economy,pending}') @> '["average_multiplier", "multiplier_distribution"]'
                     and (r #> '{economy,engagements_series}' -> -1 ->> 'engagements')::int - ((select x.r from baseline x) #> '{economy,engagements_series}' -> -1 ->> 'engagements')::int = 3,
                     'the revised economy figures: ' || ((r -> 'economy') - 'engagements_series')::text);
  -- H3: reactions.
  perform pg_temp.ok(pg_temp.d('{reactions,live,awards}') = 1 and pg_temp.d('{reactions,live,author_points}') = 2 and pg_temp.d('{reactions,live,original_points}') = 0
                     and pg_temp.d('{reactions,live,withheld_points}') = 2 and pg_temp.d('{reactions,live,by_attribution,original_removed_by_moderation}') = 1
                     and pg_temp.d('{reactions,live,withheld_by_reason,original_removed_by_moderation}') = 2 and not (r #> '{reactions,live,by_attribution}' ? 'post'),
                     'reaction attribution with the withheld half: ' || (r #> '{reactions}')::text);
  perform pg_temp.ok(pg_temp.d('{reactions,shadow,original_entries}') = 1 and pg_temp.d('{reactions,shadow,original_points}') = 2, 'shadow reaction originals');
  -- H4: qualification.
  perform pg_temp.ok((r #>> '{qualification,threshold}')::int = 2500 and (r #>> '{qualification,provisional}')::boolean
                     and pg_temp.d('{qualification,members}') = -1 and pg_temp.d('{qualification,reached}') = 1 and pg_temp.d('{qualification,shadow_qualified}') = 1,
                     'qualification: ' || (r -> 'qualification')::text);
  perform pg_temp.ok((r #> '{qualification,candidates}') @> '[{"threshold": 250}, {"threshold": 500}, {"threshold": 1000}, {"threshold": 1500}, {"threshold": 2500}]'
                     and jsonb_array_length(r #> '{qualification,candidates}') = 5 and (r #>> '{qualification,preferred_candidate}')::int = 500
                     and (select bool_and((c ->> 'reached')::int - (c0 ->> 'reached')::int = 1)
                          from jsonb_array_elements(r #> '{qualification,candidates}') with ordinality a(c, i)
                          join jsonb_array_elements((select x.r from baseline x) #> '{qualification,candidates}') with ordinality b(c0, j) on i = j),
                     'candidate thresholds, only A past each: ' || (r #> '{qualification,candidates}')::text);
  perform pg_temp.ok((r #> '{qualification,bands}') @> '[{"from": 0, "to": 0}, {"from": 1, "to": 499}, {"from": 500, "to": 1249}, {"from": 1250, "to": 2499}, {"from": 2500, "to": null}]'
                     and ((r #> '{qualification,bands}' -> 0 ->> 'members')::int - ((select x.r from baseline x) #> '{qualification,bands}' -> 0 ->> 'members')::int) = -6
                     and ((r #> '{qualification,bands}' -> 1 ->> 'members')::int - ((select x.r from baseline x) #> '{qualification,bands}' -> 1 ->> 'members')::int) = 4
                     and ((r #> '{qualification,bands}' -> 4 ->> 'members')::int - ((select x.r from baseline x) #> '{qualification,bands}' -> 4 ->> 'members')::int) = 1,
                     'qualification bands: ' || (r #> '{qualification,bands}')::text);
  -- H5: this week's consumers, creators and connections (genuine pairs; the sample creator, founder and tester left out).
  perform pg_temp.ok((wk -> -1 ->> 'consumers')::int - (wk0 -> -1 ->> 'consumers')::int = 4 and (wk -> -1 ->> 'creators')::int - (wk0 -> -1 ->> 'creators')::int = 2
                     and (wk -> -1 ->> 'connections')::int - (wk0 -> -1 ->> 'connections')::int = 5
                     and pg_temp.d('{connections,consumers_period}') = 4 and pg_temp.d('{connections,creators_period}') = 2 and pg_temp.d('{connections,connections_period}') = 5,
                     'weekly connections: ' || (wk -> -1)::text || ' ' || ((r -> 'connections') - 'weeks')::text);
  -- H6: retention; the relationship multipliers come with the revised engine, and the superseded levels are not read.
  perform pg_temp.ok(pg_temp.d('{retention,active_previous}') = 2 and pg_temp.d('{retention,retained}') = 1 and pg_temp.d('{retention,active_period}') = 4
                     and (r #> '{retention,multipliers}') = 'null'::jsonb and (r #>> '{retention,multipliers_pending}')::boolean
                     and position('level' in r::text) = 0,
                     'retention: ' || (r -> 'retention')::text);
  -- H7: concentration.
  perform pg_temp.ok(pg_temp.d('{concentration,all,members}') = 4 and pg_temp.d('{concentration,all,points}') = 32
                     and pg_temp.d('{concentration,audience,members}') = 3 and pg_temp.d('{concentration,creator,members}') = 1
                     and pg_temp.d('{concentration,shadow_creator,members}') = 2, 'concentration: ' || (r -> 'concentration')::text);
  -- H8: integrity (every account).
  perform pg_temp.ok(pg_temp.d('{integrity,awards,issued}') = 8 and pg_temp.d('{integrity,awards,pending_review}') = 1 and pg_temp.d('{integrity,awards,not_awarded}') = 1
                     and pg_temp.d('{integrity,not_awarded_by_reason,not_new_content}') = 1 and pg_temp.d('{integrity,hold_reasons,view_ring}') = 1
                     and pg_temp.d('{integrity,open_holds}') = 1 and pg_temp.d('{integrity,open_ring_holds}') = 1 and pg_temp.d('{integrity,overdue_holds}') = 1
                     and pg_temp.d('{integrity,open_holds_by_group,genuine}') = 1
                     and pg_temp.d('{integrity,decisions,reversed}') = 1 and pg_temp.d('{integrity,decisions,by_founder}') = 1 and pg_temp.d('{integrity,decisions,released}') = 0
                     and pg_temp.d('{integrity,flags,reciprocal_engagement}') = 1 and pg_temp.d('{integrity,signals_opened}') = 1 and pg_temp.d('{integrity,signals_open}') = 1
                     and pg_temp.d('{integrity,account_holds_open}') = 1, 'integrity: ' || (r -> 'integrity')::text);
  -- H9: referrals.
  perform pg_temp.ok(pg_temp.d('{referrals,joined}') = 1 and pg_temp.d('{referrals,verified}') = 1 and pg_temp.d('{referrals,referrers}') = 1
                     and pg_temp.d('{referrals,joined_other_referrers}') = 1 and pg_temp.d('{referrals,awarded}') = 1 and pg_temp.d('{referrals,points}') = 10
                     and pg_temp.d('{referrals,points_values,10}') = 1 and (r #>> '{referrals,rule_points}')::int = 10
                     and pg_temp.d('{referrals,shadow_referral_points}') = 20, 'referrals: ' || (r -> 'referrals')::text);
  -- H10: the simulated pool, CA$3 per 1,000 qualified engagements (not per 1,000 CP), and the value per 1,000 CP it implies.
  perform pg_temp.ok((r #>> '{exposure,pool_cents_per_1000_engagements}')::numeric = 300
                     and (r #>> '{exposure,qualified_engagements_period}') = (r #>> '{economy,qualified_engagements_period}')
                     and (r #>> '{exposure,pool_period_cents}')::numeric = round((r #>> '{exposure,qualified_engagements_period}')::numeric * 0.3, 2)
                     and (r #>> '{exposure,pool_all_time_cents}')::numeric = round((r #>> '{exposure,qualified_engagements_all_time}')::numeric * 0.3, 2)
                     and pg_temp.d('{exposure,pool_period_cents}') = 0.9 and pg_temp.d('{exposure,pool_all_time_cents}') = 1.5
                     and (r #>> '{exposure,points_period}') = (r #>> '{issuance,confirmed_period}')
                     and (r #>> '{exposure,effective_cents_per_1000_cp_period}')::numeric
                         = round((r #>> '{exposure,pool_period_cents}')::numeric * 1000 / (r #>> '{exposure,points_period}')::numeric, 2)
                     and pg_temp.d('{exposure,outstanding_points}') = 2540 and pg_temp.d('{exposure,over_threshold_points}') = 2510
                     and pg_temp.d('{exposure,shadow_outstanding_points}') = 31.5 and (r #>> '{exposure,redeemable}')::boolean = false
                     and not (r -> 'exposure' ? 'cents_per_1000'),
                     'the simulated pool: ' || (r -> 'exposure')::text);
  -- Sources.
  perform pg_temp.ok((r #>> '{sources,live_points_on}')::boolean = false and pg_temp.d('{sources,live_shares}') = 2 and pg_temp.d('{sources,shadow_entries}') = 6,
                     'sources: ' || (r -> 'sources')::text);
  -- No member identity.
  perform pg_temp.ok(r::text !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-' and position('fi_user_' in r::text) = 0 and position('Intel Person' in r::text) = 0
                     and position('example.test' in r::text) = 0, 'the answer names nobody');
  raise notice 'PASS: sp005 founder intelligence: groups apart (H11); issuance and cumulative (H1), allocations, qualified engagements and points by side (H2), reactions with the withheld half (H3), qualification and candidate thresholds (H4), weekly connections (H5), retention with multipliers pending (H6), concentration (H7), integrity (H8), referrals (H9), the simulated pool per 1,000 qualified engagements (H10) exactly on seeded data, amounts numeric; nobody named';
end $$;

-- ===========================================================================
-- 4. Reading writes nothing; the switch off again refuses.
do $$
begin
  perform pg_temp.report('01', 7);
  perform pg_temp.report('01', 365);
  perform pg_temp.ok(pg_temp.written() = (select w from before_read), 'reading wrote nothing');
  update ops.feature_switches set enabled = false where feature = 'founder_intelligence';
  perform pg_temp.ok(pg_temp.report('01') ->> 'error' = 'not_available', 'off again: refused');
  raise notice 'PASS: sp005 founder intelligence: reading writes nothing (awards, ledgers, shadow, holds, signals, switches unchanged); refused once off again';
end $$;

rollback;
