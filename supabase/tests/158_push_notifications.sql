-- Staging-safe, read-only: phone notifications (20270131990000).
--   * the three tables are closed to everyone but their owner's functions;
--   * the member functions are owner-run, empty search path, members only, and only the caller's own rows;
--   * the worker's functions answer service_role only, and read no Clique and nothing economic;
--   * only the push services' own addresses are accepted.
-- Reads only. Skipped until 20270131990000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_push_state(text)') is not null as push_applied \gset
\if :push_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  t text;
  r text;
  d text;
begin
  foreach t in array array['ops.push_devices', 'ops.push_members', 'ops.push_settings'] loop
    if to_regclass(t) is null or not (select relrowsecurity from pg_class where oid = to_regclass(t)) then
      bad := bad || format('%s is missing or has no row security', t);
      continue;
    end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, t, 'SELECT, INSERT, UPDATE, DELETE') then
        bad := bad || format('%s can use %s', r, t);
      end if;
    end loop;
  end loop;
  foreach f in array array['public.app_push_state(text)'::regprocedure,
                           'public.app_push_save(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)'::regprocedure,
                           'public.app_push_device_add(text, text, text, text)'::regprocedure,
                           'public.app_push_device_remove(text)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if f <> 'public.app_push_device_remove(text)'::regprocedure
       and (position('social.current_member()' in d) = 0 or position('ops.feature_on(''push_notifications'')' in d) = 0) then
      bad := bad || format('%s does not check the signed-in member and the switch', f);
    end if;
  end loop;
  foreach f in array array['public.svc_push_claim(text, integer)'::regprocedure, 'public.svc_push_gone(uuid[])'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s does not answer only the worker', f);
    end if;
  end loop;
  d := (select prosrc from pg_proc where oid = 'public.svc_push_claim(text, integer)'::regprocedure);
  if position('ops.feature_on(''push_notifications'')' in d) = 0 or position('ops.policies_outstanding(' in d) = 0
     or position('ops.push_notice_accepted(' in d) = 0 or position('ops.member_access' in d) = 0
     or position('ops.push_item_ok(' in d) = 0 or position('skip locked' in d) = 0 then
    bad := bad || 'svc_push_claim does not keep the switch, the documents, the membership, the people and the single claim'::text;
  end if;
  if d ~* '(clique|points|ledger|loyalty|award|balance)' then
    bad := bad || 'svc_push_claim reads the Clique or something economic'::text;
  end if;
  if position('social.blocks' in (select prosrc from pg_proc where oid = 'ops.push_person_ok(uuid, uuid)'::regprocedure)) = 0 then
    bad := bad || 'ops.push_person_ok does not check blocks'::text;
  end if;
  if ops.push_endpoint_ok('https://example.com/x') or ops.push_endpoint_ok('https://fcm.googleapis.com.example.com/x')
     or not ops.push_endpoint_ok('https://web.push.apple.com/x') then
    bad := bad || 'ops.push_endpoint_ok accepts another address, or refuses a push service'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: phone notifications: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: phone notifications: closed tables, members'' own choices and browsers, worker-only claims with every check, push services'' addresses only (now %)',
    case when ops.feature_on('push_notifications') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 158_push_notifications.sql (20270131990000 not applied)'
\endif
