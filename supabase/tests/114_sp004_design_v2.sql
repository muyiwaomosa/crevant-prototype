-- Staging-safe, read-only: SP-PRODUCT-004 v1.1 Phase 2, the design_v2 switch (20270128000000).
--   * design_v2 exists (on or off is the founder's decision: reported, not required) and app_features names it,
--     keeping every switch it named before (mentions included);
--   * app_features is still owner-run, stable, with an empty search path, and members only;
--   * no other function reads the switch: it changes only how the app looks.
-- Catalog reads only. Skipped until 20270128000000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('design_v2' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as sp004_design_applied \gset
\if :sp004_design_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_features()'::regprocedure;
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
begin
  foreach w in array array['design_v2', 'mentions', 'profile_grid', 'composer_v2', 'home_own_posts', 'pilot_split', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'design_v2') then
    bad := bad || 'the design_v2 switch is missing'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE')
     or has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'app_features is not a stable owner-run function with an empty search path for members only'::text;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid <> f
      and p.prosrc ~ '''design_v2''') then
    bad := bad || 'a function other than app_features reads design_v2'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 design_v2: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 design_v2: the switch is %, named by app_features with every earlier switch; nothing else reads it',
    case when ops.feature_on('design_v2') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 114_sp004_design_v2.sql (20270128000000 not applied)'
\endif
