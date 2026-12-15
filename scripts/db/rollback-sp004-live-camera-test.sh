#!/usr/bin/env bash
# Tests the staging rollback of 20270128500000 (SP-PRODUCT-004: the live_camera rollback switch),
# scripts/db/staging-rollback-sp004-live-camera.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 live camera switch'
SQL=scripts/db/staging-rollback-sp004-live-camera.sql
PHRASE='REMOVE STAGING SP004 LIVE CAMERA'
V=20270128500000
PRESENT="exists (select 1 from ops.feature_switches where feature = 'live_camera')"
NEXT_SQL=scripts/db/staging-rollback-sp004-take-report-evidence.sql
NEXT_LABEL='SP-PRODUCT-004 take report evidence'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the switch" "create function public.zz_uses_sp004_live_camera() returns boolean language sql as \$f\$ select ops.feature_on('live_camera') \$f\$;" "another function uses an object of 20270128500000"
refuses_with "live_camera turned off and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('live_camera', false, 'test', 'test');" "the live_camera switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'live_camera'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature = 'live_camera')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''live_camera'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''take_sequencing'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''live_camera'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''take_sequencing'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270128300000_sp004_take_sequence.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, take, upload, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
