-- Staging-safe, read-only: SP-ACT-001 Release 1, R1.9, the permanent policy
-- safeguard (20270120000000).
--   * public.app_required_policies(): visitors and signed-in accounts may call
--     it; it runs as its owner with an empty search path, is read only (stable,
--     no write), and answers exactly ops.required_policies(), the object the
--     account creation hook and the claim check, and nothing else;
--   * its answer now equals ops.required_policies() on this database.
-- Catalog reads and one function call only. Skipped until 20270120000000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_required_policies()') is not null as required_policy_versions_applied \gset
\if :required_policy_versions_applied

do $$
declare
  bad text[] := '{}';
  f record;
  src text;
begin
  select p.prosecdef, p.provolatile, p.proconfig, p.prorettype::regtype::text as rettype into f
  from pg_proc p where p.oid = 'public.app_required_policies()'::regprocedure;
  if not f.prosecdef or coalesce(array_to_string(f.proconfig, ','), '') not like '%search_path=""%' then
    bad := bad || 'app_required_policies does not run as its owner with an empty search path'::text;
  end if;
  if f.provolatile <> 's' or f.rettype <> 'jsonb' then
    bad := bad || 'app_required_policies is not a stable read answering jsonb'::text;
  end if;
  if not has_function_privilege('anon', 'public.app_required_policies()', 'execute')
     or not has_function_privilege('authenticated', 'public.app_required_policies()', 'execute') then
    bad := bad || 'app_required_policies is not callable by visitors and signed-in accounts'::text;
  end if;
  if has_function_privilege('public', 'public.app_required_policies()', 'execute') then
    bad := bad || 'app_required_policies is granted to public'::text;
  end if;
  -- Exactly the required versions: one call, nothing else read or written.
  src := (select prosrc from pg_proc where oid = 'public.app_required_policies()'::regprocedure);
  if pg_catalog.btrim(regexp_replace(src, '\s+', ' ', 'g')) <> 'select ops.required_policies();' then
    bad := bad || ('app_required_policies answers more than the required versions: ' || src);
  end if;
  if public.app_required_policies() is distinct from ops.required_policies() then
    bad := bad || 'app_required_policies differs from ops.required_policies()'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: R1.9 required policy versions: %', bad;
  end if;
  raise notice 'PASS: R1.9 required policy versions: visitors and members read exactly ops.required_policies(), read only, as its owner with an empty search path';
end $$;

\else
\echo 'Skipped 088_required_policy_versions.sql: 20270120000000 is not applied here.'
\endif
