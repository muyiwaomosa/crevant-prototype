-- TEST ONLY (throwaway databases). SP-PRODUCT-005H founder dashboard, revised components (20270130200000). One
-- transaction, rolled back. Proves:
--   * the side of each source (sim.loyalty_founder_side) follows the revised engine's own category map
--     (sim.loyalty_cp_source_category): supporter, creator and other as the engine draws them, both halves of a
--     reaction's creator side on the creator side; referral points on the supporter side (the dashboard's adopted
--     founder default) though the engine excludes them from every board; an unknown source excluded (fail closed);
--     the helper is closed to every client role;
--   * on seeded data (as the difference from the report just before seeding), the revised components (supporter,
--     creator, reaction_author_share, reaction_original_share, fractional) land on their side in points by side, in
--     allocations by source and members, and in concentration by side, and the earlier components (base and bonus as
--     view and boost, creator_share, reaction_share), referral and legacy points still land where they did;
--   * the side total (points per engagement) is supporter + creator + other, and a source mapped to excluded counts on
--     no side and not in that total while issuance still counts it (shown by mapping legacy to excluded inside the
--     transaction);
--   * reaction attribution and withheld shares read the revised engine's record (sim.loyalty_cp_awards) as well as the
--     earlier engine's (sim.loyalty_live_shares), each award once (a share record of a revised award is not counted);
--   * economy.engine is the selected engine (revised by default, weekly_superseded once the founder selects it) and
--     economy.engine_in_force follows live_points with it; with no revised award recorded the multipliers stay pending,
--     and once there are revised awards the average multiplier, the distribution and the retention multipliers (each
--     relationship at its latest award's multiplier) come from them;
--   * the answer keeps its keys (points by side: supporter, creator, other) and reading writes nothing.
--
--   F 01 founder  A 04 earlier creator (creator_share, reaction_share)  B 05 revised creator who also supports
--   (creator, reaction_author_share, supporter)  06 earlier viewer (base, bonus) who also supports under the revised
--   engine  07 revised viewer (supporter)  O 08 original creator (reaction_original_share)  R 09 referrer
--   L 10 legacy points
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99700' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 dashboard components: %', what; end if;
end $$;
create function pg_temp.report(m text, days int default 28) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_founder_intelligence(%s)', days));
$$;
create function pg_temp.n(r jsonb, path text[]) returns numeric language sql immutable as $$ select coalesce((r #>> path)::numeric, 0) $$;
create temp table baseline (r jsonb);
create temp table after_seed (r jsonb);
create function pg_temp.d(path text[]) returns numeric language sql as $$
  select pg_temp.n((select x.r from after_seed x), path) - pg_temp.n((select x.r from baseline x), path);
$$;
create function pg_temp.award(m text, c text, at timestamptz default now()) returns bigint language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points, bonus_points,
                                  config_version, integrity_class, hold_reasons, created_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), pg_temp.u(c), at, 'issued', 4, 0, 'loyalty-eb2', 'legitimate_high_volume', '{}', at)
  returning id;
$$;
-- The revised engine's record of an award (thousandths): base 1 CP times the multiplier, the creator side split.
create function pg_temp.cp(a bigint, mult numeric, attr text, creator_milli bigint, original_milli bigint, withheld_milli bigint,
                           p_reason text default null, original text default null) returns void language sql as $$
  insert into sim.loyalty_cp_awards (award_id, viewer_id, post_id, creator_id, qualified_at, relationship_start, period_index, credited_months,
                                     active_months, tier, tier_name, multiplier, base_points, viewer_milli, creator_side_milli, attribution,
                                     original_creator_id, original_post_id, creator_milli, original_milli, withheld_milli, withheld_reason,
                                     viewer_class, creator_class, original_class, settings_version, rows_written)
  select w.id, w.member_id, w.post_id, w.creator_id, w.qualified_at, w.qualified_at - interval '60 days', 1, 1, 2, 2, 'Growing', mult, 1,
         (mult * 1000)::bigint, (mult * 1000)::bigint, attr, case when original is not null then pg_temp.u(original) end,
         case when original is not null then gen_random_uuid() end, creator_milli, original_milli, withheld_milli, p_reason,
         'actual', 'actual', case when original is not null then 'actual' end, 1, 2
  from sim.loyalty_awards w where w.id = a;
$$;
-- The earlier engine's creator side record of an award (whole CP).
create function pg_temp.share(a bigint, attr text, creator_points int, original_points int, withheld_points int, p_reason text default null) returns void language sql as $$
  insert into sim.loyalty_live_shares (award_id, viewer_id, post_id, creator_id, level, level_name, view_points, creator_side, attribution,
                                       original_creator_id, creator_points, original_points, withheld_points, withheld_reason, viewer_class, settings_version)
  select w.id, w.member_id, w.post_id, w.creator_id, 1, 'New', 4, creator_points + original_points + withheld_points, attr,
         case when attr <> 'post' then pg_temp.u('08') end, creator_points, original_points, withheld_points, p_reason, 'actual', 1
  from sim.loyalty_awards w where w.id = a;
$$;
create function pg_temp.led(m text, a bigint, p_component text, p_points numeric) returns bigint language sql as $$
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, p_component, 'recognized', p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), now())
  returning id;
