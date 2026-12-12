#!/usr/bin/env bash
# Tests the staging rollback of 20270127400000 (SP-PRODUCT-003 v3.1 Package F: the member's pilot view of My Split),
# scripts/db/staging-rollback-pkgf-pilot-split.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package F'
SQL=scripts/db/staging-rollback-pkgf-pilot-split.sql
PHRASE='REMOVE STAGING PACKAGE F'
V=20270127400000
PRESENT="to_regprocedure('public.app_my_pilot_split()') is not null"
NEXT_SQL=scripts/db/staging-rollback-pkge-activity.sql
NEXT_LABEL='the Package E'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pkgf() returns jsonb language sql as \$f\$ select public.app_my_pilot_split() \$f\$;" "another function uses an object of 20270127400000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'pilot_split';" "the pilot_split switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('pilot_split', true, 'test', 'test');" "the pilot_split switch was changed"
# Every live and shadow economy record and every other switch is kept.
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from sim.loyalty_awards),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.shadow_ledger), (select count(*) from sim.shadow_pairs),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'pilot_split'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_my_pilot_split()') is null
                    and to_regprocedure('sim.shadow_pending(uuid, sim.shadow_configs)') is null
                    and to_regprocedure('sim.shadow_balance(uuid)') is not null
                    and to_regprocedure('public.app_activity(timestamptz, integer)') is not null
                    and not exists (select 1 from ops.feature_switches where feature = 'pilot_split')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''pilot_split'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'activity_centre'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''pilot_split'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''activity_centre'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every live and shadow economy record and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
