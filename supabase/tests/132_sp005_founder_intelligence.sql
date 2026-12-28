-- Staging-safe, read-only: SP-PRODUCT-005H founder intelligence (20270129600000).
--   * founder_intelligence is off unless a recorded founder change turned it on;
--   * public.app_founder_intelligence is owner-run, stable, with an empty search path, for signed-in accounts only
--     (never visitors), refuses anyone but the founder (social.current_founder) and refuses (not_available) while the
--     switch is off, marks its answer no-store, and reaches the figures only through sim.loyalty_founder_intelligence;
--   * the helpers are owner-only (no client role can run them), write nothing and return no member identity: the groups
--     come from the existing classifiers (analytics.class_for, ops.champions_excluded), never an exemption list; the
--     report accepts 7, 28, 90 or 365 days only;
--   * nothing is stored: the migration adds no table.
-- Catalog reads only. Skipped until 20270129600000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_founder_intelligence(integer)') is not null as sp005_founder_intelligence_applied \gset
\if :sp005_founder_intelligence_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  src text;
  w text;
begin
  -- The switch.
  if ops.feature_on('founder_intelligence')
     and not exists (select 1 from ops.feature_switch_events e where e.feature = 'founder_intelligence' and e.enabled and e.changed_by like 'founder:%') then
    bad := bad || 'founder_intelligence is on with no recorded founder change'::text;
  end if;

  -- The founder's read.
  f := 'public.app_founder_intelligence(integer)'::regprocedure;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'app_founder_intelligence is not a stable owner-run read with an empty search path for signed-in accounts only'::text;
  end if;
  src := (select prosrc from pg_proc where oid = f);
  if position('v_founder uuid := social.current_founder();' in src) = 0 or position('if not ops.feature_on(''founder_intelligence'') then' in src) = 0
     or position('''not_available''' in src) = 0 or position('[{"Cache-Control": "no-store"}]' in src) = 0
     or position('return sim.loyalty_founder_intelligence(p_days);' in src) = 0
     or src ~ '\m(sim|ops|analytics|social)\.(loyalty_(ledger|awards|live_shares)|points_ledger|shadow_[a-z_]+|registrations|financial_holds)\M' then
    bad := bad || 'app_founder_intelligence is not founder only, behind its switch, no-store and read through the report alone'::text;
  end if;

  -- The helpers: owner-only, write nothing, name nobody.
  foreach f in array array['sim.loyalty_founder_intelligence(integer)'::regprocedure, 'sim.loyalty_founder_groups()'::regprocedure,
                           'sim.loyalty_founder_entries()'::regprocedure, 'sim.loyalty_founder_concentration(numeric[])'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select coalesce(proconfig, '{}') @> array['search_path=""'] and provolatile in ('s', 'i') from pg_proc where oid = f)
       or (select prosrc from pg_proc where oid = f) ~* '(insert\s+into|update\s+\w+\.\w+\s+set|delete\s+from|perform\s+sim\.|ops\.set_)' then
      bad := bad || format('%s is reachable by a client role or writes', f);
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'sim.loyalty_founder_intelligence(integer)'::regprocedure);
  if src ~* '''(id|member_id|viewer_id|creator_id|referrer_id|user_id|username|display_name|avatar|avatar_url|email|name_of)''\s*,' then
    bad := bad || 'the founder report returns a member identity'::text;
  end if;
  if position('p_days not in (7, 28, 90, 365)' in src) = 0 or position('sim.loyalty_founder_groups()' in src) = 0
     or position('''genuine''' in src) = 0 then
    bad := bad || 'the founder report does not check its period or does not separate genuine activity'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'sim.loyalty_founder_groups()'::regprocedure);
  if position('analytics.class_for(u.id)' in src) = 0 or position('ops.champions_excluded(u.id)' in src) = 0
     or src ~ '[0-9a-f]{8}-[0-9a-f]{4}-' then
    bad := bad || 'the account groups do not come from the existing classifiers alone'::text;
  end if;

  -- Nothing stored.
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname in ('sim', 'ops', 'public', 'analytics') and c.relname ~ '(founder_intelligence|founder_dashboard)') then
    bad := bad || 'a founder intelligence table exists'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005H founder intelligence: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005H founder intelligence: founder_intelligence %; the founder''s read owner-run, founder only, behind its switch and no-store; helpers owner-only, writing nothing and naming nobody; groups from the existing classifiers; nothing stored',
    case when ops.feature_on('founder_intelligence') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 132_sp005_founder_intelligence.sql (20270129600000 not applied)'
\endif
