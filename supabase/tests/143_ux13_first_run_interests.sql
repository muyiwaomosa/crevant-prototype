-- Staging-safe, read-only: SP-UX-002 v1.3 correction, first-run interests reach My Interests (20270131000000).
-- Checks only what this migration changes: public.app_set_profile_details is callable by signed-in members only (never
-- anon), is security definer with an empty search path, and adds to My Interests only while ux13_my_interests is on;
-- no trigger was added to social.member_topics. Catalog reads only. Skipped until 20270131000000 is applied.

\set ON_ERROR_STOP on
-- The function may not exist yet (a database before 20261205000000, such as the activation tests' early checks).
select coalesce(position('20270131000000' in (select p.prosrc from pg_proc p
                 where p.oid = to_regprocedure('public.app_set_profile_details(text, text, text, text[])'))) > 0, false) as applied \gset
\if :applied

do $$
declare
  bad text[] := '{}';
  f text := 'public.app_set_profile_details(text, text, text, text[])';
  src text := (select p.prosrc from pg_proc p where p.oid = f::regprocedure);
begin
  if has_function_privilege('anon', f, 'execute') then bad := bad || format('%s is callable by anon', f); end if;
  if not has_function_privilege('authenticated', f, 'execute') then bad := bad || format('%s is not callable by signed-in members', f); end if;
  if exists (select 1 from pg_proc p where p.oid = f::regprocedure
             and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%')) then
    bad := bad || format('%s is not security definer with an empty search path', f);
  end if;
  if src !~ 'feature_on\(''ux13_my_interests''\)' or src !~ 'member_interest_nodes' or src ~ 'delete from social\.member_interest_nodes' then
    bad := bad || 'app_set_profile_details does not add to My Interests only while ux13_my_interests is on (or removes from it)'::text;
  end if;
  if exists (select 1 from pg_trigger t where t.tgrelid = 'social.member_topics'::regclass and not t.tgisinternal) then
    bad := bad || 'social.member_topics has a trigger'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: first-run interests (20270131000000): %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: first-run interests (20270131000000): app_set_profile_details for signed-in members only, security definer with an empty search path, adds to My Interests only while it is on; no trigger on member_topics';
end $$;

\else
\echo 'SKIP: 20270131000000 is not applied'
\endif
