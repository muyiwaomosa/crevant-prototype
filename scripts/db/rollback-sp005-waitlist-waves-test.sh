#!/usr/bin/env bash
# Tests the staging rollback of 20270129700000 (SP-PRODUCT-005A: the explicit shortlist and controlled invitation
# waves), scripts/db/staging-rollback-sp005-waitlist-waves.sql, against a LOCAL Supabase database.
# Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005A waitlist waves'
SQL=scripts/db/staging-rollback-sp005-waitlist-waves.sql
PHRASE='REMOVE STAGING SP005 WAITLIST WAVES'
V=20270129700000
PRESENT="to_regclass('ops.waitlist_waves') is not null and to_regprocedure('public.app_founder_waitlist_wave(text, uuid, uuid[], integer)') is not null"
# The next older rollback: SP-PRODUCT-005A's waitlist application (20270129100000).
NEXT_SQL=scripts/db/staging-rollback-sp005-waitlist-application.sql
NEXT_LABEL='SP-PRODUCT-005A waitlist application'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the wave steps" "create function public.zz_uses_sp005_waves() returns jsonb language sql as \$f\$ select ops.waitlist_waves_report() \$f\$;" "another function uses an object of 20270129700000"
refuses_with "a wave" "insert into ops.waitlist_waves (number, size_limit, created_by) values (1, 10, gen_random_uuid());" "invitation waves or their history exist"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from ops.waitlist), (select count(*) from ops.waitlist_review),
                                  (select string_agg(waitlist_id::text || decision, ',' order by waitlist_id) from ops.waitlist_review),
                                  (select count(*) from ops.invitations), (select count(*) from ops.member_access),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
# A shortlisted applicant under review, so the rollback is seen to keep review copies and decisions (removed at the end).
RB_ID=00000000-0000-4000-8000-0000000e7bb1
q "insert into ops.waitlist_review (waitlist_id, email, joined_at, verified_at, consent_version, consented_at, decision, cohort, decided_at)
   values ('$RB_ID', 'rb-wave@example.test', now(), now(), 'notice-rb', now(), 'approved', 'fan', now())" >/dev/null
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.waitlist_waves') is null and to_regclass('ops.waitlist_wave_members') is null and to_regclass('ops.waitlist_wave_events') is null
                    and to_regprocedure('public.app_founder_waitlist_waves()') is null
                    and to_regprocedure('public.app_founder_waitlist_wave(text, uuid, uuid[], integer)') is null
                    and to_regprocedure('ops.waitlist_wave_act(uuid, text, uuid, uuid[], integer)') is null
                    and to_regprocedure('ops.waitlist_waves_report()') is null
                    and to_regprocedure('ops.waitlist_creator_tier(text, text)') is null
                    and not exists (select 1 from pg_trigger where tgname in ('waitlist_review_wave_follow', 'invitations_wave_follow'))
                    and to_regprocedure('public.svc_waitlist_bridge_pending()') is not null
                    and has_function_privilege('service_role', 'public.svc_waitlist_bridge_pending()', 'EXECUTE')
                    and not has_function_privilege('authenticated', 'public.svc_waitlist_bridge_pending()', 'EXECUTE')
                    and to_regprocedure('public.app_founder_waitlist_decide(uuid[], text, text)') is not null
                    and to_regclass('ops.waitlist_review') is not null"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.svc_waitlist_bridge_pending()' 'public.svc_waitlist_bridge_pending()' supabase/migrations/20261224000000_waitlist_invitations.sql svc_waitlist_bridge_pending
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, waitlist entry, review copy and decision, invitation, membership and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
q "delete from ops.waitlist_review where waitlist_id = '$RB_ID'" >/dev/null
finish
