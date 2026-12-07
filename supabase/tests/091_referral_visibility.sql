-- Staging-safe, read-only: SP-ACT-001 R2.9, improved referral visibility
-- (20270123000000).
--   * public.app_my_referral_visibility(): signed-in members only (never
--     visitors or public), runs as its owner with an empty search path, is
--     a stable read answering jsonb, and is member-scoped: it starts from
--     social.current_member() and reads only the caller's own registrations;
--   * privacy: it names members only through social.visible_members (display
--     names), never reads auth.users or an email, never answers a username
--     or account id, and never returns the overall registration counts;
--   * it never creates a referral link (no write of any kind).
-- Catalog reads only. Skipped until 20270123000000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_my_referral_visibility()') is not null as referral_visibility_applied \gset
\if :referral_visibility_applied

do $$
declare
  bad text[] := '{}';
  f record;
  src text;
begin
  select p.prosecdef, p.provolatile, p.proconfig, p.prorettype::regtype::text as rettype, p.prosrc into f
  from pg_proc p where p.oid = 'public.app_my_referral_visibility()'::regprocedure;
  src := f.prosrc;
  if not f.prosecdef or coalesce(array_to_string(f.proconfig, ','), '') not like '%search_path=""%' then
    bad := bad || 'app_my_referral_visibility does not run as its owner with an empty search path'::text;
  end if;
  if f.provolatile <> 's' or f.rettype <> 'jsonb' then
    bad := bad || 'app_my_referral_visibility is not a stable read answering jsonb'::text;
  end if;
  if has_function_privilege('anon', 'public.app_my_referral_visibility()', 'execute')
     or has_function_privilege('public', 'public.app_my_referral_visibility()', 'execute') then
    bad := bad || 'app_my_referral_visibility is callable by visitors'::text;
  end if;
  if not has_function_privilege('authenticated', 'public.app_my_referral_visibility()', 'execute') then
    bad := bad || 'app_my_referral_visibility is not callable by signed-in accounts'::text;
  end if;
  -- Member-scoped: the caller comes from social.current_member(), and every registration read is the caller's own.
  if src !~ 'v_uid uuid := social\.current_member\(\);' or src ~ 'auth\.uid\(\)' then
    bad := bad || 'app_my_referral_visibility does not take the caller from social.current_member()'::text;
  end if;
  if (select count(*) from regexp_matches(src, 'from ops\.registrations r\s+join social\.visible_members', 'g')) <> 2
     or (select count(*) from regexp_matches(src, 'r\.referrer_id = v_uid', 'g')) <> 3 then
    bad := bad || 'app_my_referral_visibility names people other than through the caller''s own registrations and social.visible_members'::text;
  end if;
  -- Privacy: display names only; nothing from auth.users; no username, id, email or overall count answered.
  if src ~* 'auth\.users|email|username' then
    bad := bad || 'app_my_referral_visibility reads accounts or emails'::text;
  end if;
  if src ~ '''(registered_total|registered_today|total_cap|daily_cap|user_id|id|username|joined_at|claimed_at)''' then
    bad := bad || 'app_my_referral_visibility answers an identifier, a join time or an overall count'::text;
  end if;
  -- Read only: never creates a link or writes anything.
  if src ~* '\m(insert|update|delete)\M|new_link_code' then
    bad := bad || 'app_my_referral_visibility writes'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: R2.9 referral visibility: %', bad;
  end if;
  raise notice 'PASS: R2.9 referral visibility: members only, as its owner with an empty search path, read only, the caller''s own registrations named through social.visible_members (display names only)';
end $$;

\else
\echo 'Skipped 091_referral_visibility.sql: 20270123000000 is not applied here.'
\endif