$$;
create function pg_temp.pts(m text, p_action text, p_points int) returns bigint language sql as $$
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u(m), p_action, p_points, false, 'recognized', 'gam2-v1', 'test:' || gen_random_uuid(), true, now())
  returning id;
$$;
create function pg_temp.written() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                   (select count(*) from sim.shadow_ledger), (select count(*) from sim.loyalty_live_shares), (select count(*) from sim.financial_holds),
                   (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'dc-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 10) n;
reset role;
update public.profiles set username = 'dc_user_' || right(id::text, 2), display_name = 'Dash Person ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d99700%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('dc-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:dc', null, null, null, null, 'dc test: none required');
select ops.set_policy_requirements('fan', null, null, null, null, 'dc test: none required');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'dc-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'dc-test') from generate_series(2, 10) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 10) n on conflict do nothing;
update ops.feature_switches set enabled = true where feature = 'founder_intelligence';

-- ===========================================================================
-- 1. The side of each source, from the engine's own map.
do $$
declare s text;
begin
  perform pg_temp.ok((select bool_and(sim.loyalty_founder_side(k) = v) from (values
                       ('view', 'supporter'), ('boost', 'supporter'), ('supporter', 'supporter'),
                       ('creator_share', 'creator'), ('reaction_share', 'creator'), ('creator', 'creator'),
                       ('reaction_author_share', 'creator'), ('reaction_original_share', 'creator'),
                       ('referral', 'supporter'), ('qualified_referral', 'supporter'), ('own_audience_referral', 'supporter'),
                       ('feedback_recognition', 'other'), ('legacy', 'other')) m(k, v)),
                     'each source on its side');
  perform pg_temp.ok(sim.loyalty_founder_side('mystery') = 'excluded' and sim.loyalty_founder_side(null) = 'excluded',
                     'an unknown source is excluded (fail closed)');
  -- Every source the engine maps agrees with it, referral points (the dashboard's founder default) apart.
  foreach s in array array['view', 'clique', 'clique_views', 'progression', 'boost', 'supporter', 'creator_share', 'reaction_share',
                           'creator_views', 'reaction_attribution', 'creator', 'reaction_author_share', 'reaction_original_share',
                           'feedback_recognition', 'legacy'] loop
    perform pg_temp.ok(sim.loyalty_founder_side(s) = sim.loyalty_cp_source_category(s), s || ' agrees with the engine''s category');
  end loop;
  perform pg_temp.ok(sim.loyalty_cp_source_category('referral') = 'excluded' and sim.loyalty_founder_side('referral') = 'supporter',
                     'referral: excluded from every board by the engine, on the supporter side of the dashboard');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'sim.loyalty_founder_side(text)', 'execute')
                     and not has_function_privilege('anon', 'sim.loyalty_founder_side(text)', 'execute')
                     and not has_function_privilege('service_role', 'sim.loyalty_founder_side(text)', 'execute'), 'the helper is closed to client roles');
  perform pg_temp.ok(pg_temp.q('01', 'select to_jsonb(sim.loyalty_founder_side(''view''))') ->> 'error' ~ 'permission denied', 'even the founder cannot call the helper');
  raise notice 'PASS: sp005 dashboard components: sides from the engine''s category map (both reaction halves creator; referral supporter; unknown excluded); helper closed';
end $$;

