#!/usr/bin/env bash
# Tests the staging rollback of 20270105000000 (SP-MVP-EXT-001 stream B, the
# content classification queue), scripts/db/staging-rollback-classification-queue.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='classification queue'
SQL=scripts/db/staging-rollback-classification-queue.sql
PHRASE='REMOVE STAGING CLASSIFICATION QUEUE'
V=20270105000000
PRESENT="to_regnamespace('intel') is not null and to_regprocedure('public.svc_classify_claim(integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-creator-profile-store.sql
NEXT_LABEL='the creator profile store'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'content_classification';" "switch was changed"
refuses_with "changed settings" "update intel.settings set updated_by = 'founder:test';" "settings were changed"
refuses_with "a founder record" "insert into intel.admin_events (actor, action) values ('founder:test', 'review_viewed');" "jobs, labels"
refuses_with "another function using labels" "create function public.zz_uses_labels() returns bigint language sql as 'select count(*) from intel.post_labels';" "another function uses"
check_then_apply "select to_regnamespace('intel') is null and to_regprocedure('public.svc_classify_claim(integer)') is null
                    and to_regprocedure('public.app_my_post_labels(uuid)') is null
                    and not exists (select 1 from pg_trigger where tgrelid = 'social.posts'::regclass and tgname like 'classification\_%')
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) !~ 'content_classification'
                    and to_regclass('taxonomy.nodes') is not null"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,content_classification=false//' <<<"${KEPT_BEFORE##*|}")" ]; then
  ok "every member, post and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
