#!/usr/bin/env bash
# Tests the staging rollback of 20270124100000 (SP-ACT-001 viewed-state
# safeguard condition: the member's creator insights apply the app's
# small-count minimums on the server),
# scripts/db/staging-rollback-creator-insights-thresholds.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Creator insights thresholds'
SQL=scripts/db/staging-rollback-creator-insights-thresholds.sql
PHRASE='REMOVE STAGING CREATOR INSIGHTS THRESHOLDS'
V=20270124100000
PRESENT="position('creator_insights_thresholded' in (select p.prosrc from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-founder-reporting-identity.sql
NEXT_LABEL='the founder reporting identity'
. scripts/db/rollback-ext-lib.sh
common_refusals
# The wrapper exactly as 20270122000000 wrote it, with the comment of 20261210000000: source and comment,
# fingerprinted from those migrations' text.
FINGERPRINT="select md5(concat_ws('|', p.prosrc, obj_description(p.oid, 'pg_proc'))) from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure"
BEFORE='717e0de5a785fcff260114b568b52b50'
ROWS_BEFORE=$(q "select concat_ws('|', (select count(*) from social.follows), (select count(*) from social.post_views), (select count(*) from social.post_opens),
                                      (select count(*) from social.follow_events), (select count(*) from ops.member_access))")
check_then_apply "select position('creator_insights_thresholded' in (select p.prosrc from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure)) = 0
                    and (select p.prosecdef and p.provolatile = 's' and p.proconfig::text like '%search_path=%' from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure)
                    and has_function_privilege('authenticated', 'public.app_creator_insights(integer)', 'execute')
                    and not has_function_privilege('anon', 'public.app_creator_insights(integer)', 'execute')
                    and to_regprocedure('ops.creator_insights(uuid, integer)') is not null
                    and to_regprocedure('ops.creator_insights_thresholded(jsonb, integer)') is null
                    and to_regprocedure('ops.follow_source_minimum()') is not null"
if [ "$(q "$FINGERPRINT")" = "$BEFORE" ]; then
  ok "app_creator_insights is exactly as 20270122000000 wrote it, with its earlier comment"
else
  bad "app_creator_insights is not exactly as before: $(q "$FINGERPRINT")"
fi
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) from social.follows), (select count(*) from social.post_views), (select count(*) from social.post_opens),
                                   (select count(*) from social.follow_events), (select count(*) from ops.member_access))")" = "$ROWS_BEFORE" ]; then
  ok "every member, post, follow, view, open and switch is kept"
else
  bad "rows changed"
fi
finish
