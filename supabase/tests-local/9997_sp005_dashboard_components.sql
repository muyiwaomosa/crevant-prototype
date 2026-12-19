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
--   * the answer keeps its keys (points by side: supporter, creator, other) and reading writes nothing.
--
--   F 01 founder  A 04 earlier creator (creator_share, reaction_share)  B 05 revised creator who also supports
--   (creator, reaction_author_share, supporter)  06 earlier viewer (base, bonus)  07 revised viewer (supporter)
--   O 08 original creator (reaction_original_share)  R 09 referrer  L 10 legacy points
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
create function pg_temp.award(m text, c text) returns bigint language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points, bonus_points,
                                  config_version, integrity_class, hold_reasons, created_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), pg_temp.u(c), now(), 'issued', 4, 0, 'loyalty-eb2', 'legitimate_high_volume', '{}', now())
  returning id;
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
declare a bigint;
begin
  perform pg_temp.ok(not ((select r from baseline) ? 'error'), 'the founder reads the report: ' || left((select r from baseline)::text, 200));
  -- Earlier components: 06 -> A with a Boost (base 4, bonus 4); A's creator side (creator_share 4) and a reaction (reaction_share 2).
  a := pg_temp.award('06', '04');
  perform pg_temp.led('06', a, 'base', 4);
  perform pg_temp.led('06', a, 'bonus', 4);
  perform pg_temp.led('04', a, 'creator_share', 4);
  perform pg_temp.led('04', pg_temp.award('06', '04'), 'reaction_share', 2);
  -- Revised components: 07 -> B's post (supporter 1.5, creator 1.5); 05 -> a reaction to O's original by B
  -- (supporter 2.25; reaction_author_share 0.75 to B, reaction_original_share 0.75 to O).
  a := pg_temp.award('07', '05');
  perform pg_temp.led('07', a, 'supporter', 1.5);
  perform pg_temp.led('05', a, 'creator', 1.5);
  a := pg_temp.award('05', '08');
  perform pg_temp.led('05', a, 'supporter', 2.25);
  perform pg_temp.led('05', a, 'reaction_author_share', 0.75);
  perform pg_temp.led('08', a, 'reaction_original_share', 0.75);
  -- Legacy ledger: R's referral (10) and L's earlier legacy points (5).
  perform pg_temp.pts('09', 'qualified_referral', 10);
  perform pg_temp.pts('10', 'like', 5);
end $$;
insert into after_seed select pg_temp.report('01', 28);

do $$
declare r jsonb := (select x.r from after_seed x);
begin
  -- Points by side: supporter 4 + 4 + 1.5 + 2.25 + 10; creator 4 + 2 + 1.5 + 0.75 + 0.75; other 5.
  perform pg_temp.ok(pg_temp.d('{economy,points_by_side,supporter}') = 21.75 and pg_temp.d('{economy,points_by_side,creator}') = 9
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
                     and pg_temp.d('{allocations,live,by_source,supporter}') = 3.75 and pg_temp.d('{allocations,live,by_source,creator}') = 1.5
                     and pg_temp.d('{allocations,live,by_source,reaction_author_share}') = 0.75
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
                     and pg_temp.d('{concentration,audience,points}') = 21.75 and pg_temp.d('{concentration,creator,points}') = 9,
                     'concentration by side: ' || (r #> '{concentration}')::text);
  perform pg_temp.ok(pg_temp.d('{issuance,confirmed_period}') = 35.75, 'issuance counts every confirmed point: ' || (r #> '{issuance}')::text);
  raise notice 'PASS: sp005 dashboard components: revised components on their side (supporter 21.75, creator 9 incl. both reaction halves), earlier ones as before, referral supporter, legacy other; allocations and concentration by side';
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
