#!/usr/bin/env bash
# Tests the rollback of 20270131980000 (Splitpost v8.3: photos in comments),
# scripts/db/staging-rollback-v83-comment-photos.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first. It adds a test member, a post and two photo comments (one with words, one
# photo only), then removes them again whatever happens.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8.3 comment photos'
SQL=scripts/db/staging-rollback-v83-comment-photos.sql
PHRASE='REMOVE V83 COMMENT PHOTOS'
V=20270131980000
PRESENT="to_regprocedure('public.app_comment_photos(uuid[])') is not null"
# The next older migration is 20270131970000 (the v8.3 video-only reactions), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-v83-video-only-reactions.sql
NEXT_LABEL='v8.3 video-only reactions'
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
# 20270203000000 (longer videos) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (long_videos is created off and stays off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270203000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE LONG VIDEO PILOT' -f scripts/db/staging-rollback-long-video-pilot.sql 2>&1); then
    ok "20270203000000 (longer videos, newer) rolled back first"
  else
    bad "the newer 20270203000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
# 20270202000000 (video measurement) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (video_measurement is created off and stays off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270202000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE VIDEO MEASUREMENT' -f scripts/db/staging-rollback-video-measurement.sql 2>&1); then
    ok "20270202000000 (video measurement, newer) rolled back first"
  else
    bad "the newer 20270202000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
# 20270201000000 (test ads) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (ad_test is created off and stays off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270201000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE TEST ADS' -f scripts/db/staging-rollback-ad-test.sql 2>&1); then
    ok "20270201000000 (test ads, newer) rolled back first"
  else
    bad "the newer 20270201000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
# 20270131990000 (phone notifications) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (push_notifications is created off and stays off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131990000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE PUSH NOTIFICATIONS' -f scripts/db/staging-rollback-push-notifications.sql 2>&1); then
    ok "20270131990000 (phone notifications, newer) rolled back first"
  else
    bad "the newer 20270131990000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
U=00000000-0000-4000-8000-0000e8399001
P=00000000-0000-4000-8000-0000e8399002
CW=00000000-0000-4000-8000-0000e8399003
CP=00000000-0000-4000-8000-0000e8399004
UW=00000000-0000-4000-8000-0000e8399005
UP=00000000-0000-4000-8000-0000e8399006
cleanup() {
  # The account first: removing its uploads queues their files (ops.media_upload_removed), so the queue is cleared
  # after, leaving no photo records for the rollback tests that follow (scripts/db/rollback-post-photos-test.sh).
  q "delete from auth.users where id = '$U';
     delete from ops.media_deletions where path like '$U/%';" >/dev/null 2>&1
}
trap cleanup EXIT
common_refusals
refuses_with "comment_photos on" "update ops.feature_switches set enabled = true where feature = 'comment_photos';" "comment_photos is on"
refuses_with "another function using the table" "create function public.zz_uses_v83(p uuid) returns text language sql security definer as \$f\$ select description from social.comment_media where comment_id = p \$f\$;" "another function uses an object of 20270131980000"
refuses_with "the paths read missing" "drop function public.app_comment_photos(uuid[]);" "expected objects are missing"
refuses_with "the conversation no longer reading photos" "$(sed -n '/^create function public.app_conversation(p_post uuid)/,/^\$\$;/p' supabase/migrations/20270127200000_pkgd_conversations.sql | sed 's/^create function/create or replace function/')" "expected objects are missing"

# A member, a post, a comment with words and a photo, and a photo-only comment (rows as the functions leave them).
q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$U', 'v83-rollback@example.test', now(), '{}', now());
   insert into social.posts (id, author_id, body) values ('$P', '$U', 'Rollback test post');
   insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at)
   values ('$UW', '$U', 'photo', '$U/$UW.jpg', '$U/$UW-feed.jpg', 'published', 1600, 1200, 300000, 90000, now()),
          ('$UP', '$U', 'photo', '$U/$UP.jpg', '$U/$UP-feed.jpg', 'published', 1080, 1350, 300000, 90000, now());
   insert into social.comments (id, post_id, author_id, body, attachment_kind) values ('$CW', '$P', '$U', 'Words and a photo', 'photo'), ('$CP', '$P', '$U', '', 'photo');
   insert into social.comment_media (comment_id, upload_id, kind, description) values ('$CW', '$UW', 'photo', 'A valley'), ('$CP', '$UP', 'photo', null);" >/dev/null \
  || { bad "the test rows could not be added"; finish; }

