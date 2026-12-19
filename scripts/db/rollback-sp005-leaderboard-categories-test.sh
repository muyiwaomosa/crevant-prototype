#!/usr/bin/env bash
# Tests the staging rollback of 20270130100000 (SP-PRODUCT-005D leaderboard categories: Overall, Top Creators and Top
# Supporters; referral points on no board), scripts/db/staging-rollback-sp005-leaderboard-categories.sql, against a
# LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005D leaderboard categories'
SQL=scripts/db/staging-rollback-sp005-leaderboard-categories.sql
PHRASE='REMOVE STAGING SP005 LEADERBOARD CATEGORIES'
V=20270130100000
PRESENT="to_regclass('sim.champions_source_categories') is not null and to_regprocedure('public.app_champions_category(text, text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-leaderboard-decisions.sql
NEXT_LABEL='SP-PRODUCT-005D leaderboard decisions'
. scripts/db/rollback-ext-lib.sh
# The counted entries' source before the migration, to compare after the rollback.
COUNTED_BEFORE=$(q "select md5(prosrc) || '|' || coalesce(obj_description(oid, 'pg_proc'), '') || '|' || pg_get_function_result(oid) from pg_proc where oid = 'sim.champions_counted_entries_all(timestamptz)'::regprocedure")
common_refusals
refuses_with "champions_periods on" "update ops.feature_switches set enabled = true where feature = 'champions_periods';" "champions_periods is on"
refuses_with "a category change recorded" "select ops.set_champions_source_category('founder:test', 'view', 'supporter', 'rollback test');" "recorded a leaderboard source category change"
refuses_with "another function using an object" "create function public.zz_uses_sp005_categories() returns integer language sql as \$f\$ select count(*)::integer from sim.champions_category_totals \$f\$;" "another function uses an object of 20270130100000"
refuses_with "another function reading the unfiltered entries" "create function public.zz_uses_sp005_unfiltered() returns bigint language sql as \$f\$ select count(*) from sim.champions_counted_entries_all(now()) \$f\$;" "another function uses an object of 20270130100000"
refuses_with "the category board missing" "drop function public.app_champions_category(text, text); drop function sim.champions_category_board(uuid, text, text);" "expected objects are missing"
refuses_with "a trigger missing" "drop trigger champions_category_sync on sim.champions_totals;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.champion_preferences),
                                  (select count(*) from sim.champions_totals), (select count(*) from sim.champions_previous_totals),
                                  (select count(*) from sim.champions_week_holds), (select count(*) from ops.policy_acceptances),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select count(*) from ops.champions_privacy_versions),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('sim.champions_source_categories') is null and to_regclass('sim.champions_source_category_events') is null
                    and to_regclass('sim.champions_category_totals') is null and to_regclass('sim.champions_category_previous_totals') is null
                    and to_regprocedure('ops.set_champions_source_category(text, text, text, text)') is null
                    and to_regprocedure('sim.champions_category_of(text)') is null and to_regprocedure('sim.champions_source_entries(timestamptz)') is null
                    and to_regprocedure('sim.champions_category_entries()') is null and to_regprocedure('sim.champions_category_sync()') is null
                    and to_regprocedure('sim.champions_category_previous_sync()') is null
                    and to_regprocedure('sim.champions_category_board(uuid, text, text)') is null
                    and to_regprocedure('public.app_champions_category(text, text)') is null
                    and to_regprocedure('sim.champions_counted_entries_all(timestamptz)') is null
                    and to_regprocedure('sim.champions_counted_entries(timestamptz)') is not null
                    and not has_function_privilege('authenticated', 'sim.champions_counted_entries(timestamptz)', 'execute')
                    and not exists (select 1 from pg_trigger where tgrelid in ('sim.champions_totals'::regclass, 'sim.champions_previous_totals'::regclass) and not tgisinternal)
                    and to_regprocedure('sim.champions_period_board(uuid, text)') is not null and to_regprocedure('sim.champions_board(uuid, text)') is not null
                    and to_regprocedure('public.app_champions_period(text)') is not null and to_regprocedure('sim.champions_refresh()') is not null"
if [ "$(q "select md5(prosrc) || '|' || coalesce(obj_description(oid, 'pg_proc'), '') || '|' || pg_get_function_result(oid) from pg_proc where oid = 'sim.champions_counted_entries(timestamptz)'::regprocedure")" = "$COUNTED_BEFORE" ]; then
  ok "sim.champions_counted_entries is exactly as before the migration (source, comment and result)"
else
  bad "sim.champions_counted_entries differs from before the migration"
fi
if [ "$(q "select prosrc !~ 'champions_source_categories' from pg_proc where oid = 'sim.champions_counted_entries(timestamptz)'::regprocedure")" = t ]; then
  ok "referral points count in Overall again (no source filter)"
else
  bad "the counted entries still filter sources"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, preference, acceptance, Overall total, hold, ledger row, privacy approval and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
