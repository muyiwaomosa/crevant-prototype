#!/usr/bin/env bash
# Tests the staging rollback of 20270128600000 (SP-PRODUCT-004: the video_autoplay switch),
# scripts/db/staging-rollback-sp004-video-autoplay.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 video autoplay switch'
SQL=scripts/db/staging-rollback-sp004-video-autoplay.sql
PHRASE='REMOVE STAGING SP004 VIDEO AUTOPLAY'
V=20270128600000
PRESENT="exists (select 1 from ops.feature_switches where feature = 'video_autoplay')"
NEXT_SQL=scripts/db/staging-rollback-sp004-live-camera.sql
NEXT_LABEL='SP-PRODUCT-004 live camera switch'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the switch" "create function public.zz_uses_sp004_video_autoplay() returns boolean language sql as \$f\$ select ops.feature_on('video_autoplay') \$f\$;" "another function uses an object of 20270128600000"
refuses_with "video_autoplay turned on and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('video_autoplay', true, 'test', 'test');" "the video_autoplay switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'video_autoplay'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature = 'video_autoplay')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''video_autoplay'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''live_camera'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''video_autoplay'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''live_camera'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270128500000_sp004_live_camera.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, take, upload, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
