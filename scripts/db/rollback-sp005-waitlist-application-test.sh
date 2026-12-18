#!/usr/bin/env bash
# Tests the staging rollback of 20270129100000 (SP-PRODUCT-005A: the pilot waitlist application and the founder's
# recruitment view), scripts/db/staging-rollback-sp005-waitlist-application.sql, against a LOCAL Supabase database.
# Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005A waitlist application'
SQL=scripts/db/staging-rollback-sp005-waitlist-application.sql
PHRASE='REMOVE STAGING SP005 WAITLIST APPLICATION'
V=20270129100000
SIG='text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text'
PRESENT="to_regprocedure('waitlist_api.submit_v3($SIG)') is not null and to_regprocedure('public.svc_waitlist_recruitment_summary(jsonb)') is not null"
# The next older rollback, once 20270129000000 (SP-PRODUCT-005 interface) has one.
if [ -f scripts/db/staging-rollback-sp005-interface.sql ]; then
  NEXT_SQL=scripts/db/staging-rollback-sp005-interface.sql
  NEXT_LABEL='SP-PRODUCT-005 interface'
else
  NEXT_SQL=
  NEXT_LABEL=
fi
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using a validator" "create function public.zz_uses_sp005_url() returns boolean language sql as \$f\$ select ops.waitlist_profile_url_ok('https://example.com') \$f\$;" "another function uses an object of 20270129100000"
refuses_with "a stored application" "update ops.settings set enabled = true where key = 'waitlist_submissions';
update ops.settings set value = 'notice-rb' where key = 'waitlist_notice_version';
select ops.join_waitlist_v3('rb@example.test', 'CA', 'supporting', '{music}', 'Hello', 'yes', null, null, null, null, null, null, true, true, 'notice-rb', repeat('a', 64), repeat('b', 64), null);" "waitlist entries hold application answers"
refuses_with "a deferred review copy" "insert into ops.waitlist_review (waitlist_id, email, joined_at, verified_at, consent_version, consented_at, decision, decided_at, expires_at)
values (gen_random_uuid(), 'rb2@example.test', now(), now(), 'notice-rb', now(), 'deferred', now(), now() + interval '30 days');" "review copies hold application answers or a deferral"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from ops.waitlist), (select count(*) from ops.waitlist_consents),
                                  (select count(*) from ops.waitlist_review), (select count(*) from ops.invitations),
                                  (select string_agg(key || '=' || enabled, ',' order by key) from ops.settings),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('waitlist_api.submit_v3($SIG)') is null
                    and to_regprocedure('ops.join_waitlist_v3($SIG)') is null
                    and to_regprocedure('ops.waitlist_recruitment_summary()') is null
                    and to_regprocedure('waitlist_api.handoff_application_details(uuid[])') is null
                    and to_regprocedure('public.svc_waitlist_details_needed()') is null
                    and to_regprocedure('ops.waitlist_country_codes()') is null
                    and not exists (select 1 from pg_attribute where attrelid in ('ops.waitlist'::regclass, 'ops.waitlist_review'::regclass, 'ops.waitlist_bridge_state'::regclass)
                                    and not attisdropped and attname in ('country', 'participation', 'content_interests', 'motivation', 'feedback_willing', 'audience_size',
                                                                         'publishing_frequency', 'creator_profile_url', 'heard_via', 'details_at', 'recruitment_summary', 'recruitment_summary_at'))
                    and to_regprocedure('waitlist_api.submit_v2(text, text[], text, text, text, text, boolean, boolean, text, text, text, text, boolean, text)') is not null
                    and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'waitlist_review_decision_allowed') !~ 'deferred'
                    and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'waitlist_creator_details_need_yes') !~ 'participation'"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'ops.waitlist_founder_overview()' 'ops.waitlist_founder_overview()' supabase/migrations/20261224000000_waitlist_invitations.sql waitlist_founder_overview
same 'public.app_founder_waitlist_decide(uuid[], text, text)' 'public.app_founder_waitlist_decide(' supabase/migrations/20261224000000_waitlist_invitations.sql app_founder_waitlist_decide
if [ "$(q "select pg_get_constraintdef(oid) from pg_constraint where conname = 'waitlist_creator_details_need_yes'")" = \
     "CHECK (((shares_content = 'yes'::text) OR ((platform IS NULL) AND (audience_band IS NULL))))" ]; then
  ok "the creator details rule is exactly as 20261110000000 wrote it"
else
  bad "the creator details rule differs: $(q "select pg_get_constraintdef(oid) from pg_constraint where conname = 'waitlist_creator_details_need_yes'")"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, waitlist entry, consent, review copy, invitation, setting and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
