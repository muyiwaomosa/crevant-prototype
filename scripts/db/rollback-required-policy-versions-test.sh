#!/usr/bin/env bash
# Tests the staging rollback of 20270120000000 (SP-ACT-001 Release 1, R1.9,
# the read of the required member document versions),
# scripts/db/staging-rollback-required-policy-versions.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='required policy versions'
SQL=scripts/db/staging-rollback-required-policy-versions.sql
PHRASE='REMOVE STAGING REQUIRED POLICY VERSIONS'
V=20270120000000
PRESENT="to_regprocedure('public.app_required_policies()') is not null"
NEXT_SQL=scripts/db/staging-rollback-registration-journey.sql
NEXT_LABEL='the registration journey'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_required() returns jsonb language sql as \$f\$ select public.app_required_policies() \$f\$;" "another function uses an object of 20270120000000"
POLICIES_BEFORE=$(q "select concat_ws('|', coalesce(ops.required_policies()::text, 'none'), (select count(*) from ops.policy_requirement_events),
                                     (select count(*) || ':' || coalesce(md5(string_agg(user_id::text || document || version || source, ',' order by id)), '') from ops.policy_acceptances),
                                     (select count(*) from ops.registrations), (select count(*) from ops.member_access))")
check_then_apply "select to_regprocedure('public.app_required_policies()') is null
                    and to_regprocedure('ops.required_policies()') is not null
                    and to_regprocedure('public.app_my_policy_status()') is not null
                    and to_regprocedure('public.app_accept_current_policies(text, jsonb)') is not null
                    and to_regprocedure('public.app_joining_status()') is not null"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', coalesce(ops.required_policies()::text, 'none'), (select count(*) from ops.policy_requirement_events),
                                  (select count(*) || ':' || coalesce(md5(string_agg(user_id::text || document || version || source, ',' order by id)), '') from ops.policy_acceptances),
                                  (select count(*) from ops.registrations), (select count(*) from ops.member_access))")" = "$POLICIES_BEFORE" ]; then
  ok "the required versions, every acceptance, member, registration, post and switch are kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
