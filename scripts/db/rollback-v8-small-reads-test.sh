#!/usr/bin/env bash
# Tests the staging rollback of 20270131300000 (premium redesign v8: the small reads),
# scripts/db/staging-rollback-v8-small-reads.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8 small reads'
SQL=scripts/db/staging-rollback-v8-small-reads.sql
PHRASE='REMOVE STAGING V8 SMALL READS'
V=20270131300000
PRESENT="to_regprocedure('public.app_posts_takes(uuid[], integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-v8-reactions.sql
NEXT_LABEL='v8 reactions reads'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using a read" "create function public.zz_uses_v8sr(p uuid) returns timestamptz language sql security definer as \$f\$ select public.app_member_since(p) \$f\$;" "another function uses an object of 20270131300000"
refuses_with "a read missing" "drop function public.app_insights_totals(integer);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from social.likes), (select count(*) from social.activity_item_reads), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_member_since(uuid)') is null
                    and to_regprocedure('public.app_insights_totals(integer)') is null
                    and to_regprocedure('public.app_activity_new_posts(timestamptz, integer)') is null
                    and to_regprocedure('public.app_posts_takes(uuid[], integer)') is null
                    and to_regprocedure('public.app_post_takes(uuid, timestamptz, uuid)') is not null
                    and to_regprocedure('public.app_activity_feed(timestamptz, integer)') is not null
                    and to_regprocedure('public.app_top_reactions(text, integer)') is not null"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, reaction, like, Activity read mark, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
