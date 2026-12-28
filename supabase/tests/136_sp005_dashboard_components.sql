-- Staging-safe, read-only: SP-PRODUCT-005H founder dashboard, revised components (20270130200000).
--   * sim.loyalty_founder_side is owner-only (no client role can run it), immutable, with an empty search path, writes
--     nothing and reads the revised engine's own category map (sim.loyalty_cp_source_category);
--   * every source the dashboard can report has its side: supporter (view, boost, supporter), creator (creator_share,
--     reaction_share, creator, reaction_author_share, reaction_original_share), other (feedback_recognition, legacy),
--     referral on the supporter side (the dashboard's adopted founder default), and an unknown source excluded; each
--     agrees with the engine's category, referral apart;
--   * data: every source sim.loyalty_founder_entries reports right now has a side other than excluded (nothing issued
--     is silently left off the dashboard's sides);
--   * sim.loyalty_founder_intelligence groups by that side, no longer by component names, and lists the revised
--     components in allocations by source; public.app_founder_intelligence still reads it alone (check 132);
--   * it reads reaction attribution from both engines' records, each award once (sim.loyalty_cp_awards, and
--     sim.loyalty_live_shares only for an award the revised engine did not record), reports the engine the award path
--     selects (sim.loyalty_cp_settings.engine) and takes the multipliers from sim.loyalty_cp_awards;
--   * data: no award has both engines' creator side records (each creator side is counted once everywhere).
-- Catalog reads and one read of the dashboard's entries. Skipped until 20270130200000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('sim.loyalty_founder_side(text)') is not null as sp005_dashboard_components_applied \gset
\if :sp005_dashboard_components_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'sim.loyalty_founder_side(text)'::regprocedure;
  src text;
  s text;
begin
  -- The helper.
  if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
     or has_function_privilege('service_role', f, 'EXECUTE')
     or not (select prosecdef and provolatile = 'i' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
    bad := bad || 'sim.loyalty_founder_side is not an owner-only immutable function with an empty search path'::text;
  end if;
  src := (select prosrc from pg_proc where oid = f);
  if position('sim.loyalty_cp_source_category(p_source)' in src) = 0
     or src ~* '(insert\s+into|update\s+\w+\.\w+\s+set|delete\s+from|ops\.feature_on)' then
    bad := bad || 'sim.loyalty_founder_side does not read the engine''s category map alone'::text;
  end if;

  -- The map.
  if exists (select 1 from (values ('view', 'supporter'), ('boost', 'supporter'), ('supporter', 'supporter'),
                                   ('creator_share', 'creator'), ('reaction_share', 'creator'), ('creator', 'creator'),
                                   ('reaction_author_share', 'creator'), ('reaction_original_share', 'creator'),
                                   ('referral', 'supporter'), ('feedback_recognition', 'other'), ('legacy', 'other')) m(k, v)
             where sim.loyalty_founder_side(m.k) is distinct from m.v)
     or sim.loyalty_founder_side('unknown_source') is distinct from 'excluded' then
    bad := bad || 'a dashboard source is not on its side'::text;
  end if;
  foreach s in array array['view', 'boost', 'supporter', 'creator_share', 'reaction_share', 'creator', 'reaction_author_share',
                           'reaction_original_share', 'feedback_recognition', 'legacy'] loop
    if sim.loyalty_founder_side(s) is distinct from sim.loyalty_cp_source_category(s) then
      bad := bad || format('%s differs from the engine''s category', s);
    end if;
  end loop;

  -- Data: nothing issued falls off the sides.
  if exists (select 1 from (select distinct x.source from sim.loyalty_founder_entries() x) y
             where sim.loyalty_founder_side(y.source) not in ('supporter', 'creator', 'other')) then
    bad := bad || 'a source the dashboard reports has no side'::text;
  end if;

  -- The report.
  src := (select prosrc from pg_proc where oid = 'sim.loyalty_founder_intelligence(integer)'::regprocedure);
  if position('sim.loyalty_founder_side(x.source) as side' in src) = 0
     or src ~ 'x\.source (not )?in \(''(view|creator_share)'''
     or position('''supporter'', ''creator'', ''reaction_author_share'', ''reaction_original_share''' in src) = 0
     or position('filter (where x.side in (''supporter'', ''creator'', ''other''))' in src) = 0 then
    bad := bad || 'the founder report does not group by the side of each source'::text;
  end if;

  if position('not exists (select 1 from sim.loyalty_cp_awards c where c.award_id = s.award_id)' in src) = 0
     or position('sim.loyalty_cp_points(c.withheld_milli)' in src) = 0
     or position('(select s.engine from sim.loyalty_cp_settings s where s.id)' in src) = 0
     or position('''engine'', ''pending''' in src) > 0
     or position('avg(c.multiplier)' in src) = 0 then
    bad := bad || 'the founder report does not read the revised engine''s awards and selected engine'::text;
  end if;
  if exists (select 1 from sim.loyalty_live_shares s join sim.loyalty_cp_awards c on c.award_id = s.award_id) then
    bad := bad || 'an award has both engines'' creator side records'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005H dashboard components: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005H dashboard components: sides from the engine''s category map (revised components on their side, referral supporter, unknown excluded), helper owner-only, every reported source on a side, the report grouped by side; reaction attribution from both engines once each, the selected engine and the revised multipliers; no award recorded by both engines';
end $$;

\else
\echo 'SKIP: 136_sp005_dashboard_components.sql (20270130200000 not applied)'
\endif
