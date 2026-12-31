-- Staging-safe, read-only: video measurement and the Monetization Lab (20270202000000).
--   * the tables are closed to everyone but its owner's functions, and keep no member, post or time;
--   * the member function is owner-run, empty search path, members only, behind the switch;
--   * the totals and assumptions answer the founder only;
--   * nothing reads or writes real or test ads or anything economic.
-- Reads only. Skipped until 20270202000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.video_plays') is not null as video_measurement_applied \gset
\if :video_measurement_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  r text;
  t text;
  d text;
begin
  foreach t in array array['ops.video_plays', 'ops.video_lab_settings'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || format('%s has no row security', t);
    end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, t, 'SELECT, INSERT, UPDATE, DELETE') then
        bad := bad || format('%s can use %s', r, t);
      end if;
    end loop;
  end loop;
  if (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'ops.video_plays'::regclass and attnum > 0 and not attisdropped)
     <> array['id', 'day', 'band', 'minutes', 'team', 'own', 'reaction', 'chosen', 'watched_s', 'bytes', 'passed'] then
    bad := bad || 'ops.video_plays keeps something else than the reviewed columns (no member, post or time)'::text;
  end if;
  foreach f in array array['public.app_video_play(uuid, uuid, boolean, bigint, bigint, integer, integer)'::regprocedure, 'public.app_founder_video_lab(integer)'::regprocedure,
                           'public.app_founder_video_lab_save(integer, integer, integer, integer, numeric, numeric, date)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if (select proname from pg_proc where oid = f) like 'app\_founder\_%' then
      if position('social.current_founder()' in d) = 0 then bad := bad || format('%s is not the founder''s alone', f); end if;
    elsif position('social.current_member()' in d) = 0 or position('ops.feature_on(''video_measurement'')' in d) = 0 or position('social.visible_members' in d) = 0 then
      bad := bad || format('%s does not check the signed-in member, the switch and that they can see the post', f);
    end if;
  end loop;
  foreach f in array array['ops.video_lab_report(integer)'::regprocedure, 'ops.video_lab_setting()'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s can be called from outside', f);
    end if;
  end loop;
  foreach f in array array['public.app_video_play(uuid, uuid, boolean, bigint, bigint, integer, integer)'::regprocedure, 'public.app_founder_video_lab(integer)'::regprocedure,
                           'public.app_founder_video_lab_save(integer, integer, integer, integer, numeric, numeric, date)'::regprocedure, 'ops.video_lab_report(integer)'::regprocedure] loop
    if (select prosrc from pg_proc where oid = f) ~* '(\mads\.|\msim\.|ad_test|points|ledger|loyalty|award|balance|clique)' then
      bad := bad || format('%s touches ads or something economic', f);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: video measurement: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: video measurement: closed tables without member, post or time, founder-only totals, nothing economic (now %)',
    case when ops.feature_on('video_measurement') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 160_video_measurement.sql (20270202000000 not applied)'
\endif
