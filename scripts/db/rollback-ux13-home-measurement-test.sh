#!/usr/bin/env bash
# Tests the staging rollback of 20270126100000 (SP-UX-002 v1.3 — Engagement & Experience Update, S1 groundwork
# part 2, Home measurement), scripts/db/staging-rollback-ux13-home-measurement.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='UX13 home measurement'
SQL=scripts/db/staging-rollback-ux13-home-measurement.sql
PHRASE='REMOVE STAGING UX13 HOME MEASUREMENT'
V=20270126100000
PRESENT="to_regprocedure('public.app_home_page(text, timestamptz, uuid, integer)') is not null and to_regclass('analytics.home_served') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-groundwork.sql
NEXT_LABEL='the UX13 groundwork'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a changed setting" "update ops.ux13_settings set home_rec_every_n = 6;" "setting was changed"
refuses_with "measurement switched off" "update ops.ux13_settings set measure_home = false;" "setting was changed"
refuses_with "another function using it" "create function public.zz_uses_home_page() returns bigint language sql as \$f\$ select count(*) from public.app_home_page() \$f\$;" "another function uses an object of 20270126100000"
FEED_BEFORE=$(q "select md5(prosrc) from pg_proc where oid = 'public.app_home_feed_page(text, timestamptz, uuid, integer)'::regprocedure")
q "insert into analytics.home_measure_runs (through_day, posts, ok) values (current_date - 8, 0, true)" >/dev/null
check_then_apply "select to_regprocedure('public.app_home_page(text, timestamptz, uuid, integer)') is null
                    and to_regprocedure('public.app_founder_home_measurement(integer)') is null
                    and to_regprocedure('ops.home_record(uuid, uuid[])') is null
                    and to_regprocedure('ops.home_measurement_report(integer)') is null
                    and to_regprocedure('analytics.home_measure(date)') is null
                    and to_regprocedure('analytics.home_measure_healthy()') is null
                    and to_regclass('ops.ux13_settings') is null and to_regclass('analytics.home_served') is null
                    and to_regclass('analytics.home_loads') is null and to_regclass('analytics.home_post_measures') is null
                    and to_regclass('analytics.home_measure_runs') is null
                    and has_function_privilege('authenticated', 'public.app_home_feed_page(text, timestamptz, uuid, integer)', 'execute')"
if [ "$(kept)" = "$KEPT_BEFORE" ]; then ok "every member, post, video session and switch is kept"; else bad "rows changed: $KEPT_BEFORE then $(kept)"; fi
if [ "$(q "select md5(prosrc) from pg_proc where oid = 'public.app_home_feed_page(text, timestamptz, uuid, integer)'::regprocedure")" = "$FEED_BEFORE" ]; then
  ok "app_home_feed_page is exactly as it was"
else
  bad "app_home_feed_page changed"
fi
finish
