-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package F (20270127400000), the member's pilot view of My Split.
--   * the pilot_split switch exists (on or off is the founder's decision: reported, not required) and app_features
--     names it;
--   * public.app_my_pilot_split is owner-run with an empty search path, stable, not callable anonymously, switch-gated,
--     writes nothing and returns no money value (the research valuation stays in the founder report);
--   * members still reach no shadow table or helper.
-- Catalog reads and counts only. Skipped until 20270127400000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_my_pilot_split()') is not null as pkgf_applied \gset
\if :pkgf_applied

do $$
declare
  bad text[] := '{}';
  r text;
  t regclass;
  f regprocedure := 'public.app_my_pilot_split()'::regprocedure;
  d text := pg_get_functiondef('public.app_my_pilot_split()'::regprocedure);
begin
  if not exists (select 1 from ops.feature_switches where feature = 'pilot_split') then
    bad := bad || 'the pilot_split switch is missing'::text;
  end if;
  if position('''pilot_split''' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name pilot_split'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
    bad := bad || 'app_my_pilot_split is not owner-run, stable, with an empty search path'::text;
  end if;
  if has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'app_my_pilot_split is callable anonymously'::text;
  end if;
  if position('ops.feature_on(''pilot_split'')' in d) = 0 then
    bad := bad || 'app_my_pilot_split is not switch-gated'::text;
  end if;
  if d ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'app_my_pilot_split writes'::text;
  end if;
  if pg_get_functiondef('sim.shadow_pending(uuid, sim.shadow_configs)'::regprocedure) ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'sim.shadow_pending writes'::text;
  end if;
  if d ~* 'sim\.loyalty_' then
    bad := bad || 'app_my_pilot_split reads the loyalty records directly'::text;
  end if;
  if d ~* 'cents' then
    bad := bad || 'app_my_pilot_split reads a money value'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach t in array array['sim.shadow_ledger'::regclass, 'sim.shadow_pairs'::regclass, 'sim.shadow_configs'::regclass, 'sim.shadow_qualifications'::regclass] loop
      if has_table_privilege(r, t, 'SELECT') then
        bad := bad || format('%s can read %s', r, t);
      end if;
    end loop;
    if has_function_privilege(r, 'sim.shadow_balance(uuid)', 'EXECUTE') or has_function_privilege(r, 'sim.shadow_eligibility(uuid)', 'EXECUTE')
       or has_function_privilege(r, 'sim.shadow_pending(uuid, sim.shadow_configs)', 'EXECUTE') then
      bad := bad || format('%s can call a shadow helper', r);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package F: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package F: pilot_split % and named by app_features; app_my_pilot_split owner-run, stable, switch-gated, read-only, no money value; shadow tables and helpers closed to members',
    case when ops.feature_on('pilot_split') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 108_pkgf_pilot_split.sql (20270127400000 not applied)'
\endif
