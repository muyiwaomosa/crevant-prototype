#!/usr/bin/env bash
# Tests the staging rollback of 20270130600000 (SP-PRODUCT-007 Porcelain video thumbnails, poster backfill),
# scripts/db/staging-rollback-sp007-video-poster-backfill.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-007 video poster backfill'
SQL=scripts/db/staging-rollback-sp007-video-poster-backfill.sql
PHRASE='REMOVE STAGING SP007 VIDEO POSTER BACKFILL'
V=20270130600000
PRESENT="to_regprocedure('public.app_my_videos_without_poster(integer)') is not null and position('''published''' in pg_get_functiondef('public.svc_video_poster_stored(uuid, integer)'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-sp007-conversations-v2.sql
NEXT_LABEL='SP-PRODUCT-007H conversations v2'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp007_poster_backfill() returns bigint language sql as \$f\$ select count(*) from public.app_my_videos_without_poster(3) \$f\$;" "another function uses an object of 20270130600000"
refuses_with "the list missing" "drop function public.app_my_videos_without_poster(integer);" "expected objects are missing"
refuses_with "the poster step without published" "create or replace function public.svc_video_poster_stored(p_upload uuid, p_bytes integer) returns void language plpgsql security definer set search_path = '' as \$f\$ begin end \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.post_media),
                                  (select md5(coalesce(string_agg(id::text || ':' || status || ':' || coalesce(feed_bytes::text, '-'), ',' order by id), '')) from social.media_uploads),
                                  (select count(*) from sim.video_sessions), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_my_videos_without_poster(integer)') is null
                    and has_function_privilege('authenticated', 'public.app_video_upload_paths(uuid)', 'execute')
                    and not has_function_privilege('anon', 'public.app_video_upload_paths(uuid)', 'execute')
                    and has_function_privilege('service_role', 'public.svc_video_poster_stored(uuid, integer)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_video_poster_stored(uuid, integer)', 'execute')
                    and not has_function_privilege('anon', 'public.svc_video_poster_stored(uuid, integer)', 'execute')"
# Each restored function: its source and its comment exactly as 20261213000000 wrote them (the poster step had none).
same_as() { # <signature> <create line> <migration file> <expected comment, or empty for none>
  local got want got_c
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^$2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  got_c=$(q "select coalesce(obj_description('$1'::regprocedure, 'pg_proc'), '')")
  if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ] && [ "$got_c" = "$4" ]; then
    ok "$1 is exactly as $(basename "$3" | cut -c1-14) wrote it (source and comment)"
  else
    bad "$1 differs from $(basename "$3" | cut -c1-14)"
  fi
}
M=supabase/migrations/20261213000000_video_posts.sql
same_as 'public.app_video_upload_paths(uuid)' 'create function public.app_video_upload_paths(p_upload uuid)' "$M" \
  "$(grep -F "comment on function public.app_video_upload_paths(uuid) is '" "$M" | tail -1 | sed "s/^comment on function [^ ]* is '//; s/';\$//; s/''/'/g")"
same_as 'public.svc_video_poster_stored(uuid, integer)' 'create function public.svc_video_poster_stored(p_upload uuid, p_bytes integer)' "$M" ''
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, upload and poster, video session, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
