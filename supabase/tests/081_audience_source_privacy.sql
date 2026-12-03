-- Staging-safe, read-only: the audience follow source suppression (20270115000000).
--   * ops.privacy_thresholds holds follow_source_minimum, between 1 and 100,
--     provisional or approved with a reason; nobody but functions can read it;
--   * ops.follow_source_minimum() is not callable by members and fails safe;
--   * public.app_my_audience reads the minimum, folds small sources into
--     other, leaves other out below it, returns the minimum, and is callable
--     by signed-in members only.
-- Catalog and configuration reads only. Skipped until 20270115000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.privacy_thresholds') is not null as audience_privacy_applied \gset
\if :audience_privacy_applied

do $$
declare
  t ops.privacy_thresholds%rowtype;
  src text := (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.app_my_audience()'));
  res text := (select pg_catalog.pg_get_function_result(to_regprocedure('public.app_my_audience()')));
begin
  select * into t from ops.privacy_thresholds where name = 'follow_source_minimum';
  if not found or t.value not between 1 and 100 or t.status not in ('provisional', 'approved') or char_length(t.reason) < 3 then
    raise exception 'FAIL: audience source privacy: the follow_source_minimum row is missing or invalid';
  end if;
  if has_table_privilege('anon', 'ops.privacy_thresholds', 'select') or has_table_privilege('authenticated', 'ops.privacy_thresholds', 'select')
     or has_table_privilege('authenticated', 'ops.privacy_thresholds', 'update') then
    raise exception 'FAIL: audience source privacy: members can read or change ops.privacy_thresholds';
  end if;
  if has_function_privilege('anon', 'ops.follow_source_minimum()', 'execute') or has_function_privilege('authenticated', 'ops.follow_source_minimum()', 'execute') then
    raise exception 'FAIL: audience source privacy: members can call ops.follow_source_minimum()';
  end if;
  if ops.follow_source_minimum() <> t.value then
    raise exception 'FAIL: audience source privacy: ops.follow_source_minimum() is not the configured value';
  end if;
  if src is null or res !~ 'follow_source_minimum integer' then
    raise exception 'FAIL: audience source privacy: app_my_audience does not return the minimum it used';
  end if;
  if strpos(src, 'v_min integer := ops.follow_source_minimum()') = 0
     or strpos(src, 'r.src <> ''other'' and r.n >= v_min') = 0
     or strpos(src, 'r.src = ''other'' or r.n < v_min') = 0
     or strpos(src, 'where f.n >= v_min') = 0
     or strpos(src, 'from shown_sources s') = 0 then
    raise exception 'FAIL: audience source privacy: app_my_audience does not suppress follow sources below the minimum';
  end if;
  if has_function_privilege('anon', 'public.app_my_audience()', 'execute') or not has_function_privilege('authenticated', 'public.app_my_audience()', 'execute')
     or not (select p.prosecdef from pg_proc p where p.oid = 'public.app_my_audience()'::regprocedure) then
    raise exception 'FAIL: audience source privacy: app_my_audience privileges changed';
  end if;
  raise notice 'PASS: audience source privacy: follow sources below the % minimum (%) are folded into other or left out, server side', t.status, t.value;
end $$;

\else
\echo 'Skipped 081_audience_source_privacy.sql: 20270115000000 is not applied here.'
\endif
