-- Staging-safe, read-only: acceptance of the required member documents,
-- enforced by the server (20261231300000). Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.policies_outstanding(uuid)') is not null as policy_enforcement_applied \gset
\if :policy_enforcement_applied

do $$
declare
  bad text[] := '{}';
  f text;
begin
  -- Ordinary member access checks the required versions.
  if position('ops.policies_outstanding(v_uid)' in (select prosrc from pg_proc where oid = 'social.current_member()'::regprocedure)) = 0
     or position('policies_not_accepted' in (select prosrc from pg_proc where oid = 'social.current_member()'::regprocedure)) = 0 then
    bad := bad || 'social.current_member does not refuse before acceptance'::text;
  end if;
  -- Exactly the functions that let a member accept or leave are exempt.
  foreach f in array array['public.app_my_policy_status()', 'public.app_accept_current_policies(text, jsonb)',
                           'public.app_submit_member_request(text, text)', 'public.app_my_member_requests()',
                           'public.app_withdraw_member_request(bigint)', 'public.app_my_deletion_consequences()'] loop
    if position('social.current_member_policy_exempt()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0
       or position('social.current_member()' in (select prosrc from pg_proc where oid = f::regprocedure)) > 0 then
      bad := bad || (f || ' is not exempt');
    end if;
  end loop;
  if (select count(*) from pg_proc where position('social.current_member_policy_exempt()' in prosrc) > 0) <> 7 then
    bad := bad || 'a function other than the six (and social.current_member) is exempt'::text;
  end if;
  if position('social.current_member_policy_exempt()' in (select prosrc from pg_proc where oid = 'social.current_member()'::regprocedure)) = 0 then
    bad := bad || 'social.current_member does not keep its identity checks'::text;
  end if;
  -- Every award checks acceptance first; the award rules are kept as sim.award_core.
  if to_regprocedure('sim.award_core(uuid, text, text, uuid, uuid)') is null
     or position('ops.policies_outstanding(p_member)' in (select prosrc from pg_proc where oid = 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure)) = 0 then
    bad := bad || 'sim.award does not check acceptance before awarding'::text;
  end if;
  -- Server use only.
  if has_function_privilege('authenticated', 'ops.policies_outstanding(uuid)', 'EXECUTE') or has_function_privilege('anon', 'ops.policies_outstanding(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'sim.award(uuid, text, text, uuid, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'sim.award_core(uuid, text, text, uuid, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'social.current_member_policy_exempt()', 'EXECUTE')
     or has_function_privilege('anon', 'social.current_member_policy_exempt()', 'EXECUTE') then
    bad := bad || 'the acceptance check or the award functions are callable by members or visitors'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: policy acceptance enforcement: %', bad;
  end if;
  raise notice 'PASS: policy acceptance enforcement: until a member accepts the required versions, member functions refuse (except accepting and privacy requests) and no Connection Points are awarded';
end $$;

\else
\echo 'Skipped 050_policy_acceptance_enforcement.sql: 20261231300000 is not applied here.'
\endif
