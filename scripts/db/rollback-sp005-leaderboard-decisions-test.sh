#!/usr/bin/env bash
# Tests the staging rollback of 20270129550000 (SP-PRODUCT-005D leaderboard decisions of Dec 18, 2026),
# scripts/db/staging-rollback-sp005-leaderboard-decisions.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005D leaderboard decisions'
SQL=scripts/db/staging-rollback-sp005-leaderboard-decisions.sql
PHRASE='REMOVE STAGING SP005 LEADERBOARD DECISIONS'
V=20270129550000
PRESENT="to_regclass('ops.champions_privacy_versions') is not null and to_regprocedure('sim.champions_board(uuid, text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-split-journey.sql
NEXT_LABEL='SP-PRODUCT-005D split journey'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "champions_periods on" "update ops.feature_switches set enabled = true where feature = 'champions_periods';" "champions_periods is on"
refuses_with "an approval recorded" "select ops.set_champions_privacy_versions('founder:test', array['1.6-interim'], 'rollback test');" "recorded a leaderboard privacy approval change"
refuses_with "an approval withdrawn again (its history kept)" "select ops.set_champions_privacy_versions('founder:test', array['1.6-interim'], 'rollback test'); select ops.set_champions_privacy_versions('founder:test', null, 'rollback test: withdrawn');" "recorded a leaderboard privacy approval change"
refuses_with "another function using an object" "create function public.zz_uses_sp005_leaderboard() returns integer language sql as \$f\$ select count(*)::integer from ops.champions_privacy_versions \$f\$;" "another function uses an object of 20270129550000"
refuses_with "the board missing" "drop function sim.champions_board(uuid, text);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.champion_preferences),
                                  (select count(*) from sim.champions_totals), (select count(*) from sim.champions_previous_totals),
                                  (select count(*) from sim.champions_week_holds), (select count(*) from ops.policy_acceptances),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.champions_privacy_versions') is null and to_regclass('ops.champions_privacy_version_events') is null
                    and to_regprocedure('ops.set_champions_privacy_versions(text, text[], text)') is null
                    and to_regprocedure('sim.champions_privacy_approved(uuid)') is null and to_regprocedure('sim.champions_board(uuid, text)') is null
                    and to_regprocedure('sim.champions_privacy_minimum()') is not null and to_regprocedure('sim.champions_privacy_accepted(uuid, integer)') is not null
                    and to_regprocedure('sim.champions_period_board(uuid, text)') is not null and to_regprocedure('public.app_champions_period(text)') is not null
                    and has_function_privilege('authenticated', 'public.app_champions(text)', 'execute')
                    and not has_function_privilege('anon', 'public.app_champions(text)', 'execute')
                    and not has_function_privilege('authenticated', 'sim.champions_period_board(uuid, text)', 'execute')
                    and not has_function_privilege('authenticated', 'sim.champions_privacy_accepted(uuid, integer)', 'execute')
                    and to_regclass('sim.champions_previous_totals') is not null"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_champions(text)' 'public.app_champions(p_period text)' supabase/migrations/20270126500000_ux13_champions.sql public.app_champions
same 'sim.champions_period_board(uuid, text)' 'sim.champions_period_board(p_uid uuid, p_period text)' supabase/migrations/20270129400000_sp005_split_journey.sql sim.champions_period_board
same 'sim.champions_privacy_minimum()' 'sim.champions_privacy_minimum()' supabase/migrations/20270129400000_sp005_split_journey.sql sim.champions_privacy_minimum
same 'sim.champions_privacy_accepted(uuid, integer)' 'sim.champions_privacy_accepted(p_member uuid, p_minimum integer)' supabase/migrations/20270129400000_sp005_split_journey.sql sim.champions_privacy_accepted
if [ "$(q "select obj_description('public.app_champions(text)'::regprocedure, 'pg_proc') !~ '20270129550000'
                 and obj_description('public.app_champions_period(text)'::regprocedure, 'pg_proc') !~ '20270129550000'
                 and obj_description('sim.champions_period_board(uuid, text)'::regprocedure, 'pg_proc') !~ '20270129550000'")" = t ]; then
  ok "the comments are as before"
else
  bad "a comment still names 20270129550000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, preference, acceptance, Champions total, hold, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
