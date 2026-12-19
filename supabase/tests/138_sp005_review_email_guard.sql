-- Staging-safe, read-only: SP-PRODUCT-005 Staging review data email guard (20270130400000).
--   * ops.waitlist_wave_members and ops.invitations carry the review application guard on insert and on a change of
--     waitlist id; its function is owner-only (no client role can run it) and tests ops.is_review_waitlist_entry;
--   * svc_waitlist_bridge_pending, svc_invitation_create and svc_invitation_retry_list test the registry (the retry
--     list through the owner-only ops.is_review_invitation), and stay service_role only;
--   * data: no registered review application is in a wave or has an invitation, and none is in any list the
--     waitlist-bridge would read (so no invitation email can ever be attempted for one).
-- Catalog reads and counts. Skipped until 20270130400000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.review_entry_email_guard()') is not null as sp005_review_email_guard_applied \gset
\if :sp005_review_email_guard_applied

do $$
declare
  bad text[] := '{}';
  f text;
begin
  if not exists (select 1 from pg_trigger where tgname = 'review_entry_wave_guard' and tgrelid = 'ops.waitlist_wave_members'::regclass and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgname = 'review_entry_invitation_guard' and tgrelid = 'ops.invitations'::regclass and tgenabled <> 'D') then
    bad := bad || 'a review application guard trigger is missing or disabled'::text;
  end if;
  if position('ops.is_review_waitlist_entry(new.waitlist_id)' in pg_get_functiondef('ops.review_entry_email_guard()'::regprocedure)) = 0 then
    bad := bad || 'the guard does not test the registry'::text;
  end if;
  if has_function_privilege('anon', 'ops.review_entry_email_guard()', 'execute') or has_function_privilege('authenticated', 'ops.review_entry_email_guard()', 'execute')
     or has_function_privilege('service_role', 'ops.review_entry_email_guard()', 'execute') then
    bad := bad || 'a client role can run the guard'::text;
  end if;
  if to_regprocedure('ops.is_review_invitation(uuid)') is null
     or position('ops.is_review_waitlist_entry(i.waitlist_id)' in pg_get_functiondef('ops.is_review_invitation(uuid)'::regprocedure)) = 0
     or position('ops.is_review_invitation(' in pg_get_functiondef('public.svc_invitation_retry_list()'::regprocedure)) = 0 then
    bad := bad || 'the retry list does not leave review invitations out'::text;
  end if;
  if has_function_privilege('anon', 'ops.is_review_invitation(uuid)', 'execute') or has_function_privilege('authenticated', 'ops.is_review_invitation(uuid)', 'execute')
     or has_function_privilege('service_role', 'ops.is_review_invitation(uuid)', 'execute') then
    bad := bad || 'a client role can run ops.is_review_invitation'::text;
  end if;
  foreach f in array array['public.svc_waitlist_bridge_pending()', 'public.svc_invitation_create(uuid)', 'public.svc_invitation_retry_list()'] loop
    if position(case when f = 'public.svc_invitation_retry_list()' then 'is_review_invitation' else 'is_review_waitlist_entry' end in pg_get_functiondef(f::regprocedure)) = 0 then
      bad := bad || (f || ' does not test the registry');
    end if;
    if not has_function_privilege('service_role', f, 'execute') or has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      bad := bad || (f || ' is not service_role only');
    end if;
  end loop;
  if exists (select 1 from ops.review_waitlist_entries r where exists (select 1 from ops.waitlist_wave_members m where m.waitlist_id = r.entry_id)
                                                           or exists (select 1 from ops.invitations i where i.waitlist_id = r.entry_id)) then
    bad := bad || 'a registered review application is in a wave or has an invitation'::text;
  end if;
  if exists (select 1 from ops.review_waitlist_entries r where public.svc_waitlist_bridge_pending()::text like '%' || r.entry_id::text || '%') then
    bad := bad || 'the waitlist-bridge''s lists name a registered review application'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005 review email guard: %', array_to_string(bad, '; ');
  end if;
end $$;
\echo 'PASS: sp005 review email guard'

\else
\echo 'SKIP: 138_sp005_review_email_guard.sql (20270130400000 not applied)'
\endif
