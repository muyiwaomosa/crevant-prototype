#!/usr/bin/env bash
# Tests the staging rollback of 20270112000000 (SP-MVP-EXT-001 round 3,
# stream T: taxonomy review, the focus consent trigger, Discover settings on
# the deletion register and in the access copy),
# scripts/db/staging-rollback-taxonomy-review.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='taxonomy review'
SQL=scripts/db/staging-rollback-taxonomy-review.sql
PHRASE='REMOVE STAGING TAXONOMY REVIEW'
V=20270112000000
PRESENT="to_regclass('taxonomy.review_delegates') is not null and to_regprocedure('public.app_my_personalisation_copy()') is not null"
NEXT_SQL=scripts/db/staging-rollback-discover-ranking.sql
NEXT_LABEL='the Discover ranking'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'taxonomy_delegated_review';" "switch was changed"
refuses_with "a delegate appointed" "insert into taxonomy.review_delegates (member_id, appointed_by, appoint_reason) select id, 'founder.test', 'rollback test appointment' from public.profiles limit 1;" "delegate or a delegated decision"
refuses_with "a discover_settings register row" "insert into ops.deletion_register (kind, target_id, event) select 'discover_settings', id, 'changed' from public.profiles limit 1;" "discover_settings row"
refuses_with "another function using the review records" "create function public.zz_uses_review() returns bigint language sql as 'select count(*) from taxonomy.mapping_review_records';" "another function uses"
check_then_apply "select to_regclass('taxonomy.review_delegates') is null and to_regclass('taxonomy.mapping_review_records') is null
                    and to_regprocedure('public.app_my_personalisation_copy()') is null
                    and to_regprocedure('public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)') is null
                    and to_regprocedure('focus.require_high_consent()') is null
                    and to_regprocedure('ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)') is null
                    and not exists (select 1 from pg_trigger where tgname in ('member_selections_high_consent', 'member_settings_behavioural_register'))
                    and to_regprocedure('public.app_founder_taxonomy_review_mapping(bigint, text, text, text, text, text, text)') is not null
                    and to_regclass('taxonomy.mappings') is not null and to_regclass('discover.member_settings') is not null
                    and to_regclass('focus.member_selections') is not null
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) !~ 'taxonomy_delegated_review'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) ~ 'goal_discover'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'deletion_register_kind_check')) !~ 'discover_settings'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'deletion_register_kind_check')) ~ 'creator_signals'"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,taxonomy_delegated_review=false//; s/^taxonomy_delegated_review=false,//' <<<"${KEPT_BEFORE##*|}")" ]; then
  ok "every member, post, video session and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
