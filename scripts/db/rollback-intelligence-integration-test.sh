#!/usr/bin/env bash
# Tests the staging rollback of 20270106500000 (SP-MVP-EXT-001 integration:
# classifier snapshot, observed creator profile, founder backfill),
# scripts/db/staging-rollback-intelligence-integration.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='intelligence integration'
SQL=scripts/db/staging-rollback-intelligence-integration.sql
PHRASE='REMOVE STAGING INTELLIGENCE INTEGRATION'
V=20270106500000
PRESENT="to_regprocedure('taxonomy.classifier_snapshot()') is not null and to_regprocedure('public.app_observed_creator_profile(uuid)') is not null and to_regprocedure('public.app_founder_classification_backfill(integer, text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-reading-sessions.sql
NEXT_LABEL='the reading sessions'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a recorded backfill" "insert into intel.admin_events (actor, action, reason) values ('founder:test', 'backfill_queued', 'rollback test');" "backfill is recorded"
refuses_with "another function using the observed profile" "create function public.zz_uses_observed() returns jsonb language sql as 'select public.app_observed_creator_profile(null)';" "another function uses"
check_then_apply "select to_regprocedure('taxonomy.classifier_snapshot()') is null and to_regprocedure('public.app_observed_creator_profile(uuid)') is null
                    and to_regprocedure('public.app_founder_classification_backfill(integer, text)') is null
                    and to_regnamespace('intel') is not null and to_regprocedure('intel.taxonomy_snapshot()') is not null
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'admin_events_action_check')) !~ 'backfill_queued'
                    and intel.taxonomy_snapshot() is null"
if [ "$(kept)" = "$KEPT_BEFORE" ]; then ok "every member, post and switch is kept; stream B reads no snapshot again"; else bad "rows changed"; fi
finish
