#!/usr/bin/env bash
# Tests the staging rollback of 20270123000000 (SP-ACT-001 R2.9, improved
# referral visibility), scripts/db/staging-rollback-referral-visibility.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Referral visibility'
SQL=scripts/db/staging-rollback-referral-visibility.sql
PHRASE='REMOVE STAGING REFERRAL VISIBILITY'
V=20270123000000
PRESENT="to_regprocedure('public.app_my_referral_visibility()') is not null"
NEXT_SQL=scripts/db/staging-rollback-sample-economics.sql
NEXT_LABEL='the sample economics'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_referral_visibility() returns jsonb language sql as \$f\$ select public.app_my_referral_visibility() \$f\$;" "another function uses an object of 20270123000000"
REFERRALS_BEFORE=$(q "select concat_ws('|', (select count(*) || ':' || coalesce(md5(string_agg(code || kind || coalesce(owner_id::text, '-') || uses, ',' order by code)), '') from ops.registration_links),
                                      (select count(*) from ops.registrations), (select count(*) from ops.member_access), (select count(*) from social.blocks),
                                      (select to_jsonb(s) - 'updated_at' from ops.registration_settings s where s.id)::text)")
check_then_apply "select to_regprocedure('public.app_my_referral_visibility()') is null
                    and to_regprocedure('public.app_my_referral_link()') is not null
                    and to_regprocedure('public.app_my_referral_journey()') is not null
                    and to_regprocedure('ops.registration_check(text)') is not null
                    and to_regclass('social.visible_members') is not null"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) || ':' || coalesce(md5(string_agg(code || kind || coalesce(owner_id::text, '-') || uses, ',' order by code)), '') from ops.registration_links),
                                   (select count(*) from ops.registrations), (select count(*) from ops.member_access), (select count(*) from social.blocks),
                                   (select to_jsonb(s) - 'updated_at' from ops.registration_settings s where s.id)::text)")" = "$REFERRALS_BEFORE" ]; then
  ok "every referral link, registration, member, block, registration setting, post and switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