-- ===========================================================================
-- 2. Seeded data, compared with the report just before it.
insert into baseline select pg_temp.report('01', 28);
do $$
declare a bigint; b jsonb := (select r from baseline);
begin
  perform pg_temp.ok(not (b ? 'error'), 'the founder reads the report: ' || left(b::text, 200));
  -- Nothing recorded by the revised engine yet: the selected engine, not in force, the multipliers pending.
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_cp_awards), 'no revised award is recorded before this test');
  perform pg_temp.ok(b #>> '{economy,engine}' = 'revised' and b #> '{economy,engine_in_force}' = 'false'::jsonb
                     and b #> '{economy,average_multiplier}' = 'null'::jsonb and b #> '{economy,multiplier_distribution}' = 'null'::jsonb
                     and b #> '{economy,pending}' = '["average_multiplier", "multiplier_distribution"]'::jsonb
                     and b #> '{retention,multipliers}' = 'null'::jsonb and b #> '{retention,multipliers_pending}' = 'true'::jsonb
                     and b #> '{sources,revised_awards}' = '0'::jsonb,
                     'no revised award: engine revised, not in force, multipliers pending: ' || ((b -> 'economy') - 'engagements_series')::text);
  -- Earlier components: A1 06 -> A with a Boost (base 4, bonus 4) and A's creator side (creator_share 4); A2 06 -> A's
  -- reaction, the original removed (reaction_share 2, 2 withheld, the earlier engine's share record).
  a := pg_temp.award('06', '04');
  perform pg_temp.led('06', a, 'base', 4);
  perform pg_temp.led('06', a, 'bonus', 4);
  perform pg_temp.led('04', a, 'creator_share', 4);
  a := pg_temp.award('06', '04');
  perform pg_temp.led('04', a, 'reaction_share', 2);
  perform pg_temp.share(a, 'original_removed_by_moderation', 2, 0, 2, 'original_removed_by_moderation');
  -- Revised components (sim.loyalty_cp_awards records each):
  --   R1 07 -> B's post an hour ago at 1.5x (supporter 1.5, creator 1.5);
  --   R2 05 -> a reaction to O's original by B at 1.5x (supporter 1.5; reaction_author_share 0.75 to B,
  --      reaction_original_share 0.75 to O), with a stray earlier-engine share record that must not count again;
  --   R3 06 -> B's reaction, the original removed, at 2x (supporter 2; reaction_author_share 1 to B, 1 withheld);
  --   R4 07 -> B's post now at 2x (supporter 2, creator 2): the pair's latest multiplier.
  a := pg_temp.award('07', '05', now() - interval '1 hour');
  perform pg_temp.led('07', a, 'supporter', 1.5);
  perform pg_temp.led('05', a, 'creator', 1.5);
  perform pg_temp.cp(a, 1.5, 'post', 1500, 0, 0);
  a := pg_temp.award('05', '08');
  perform pg_temp.led('05', a, 'supporter', 1.5);
  perform pg_temp.led('05', a, 'reaction_author_share', 0.75);
  perform pg_temp.led('08', a, 'reaction_original_share', 0.75);
  perform pg_temp.cp(a, 1.5, 'reaction_active', 750, 750, 0, null, '08');
  perform pg_temp.share(a, 'reaction_active', 9, 9, 0);
  a := pg_temp.award('06', '05');
  perform pg_temp.led('06', a, 'supporter', 2);
  perform pg_temp.led('05', a, 'reaction_author_share', 1);
  perform pg_temp.cp(a, 2, 'original_removed_by_moderation', 1000, 0, 1000, 'original_removed_by_moderation', '08');
  a := pg_temp.award('07', '05');
  perform pg_temp.led('07', a, 'supporter', 2);
  perform pg_temp.led('05', a, 'creator', 2);
  perform pg_temp.cp(a, 2, 'post', 2000, 0, 0);
  -- Legacy ledger: R's referral (10) and L's earlier legacy points (5).
  perform pg_temp.pts('09', 'qualified_referral', 10);
  perform pg_temp.pts('10', 'like', 5);
end $$;
insert into after_seed select pg_temp.report('01', 28);

