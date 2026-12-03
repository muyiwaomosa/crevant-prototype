#!/usr/bin/env bash
# Tests the staging rollback of 20270106000000 (SP-MVP-EXT-001 stream C,
# LR-03 reading sessions), scripts/db/staging-rollback-reading-sessions.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='reading sessions'
SQL=scripts/db/staging-rollback-reading-sessions.sql
PHRASE='REMOVE STAGING READING SESSIONS'
V=20270106000000
PRESENT="to_regclass('sim.reading_sessions') is not null and to_regprocedure('public.app_reading_session_start(uuid, uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-classification-queue.sql
NEXT_LABEL='the classification queue'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'reading_sessions';" "switch was changed"
refuses_with "changed reading rules" "update sim.reading_settings set updated_by = 'founder:test';" "rules or the version in force were changed"
refuses_with "another function using the reading records" "create function public.zz_uses_reading() returns bigint language sql as 'select count(*) from sim.reading_sessions';" "another function uses"
check_then_apply "select to_regclass('sim.reading_sessions') is null and to_regclass('sim.reading_qualifications') is null and to_regclass('sim.reading_rules') is null
                    and to_regprocedure('public.app_reading_session_start(uuid, uuid)') is null and to_regprocedure('sim.video_loyalty_hook()') is null
                    and not exists (select 1 from pg_trigger where tgrelid = 'sim.video_sessions'::regclass and tgname = 'video_sessions_loyalty_hook')
                    and to_regclass('sim.video_sessions') is not null
                    and position('reading_sessions' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0
                    and position('''follow_lists_public'', ops.feature_on(''follow_lists_public'')' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) > 0
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'integrity_flags_kind_check')) !~ 'consumption_velocity'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) !~ 'reading_sessions'"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,reading_sessions=false//' <<<"${KEPT_BEFORE##*|}")" ]; then
  ok "every member, post, video session and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
