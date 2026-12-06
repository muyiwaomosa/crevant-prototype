#!/usr/bin/env bash
# Tests the staging rollback of 20270119000000 (SP-ACT-001 Release 1,
# registration journey: the early capacity check, registration funnel events,
# finishing joining), scripts/db/staging-rollback-registration-journey.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='registration journey'
SQL=scripts/db/staging-rollback-registration-journey.sql
PHRASE='REMOVE STAGING REGISTRATION JOURNEY'
V=20270119000000
PRESENT="to_regprocedure('public.app_finish_joining(text, boolean, text, text, jsonb)') is not null and to_regclass('analytics.registration_funnel_events') is not null"
NEXT_SQL=scripts/db/staging-rollback-discover-eligibility.sql
NEXT_LABEL='the Discover eligibility'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'registration_funnel';" "switch was changed"
refuses_with "the switch history" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('registration_funnel', false, 'rollback test', 'founder.test');" "switch was changed"
refuses_with "a funnel event" "insert into analytics.registration_funnel_events (session_id, event) values (md5('rollback-test'), 'link_opened');" "funnel events or daily counts"
refuses_with "a daily count" "insert into analytics.registration_funnel_daily (day, event, events, sessions) values (current_date - 100, 'link_opened', 1, 1);" "funnel events or daily counts"
refuses_with "an acceptance when finishing joining" "insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) select id, 'terms', '9.9-rollbacktest', 'joining-v1', now(), 'joining' from auth.users limit 1;" "acceptances are permanent"
refuses_with "another function using it" "create function public.zz_uses_joining() returns jsonb language sql as \$f\$ select public.app_joining_status() \$f\$;" "another function uses an object of 20270119000000"
CONSTRAINT_BEFORE=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check'")
ACCEPT_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(user_id::text || document || version || source || accepted_at::text, ',' order by id)), '') from ops.policy_acceptances")
REG_BEFORE=$(q "select concat_ws('|', (select count(*) from ops.registrations), (select count(*) from ops.member_access), (select count(*) from ops.age_attestations), (select coalesce(md5(string_agg(code || uses, ',' order by code)), '') from ops.registration_links))")
check_then_apply "select to_regprocedure('public.app_registration_link_status(text)') is null
                    and to_regprocedure('public.app_record_funnel_event(text, text, text)') is null
                    and to_regprocedure('ops.registration_funnel_record(text, text, text)') is null
                    and to_regprocedure('analytics.registration_funnel_retention()') is null
                    and to_regprocedure('ops.registration_funnel_report(integer)') is null
                    and to_regprocedure('public.app_founder_registration_funnel(integer)') is null
                    and to_regprocedure('public.app_joining_status()') is null
                    and to_regprocedure('public.app_finish_joining(text, boolean, text, text, jsonb)') is null
                    and to_regclass('analytics.registration_funnel_events') is null and to_regclass('analytics.registration_funnel_daily') is null
                    and not exists (select 1 from ops.feature_switches where feature = 'registration_funnel')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ 'registration_funnel'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'taxonomy_delegated_review'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.policy_acceptances'::regclass and conname = 'policy_acceptances_source_check')) !~ 'joining'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.policy_acceptances'::regclass and conname = 'policy_acceptances_source_check')) ~ 'in_app'
                    and to_regprocedure('public.app_claim_access(text, boolean, text)') is not null
                    and has_function_privilege('authenticated', 'public.app_claim_access(text, boolean, text)', 'execute')
                    and to_regprocedure('public.app_accept_current_policies(text, jsonb)') is not null"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,registration_funnel=false//; s/^registration_funnel=false,//' <<<"${KEPT_BEFORE##*|}")" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(user_id::text || document || version || source || accepted_at::text, ',' order by id)), '') from ops.policy_acceptances")" = "$ACCEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) from ops.registrations), (select count(*) from ops.member_access), (select count(*) from ops.age_attestations), (select coalesce(md5(string_agg(code || uses, ',' order by code)), '') from ops.registration_links))")" = "$REG_BEFORE" ]; then
  ok "every member, post, registration, link, confirmation, acceptance and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
# The switch list is the one before, without registration_funnel, in the same order.
want=$(sed "s/, 'registration_funnel'::text//" <<<"$CONSTRAINT_BEFORE")
got=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check'")
if [ "$got" = "$want" ]; then ok "the switch list is restored, every other name kept in order"; else bad "the switch list is $got, expected $want"; fi
finish