others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.media_uploads), (select count(*) from ops.content_reports), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'comment_photos'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_comment_photos(uuid[])') is null
                    and to_regprocedure('public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)') is null
                    and to_regprocedure('public.app_comment_photo_ready()') is null
                    and to_regprocedure('social.comment_photo_gate(uuid)') is null
                    and to_regprocedure('ops.queue_hidden_comment_media(text, text)') is null
                    and to_regclass('social.comment_media') is null
                    and not exists (select 1 from pg_attribute where attrelid = 'social.comments'::regclass and attname = 'attachment_kind' and not attisdropped)
                    and not exists (select 1 from pg_trigger where tgname in ('comment_media_on_delete', 'post_comment_media_on_delete', 'comment_media_removed', 'keep_live_comment_media'))
                    and not exists (select 1 from ops.feature_switches where feature = 'comment_photos')
                    and to_regprocedure('public.app_conversation(uuid)') is not null
                    and to_regprocedure('public.app_report(text, uuid, text, text)') is not null
                    and to_regprocedure('public.app_post_extras(uuid[])') is not null"
want_src() { # <function> <migration> <start line pattern>
  local want
  want=$(sed -n "/^$3/,/^\\\$\\\$;/p" "$2" | sed '1d;$d' | sed '1,/^as \$\$$/d')
  [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = '$1'::regprocedure")" = "$want" ]
}
if want_src 'public.app_features()' supabase/migrations/20270131100000_design_v3.sql 'create or replace function public.app_features()'; then ok "app_features is 20270131100000's again"; else bad "app_features was not restored"; fi
if want_src 'public.app_conversation(uuid)' supabase/migrations/20270127200000_pkgd_conversations.sql 'create function public.app_conversation(p_post uuid)'; then ok "app_conversation is 20270127200000's again"; else bad "app_conversation was not restored"; fi
if want_src 'public.app_report(text, uuid, text, text)' supabase/migrations/20270131600000_v81_post_extras.sql 'create or replace function public.app_report('; then ok "app_report is 20270131600000's again"; else bad "app_report was not restored"; fi
if [ "$(q "select pg_get_constraintdef(oid) from pg_constraint where conname = 'comments_body_valid'")" = "CHECK ((((char_length(body) >= 1) AND (char_length(body) <= 1000)) AND (body ~ '\S'::text) AND (body !~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]'::text)))" ]; then
  ok "comments_body_valid is the original rule again"
else
  bad "comments_body_valid: $(q "select pg_get_constraintdef(oid) from pg_constraint where conname = 'comments_body_valid'")"
fi
if [ "$(q "select body = 'Words and a photo' and deleted_at is null from social.comments where id = '$CW'")" = t ]; then ok "a comment with words keeps its words"; else bad "the comment with words changed"; fi
if [ "$(q "select body = 'Photo' and deleted_at is not null from social.comments where id = '$CP'")" = t ]; then ok "a photo-only comment is soft-deleted"; else bad "the photo-only comment was not removed"; fi
if [ "$(q "select count(*) from ops.media_deletions where path in ('$U/$UW.jpg', '$U/$UW-feed.jpg', '$U/$UP.jpg', '$U/$UP-feed.jpg')")" = 4 ]; then ok "both photos' files are queued for deletion"; else bad "comment photo files were not queued"; fi
if [ "$(q "select app_features() ? 'comment_photos'" 2>/dev/null || echo f)" != t ]; then ok "app_features no longer names comment_photos"; else bad "app_features still names comment_photos"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment row, upload row, report, ledger row and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
