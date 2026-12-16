-- Staging-safe, read-only: SP-PRODUCT-004 v1.1 interface switches (20270127800000).
--   * profile_grid and composer_v2 exist (on or off is the founder's decision: reported, not required) and
--     app_features names both, keeping every switch it named before (home_own_posts included);
--   * app_features is still owner-run, stable, with an empty search path, and members only;
--   * no other function reads either switch: they change only how the app lays out what it already shows.
-- Catalog reads only. Skipped until 20270127800000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('composer_v2' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as sp004_ui_applied \gset
\if :sp004_ui_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_features()'::regprocedure;
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
begin
  foreach w in array array['profile_grid', 'composer_v2', 'home_own_posts', 'pilot_split', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if (select count(*) from ops.feature_switches where feature in ('profile_grid', 'composer_v2')) <> 2 then
    bad := bad || 'a switch is missing'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE') then
    bad := bad || 'app_features is not a stable owner-run function with an empty search path for members'::text;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid <> f
      and p.prosrc ~ '''(profile_grid|composer_v2)''') then
    bad := bad || 'a function other than app_features reads profile_grid or composer_v2'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 interface switches: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 interface switches: profile_grid %, composer_v2 %, both named by app_features with every earlier switch; nothing else reads them',
    case when ops.feature_on('profile_grid') then 'on' else 'off' end,
    case when ops.feature_on('composer_v2') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 112_sp004_ui_switches.sql (20270127800000 not applied)'
\endif
