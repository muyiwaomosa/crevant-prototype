-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package E bell correction (20270127500000): the bell counts each thing
-- once and opening Notifications clears it.
--   * social.bell_unread_after exists, runs as the caller with an empty search path, is stable, writes nothing and is
--     closed to members (anon and authenticated);
--   * public.app_activity_summary is still owner-run, stable, with an empty search path, gated on activity_centre, not
--     callable anonymously, writes nothing, and counts unread replies through social.bell_unread_after only since
--     Notifications was last opened;
--   * a conversation's own unread count (social.conversation_unread) is still there, unchanged in purpose.
-- Catalog reads only. Skipped until 20270127500000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('social.bell_unread_after(uuid, uuid, timestamptz)') is not null as bell_applied \gset
\if :bell_applied

do $$
declare
  bad text[] := '{}';
  r text;
  h regprocedure := 'social.bell_unread_after(uuid, uuid, timestamptz)'::regprocedure;
  f regprocedure := 'public.app_activity_summary()'::regprocedure;
  dh text := pg_get_functiondef('social.bell_unread_after(uuid, uuid, timestamptz)'::regprocedure);
  d text := pg_get_functiondef('public.app_activity_summary()'::regprocedure);
begin
  if not (select not prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = h) then
    bad := bad || 'social.bell_unread_after is not caller-run, stable, with an empty search path'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, h, 'EXECUTE') then
      bad := bad || format('%s can call social.bell_unread_after', r);
    end if;
  end loop;
  if dh ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'social.bell_unread_after writes'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
    bad := bad || 'app_activity_summary is not owner-run, stable, with an empty search path'::text;
  end if;
  if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
    bad := bad || 'app_activity_summary is callable anonymously or not by members'::text;
  end if;
  if position('ops.feature_on(''activity_centre'')' in d) = 0 then
    bad := bad || 'app_activity_summary is not switch-gated'::text;
  end if;
  if d ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'app_activity_summary writes'::text;
  end if;
  if position('social.bell_unread_after(v_uid, s.id, v_seen)' in d) = 0 then
    bad := bad || 'app_activity_summary does not count unread replies since Notifications was last opened'::text;
  end if;
  if to_regprocedure('social.conversation_unread(uuid, uuid)') is null then
    bad := bad || 'social.conversation_unread is missing'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package E bell correction: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package E bell correction: each thing counted once, cleared by opening Notifications; the helper is closed to members; nothing written';
end $$;

\else
\echo 'SKIP: 109_pkge_bell_count.sql (20270127500000 not applied)'
\endif
