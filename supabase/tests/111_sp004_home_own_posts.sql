-- Staging-safe, read-only: SP-PRODUCT-004 v1.1 (20270127700000), the member's own posts in their Home feed.
--   * the home_own_posts switch exists (on or off is the founder's decision: reported, not required) and app_features
--     names it;
--   * public.app_home_feed_page is still owner-run, stable, with an empty search path, members only; the member's own
--     posts come only from a branch gated by the switch and the default list, and every earlier rule is still there;
--   * public.app_home_page never records or counts the member's own posts in Home's measurement;
--   * neither function reads or writes points, rewards, views or ledgers.
-- Catalog reads only. Skipped until 20270127700000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('home_own_posts' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as sp004_home_applied \gset
\if :sp004_home_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)'::regprocedure;
  h regprocedure := 'public.app_home_page(text, timestamp with time zone, uuid, integer)'::regprocedure;
  src text := (select prosrc from pg_proc where oid = 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)'::regprocedure);
  hsrc text := (select prosrc from pg_proc where oid = 'public.app_home_page(text, timestamp with time zone, uuid, integer)'::regprocedure);
  w text;
begin
  if position('''home_own_posts'', ops.feature_on(''home_own_posts'')' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name home_own_posts'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
    bad := bad || 'app_home_feed_page is not a stable owner-run function with an empty search path for members only'::text;
  end if;
  -- The own branch: switch and default list only, own posts only, deletion (and so moderation) respected.
  if position('v_own boolean := v_filter = ''all'' and ops.feature_on(''home_own_posts'')' in src) = 0
     or position('where v_own' in src) = 0
     or position('and s.author_id = v_uid' in src) = 0 then
    bad := bad || 'app_home_feed_page: the member''s own posts are not gated by home_own_posts and the default list'::text;
  end if;
  -- Every other branch still leaves the member's own posts and reposts out.
  if position('f.creator_id <> v_uid' in src) = 0
     or (length(src) - length(replace(src, 's.author_id <> v_uid', ''))) / length('s.author_id <> v_uid') < 2
     or position('s.deleted_at is null' in src) = 0
     or position('official_account' in src) = 0 then
    bad := bad || 'app_home_feed_page: a rule leaving out the member''s reposts, deleted or official posts is missing'::text;
  end if;
  if position('home_record(v_uid, array(select pg.id from page pg where not pg.is_mine))' in hsrc) = 0
     or position('home_record(v_uid, array(select pg.id from page pg))' in hsrc) > 0
     or position('from page pg where not pg.is_mine), 0, 0)' in hsrc) = 0 then
    bad := bad || 'app_home_page: Home''s measurement may record or count the member''s own posts'::text;
  end if;
  foreach w in array array['points_ledger', 'loyalty_ledger', 'shadow_ledger', 'post_views', 'reading_sessions', 'award'] loop
    if position(w in src) > 0 or position(w in hsrc) > 0 then
      bad := bad || format('Home reads or writes %s', w);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 Home own posts: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 Home own posts: home_own_posts % and named by app_features; own posts only behind it in the default list; measurement leaves them out; no points, views or ledgers',
    case when ops.feature_on('home_own_posts') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 111_sp004_home_own_posts.sql (20270127700000 not applied)'
\endif
