#!/usr/bin/env bash
# Tests the staging rollback of 20270129400000 (SP-PRODUCT-005D split journey and Champions periods),
# scripts/db/staging-rollback-sp005-split-journey.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005D split journey'
SQL=scripts/db/staging-rollback-sp005-split-journey.sql
PHRASE='REMOVE STAGING SP005 SPLIT JOURNEY'
V=20270129400000
PRESENT="to_regclass('sim.champions_previous_totals') is not null and to_regprocedure('public.app_champions_period(text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-live-engine.sql
NEXT_LABEL='SP-PRODUCT-005I live engine'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "split_journey on" "update ops.feature_switches set enabled = true where feature = 'split_journey';" "split_journey or champions_periods is on"
refuses_with "champions_periods on" "update ops.feature_switches set enabled = true where feature = 'champions_periods';" "split_journey or champions_periods is on"
refuses_with "another function using an object" "create function public.zz_uses_sp005_split_journey() returns integer language sql as \$f\$ select count(*)::integer from sim.champions_previous_totals \$f\$;" "another function uses an object of 20270129400000"
refuses_with "the board missing" "drop function public.app_champions_period(text);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.champion_preferences), (select count(*) from sim.champions_totals),
                                  (select count(*) from sim.champions_week_holds), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('sim.champions_previous_totals') is null
                    and to_regprocedure('public.app_champions_period(text)') is null and to_regprocedure('public.app_my_points_by_source()') is null
                    and to_regprocedure('public.app_my_achievements()') is null
                    and not exists (select 1 from pg_proc where proname in ('champions_period_board', 'champions_privacy_minimum', 'champions_privacy_accepted')
                                                             or proname like 'split\_journey\_%')
                    and to_regprocedure('public.app_champions(text)') is not null and to_regprocedure('sim.champions_refresh()') is not null
                    and has_function_privilege('authenticated', 'public.app_activity_summary()', 'execute')
                    and not has_function_privilege('anon', 'public.app_activity_summary()', 'execute')
                    and not has_function_privilege('authenticated', 'sim.champions_refresh()', 'execute')
                    and exists (select 1 from ops.feature_switches where feature = 'split_journey')
                    and exists (select 1 from ops.feature_switches where feature = 'champions_periods')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'sim.champions_refresh()' 'sim.champions_refresh()' supabase/migrations/20270126500000_ux13_champions.sql sim.champions_refresh
same 'public.app_activity_summary()' 'public.app_activity_summary()' supabase/migrations/20270127500000_pkge_bell_count.sql public.app_activity_summary
if [ "$(q "select obj_description('sim.champions_refresh()'::regprocedure, 'pg_proc') !~ '20270129400000' and obj_description('public.app_activity_summary()'::regprocedure, 'pg_proc') !~ '20270129400000'")" = t ]; then
  ok "the comments are as before"
else
  bad "a comment still names 20270129400000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, preference, Champions total, hold, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
