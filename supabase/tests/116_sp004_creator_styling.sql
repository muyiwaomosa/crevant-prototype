-- Staging-safe, read-only: SP-PRODUCT-004 v1.1 2.7, creator styling (20270128200000).
--   * creator_styling exists (on or off is the founder's decision: reported, not required) and app_features names it,
--     keeping every switch it named before (the take switches included);
--   * social.post_styles is closed to members, with row level security on;
--   * app_set_post_style and app_post_styles are owner-run with an empty search path, members only; the checker is
--     closed; app_post_styles is read-only (stable);
--   * every stored style is valid for its post's text as it is now, or is simply not shown (reported, not required);
--   * no styling function touches points, awards or ledgers.
-- Catalog and count reads only. Skipped until 20270128200000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.post_styles') is not null as sp004_styling_applied \gset
\if :sp004_styling_applied

do $$
declare
  bad text[] := '{}';
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  f regprocedure;
  w text;
  v_rows bigint;
  v_stale bigint;
begin
  foreach w in array array['creator_styling', 'take_v2', 'take_capture', 'design_v2', 'mentions', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'creator_styling') then
    bad := bad || 'the creator_styling switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'social.post_styles', 'SELECT') or has_table_privilege('authenticated', 'social.post_styles', 'INSERT')
     or has_table_privilege('anon', 'social.post_styles', 'SELECT')
     or not (select relrowsecurity from pg_class where oid = 'social.post_styles'::regclass) then
    bad := bad || 'social.post_styles is not closed to members'::text;
  end if;
  foreach f in array array['public.app_set_post_style(uuid, jsonb)'::regprocedure, 'public.app_post_styles(uuid[])'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not owner-run with an empty search path for members only', f);
    end if;
  end loop;
  if (select provolatile from pg_proc where oid = 'public.app_post_styles(uuid[])'::regprocedure) <> 's' then
    bad := bad || 'app_post_styles is not read-only'::text;
  end if;
  if has_function_privilege('authenticated', 'social.valid_post_style(jsonb, text)', 'EXECUTE') then
    bad := bad || 'the style checker is open to members'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('social', 'public') and p.proname in ('valid_post_style', 'app_set_post_style', 'app_post_styles')
               and p.prosrc ~ '(sim\.|ledger|points|award)') then
    bad := bad || 'a styling function touches points, awards or ledgers'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 creator styling: %', array_to_string(bad, '; ');
  end if;
  select count(*), count(*) filter (where not social.valid_post_style(st.style, s.body)) into v_rows, v_stale
  from social.post_styles st join social.posts s on s.id = st.post_id;
  raise notice 'PASS: SP-PRODUCT-004 creator styling: the switch is %, named by app_features with every earlier switch; table closed; functions owner-run, members only; nothing touches points or ledgers (% styled posts, % no longer fitting their edited text and shown plain)',
    case when ops.feature_on('creator_styling') then 'on' else 'off' end, v_rows, v_stale;
end $$;

\else
\echo 'SKIP: 116_sp004_creator_styling.sql (20270128200000 not applied)'
\endif
