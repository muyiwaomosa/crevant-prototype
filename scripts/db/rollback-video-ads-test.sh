#!/usr/bin/env bash
# Tests the rollback of 20270205000000 (test ads in videos), scripts/db/staging-rollback-video-ads.sql, against a LOCAL Supabase database.
# Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='video ads'
SQL=scripts/db/staging-rollback-video-ads.sql
PHRASE='REMOVE VIDEO ADS'
V=20270205000000
PRESENT="to_regclass('ops.ad_video_views') is not null"
# The next older migration is 20270204000000 (ad campaigns), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-ad-campaigns.sql
NEXT_LABEL='ad campaigns'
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
U=00000000-0000-4000-8000-0000ad7e5903
cleanup() { q "delete from auth.users where id = '$U';" >/dev/null 2>&1; }
trap cleanup EXIT
common_refusals
refuses_with "ad_test_video on" "update ops.feature_switches set enabled = true where feature = 'ad_test_video';" "ad_test_video is on"
refuses_with "another function using the table" "create function public.zz_uses_video_ads() returns bigint language sql security definer as \$f\$ select count(*) from ops.ad_video_views \$f\$;" "another function uses an object of 20270205000000"
refuses_with "the founder's totals missing" "drop function public.app_founder_ad_video(integer);" "expected objects are missing"

q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$U', 'vads-rollback@example.test', now(), '{}', now());
   insert into ops.ad_video_views (id, member_id, ad, spot, minutes) values (gen_random_uuid(), '$U', 'baking', 0, 5);
   insert into ops.ad_test_views (id, member_id, ad, slot) values (gen_random_uuid(), '$U', 'baking', 1);" >/dev/null || { bad "the test rows could not be added"; finish; }
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.media_uploads), (select count(*) from ops.ad_test_views),
                                  (select count(*) from ops.ad_test_campaigns), (select count(*) from ops.video_plays), (select count(*) from sim.points_ledger), (select count(*) from ads.impressions),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'ad_test_video'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.ad_video_views') is null and to_regclass('ops.ad_video_settings') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                    where (n.nspname = 'ops' and (p.proname like 'ad\_video\_%' or p.proname in ('ad_hidden', 'ad_file_bytes'))) or (n.nspname = 'public' and p.proname ~ '^app_(founder_)?ad_video'))
                    and not exists (select 1 from ops.feature_switches where feature = 'ad_test_video')
                    and to_regprocedure('public.app_ad_test_placed(uuid, text, integer, text)') is not null"
# Each function is word for word its earlier migration's again.
body() { sed -n "/^create \(or replace \)\{0,1\}function $1(/,/^\\\$\\\$;/p" "$2" | sed '1,/^as \$\$$/d;$d'; }
same() { # <function> <signature> <migration>
  local want; want=$(body "$1" "$3")
  if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = '$1($2)'::regprocedure" | sed 's/[[:space:]]*$//')" = "$(sed 's/[[:space:]]*$//' <<<"$want" | sed '1s/^ *//')" ]; then ok "$1 is as before"; else bad "$1 was not restored"; fi
}
same public.app_features "" supabase/migrations/20270202000000_video_measurement.sql
same public.app_ad_test "" supabase/migrations/20270204000000_ad_campaigns.sql
same ops.video_lab_report integer supabase/migrations/20270202000000_video_measurement.sql
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, video, feed ad, campaign, play, ledger row, real ad and other switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
