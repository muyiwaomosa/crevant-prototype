-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package E (20270127300000), the Activity Centre.
--   * the activity_centre switch exists (on or off is the founder's decision: reported, not required) and app_features
--     names it;
--   * social.activity_seen has row level security and no member or anonymous privilege; the item helper is closed;
--   * the four member functions are owner-run with an empty search path, not callable anonymously, switch-gated and
--     write nothing to the economy; only app_mark_activity_seen writes, and only to social.activity_seen.
-- Catalog reads and counts only. Skipped until 20270127300000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.activity_seen') is not null as pkge_applied \gset
\if :pkge_applied

do $$
declare
  bad text[] := '{}';
  r text;
  f regprocedure;
  d text;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'activity_centre') then
    bad := bad || 'the activity_centre switch is missing'::text;
  end if;
  if position('''activity_centre''' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name activity_centre'::text;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'social.activity_seen'::regclass) then
    bad := bad || 'social.activity_seen has no row level security'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'social.activity_seen', 'SELECT') or has_table_privilege(r, 'social.activity_seen', 'INSERT')
       or has_table_privilege(r, 'social.activity_seen', 'UPDATE') or has_table_privilege(r, 'social.activity_seen', 'DELETE') then
      bad := bad || format('%s has a privilege on social.activity_seen', r);
    end if;
    if has_function_privilege(r, 'social.activity_items(uuid, timestamptz, integer)', 'EXECUTE') then
      bad := bad || format('social.activity_items is callable by %s', r);
    end if;
  end loop;
  foreach f in array array['public.app_activity(timestamptz, integer)'::regprocedure, 'public.app_activity_summary()'::regprocedure,
                           'public.app_mark_activity_seen()'::regprocedure, 'public.app_my_activity(timestamptz, integer)'::regprocedure] loop
    d := pg_get_functiondef(f);
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is not owner-run with an empty search path', f);
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is callable anonymously', f);
    end if;
    if position('ops.feature_on(''activity_centre'')' in d) = 0 then
      bad := bad || format('%s is not switch-gated', f);
    end if;
    if d ~* '(insert\s+into|update|delete\s+from)\s+sim\.' then
      bad := bad || format('%s writes to the economy', f);
    end if;
    if f <> 'public.app_mark_activity_seen()'::regprocedure and d ~* '(insert\s+into|delete\s+from)\s' then
      bad := bad || format('%s writes', f);
    end if;
  end loop;
  if pg_get_functiondef('social.activity_items(uuid, timestamptz, integer)'::regprocedure) ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'the item helper writes'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package E: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package E: activity_centre % and named by app_features; social.activity_seen and the item helper closed; member functions owner-run, switch-gated, read-only but for when Notifications was opened; nothing writes to the economy (% members opened Notifications)',
    case when ops.feature_on('activity_centre') then 'on' else 'off' end, (select count(*) from social.activity_seen);
end $$;

\else
\echo 'SKIP: 107_pkge_activity.sql (20270127300000 not applied)'
\endif
