#!/usr/bin/env bash
# Tests the staging rollback of 20270124300000 (automatic confirmation of
# legitimate qualified referrals), scripts/db/staging-rollback-referral-auto-confirm.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Referral auto confirm'
SQL=scripts/db/staging-rollback-referral-auto-confirm.sql
PHRASE='REMOVE STAGING REFERRAL AUTO CONFIRM'
V=20270124300000
PRESENT="to_regprocedure('ops.reconcile_referral_auto_confirm(text, text)') is not null and to_regclass('sim.referral_escalations') is not null"
NEXT_SQL=scripts/db/staging-rollback-rehearsal-acceptance-order.sql
NEXT_LABEL='the rehearsal acceptance order'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch on" "update ops.feature_switches set enabled = true where feature = 'referral_auto_confirm';" "switch was changed"
refuses_with "the switch history" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('referral_auto_confirm', false, 'rollback test', 'founder.test');" "switch was changed"
refuses_with "a system decision" "insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key) values (null, 'qualified_referral', 0, true, 'approved', 'gam2-v1', 'review:0:system');" "those records are kept"
refuses_with "an owner approval" "insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key) values (null, 'qualified_referral', 0, true, 'approved', 'gam2-v1', 'review:0:owner-founder');" "those records are kept"
refuses_with "a reconciliation" "insert into sim.referral_reconciliations (actor, reason, report) values ('founder', 'rollback test', '{}');" "those records are kept"
refuses_with "another function using it" "create function public.zz_uses_referral_auto_confirm() returns jsonb language sql as \$f\$ select ops.reconcile_referral_auto_confirm('a', 'b') \$f\$;" "another function uses an object of 20270124300000"
CONSTRAINT_BEFORE=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check'")
LEDGER_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(source_key || status || points, ',' order by id)), '') from sim.points_ledger")
check_then_apply "select to_regprocedure('sim.review_referral(bigint, boolean, text)') is null
                    and to_regprocedure('sim.referral_auto_confirm(bigint, text)') is null
                    and to_regprocedure('sim.referral_auto_confirm_concerns(bigint)') is null
                    and to_regprocedure('sim.referral_mailbox(text)') is null
                    and to_regprocedure('sim.referral_auto_confirm_on_award()') is null
                    and to_regprocedure('ops.reconcile_referral_auto_confirm(text, text)') is null
                    and to_regclass('sim.referral_escalations') is null and to_regclass('sim.referral_reconciliations') is null
                    and to_regclass('sim.founder_referral_approvals') is null
                    and to_regprocedure('sim.referral_founder_related(bigint)') is null
                    and to_regprocedure('ops.approve_founder_referral(bigint, text, text)') is null
                    and not exists (select 1 from pg_trigger where tgrelid = 'sim.points_ledger'::regclass and tgname = 'referral_auto_confirm')
                    and not exists (select 1 from ops.feature_switches where feature = 'referral_auto_confirm')
                    and pg_get_function_result('public.app_founder_referral_queue()'::regprocedure) not like '%review_reasons%'
                    and has_function_privilege('authenticated', 'public.app_founder_referral_queue()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_founder_review_referral(bigint, boolean)', 'execute')
                    and position('sim.review_referral' in (select prosrc from pg_proc where oid = 'public.app_founder_review_referral(bigint, boolean)'::regprocedure)) = 0
                    and to_regprocedure('sim.award_state(bigint)') is not null and to_regprocedure('sim.referral_award(uuid, text, text, uuid)') is not null"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,referral_auto_confirm=false//; s/^referral_auto_confirm=false,//' <<<"${KEPT_BEFORE##*|}")" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(source_key || status || points, ',' order by id)), '') from sim.points_ledger")" = "$LEDGER_BEFORE" ]; then
  ok "every referral award and decision, member, post and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
want=$(sed "s/, 'referral_auto_confirm'::text//" <<<"$CONSTRAINT_BEFORE")
got=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check'")
if [ "$got" = "$want" ]; then ok "the switch list is restored, every other name kept in order"; else bad "the switch list is $got, expected $want"; fi
finish
