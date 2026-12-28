-- Staging-safe, read-only: SP-UX-002 v1.3 Home measurement (20270126100000), released to member Production with the official
-- account migrations still held. Checks only what this migration adds (Home serving records and the daily measurement):
--   * its member functions are callable by signed-in members only (never anon);
--   * its server functions are callable by no client role;
--   * every one of them is security definer with an empty search path;
--   * its tables are private (row level security on, no anon or authenticated read or write).
-- Catalog reads only. Skipped until 20270126100000 is applied. The released set as a whole is 097_ux13_groups_ab.sql.

\set ON_ERROR_STOP on
select to_regclass('analytics.home_served') is not null as applied \gset
\if :applied

do $$
declare
  bad text[] := '{}';
  member_fns text[] := array['public.app_home_page(text, timestamptz, uuid, integer)', 'public.app_founder_home_measurement(integer)']::text[];
  server_fns text[] := array['ops.home_record(uuid, uuid[])', 'analytics.home_measure(date)', 'analytics.home_measure_healthy()', 'ops.home_measurement_report(integer)']::text[];
  tables text[] := array['ops.ux13_settings', 'analytics.home_served', 'analytics.home_loads', 'analytics.home_post_measures', 'analytics.home_measure_runs']::text[];
  f text;
  r text;
  t text;
begin
  foreach f in array member_fns loop
    if to_regprocedure(f) is null then
      bad := bad || format('%s is missing', f);
    else
      if has_function_privilege('anon', f, 'execute') then bad := bad || format('%s is callable by anon', f); end if;
      if not has_function_privilege('authenticated', f, 'execute') then bad := bad || format('%s is not callable by signed-in members', f); end if;
    end if;
  end loop;
  foreach f in array server_fns loop
    if to_regprocedure(f) is null then
      bad := bad || format('%s is missing', f);
    else
      foreach r in array array['anon', 'authenticated'] loop
        if has_function_privilege(r, f, 'execute') then bad := bad || format('%s is callable by %s', f, r); end if;
      end loop;
    end if;
  end loop;
  if exists (select 1 from pg_proc p
             where p.oid in (select to_regprocedure(x) from unnest(member_fns || server_fns) x where to_regprocedure(x) is not null)
               and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%')) then
    bad := bad || 'a function is not security definer with an empty search path'::text;
  end if;
  foreach t in array tables loop
    if to_regclass(t) is null then
      bad := bad || format('%s is missing', t);
    elsif not (select c.relrowsecurity from pg_class c where c.oid = t::regclass)
          or has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')
          or has_table_privilege('anon', t, 'insert') or has_table_privilege('authenticated', t, 'insert')
          or has_table_privilege('anon', t, 'update') or has_table_privilege('authenticated', t, 'update')
          or has_table_privilege('anon', t, 'delete') or has_table_privilege('authenticated', t, 'delete') then
      bad := bad || format('%s is not private', t);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-UX-002 v1.3 Home measurement (20270126100000): %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-UX-002 v1.3 Home measurement (20270126100000): member functions for signed-in members only, server functions and tables private, security definer with an empty search path';
end $$;

\else
\echo 'Skipped 099_ux13_home_measurement.sql: 20270126100000 is not applied here'
\endif
