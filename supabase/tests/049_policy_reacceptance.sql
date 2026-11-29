-- Staging-safe, read-only: existing members accept a later required document
-- version in the app (20261231200000). Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_accept_current_policies(text, jsonb)') is not null as policy_reacceptance_applied \gset
\if :policy_reacceptance_applied

do $$
declare
  bad text[] := '{}';
  st regprocedure := 'public.app_my_policy_status()'::regprocedure;
  ac regprocedure := 'public.app_accept_current_policies(text, jsonb)'::regprocedure;
begin
  -- Members only: security definer, empty search path, the signed-in member.
  if has_function_privilege('anon', st, 'EXECUTE') or has_function_privilege('anon', ac, 'EXECUTE')
     or not has_function_privilege('authenticated', st, 'EXECUTE') or not has_function_privilege('authenticated', ac, 'EXECUTE') then
    bad := bad || 'the policy functions are not members only'::text;
  end if;
  -- (The search path is checked on its own setting, whatever other settings are added later.)
  if not (select prosecdef from pg_proc where oid = st) or not coalesce('search_path=""' = any ((select proconfig from pg_proc where oid = st)::text[]), false)
     or not (select prosecdef from pg_proc where oid = ac) or not coalesce('search_path=""' = any ((select proconfig from pg_proc where oid = ac)::text[]), false) then
    bad := bad || 'a policy function is not security definer with an empty search path'::text;
  end if;
  -- (20261231300000 changes the call to social.current_member_policy_exempt().)
  if position('social.current_member' in (select prosrc from pg_proc where oid = st)) = 0
     or position('social.current_member' in (select prosrc from pg_proc where oid = ac)) = 0 then
    bad := bad || 'a policy function does not start from the signed-in member'::text;
  end if;
  -- Exactly the required versions are accepted, and recorded as in_app.
  if position('versions_changed' in (select prosrc from pg_proc where oid = ac)) = 0
     or position('''in_app''' in (select prosrc from pg_proc where oid = ac)) = 0 then
    bad := bad || 'acceptance does not check the required versions or does not record its source'::text;
  end if;
  -- Acceptances stay permanent, and the source is one of the two.
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.policy_acceptances'::regclass and tgname = 'policy_acceptances_permanent') then
    bad := bad || 'policy acceptances can be changed'::text;
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.policy_acceptances'::regclass and conname = 'policy_acceptances_source_check'))
     !~ 'registration.*in_app' then
    bad := bad || 'the acceptance source is not registration or in_app'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.policy_acceptances', 'INSERT') or has_table_privilege('anon', 'ops.policy_acceptances', 'SELECT') then
    bad := bad || 'policy acceptances are open to members or visitors directly'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: policy re-acceptance: %', bad;
  end if;
  raise notice 'PASS: policy re-acceptance: members (only) accept exactly the required versions in the app, recorded as in_app and never changed';
end $$;

\else
\echo 'Skipped 049_policy_reacceptance.sql: 20261231200000 is not applied here.'
\endif
