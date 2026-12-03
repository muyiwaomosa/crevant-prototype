#!/usr/bin/env bash
# Tests the staging rollback of 20270111000000 (SP-MVP-EXT-001 stream D
# foundations: the intentional Discover ranking),
# scripts/db/staging-rollback-discover-ranking.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='discover ranking'
SQL=scripts/db/staging-rollback-discover-ranking.sql
PHRASE='REMOVE STAGING DISCOVER RANKING'
V=20270111000000
PRESENT="to_regnamespace('discover') is not null and to_regprocedure('public.app_discover_for_you(integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-clique-loyalty.sql
NEXT_LABEL='the Clique loyalty engine'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'goal_discover';" "switch was changed"
refuses_with "a member setting recorded" "insert into discover.member_settings (member_id) select id from public.profiles limit 1;" "settings are recorded"
refuses_with "a new ranking version" "insert into discover.ranking_config (version, params, reason, created_by) select 'dr-0.2', params, 'rollback test', 'founder.test' from discover.ranking_config where version = 'dr-0.1';" "versions were changed"
refuses_with "another function using the ranking" "create function public.zz_uses_discover() returns bigint language sql as 'select count(*) from discover.member_settings';" "another function uses"
check_then_apply "select to_regnamespace('discover') is null
                    and to_regprocedure('public.app_discover_for_you(integer)') is null
                    and to_regprocedure('public.app_discover_ranking_settings()') is null
                    and to_regprocedure('public.app_founder_discover_ranking_activate(text, boolean, text)') is null
                    and to_regprocedure('public.app_discover_feed(text, integer)') is not null
                    and to_regclass('sim.loyalty_awards') is not null and to_regprocedure('signals.observed_summary_allowed(uuid)') is not null
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) !~ 'goal_discover'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) ~ 'clique_loyalty'"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,goal_discover=false//; s/^goal_discover=false,//' <<<"${KEPT_BEFORE##*|}")" ]; then
  ok "every member, post, video session and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
