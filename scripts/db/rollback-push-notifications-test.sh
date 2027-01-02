#!/usr/bin/env bash
# Tests the rollback of 20270131990000 (phone notifications), scripts/db/staging-rollback-push-notifications.sql, against a
# LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first. It adds a test member with a registered
# browser, then removes them again whatever happens.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='phone notifications'
SQL=scripts/db/staging-rollback-push-notifications.sql
PHRASE='REMOVE PUSH NOTIFICATIONS'
V=20270131990000
PRESENT="to_regclass('ops.push_devices') is not null"
# The next older migration is 20270131980000 (v8.3 photos in comments), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-v83-comment-photos.sql
NEXT_LABEL='v8.3 comment photos'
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
U=00000000-0000-4000-8000-0000b0a59901
cleanup() { q "delete from auth.users where id = '$U';" >/dev/null 2>&1; }
trap cleanup EXIT
common_refusals
refuses_with "push_notifications on" "update ops.feature_switches set enabled = true where feature = 'push_notifications';" "push_notifications is on"
refuses_with "another function using a table" "create function public.zz_uses_push() returns bigint language sql security definer as \$f\$ select count(*) from ops.push_devices \$f\$;" "another function uses an object of 20270131990000"
refuses_with "the worker's claim missing" "drop function public.svc_push_claim(text, integer);" "expected objects are missing"

q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$U', 'push-rollback@example.test', now(), '{}', now());
   insert into ops.push_members (member_id) values ('$U');
   insert into ops.push_devices (member_id, endpoint, p256dh, auth) values ('$U', 'https://fcm.googleapis.com/fcm/send/rollback', 'B' || repeat('p', 86), repeat('a', 22));" >/dev/null \
  || { bad "the test rows could not be added"; finish; }
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from ops.content_reports), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'push_notifications'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.push_devices') is null and to_regclass('ops.push_members') is null and to_regclass('ops.push_settings') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                    where (n.nspname = 'ops' and p.proname like 'push\_%') or (n.nspname = 'public' and (p.proname like 'app\_push\_%' or p.proname like 'svc\_push\_%')))
                    and not exists (select 1 from ops.feature_switches where feature = 'push_notifications')
                    and to_regprocedure('public.app_comment_photos(uuid[])') is not null
                    and to_regprocedure('social.activity_items(uuid, timestamptz, integer)') is not null"
want=$(sed -n "/^create or replace function public.app_features()/,/^\\\$\\\$;/p" supabase/migrations/20270131980000_v83_comment_photos.sql | sed '1d;$d' | sed '1,/^as \$\$$/d')
if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = 'public.app_features()'::regprocedure")" = "$want" ]; then ok "app_features is 20270131980000's again"; else bad "app_features was not restored"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, comment, report, ledger row and other switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
