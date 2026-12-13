#!/usr/bin/env bash
# Tests the staging rollback of 20270127800000 (SP-PRODUCT-004 v1.1 interface switches: profile_grid, composer_v2),
# scripts/db/staging-rollback-sp004-ui-switches.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 interface switches'
SQL=scripts/db/staging-rollback-sp004-ui-switches.sql
PHRASE='REMOVE STAGING SP004 UI SWITCHES'
V=20270127800000
PRESENT="exists (select 1 from ops.feature_switches where feature = 'profile_grid')"
NEXT_SQL=scripts/db/staging-rollback-sp004-home-own-posts.sql
NEXT_LABEL='Home own posts'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using a switch" "create function public.zz_uses_sp004_ui() returns boolean language sql as \$f\$ select ops.feature_on('composer_v2') \$f\$;" "another function uses an object of 20270127800000"
refuses_with "the grid switch turned on" "update ops.feature_switches set enabled = true where feature = 'profile_grid';" "the profile_grid or composer_v2 switch was changed"
refuses_with "the composer switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('composer_v2', true, 'test', 'test');" "the profile_grid or composer_v2 switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in ('profile_grid', 'composer_v2')))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature in ('profile_grid', 'composer_v2'))
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''(profile_grid|composer_v2)'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'home_own_posts'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''(profile_grid|composer_v2)'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''home_own_posts'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270127700000_sp004_home_own_posts.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
