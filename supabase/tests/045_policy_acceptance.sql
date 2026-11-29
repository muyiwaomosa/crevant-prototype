-- Staging-safe, read-only: member policy acceptance (20261229000000).
-- Catalog reads only, plus whether versions are required reported, never failed. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('ops.policy_acceptances') is not null as policy_acceptance_applied \gset
\if :policy_acceptance_applied

do $$
declare
  bad text[] := '{}';
  t text;
  hook text := (select prosrc from pg_proc where oid = 'public.hook_before_user_created(jsonb)'::regprocedure);
  trg text := (select prosrc from pg_proc where oid = 'ops.member_access_requires_policies()'::regprocedure);
begin
  foreach t in array array['ops.policy_requirements', 'ops.policy_requirement_events', 'ops.policy_acceptances'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ' is directly readable or writable');
    end if;
  end loop;
  -- Either all four documents are required, or none.
  if (select count(*) from ops.policy_requirements) not in (0, 4) then
    bad := bad || 'only some of the four documents are required'::text;
  end if;
  -- Sign-up and membership both enforce it; the hook still has every earlier refusal.
  if position('ops.policies_accepted(v_meta)' in coalesce(hook, '')) = 0
     or position('adult_attested' in coalesce(hook, '')) = 0 or position('ops.registration_check' in coalesce(hook, '')) = 0
     or position('blocked_email_domains' in coalesce(hook, '')) = 0 then
    bad := bad || 'the account creation hook does not check acceptance, or lost an earlier check'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.member_access'::regclass and tgname = 'member_access_requires_policies' and tgenabled <> 'D')
     or position('policies_not_accepted' in coalesce(trg, '')) = 0 or position('ops.policy_acceptances' in coalesce(trg, '')) = 0 then
    bad := bad || 'a membership can be granted without the required acceptance'::text;
  end if;
  -- The records are permanent and the history append-only.
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.policy_acceptances'::regclass and tgname = 'policy_acceptances_permanent' and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgrelid = 'ops.policy_requirement_events'::regclass and tgname = 'policy_requirement_events_no_update' and tgenabled <> 'D') then
    bad := bad || 'acceptances or the requirement history can be edited'::text;
  end if;
  foreach t in array array['ops.set_policy_requirements(text, text, text, text, text, text)', 'ops.required_policies()', 'ops.policies_accepted(jsonb)',
                           'ops.member_access_requires_policies()'] loop
    if has_function_privilege('anon', t, 'EXECUTE') or has_function_privilege('authenticated', t, 'EXECUTE') then
      bad := bad || (t || ' is callable by members or visitors');
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: member policy acceptance: %', bad;
  end if;
  raise notice 'PASS: member policy acceptance: when versions are required, sign-up and every new membership need acceptance of all four, recorded permanently with the versions and time; the settings and records are private';
end $$;

do $$
begin
  raise notice 'INFO: member policies: %; % acceptance record(s)',
    coalesce('required ' || ops.required_policies()::text, 'not required yet (no versions set)'),
    (select count(*) from ops.policy_acceptances);
end $$;

\else
\echo 'Skipped 045_policy_acceptance.sql: 20261229000000 is not applied here.'
\endif
