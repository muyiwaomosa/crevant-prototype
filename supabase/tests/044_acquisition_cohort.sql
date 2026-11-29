-- Staging-safe, read-only: early access cohort and pilot baseline (20261228000000).
-- Catalog reads only, plus the pilot start and cohort counts reported, never failed. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('ops.pilot_baseline') is not null as acquisition_cohort_applied \gset
\if :acquisition_cohort_applied

do $$
declare
  bad text[] := '{}';
  t text;
  trg text := (select prosrc from pg_proc where oid = 'ops.member_access_acquisition_cohort()'::regprocedure);
  setter text := (select prosrc from pg_proc where oid = 'ops.set_pilot_start(text, timestamptz, text)'::regprocedure);
  report text := (select prosrc from pg_proc where oid = 'public.app_founder_program()'::regprocedure);
begin
  -- The baseline and its history are private, the history append-only.
  foreach t in array array['ops.pilot_baseline', 'ops.pilot_baseline_events'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ' is directly readable or writable');
    end if;
  end loop;
  if (select count(*) from ops.pilot_baseline) <> 1 then bad := bad || 'the pilot baseline is not exactly one row'::text; end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.pilot_baseline_events'::regclass and tgname = 'pilot_baseline_events_no_update' and tgenabled <> 'D') then
    bad := bad || 'the pilot start history is not append-only'::text;
  end if;
  -- Every membership row has a cohort set by the database, never changed.
  if not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'member_access'
                 and column_name = 'acquisition_cohort' and is_nullable = 'NO') then
    bad := bad || 'memberships can lack an acquisition cohort'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.member_access'::regclass and tgname = 'member_access_acquisition_cohort' and tgenabled <> 'D')
     or position('ops.acquisition_cohort_at' in coalesce(trg, '')) = 0 or position('cannot be changed' in coalesce(trg, '')) = 0 then
    bad := bad || 'the acquisition cohort is not set by the database, or can be changed'::text;
  end if;
  -- The start is never in the past and fixed once reached.
  if position('pilot_already_started' in coalesce(setter, '')) = 0 or position('pilot_start_in_past' in coalesce(setter, '')) = 0
     or position('ops.pilot_baseline_events' in coalesce(setter, '')) = 0 then
    bad := bad || 'the pilot start can be backdated, moved after it is reached, or changed unrecorded'::text;
  end if;
  -- Only the founder reads the split; nobody but the owner sets the start.
  if position('social.current_founder()' in coalesce(report, '')) = 0
     or has_function_privilege('anon', 'public.app_founder_program()', 'EXECUTE') then
    bad := bad || 'the program report is not founder only'::text;
  end if;
  foreach t in array array['ops.set_pilot_start(text, timestamptz, text)', 'ops.pilot_starts_at()', 'ops.acquisition_cohort_at(timestamptz)',
                           'ops.program_period(timestamptz, timestamptz)', 'ops.member_access_acquisition_cohort()'] loop
    if has_function_privilege('anon', t, 'EXECUTE') or has_function_privilege('authenticated', t, 'EXECUTE') then
      bad := bad || (t || ' is callable by members or visitors');
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: early access cohort and pilot baseline: %', bad;
  end if;
  raise notice 'PASS: early access cohort and pilot baseline: every membership has a database-set cohort that never changes; the pilot start is private, recorded, never backdated and fixed once reached; only the founder reads the split';
end $$;

do $$
begin
  raise notice 'INFO: pilot baseline: start %, joining now as %; members: % early access, % pilot',
    coalesce((select b.starts_at::text from ops.pilot_baseline b where b.id), 'not set'),
    ops.acquisition_cohort_at(now()),
    (select count(*) from ops.member_access a where a.acquisition_cohort = 'early_access'),
    (select count(*) from ops.member_access a where a.acquisition_cohort = 'pilot');
end $$;

\else
\echo 'Skipped 044_acquisition_cohort.sql: 20261228000000 is not applied here.'
\endif
