#!/usr/bin/env bash
# Tests the staging rollback of 20270129200000 (SP-PRODUCT-005 program switches),
# scripts/db/staging-rollback-sp005-program-switches.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005 program switches'
SQL=scripts/db/staging-rollback-sp005-program-switches.sql
PHRASE='REMOVE STAGING SP005 PROGRAM SWITCHES'
V=20270129200000
SW="'live_points', 'reaction_permanence', 'split_journey', 'champions_periods', 'guide_v2', 'founder_intelligence'"
SWRE='(live_points|reaction_permanence|split_journey|champions_periods|guide_v2|founder_intelligence)'
PRESENT="(select count(*) from ops.feature_switches where feature in ($SW)) = 6"
NEXT_SQL=scripts/db/staging-rollback-sp005-waitlist-application.sql
NEXT_LABEL='SP-PRODUCT-005A waitlist application'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using a switch" "create function public.zz_uses_sp005_program_switch() returns boolean language sql as \$f\$ select ops.feature_on('guide_v2') \$f\$;" "another function uses an object of 20270129200000"
refuses_with "a switch turned on and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('live_points', true, 'test', 'test');" "an SP-PRODUCT-005 program switch was changed"
refuses_with "a switch missing" "delete from ops.feature_switches where feature = 'founder_intelligence';" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions), (select count(*) from sim.loyalty_awards),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in ($SW)))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature in ($SW))
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''$SWRE'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''activity_feed'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''$SWRE'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''activity_feed'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270129000000_sp005_interface.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, reaction, award, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
