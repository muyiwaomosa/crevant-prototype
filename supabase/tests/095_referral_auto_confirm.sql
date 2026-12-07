-- Staging-safe, read-only: automatic confirmation of legitimate qualified
-- referrals (20270124300000).
--   * the founder's switch referral_auto_confirm exists (its value is the
--     founder's: not checked);
--   * the decision, the concerns, the confirmation and the reconciliation are
--     server only (no client role may call them), security definer with an
--     empty search path; the reconciliation refuses while the switch is off;
--   * the founder's review and queue keep their names, arguments and grants;
--     the queue gains review_reasons; the review goes through the one decision;
--   * the trigger on the ledger, for new pending qualified referrals only;
--   * the escalation, reconciliation and owner approval records are append-only and private;
--   * D1: being the founder is no concern; the founder's app review refuses to approve a
--     founder-related referral kept for review (founder_conflict); its approval is only the
--     owner function, with a written justification, through the one decision.
-- Catalog reads only. Skipped until 20270124300000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.reconcile_referral_auto_confirm(text, text)') is not null as referral_auto_confirm_applied \gset
\if :referral_auto_confirm_applied

do $$
declare
  bad text[] := '{}';
  f text;
  r text;
  t text;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'referral_auto_confirm') then
    bad := bad || 'the referral_auto_confirm switch is missing'::text;
  end if;
  foreach f in array array['sim.review_referral(bigint, boolean, text)', 'sim.referral_auto_confirm_concerns(bigint)',
                           'sim.referral_auto_confirm(bigint, text)', 'sim.referral_auto_confirm_on_award()',
                           'sim.referral_mailbox(text)', 'ops.reconcile_referral_auto_confirm(text, text)',
                           'sim.referral_founder_related(bigint)', 'ops.approve_founder_referral(bigint, text, text)'] loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(r, f, 'execute') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_proc p
             where p.oid in ('sim.review_referral(bigint, boolean, text)'::regprocedure, 'sim.referral_auto_confirm(bigint, text)'::regprocedure,
                             'sim.referral_auto_confirm_concerns(bigint)'::regprocedure, 'ops.reconcile_referral_auto_confirm(text, text)'::regprocedure,
                             'sim.referral_founder_related(bigint)'::regprocedure, 'ops.approve_founder_referral(bigint, text, text)'::regprocedure)
               and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%')) then
    bad := bad || 'a referral auto confirm function is not security definer with an empty search path'::text;
  end if;
  if position('referral_auto_confirm_off' in (select prosrc from pg_proc where oid = 'ops.reconcile_referral_auto_confirm(text, text)'::regprocedure)) = 0 then
    bad := bad || 'the reconciliation does not refuse while the switch is off'::text;
  end if;
  if position('founder_conflict' in (select prosrc from pg_proc where oid = 'public.app_founder_review_referral(bigint, boolean)'::regprocedure)) = 0
     or position('sim.review_referral(p_award, true, ''owner-'' || p_actor)' in (select prosrc from pg_proc where oid = 'ops.approve_founder_referral(bigint, text, text)'::regprocedure)) = 0
     or position('justification_required' in (select prosrc from pg_proc where oid = 'ops.approve_founder_referral(bigint, text, text)'::regprocedure)) = 0
     or position('founder_account' in (select prosrc from pg_proc where oid = 'sim.referral_auto_confirm_concerns(bigint)'::regprocedure)) > 0 then
    bad := bad || 'the founder''s conflict of interest is not enforced (approval refused in the app, only through the owner approval with a justification), or being the founder is a concern'::text;
  end if;
  if position('sim.review_referral(p_award, p_approve, v_uid::text)' in (select prosrc from pg_proc where oid = 'public.app_founder_review_referral(bigint, boolean)'::regprocedure)) = 0
     or not has_function_privilege('authenticated', 'public.app_founder_review_referral(bigint, boolean)', 'execute')
     or has_function_privilege('anon', 'public.app_founder_review_referral(bigint, boolean)', 'execute') then
    bad := bad || 'the founder''s review does not go through the one decision, or its grants changed'::text;
  end if;
  if pg_get_function_result('public.app_founder_referral_queue()'::regprocedure)
       <> 'TABLE(award_id bigint, referrer_username text, referred_username text, first_follow_username text, created_at timestamp with time zone, review_reasons text[], founder_related boolean)'
     or not has_function_privilege('authenticated', 'public.app_founder_referral_queue()', 'execute')
     or has_function_privilege('anon', 'public.app_founder_referral_queue()', 'execute') then
    bad := bad || 'the founder''s queue changed shape or grants'::text;
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'sim.points_ledger'::regclass and t.tgname = 'referral_auto_confirm'
                 and t.tgenabled <> 'D' and pg_get_triggerdef(t.oid) like '%AFTER INSERT%'
                 and pg_get_triggerdef(t.oid) like '%qualified_referral%' and pg_get_triggerdef(t.oid) like '%pending_review%') then
    bad := bad || 'the ledger trigger is missing, disabled or not limited to new pending qualified referrals'::text;
  end if;
  foreach t in array array['sim.referral_escalations', 'sim.referral_reconciliations', 'sim.founder_referral_approvals'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('authenticated', t, 'select') or has_table_privilege('anon', t, 'select')
       or not exists (select 1 from pg_trigger where tgrelid = t::regclass and tgname like '%append_only' and tgenabled <> 'D') then
      bad := bad || format('%s is not private and append-only', t);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: referral auto confirm: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: referral auto confirm: the founder''s switch exists; decision, concerns, confirmation and reconciliation are server only; the founder''s review goes through the one decision and the queue gains review_reasons and founder_related; a founder-related referral kept for review is approved only by the owner with a justification; the ledger trigger acts on new pending qualified referrals only; records private and append-only';
end $$;

\else
\echo 'Skipped 095_referral_auto_confirm.sql: 20270124300000 is not applied here.'
\endif
