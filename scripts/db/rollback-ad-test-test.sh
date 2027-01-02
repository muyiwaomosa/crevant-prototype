#!/usr/bin/env bash
# Tests the rollback of 20270201000000 (test ads in the feed), scripts/db/staging-rollback-ad-test.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first. It adds a test member with a recorded test ad
# view, then removes them again whatever happens.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='test ads'
SQL=scripts/db/staging-rollback-ad-test.sql
PHRASE='REMOVE TEST ADS'
V=20270201000000
PRESENT="to_regclass('ops.ad_test_views') is not null"
# The next older migration is 20270131990000 (phone notifications), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-push-notifications.sql
NEXT_LABEL='phone notifications'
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
U=00000000-0000-4000-8000-0000ad7e5901
cleanup() { q "delete from auth.users where id = '$U';" >/dev/null 2>&1; }
trap cleanup EXIT
common_refusals
refuses_with "ad_test on" "update ops.feature_switches set enabled = true where feature = 'ad_test';" "ad_test is on"
refuses_with "another function using the table" "create function public.zz_uses_ads() returns bigint language sql security definer as \$f\$ select count(*) from ops.ad_test_views \$f\$;" "another function uses an object of 20270201000000"
refuses_with "the founder's totals missing" "drop function public.app_founder_ad_test(integer);" "expected objects are missing"

q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$U', 'adtest-rollback@example.test', now(), '{}', now());
   insert into ops.ad_test_views (id, member_id, ad, slot) values (gen_random_uuid(), '$U', 'coffee', 1);
   insert into ops.ad_test_members (round, member_id, grp) values (1, '$U', 'ads');
   insert into ops.ad_test_visits (id, member_id, round, grp) values (gen_random_uuid(), '$U', 1, 'ads');" >/dev/null \
  || { bad "the test rows could not be added"; finish; }
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.post_views),
                                  (select count(*) from sim.points_ledger), (select count(*) from ads.impressions),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'ad_test'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ops' and c.relname like 'ad\_test\_%')
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                    where (n.nspname = 'ops' and p.proname like 'ad\_test\_%') or (n.nspname = 'public' and p.proname ~ '^app_(founder_)?ad_test'))
                    and not exists (select 1 from ops.feature_switches where feature = 'ad_test')
                    and to_regprocedure('public.app_push_state(text)') is not null"
want=$(sed -n "/^create or replace function public.app_features()/,/^\\\$\\\$;/p" supabase/migrations/20270131990000_push_notifications.sql | sed '1d;$d' | sed '1,/^as \$\$$/d')
if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = 'public.app_features()'::regprocedure")" = "$want" ]; then ok "app_features is 20270131990000's again"; else bad "app_features was not restored"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, view, ledger row, ad impression and other switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
