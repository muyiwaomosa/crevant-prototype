#!/usr/bin/env bash
# Tests the staging rollback of 20270130700000 (SP-PRODUCT-007 Porcelain video thumbnails, posters for existing videos),
# scripts/db/staging-rollback-sp007-video-poster-runner.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-007 video poster runner'
SQL=scripts/db/staging-rollback-sp007-video-poster-runner.sql
PHRASE='REMOVE STAGING SP007 VIDEO POSTER RUNNER'
V=20270130700000
PRESENT="to_regprocedure('public.svc_videos_without_poster(integer, uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp007-video-poster-backfill.sql
NEXT_LABEL='SP-PRODUCT-007 video poster backfill'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp007_poster_runner() returns bigint language sql as \$f\$ select count(*) from public.svc_videos_without_poster(1) \$f\$;" "another function uses an object of 20270130700000"
refuses_with "the list missing" "drop function public.svc_videos_without_poster(integer, uuid);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.post_media),
                                  (select md5(coalesce(string_agg(id::text || ':' || status || ':' || coalesce(feed_bytes::text, '-'), ',' order by id), '')) from social.media_uploads),
                                  (select count(*) from social.post_views), (select count(*) from sim.video_sessions), (select count(*) from sim.loyalty_ledger),
                                  (select count(*) from sim.points_ledger), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.svc_videos_without_poster(integer, uuid)') is null
                    and to_regprocedure('public.app_my_videos_without_poster(integer)') is not null
                    and has_function_privilege('service_role', 'public.svc_video_poster_stored(uuid, integer)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_video_poster_stored(uuid, integer)', 'execute')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, upload and poster, view, video session, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
