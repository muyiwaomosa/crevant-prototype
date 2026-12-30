#!/usr/bin/env bash
# Tests the rollback of 20270202000000 (video measurement and the Monetization Lab), scripts/db/staging-rollback-video-measurement.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='video measurement'
SQL=scripts/db/staging-rollback-video-measurement.sql
PHRASE='REMOVE VIDEO MEASUREMENT'
V=20270202000000
PRESENT="to_regclass('ops.video_plays') is not null"
# The next older migration is 20270201000000 (test ads), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-ad-test.sql
NEXT_LABEL='test ads'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "video_measurement on" "update ops.feature_switches set enabled = true where feature = 'video_measurement';" "video_measurement is on"
refuses_with "another function using the table" "create function public.zz_uses_plays() returns bigint language sql security definer as \$f\$ select count(*) from ops.video_plays \$f\$;" "another function uses an object of 20270202000000"
refuses_with "the founder's totals missing" "drop function public.app_founder_video_lab(integer);" "expected objects are missing"

q "insert into ops.video_plays (id, band, minutes, team, own, reaction, chosen, watched_s, bytes) values (gen_random_uuid(), 1, 0, false, false, false, true, 10, 1000);" >/dev/null \
  || { bad "the test row could not be added"; finish; }
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.media_uploads), (select count(*) from sim.video_sessions),
                                  (select count(*) from sim.points_ledger), (select count(*) from ops.ad_test_views),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'video_measurement'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.video_plays') is null and to_regclass('ops.video_lab_settings') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                    where (n.nspname = 'ops' and p.proname like 'video\_lab\_%') or (n.nspname = 'public' and p.proname ~ '^app_(founder_video_lab|video_play$)'))
                    and not exists (select 1 from ops.feature_switches where feature = 'video_measurement')
                    and to_regprocedure('public.app_ad_test()') is not null
                    and to_regprocedure('public.app_video_session_start(uuid)') is not null"
want=$(sed -n "/^create or replace function public.app_features()/,/^\\\$\\\$;/p" supabase/migrations/20270201000000_ad_test.sql | sed '1d;$d' | sed '1,/^as \$\$$/d')
if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = 'public.app_features()'::regprocedure")" = "$want" ]; then ok "app_features is 20270201000000's again"; else bad "app_features was not restored"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, video, session, ledger row, test ad and other switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
