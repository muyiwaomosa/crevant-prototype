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
