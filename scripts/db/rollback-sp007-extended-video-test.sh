#!/usr/bin/env bash
# Tests the staging rollback of 20270130800000 (SP-PRODUCT-007 extended video),
# scripts/db/staging-rollback-sp007-extended-video.sql, and the Staging-only member allowance script
# scripts/db/staging-video-member-cap.sql, against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-007 extended video'
SQL=scripts/db/staging-rollback-sp007-extended-video.sql
PHRASE='REMOVE STAGING SP007 EXTENDED VIDEO'
V=20270130800000
PRESENT="to_regprocedure('social.reaction_video_length()') is not null and exists (select 1 from pg_attribute where attrelid = 'ops.media_settings'::regclass and attname = 'video_member_cap_bytes' and not attisdropped)"
NEXT_SQL=scripts/db/staging-rollback-sp007-video-poster-backfill.sql
NEXT_LABEL='SP-PRODUCT-007 video poster backfill'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp007_extended_video() returns bigint language sql as \$f\$ select video_member_cap_bytes from ops.media_settings \$f\$;" "another function uses an object of 20270130800000"
refuses_with "the reaction check's trigger missing" "drop trigger reactions_video_length on social.reactions;" "expected objects are missing"
refuses_with "the upload step without 15 minutes" "create or replace function public.app_video_upload_begin(p_bytes integer, p_duration_ms integer, p_purpose text default 'post') returns table (upload_id uuid, video_path text, poster_path text) language plpgsql security definer set search_path = '' as \$f\$ begin end \$f\$;" "expected objects are missing"

# The Staging-only allowance: 3 GiB, recorded; refused on member Production (its identity marker), changing nothing.
CAP=scripts/db/staging-video-member-cap.sql
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
create schema env_identity;
\i $CAP
SQL
); code=$?
if [ $code -ne 0 ] && grep -q 'this is member Production' <<<"$out" && [ "$(q "select video_member_cap_bytes from ops.media_settings where id")" = 1073741824 ] \
   && [ "$(q "select to_regnamespace('env_identity') is null")" = t ]; then
  ok "the allowance script refuses on member Production, changing nothing"
else
  bad "the allowance script did not refuse on member Production (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
fi
EVENTS_BEFORE=$(q "select count(*) from ops.media_admin_events")
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$CAP" 2>&1); code=$?
if [ $code -eq 0 ] && [ "$(q "select video_member_cap_bytes from ops.media_settings where id")" = 3221225472 ] \
   && [ "$(q "select count(*) from ops.media_admin_events")" = $((EVENTS_BEFORE + 1)) ] \
   && [ "$(q "select action || ':' || detail from ops.media_admin_events order by id desc limit 1")" = 'settings_changed:video per member 3 GB (Staging, SP-PRODUCT-007 extended video)' ]; then
  ok "the allowance script sets 3 GiB on Staging and records it"
else
  bad "the allowance script (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
fi

others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.post_media),
                                  (select md5(coalesce(string_agg(id::text || ':' || status || ':' || coalesce(duration_ms::text, '-') || ':' || coalesce(full_bytes::text, '-'), ',' order by id), '')) from social.media_uploads),
                                  (select count(*) from social.reactions), (select count(*) from social.take_segments),
                                  (select count(*) from sim.video_sessions), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('social.reaction_video_length()') is null
                    and not exists (select 1 from pg_trigger where tgname = 'reactions_video_length')
                    and not exists (select 1 from pg_attribute where attrelid = 'ops.media_settings'::regclass and attname = 'video_member_cap_bytes' and not attisdropped)
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'media_uploads_duration_ms_check')) ~ '300000'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'media_uploads_declared_bytes_check')) ~ '115343360'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'media_uploads_full_bytes_check')) ~ '115343360'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'take_segments_at_ms_check')) ~ '300000'
                    and has_function_privilege('authenticated', 'public.app_video_status()', 'execute')
                    and not has_function_privilege('anon', 'public.app_video_status()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_video_upload_begin(integer, integer, text)', 'execute')
                    and not has_function_privilege('anon', 'public.app_video_upload_begin(integer, integer, text)', 'execute')
                    and has_function_privilege('service_role', 'public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)', 'execute')
                    and not has_function_privilege('authenticated', 'ops.video_member_bytes(uuid)', 'execute')"
# The bucket back at 110 MB (where Storage exists: a database without it can't hold the bucket at all).
if [ "$(q "select to_regclass('storage.buckets') is null")" = t ]; then
  ok "no Storage schema here, so no bucket to restore"
elif [ "$(q "select file_size_limit from storage.buckets where id = 'post-videos'")" = 115343360 ]; then
  ok "the post-videos bucket is back at 115343360 bytes"
else
  bad "the post-videos bucket is not back at 115343360 bytes"
fi
# Each restored function: its source and its comment exactly as 20261213000000 wrote them.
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
cmt() { grep -F "comment on function $1 is '" "$M" | tail -1 | sed "s/^comment on function [^)]*) is '//; s/';\$//; s/''/'/g"; }
same_as 'ops.video_member_bytes(uuid)' 'create function ops.video_member_bytes(p_user uuid)' "$M" ''
same_as 'public.app_video_status()' 'create function public.app_video_status()' "$M" "$(cmt 'public.app_video_status()')"
same_as 'public.app_video_upload_begin(integer, integer, text)' 'create function public.app_video_upload_begin(p_bytes integer' "$M" "$(cmt 'public.app_video_upload_begin(integer, integer, text)')"
same_as 'public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)' 'create function public.svc_video_upload_stored(p_upload uuid' "$M" ''
if [ "$(q "select col_description('social.media_uploads'::regclass, (select attnum from pg_attribute where attrelid = 'social.media_uploads'::regclass and attname = 'duration_ms'))")" = 'Videos: the duration read from the stored file by the server.' ]; then
  ok "the duration column's comment is as 20261213000000 wrote it"
else
  bad "the duration column's comment differs"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, upload, reaction, take, video session, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
