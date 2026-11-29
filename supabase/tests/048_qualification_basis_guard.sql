-- Staging-safe, read-only: the qualification basis guard (20261231100000,
-- SP-GAM-003 Production release). Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select coalesce((select position('connection_score' in prosrc) > 0 from pg_proc
                 where oid = to_regprocedure('sim.qualification_status(uuid, text)')), false) as qualification_guard_applied \gset
\if :qualification_guard_applied

do $$
declare
  bad text[] := '{}';
  qs regprocedure := 'sim.qualification_status(uuid, text)'::regprocedure;
  cq regprocedure := 'sim.check_qualification(uuid, text)'::regprocedure;
  qs_src text := (select prosrc from pg_proc where oid = 'sim.qualification_status(uuid, text)'::regprocedure);
  cq_src text := (select prosrc from pg_proc where oid = 'sim.check_qualification(uuid, text)'::regprocedure);
begin
  -- Internal only: no member or visitor calls them.
  if has_function_privilege('anon', qs, 'EXECUTE') or has_function_privilege('authenticated', qs, 'EXECUTE')
     or has_function_privilege('anon', cq, 'EXECUTE') or has_function_privilege('authenticated', cq, 'EXECUTE') then
    bad := bad || 'a qualification function is callable by members or visitors'::text;
  end if;
  if not (select prosecdef from pg_proc where oid = qs) or (select proconfig from pg_proc where oid = qs) is distinct from array['search_path=""']
     or not (select prosecdef from pg_proc where oid = cq) or (select proconfig from pg_proc where oid = cq) is distinct from array['search_path=""'] then
    bad := bad || 'a qualification function is not security definer with an empty search path'::text;
  end if;
  -- Under the unified economy, supporter rewards qualify only on the 2,500 CP basis.
  if qs_src !~ 'p_audience <> ''consumer'' or q\.basis = ''connection_score''' or position('unified_economy' in qs_src) = 0 then
    bad := bad || 'supporter qualification does not require the connection_score basis under the unified economy'::text;
  end if;
  if cq_src !~ 'p_audience = ''consumer'' and coalesce\(\(select s\.unified_economy' then
    bad := bad || 'the goals framework can still record supporter qualifications under the unified economy'::text;
  end if;
  -- The unlocking path reads the guarded state.
  if position('sim.qualification_status' in (select prosrc from pg_proc where oid = 'sim.released(uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'sim.released does not read sim.qualification_status'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: qualification basis guard: %', bad;
  end if;
  raise notice 'PASS: qualification basis guard: under the unified economy only the 2,500 CP basis qualifies supporter rewards; creator earnings keep the goals framework';
end $$;

\else
\echo 'Skipped 048_qualification_basis_guard.sql: 20261231100000 is not applied here.'
\endif
