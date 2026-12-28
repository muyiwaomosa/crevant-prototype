-- Staging-safe, read-only: SP-PRODUCT-004, the 25-creator My Clique limit (20270128700000).
--   * Always (before and after the migration): how many members have more than 25 open Clique memberships, as a count
--     only (no member is named). The migration never removes any of them; it is reported so the founder can see it.
--   * Once applied: social.clique_limit() answers 25 and members can't call it; public.app_clique_limit() is a stable
--     owner-run function with an empty search path, for members only; the clique_members guard still requires the
--     follow, checks the limit only for new memberships and lets a replacement through; the guard trigger is in place.
-- Catalog and aggregate reads only.

\set ON_ERROR_STOP on
do $$
declare
  over bigint;
  most bigint;
begin
  select count(*), coalesce(max(n), 0) into over, most
  from (select count(*) n from social.clique_members where removed_at is null group by fan_id having count(*) > 25) x;
  raise notice 'INFO: My Clique: % member(s) have more than 25 open memberships (largest %); none is removed or changed by the limit', over, most;
end $$;

select to_regprocedure('public.app_clique_limit()') is not null as sp004_clique_limit_applied \gset
\if :sp004_clique_limit_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_clique_limit()'::regprocedure;
  g regprocedure := 'social.clique_members_guard()'::regprocedure;
  d text := pg_get_functiondef('social.clique_members_guard()'::regprocedure);
begin
  if to_regprocedure('social.clique_limit()') is null or social.clique_limit() <> 25 then
    bad := bad || 'social.clique_limit() does not answer 25'::text;
  end if;
  if has_function_privilege('authenticated', 'social.clique_limit()', 'EXECUTE') or has_function_privilege('anon', 'social.clique_limit()', 'EXECUTE') then
    bad := bad || 'members can call social.clique_limit() directly'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE')
     or has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'app_clique_limit is not a stable owner-run function with an empty search path for members only'::text;
  end if;
  if position('not_following' in d) = 0 or position('clique_full' in d) = 0 or position('social.clique_limit()' in d) = 0
     or position('tg_op = ''INSERT''' in d) = 0 or position('''replaced''' in d) = 0 then
    bad := bad || 'the clique_members guard does not require the follow, check the limit for new memberships only and allow a replacement'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'social.clique_members'::regclass and not tgisinternal and tgenabled <> 'D' and tgfoid = g) then
    bad := bad || 'the clique_members guard trigger is missing or disabled'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 My Clique limit: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 My Clique limit: 25 for new memberships, replacement allowed, members read the limit; existing memberships untouched';
end $$;

\else
\echo 'SKIP: 121_sp004_clique_limit.sql (20270128700000 not applied)'
\endif
