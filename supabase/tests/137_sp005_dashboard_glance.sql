-- Staging-safe, read-only: SP-PRODUCT-005H founder dashboard, at a glance (20270130300000).
--   * public.app_founder_glance has exactly the access checks of public.app_founder_intelligence: owner-run, stable,
--     with an empty search path, for signed-in accounts only (never visitors), refuses anyone but the founder
--     (social.current_founder) and refuses (not_available) while founder_intelligence is off, marks its answer no-store,
--     and reaches the figures only through sim.loyalty_founder_glance_report, which checks the period;
--   * the helpers are owner-only (no client role can run them), write nothing and return no member identity;
--   * activity counts the genuine group of the existing, unchanged account groups only (founder, tester, test, sample
--     and excluded accounts left out); the award rows helper is used by the population figures alone;
--   * data: the genuine population is exactly the genuine group (no founder, tester or test-marked account), and the
--     verdicts read the engine's limits from its configuration (the platform floor and creator alert floor);
--   * nothing is stored: the migration adds no table.
-- Catalog reads and one read of the groups and the limits. Skipped until 20270130300000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_founder_glance(integer)') is not null as sp005_dashboard_glance_applied \gset
\if :sp005_dashboard_glance_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  src text;
begin
  -- The founder's read.
  f := 'public.app_founder_glance(integer)'::regprocedure;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'app_founder_glance is not a stable owner-run read with an empty search path for signed-in accounts only'::text;
  end if;
  src := (select prosrc from pg_proc where oid = f);
  if position('v_founder uuid := social.current_founder();' in src) = 0 or position('if not ops.feature_on(''founder_intelligence'') then' in src) = 0
     or position('''not_available''' in src) = 0 or position('[{"Cache-Control": "no-store"}]' in src) = 0
     or position('return sim.loyalty_founder_glance_report(p_days);' in src) = 0
     or src ~ '\m(sim|ops|analytics|social|auth)\.(loyalty_(ledger|awards|live_shares|cp_awards)|points_ledger|registrations|waitlist|invitations|clique_members|posts|users)\M' then
    bad := bad || 'app_founder_glance is not founder only, behind its switch, no-store and read through the report alone'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'sim.loyalty_founder_glance_report(integer)'::regprocedure);
  if position('p_days not in (7, 28, 90, 365)' in src) = 0 or position('sim.loyalty_founder_groups()' in src) = 0
     or position('filter (where g.grp = ''genuine'')' in src) = 0
     or position('ops.founder_glance_population(p_days, v_genuine)' in src) = 0 then
    bad := bad || 'the glance report does not check its period or does not count genuine accounts only'::text;
  end if;

  -- The helpers: owner-only, write nothing, name nobody.
  foreach f in array array['sim.loyalty_founder_glance_report(integer)'::regprocedure, 'sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb)'::regprocedure,
                           'sim.loyalty_founder_limits(integer)'::regprocedure, 'ops.founder_glance_waitlist(integer)'::regprocedure,
                           'ops.founder_glance_population(integer, uuid[])'::regprocedure, 'sim.loyalty_founder_award_rows(uuid[], timestamptz)'::regprocedure,
                           'sim.loyalty_founder_groups()'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select coalesce(proconfig, '{}') @> array['search_path=""'] and provolatile in ('s', 'i') from pg_proc where oid = f)
       or (select prosrc from pg_proc where oid = f) ~* '(insert\s+into|update\s+\w+\.\w+\s+set|delete\s+from|perform\s+sim\.|ops\.set_)' then
      bad := bad || format('%s is reachable by a client role or writes', f);
    end if;
    if (select prosrc from pg_proc where oid = f) ~* '''(id|member_id|viewer_id|creator_id|referrer_id|user_id|waitlist_id|username|display_name|avatar|avatar_url|email|name_of)''\s*,' then
      bad := bad || format('%s returns a member identity', f);
    end if;
  end loop;

  -- The award rows only for the population figures.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema')
               and p.oid not in ('ops.founder_glance_population(integer, uuid[])'::regprocedure, 'sim.loyalty_founder_award_rows(uuid[], timestamptz)'::regprocedure)
               and p.prosrc ~ '\msim\.loyalty_founder_award_rows\M') then
    bad := bad || 'the award rows helper is used outside the population figures'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'ops.founder_glance_waitlist(integer)'::regprocedure);
  if position('from ops.waitlist_review x' in src) = 0 or position('from ops.invitations x' in src) = 0 then
    bad := bad || 'the waitlist figures do not read the founder''s review queue and the invitations'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'sim.loyalty_founder_groups()'::regprocedure);
  if position('analytics.class_for(u.id)' in src) = 0 or position('ops.champions_excluded(u.id)' in src) = 0
     or src ~ '[0-9a-f]{8}-[0-9a-f]{4}-' then
    bad := bad || 'the account groups do not come from the existing classifiers'::text;
  end if;

  -- Data: no founder, tester or test-marked account is genuine; the limits come from the engine's configuration.
  if exists (select 1 from sim.loyalty_founder_groups() g where g.grp = 'genuine' and analytics.class_for(g.member_id) in ('founder', 'test', 'simulated')) then
    bad := bad || 'a founder, tester, test-marked or sample account is in the genuine group'::text;
  end if;
  if (select (l ->> 'platform_floor')::int is distinct from s.ceiling_platform_floor or (l ->> 'creator_alert_floor')::int is distinct from s.review_creator_floor
      from sim.loyalty_cp_settings s cross join lateral (select sim.loyalty_founder_limits(7) as l) x where s.id) then
    bad := bad || 'the issuance limits are not read from the revised engine''s configuration'::text;
  end if;

  -- Nothing stored.
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname in ('sim', 'ops', 'public', 'analytics') and c.relname ~ '(founder_glance|founder_verdict)') then
    bad := bad || 'a founder glance table exists'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005H dashboard glance: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005H dashboard glance: founder only exactly as app_founder_intelligence, behind founder_intelligence and no-store; helpers owner-only, writing nothing and naming nobody; genuine accounts only (% genuine, the rest left out); limits from the engine configuration; nothing stored',
    (select count(*) from sim.loyalty_founder_groups() g where g.grp = 'genuine');
end $$;

\else
\echo 'SKIP: 137_sp005_dashboard_glance.sql (20270130300000 not applied)'
\endif
