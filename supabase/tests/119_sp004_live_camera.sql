-- Staging-safe, read-only: SP-PRODUCT-004, the live camera's rollback switch (20270128500000).
--   * live_camera exists (on or off is the founder's decision: reported, not required) and app_features names it,
--     keeping every switch it named before (take_sequencing included);
--   * app_features is still owner-run, stable, with an empty search path, and members only;
--   * no other function reads the switch: it changes only whether the app shows the live viewfinder, and every post,
--     take and upload still goes through the same functions and checks.
-- Catalog reads only. Skipped until 20270128500000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('live_camera' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as sp004_camera_applied \gset
\if :sp004_camera_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_features()'::regprocedure;
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
begin
  foreach w in array array['live_camera', 'take_sequencing', 'creator_styling', 'take_v2', 'take_capture', 'design_v2', 'composer_v2', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'live_camera') then
    bad := bad || 'the live_camera switch is missing'::text;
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
      and p.prosrc ~ '''live_camera''') then
    bad := bad || 'a function other than app_features reads live_camera'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 live camera switch: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 live camera switch: live_camera is %, named by app_features with every earlier switch; nothing else reads it',
    case when ops.feature_on('live_camera') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 119_sp004_live_camera.sql (20270128500000 not applied)'
\endif