do $$
declare r jsonb := (select x.r from after_seed x);
begin
  -- Points by side: supporter 4 + 4 + 1.5 + 1.5 + 2 + 2 + 10; creator 4 + 2 + 1.5 + 0.75 + 0.75 + 1 + 2; other 5.
  perform pg_temp.ok(pg_temp.d('{economy,points_by_side,supporter}') = 25 and pg_temp.d('{economy,points_by_side,creator}') = 12
                     and pg_temp.d('{economy,points_by_side,other}') = 5,
                     'points by side: ' || (r #> '{economy,points_by_side}')::text);
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r #> '{economy,points_by_side}') k) = array['creator', 'other', 'supporter'],
                     'points by side keeps its keys');
  perform pg_temp.ok((r #>> '{economy,creator_share}')::numeric = round(pg_temp.n(r, '{economy,points_by_side,creator}')
                       / (pg_temp.n(r, '{economy,points_by_side,creator}') + pg_temp.n(r, '{economy,points_by_side,supporter}')), 4),
                     'the creator share is the creator side over both sides');
  perform pg_temp.ok((r #>> '{economy,points_per_engagement}')::numeric
                       = round((pg_temp.n(r, '{economy,points_by_side,supporter}') + pg_temp.n(r, '{economy,points_by_side,creator}')
                                + pg_temp.n(r, '{economy,points_by_side,other}')) / pg_temp.n(r, '{economy,qualified_engagements_period}'), 4),
                     'points per engagement: the three sides over qualified engagements');
  -- Allocations by source: every component under its own name, fractions exact.
  perform pg_temp.ok(pg_temp.d('{allocations,live,by_source,view}') = 4 and pg_temp.d('{allocations,live,by_source,boost}') = 4
                     and pg_temp.d('{allocations,live,by_source,creator_share}') = 4 and pg_temp.d('{allocations,live,by_source,reaction_share}') = 2
                     and pg_temp.d('{allocations,live,by_source,supporter}') = 7 and pg_temp.d('{allocations,live,by_source,creator}') = 3.5
                     and pg_temp.d('{allocations,live,by_source,reaction_author_share}') = 1.75
                     and pg_temp.d('{allocations,live,by_source,reaction_original_share}') = 0.75
                     and pg_temp.d('{allocations,live,by_source,referral}') = 10 and pg_temp.d('{allocations,live,by_source,legacy}') = 5
                     and pg_temp.d('{allocations,live,by_source,feedback_recognition}') = 0,
                     'allocations by source: ' || (r #> '{allocations,live,by_source}')::text);
  perform pg_temp.ok(r #> '{allocations,live,by_source}' ?& array['supporter', 'creator', 'reaction_author_share', 'reaction_original_share',
                                                                 'view', 'boost', 'creator_share', 'reaction_share', 'referral', 'feedback_recognition', 'legacy'],
                     'allocations by source lists the revised and the earlier components');
  -- Members: supporters 06, 07, 05, 09; creators 04, 05, 08; both ways 05.
  perform pg_temp.ok(pg_temp.d('{allocations,live,audience_members}') = 4 and pg_temp.d('{allocations,live,creator_members}') = 3
                     and pg_temp.d('{allocations,live,both_members}') = 1, 'allocation members: ' || (r #> '{allocations,live}')::text);
  perform pg_temp.ok(pg_temp.d('{concentration,audience,members}') = 4 and pg_temp.d('{concentration,creator,members}') = 3
                     and pg_temp.d('{concentration,audience,points}') = 25 and pg_temp.d('{concentration,creator,points}') = 12,
                     'concentration by side: ' || (r #> '{concentration}')::text);
  perform pg_temp.ok(pg_temp.d('{issuance,confirmed_period}') = 42, 'issuance counts every confirmed point once: ' || (r #> '{issuance}')::text);
  -- Reaction attribution: A2 (earlier engine: 2 to the author, 2 withheld), R2 (revised: 0.75 and 0.75) and R3 (revised:
  -- 1 to the author, 1 withheld); R2's stray share record (9 and 9) is not counted.
  perform pg_temp.ok(pg_temp.d('{reactions,live,awards}') = 3 and pg_temp.d('{reactions,live,author_points}') = 3.75
                     and pg_temp.d('{reactions,live,original_points}') = 0.75 and pg_temp.d('{reactions,live,withheld_points}') = 3
                     and pg_temp.d('{reactions,live,by_attribution,original_removed_by_moderation}') = 2
                     and pg_temp.d('{reactions,live,by_attribution,reaction_active}') = 1
                     and pg_temp.d('{reactions,live,withheld_by_reason,original_removed_by_moderation}') = 3,
                     'reaction attribution from both engines, each award once: ' || (r #> '{reactions,live}')::text);
  -- Multipliers from the revised awards behind the period's qualified engagements: 1.5, 1.5, 2, 2.
  perform pg_temp.ok(r #>> '{economy,engine}' = 'revised' and r #> '{economy,engine_in_force}' = 'false'::jsonb
                     and (r #>> '{economy,average_multiplier}')::numeric = 1.75
                     and r #> '{economy,multiplier_distribution}' = '[{"multiplier": 1.5, "count": 2}, {"multiplier": 2, "count": 2}]'::jsonb
                     and r #> '{economy,pending}' = '[]'::jsonb and pg_temp.d('{sources,revised_awards}') = 4,
                     'the multipliers from the revised awards: ' || ((r -> 'economy') - 'engagements_series')::text);
  -- Retention: three relationships, each at its latest award's multiplier (07 -> B at 2, not R1's 1.5).
  perform pg_temp.ok(r #> '{retention,multipliers}' = '[{"multiplier": 1.5, "count": 1}, {"multiplier": 2, "count": 2}]'::jsonb
                     and r #> '{retention,multipliers_pending}' = 'false'::jsonb,
                     'retention multipliers: ' || (r -> 'retention')::text);
  raise notice 'PASS: sp005 dashboard components: revised components on their side (supporter 25, creator 12 incl. both reaction halves), earlier ones as before, referral supporter, legacy other; allocations and concentration by side; reaction attribution from both engines once each; multipliers from the revised awards';
end $$;

-- The engine reported is the one the award path selects, in force only with live_points on.
do $$
declare r jsonb;
begin
  update ops.feature_switches set enabled = true where feature = 'live_points';
  r := pg_temp.report('01', 28);
  perform pg_temp.ok(r #>> '{economy,engine}' = 'revised' and r #> '{economy,engine_in_force}' = 'true'::jsonb, 'live_points on: revised in force');
  perform ops.set_loyalty_cp_settings('founder', 'dashboard test', '{"engine": "weekly_superseded"}');
  r := pg_temp.report('01', 28);
  perform pg_temp.ok(r #>> '{economy,engine}' = 'weekly_superseded' and r #> '{economy,engine_in_force}' = 'false'::jsonb,
                     'the weekly engine selected: reported, the revised engine not in force: ' || (r #>> '{economy,engine}'));
  perform pg_temp.ok(r #> '{economy,multiplier_distribution}' = (select x.r from after_seed x) #> '{economy,multiplier_distribution}',
                     'recorded revised awards are still reported');
  perform ops.set_loyalty_cp_settings('founder', 'dashboard test', '{"engine": "revised"}');
  update ops.feature_switches set enabled = false where feature = 'live_points';
  raise notice 'PASS: sp005 dashboard components: economy.engine is the selected engine, in force only with live_points on';
end $$;

-- ===========================================================================
-- 3. An excluded source counts on no side and not in the side total; issuance still counts it.
create temp table excluded_read (r jsonb);
do $$
begin
  -- Inside this transaction only: legacy as excluded (an engine category the dashboard keeps out of its sides).
  create or replace function sim.loyalty_founder_side(p_source text) returns text language sql immutable security definer set search_path = '' as $f$
    select case when p_source = 'legacy' then 'excluded'
                when p_source in ('referral', 'qualified_referral', 'own_audience_referral') then 'supporter'
                else coalesce(nullif(sim.loyalty_cp_source_category(p_source), 'excluded'), 'excluded') end;
  $f$;
  insert into excluded_read select pg_temp.report('01', 28);
end $$;
do $$
declare r jsonb := (select x.r from excluded_read x);
begin
  -- Other loses exactly the legacy points of the period (whatever an earlier test left counts the same way).
  perform pg_temp.ok(pg_temp.n(r, '{economy,points_by_side,other}') = pg_temp.n((select x.r from after_seed x), '{economy,points_by_side,other}')
                                                                      - pg_temp.n((select x.r from after_seed x), '{allocations,live,by_source,legacy}')
                     and pg_temp.n((select x.r from after_seed x), '{allocations,live,by_source,legacy}') >= 5
                     and pg_temp.n(r, '{economy,points_by_side,supporter}') = pg_temp.n((select x.r from after_seed x), '{economy,points_by_side,supporter}')
                     and pg_temp.n(r, '{economy,points_by_side,creator}') = pg_temp.n((select x.r from after_seed x), '{economy,points_by_side,creator}'),
                     'an excluded source is on no side: ' || (r #> '{economy,points_by_side}')::text);
  perform pg_temp.ok((r #>> '{economy,points_per_engagement}')::numeric
                       = round((pg_temp.n(r, '{economy,points_by_side,supporter}') + pg_temp.n(r, '{economy,points_by_side,creator}')
                                + pg_temp.n(r, '{economy,points_by_side,other}')) / pg_temp.n(r, '{economy,qualified_engagements_period}'), 4),
                     'and not in the side total');
  perform pg_temp.ok(pg_temp.n(r, '{issuance,confirmed_period}') = pg_temp.n((select x.r from after_seed x), '{issuance,confirmed_period}'),
                     'issuance still counts it (it stays in the balance)');
  raise notice 'PASS: sp005 dashboard components: an excluded source is on no side and not in the side total; issuance unchanged';
end $$;

-- ===========================================================================
-- 4. Reading writes nothing.
do $$
declare w text := pg_temp.written();
begin
  perform pg_temp.report('01', 7);
  perform pg_temp.report('01', 365);
  perform pg_temp.ok(pg_temp.written() = w, 'reading wrote nothing');
  raise notice 'PASS: sp005 dashboard components: reading writes nothing';
end $$;

rollback;
