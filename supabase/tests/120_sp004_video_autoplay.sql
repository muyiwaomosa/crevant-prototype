-- Staging-safe, read-only: SP-PRODUCT-004, muted video autoplay (20270128600000).
--   * video_autoplay exists (on or off is the founder's decision: reported, not required) and app_features names it,
--     keeping every switch it named before (take_sequencing included);
--   * app_features is still owner-run, stable, with an empty search path, and members only;
--   * no other function reads the switch: it changes only whether the app starts videos itself, muted; video sessions,
--     attention time, limits and every points rule are untouched (autoplay alone never opens a session).
-- Catalog reads only. Skipped until 20270128600000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('video_autoplay' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as sp004_autoplay_applied \gset
\if :sp004_autoplay_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_features()'::regprocedure;
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
begin
  foreach w in array array['video_autoplay', 'live_camera', 'take_sequencing', 'creator_styling', 'take_v2', 'take_capture', 'design_v2', 'composer_v2', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'video_autoplay') then
    bad := bad || 'the video_autoplay switch is missing'::text;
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
      and p.prosrc ~ '''video_autoplay''') then
    bad := bad || 'a function other than app_features reads video_autoplay'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 video autoplay switch: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 video autoplay switch: video_autoplay is %, named by app_features with every earlier switch; nothing else reads it',
    case when ops.feature_on('video_autoplay') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 120_sp004_video_autoplay.sql (20270128600000 not applied)'
\endif
