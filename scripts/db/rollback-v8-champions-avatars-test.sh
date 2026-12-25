#!/usr/bin/env bash
# Tests the staging rollback of 20270131400000 (premium redesign v8: Champions member id and interest for new-wording
# opt-ins, and the recorded opt-in wording), scripts/db/staging-rollback-v8-champions-avatars.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8 champions avatars'
SQL=scripts/db/staging-rollback-v8-champions-avatars.sql
PHRASE='REMOVE STAGING V8 CHAMPIONS AVATARS'
V=20270131400000
PRESENT="to_regprocedure('sim.champions_row_extras(uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-v8-small-reads.sql
NEXT_LABEL='v8 small reads'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the extras" "create function public.zz_uses_v8ch(p uuid) returns jsonb language sql security definer as \$f\$ select sim.champions_row_extras(p) \$f\$;" "another function uses an object of 20270131400000"
refuses_with "the overload missing" "drop function public.app_champions_set_show(boolean, text);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from sim.champions_totals), (select count(*) from sim.points_ledger), (select count(*) from social.champion_preferences),
                                  (select count(*) filter (where show_in_champions) from social.champion_preferences), (select count(*) from ops.policy_acceptances),
                                  (select count(*) from ops.champions_privacy_versions),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('sim.champions_row_extras(uuid)') is null
                    and to_regprocedure('public.app_champions_set_show(boolean, text)') is null
                    and to_regprocedure('public.app_champions_opt_in()') is null
                    and to_regprocedure('public.app_champions_set_show(boolean)') is not null
                    and to_regclass('ops.champions_board_fields') is null
                    and not exists (select 1 from pg_attribute where attrelid = 'social.champion_preferences'::regclass and attname = 'opt_in_wording' and not attisdropped)
                    and position('champions_row_extras' in pg_get_functiondef('sim.champions_period_board(uuid, text)'::regprocedure)) = 0
                    and position('opt_in_wording' in pg_get_functiondef('public.app_champions_set_show(boolean)'::regprocedure)) = 0"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every total, ledger row, preference, acceptance and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
