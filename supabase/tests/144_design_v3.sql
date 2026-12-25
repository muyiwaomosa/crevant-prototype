-- Staging-safe, read-only: the premium redesign, PR A, the design_v3 switch (20270131100000).
--   * design_v3 exists (on or off is the founder's decision: reported, not required) and app_features names it,
--     keeping every switch it named before (visual_first and design_v2 included);
--   * app_features is still owner-run, stable, with an empty search path, and members only;
--   * no other function reads the switch: it changes only how the app looks. Since 20270131200000 (v8 reactions data)
--     the two v8 reads, app_reactions_feed and app_top_reactions, also read it (they answer nothing while it is off);
--     those two exactly, and no other function.
-- Catalog reads only. Skipped until 20270131100000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('design_v3' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as design_v3_applied \gset
\if :design_v3_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_features()'::regprocedure;
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
begin
  foreach w in array array['design_v3', 'visual_first', 'sequenced_mentions', 'design_v2', 'mentions', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'design_v3') then
    bad := bad || 'the design_v3 switch is missing'::text;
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
      and p.oid is distinct from to_regprocedure('public.app_reactions_feed(timestamptz, uuid, integer)')
      and p.oid is distinct from to_regprocedure('public.app_top_reactions(text, integer)')
      -- And the v8 small reads (20270131300000; checked in 146).
      and p.oid is distinct from to_regprocedure('public.app_member_since(uuid)')
      and p.oid is distinct from to_regprocedure('public.app_insights_totals(integer)')
      and p.oid is distinct from to_regprocedure('public.app_activity_new_posts(timestamptz, integer)')
      and p.oid is distinct from to_regprocedure('public.app_posts_takes(uuid[], integer)')
      and p.prosrc ~ '''design_v3''') then
    bad := bad || 'a function other than app_features and the v8 reads (20270131200000, 20270131300000) reads design_v3'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: design_v3: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: design_v3: the switch is %, named by app_features with every earlier switch; nothing else reads it but the v8 reads',
    case when ops.feature_on('design_v3') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 144_design_v3.sql (20270131100000 not applied)'
\endif
