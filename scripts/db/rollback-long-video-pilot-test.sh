#!/usr/bin/env bash
# Tests the rollback of 20270203000000 (the pilot of longer videos), scripts/db/staging-rollback-long-video-pilot.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='longer videos'
SQL=scripts/db/staging-rollback-long-video-pilot.sql
PHRASE='REMOVE LONG VIDEO PILOT'
V=20270203000000
PRESENT="to_regclass('ops.long_video_members') is not null"
# The next older migration is 20270202000000 (video measurement), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-video-measurement.sql
NEXT_LABEL='video measurement'
. scripts/db/rollback-ext-lib.sh
# 20270207000000 (creator path) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (both its switches are created off and stay off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270207000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE CREATOR PATH' -f scripts/db/staging-rollback-creator-path.sql 2>&1); then
    ok "20270207000000 (creator path, newer) rolled back first"
  else
    bad "the newer 20270207000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
# 20270206000000 (shared posts) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (previews stay off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270206000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE SHARED POSTS' -f scripts/db/staging-rollback-shared-posts.sql 2>&1); then
    ok "20270206000000 (shared posts, newer) rolled back first"
  else
    bad "the newer 20270206000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
# 20270205000000 (video ads) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (ad_test_video is created off and stays off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270205000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE VIDEO ADS' -f scripts/db/staging-rollback-video-ads.sql 2>&1); then
    ok "20270205000000 (video ads, newer) rolled back first"
  else
    bad "the newer 20270205000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
# 20270204000000 (ad campaigns) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (no ad for a real business is on and Discover is off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270204000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE AD CAMPAIGNS' -f scripts/db/staging-rollback-ad-campaigns.sql 2>&1); then
    ok "20270204000000 (ad campaigns, newer) rolled back first"
  else
    bad "the newer 20270204000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
common_refusals
refuses_with "long_videos on" "update ops.feature_switches set enabled = true where feature = 'long_videos';" "long_videos is on"
refuses_with "another function using the list" "create function public.zz_uses_list() returns bigint language sql security definer as \$f\$ select count(*) from ops.long_video_members \$f\$;" "another function uses an object of 20270203000000"
refuses_with "the founder's list missing" "drop function public.app_founder_long_videos();" "expected objects are missing"
refuses_with "a longer video stored" "insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000101defff', 'lv-rollback@example.test'); insert into social.media_uploads (id, user_id, kind, full_path, feed_path, declared_bytes, duration_ms) values ('00000000-0000-4000-8000-0000101deffe', '00000000-0000-4000-8000-0000101defff', 'video', '00000000-0000-4000-8000-0000101defff/00000000-0000-4000-8000-0000101deffe.mp4', '00000000-0000-4000-8000-0000101defff/00000000-0000-4000-8000-0000101deffe-poster.jpg', 1000, 900000);" "past the old limits"

others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.media_uploads), (select count(*) from social.take_segments),
                                  (select count(*) from sim.points_ledger), (select count(*) from ops.video_plays),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'long_videos'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.long_video_members') is null and to_regprocedure('ops.long_videos_for(uuid)') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'app\_founder\_long\_video%')
                    and not exists (select 1 from ops.feature_switches where feature = 'long_videos')
                    and to_regprocedure('public.app_video_play(uuid, uuid, boolean, bigint, bigint, integer, integer)') is not null
                    and not exists (select 1 from pg_constraint where conrelid in ('social.media_uploads'::regclass, 'social.take_segments'::regclass) and pg_get_constraintdef(oid) ~ '(262144000|1200500)')"
# Each function is word for word its earlier migration's again.
body() { sed -n "/^create \(or replace \)\?function $2(/,/^\\\$\\\$;/p" "$1" | sed '1,/^as \$\$$/d;$d'; }
same() { # <file> <function> <signature>
  local want; want=$(body "$1" "$2")
  if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = '$2($3)'::regprocedure" | sed 's/[[:space:]]*$//')" = "$(sed 's/[[:space:]]*$//' <<<"$want")" ]; then ok "$2 is as before"; else bad "$2 was not restored"; fi
}
F=supabase/migrations/20261213000000_video_posts.sql
G=supabase/migrations/20270131970000_v83_video_only_reactions.sql
same $F public.app_video_status ""
same $F public.app_video_upload_begin "integer, integer, text"
same $F public.svc_video_upload_stored "uuid, integer, integer, integer, integer, text"
same $G public.app_create_reaction "uuid, text, uuid, uuid, text"
same $G public.app_create_sequenced_reaction "uuid, text, uuid, jsonb"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, upload, piece, ledger row, play and other switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
