#!/usr/bin/env bash
# Tests the staging rollback of 20270126800000 (PTS-2 video attention time),
# scripts/db/staging-rollback-pts2-video-attention.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='PTS-2 video attention'
SQL=scripts/db/staging-rollback-pts2-video-attention.sql
PHRASE='REMOVE STAGING PTS-2 VIDEO ATTENTION'
V=20270126800000
PRESENT="to_regprocedure('sim.video_attention_policy()') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-home-recommendations.sql
NEXT_LABEL='the SP-UX-002 v1.3 Home recommendations'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pts2() returns jsonb language sql as \$f\$ select sim.video_attention_policy() \$f\$;" "another function uses an object of 20270126800000"
# The two setups below bypass triggers (the loyalty control guard and the foreign keys) for that one statement,
# inside the test's own transaction, which is rolled back: they stage the state, the rollback's refusal is what is tested.
refuses_with "loyalty-eb2-b put in force" "set local session_replication_role = replica;
  update sim.loyalty_settings set config_version = 'loyalty-eb2-b' where id;
  set local session_replication_role = origin;" "loyalty-eb2-b was put in force"
refuses_with "a session closed under the PTS-2 rule" "set local session_replication_role = replica;
  insert into sim.video_sessions (member_id, post_id, duration_ms, outcome, anomaly)
  values (gen_random_uuid(), gen_random_uuid(), 30000, 'artificial', '{\"rule\": \"pts2-v1\"}');
  set local session_replication_role = origin;" "a session was closed under the PTS-2 rule"
SESSIONS_BEFORE=$(q "select count(*) || ':' || coalesce(md5(string_agg(id::text || coalesce(outcome, '') || covered::text, ',' order by id)), '') from sim.video_sessions")
FLAGS_BEFORE=$(q "select count(*) from sim.integrity_flags")
check_then_apply "select to_regprocedure('sim.video_attention_policy()') is null
                    and not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'video_sessions' and column_name in ('attention_ms', 'anomaly'))
                    and not exists (select 1 from sim.loyalty_configs where version = 'loyalty-eb2-b')
                    and exists (select 1 from sim.loyalty_configs where version = 'loyalty-eb2-a')
                    and pg_get_functiondef('public.app_video_session_report(uuid, jsonb, boolean)'::regprocedure) !~ 'attention'
                    and pg_get_functiondef('public.app_video_session_report(uuid, jsonb, boolean)'::regprocedure) ~ 'legacy_content_stopped'
                    and pg_get_functiondef('sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamp with time zone)'::regprocedure) !~ 'playback_anomaly'
                    and has_function_privilege('authenticated', 'public.app_video_session_report(uuid, jsonb, boolean)', 'execute')"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || ':' || coalesce(md5(string_agg(id::text || coalesce(outcome, '') || covered::text, ',' order by id)), '') from sim.video_sessions")" = "$SESSIONS_BEFORE" ] \
   && [ "$(q "select count(*) from sim.integrity_flags")" = "$FLAGS_BEFORE" ]; then
  ok "every member, post, video session (coverage and outcome), flag and switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
