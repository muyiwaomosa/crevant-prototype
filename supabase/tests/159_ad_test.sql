-- Staging-safe, read-only: test ads in the feed (20270201000000).
--   * the tables are closed to everyone but its owner's functions;
--   * the member functions are owner-run, empty search path, members only, behind the switch, the caller's own rows only;
--   * the totals answer the founder only and name no member;
--   * nothing reads real advertising or anything economic.
-- Reads only. Skipped until 20270201000000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_ad_test()') is not null as ad_test_applied \gset
\if :ad_test_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  r text;
  t text;
  d text;
begin
  foreach t in array array['ops.ad_test_views', 'ops.ad_test_settings', 'ops.ad_test_members', 'ops.ad_test_visits'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || format('%s has no row security', t);
    end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, t, 'SELECT, INSERT, UPDATE, DELETE') then
        bad := bad || format('%s can use %s', r, t);
      end if;
    end loop;
  end loop;
  foreach f in array array['public.app_ad_test()'::regprocedure, 'public.app_ad_test_shown(uuid, text, integer)'::regprocedure,
                           'public.app_ad_test_mark(uuid, text)'::regprocedure, 'public.app_ad_test_visit(uuid, integer)'::regprocedure,
                           'public.app_founder_ad_test(integer)'::regprocedure, 'public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if f in ('public.app_founder_ad_test(integer)'::regprocedure, 'public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer)'::regprocedure) then
      if position('social.current_founder()' in d) = 0 then bad := bad || format('%s is not the founder''s alone', f); end if;
    elsif position('social.current_member()' in d) = 0 or position('ops.feature_on(''ad_test'')' in d) = 0 or position('member_id' in d) = 0 then
      bad := bad || format('%s does not check the signed-in member, the switch and whose row it is', f);
    end if;
  end loop;
  foreach f in array array['ops.ad_test_report(integer)'::regprocedure, 'ops.ad_test_counted(uuid)'::regprocedure, 'ops.ad_test_notice_accepted(uuid)'::regprocedure,
                           'ops.ad_test_setting()'::regprocedure, 'ops.ad_test_group(uuid)'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s can be called from outside', f);
    end if;
  end loop;
  foreach f in array array['public.app_ad_test()'::regprocedure, 'public.app_ad_test_shown(uuid, text, integer)'::regprocedure,
                           'public.app_ad_test_mark(uuid, text)'::regprocedure, 'public.app_ad_test_visit(uuid, integer)'::regprocedure,
                           'public.app_founder_ad_test(integer)'::regprocedure, 'public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer)'::regprocedure,
                           'ops.ad_test_report(integer)'::regprocedure, 'ops.ad_test_group(uuid)'::regprocedure] loop
    if (select prosrc from pg_proc where oid = f) ~* '(\mads\.|\msim\.|points|ledger|loyalty|award|balance|clique)' then
      bad := bad || format('%s reads real advertising, something economic or the Clique', f);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: test ads: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: test ads: closed tables, the caller''s own rows only, founder-only totals, nothing economic (now %)',
    case when ops.feature_on('ad_test') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 159_ad_test.sql (20270201000000 not applied)'
\endif
