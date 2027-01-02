#!/usr/bin/env bash
# Tests the rollback of 20270204000000 (test advertisers and campaigns), scripts/db/staging-rollback-ad-campaigns.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='ad campaigns'
SQL=scripts/db/staging-rollback-ad-campaigns.sql
PHRASE='REMOVE AD CAMPAIGNS'
V=20270204000000
PRESENT="to_regclass('ops.ad_test_campaigns') is not null"
# The next older migration is 20270203000000 (longer videos), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-long-video-pilot.sql
NEXT_LABEL='longer videos'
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
U=00000000-0000-4000-8000-0000ad7e5902
cleanup() { q "delete from auth.users where id = '$U';" >/dev/null 2>&1; }
trap cleanup EXIT
common_refusals
refuses_with "an ad for a real business on" "update ops.ad_test_campaigns set enabled = true where ad like 'pesa%';" "an ad for a real business is on"
refuses_with "Discover on" "insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent, discover) select posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent, true from ops.ad_test_setting();" "test ads show on Discover"
refuses_with "another function using a table" "create function public.zz_uses_ads() returns bigint language sql security definer as \$f\$ select count(*) from ops.ad_test_campaigns \$f\$;" "another function uses an object of 20270204000000"
refuses_with "a founder function missing" "drop function public.app_founder_ad_campaigns(integer);" "expected objects are missing"

q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$U', 'adcamp-rollback@example.test', now(), '{}', now());
   insert into ops.ad_test_views (id, member_id, ad, slot, place) values (gen_random_uuid(), '$U', 'baking', 1, 'discover');" >/dev/null || { bad "the test rows could not be added"; finish; }
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from ops.ad_test_views), (select count(*) from ops.ad_test_settings),
                                  (select count(*) from sim.points_ledger), (select count(*) from ads.impressions), (select count(*) from ads.campaigns),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.ad_test_campaigns') is null and to_regclass('ops.ad_test_advertisers') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('app_ad_test_placed', 'app_founder_ad_campaigns', 'app_founder_ad_advertiser_save', 'app_founder_ad_campaign_save', 'app_founder_ad_discover'))
                    and not exists (select 1 from pg_attribute where attrelid in ('ops.ad_test_views'::regclass, 'ops.ad_test_settings'::regclass) and attname in ('place', 'discover') and not attisdropped)
                    and to_regprocedure('public.app_ad_test_shown(uuid, text, integer)') is not null"
# Each function is word for word its earlier migration's again.
body() { sed -n "/^create function $1(/,/^\\\$\\\$;/p" supabase/migrations/20270201000000_ad_test.sql | sed '1,/^as \$\$$/d;$d'; }
same() { # <function> <signature>
  local want; want=$(body "$1")
  if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = '$1($2)'::regprocedure" | sed 's/[[:space:]]*$//')" = "$(sed 's/[[:space:]]*$//' <<<"$want")" ]; then ok "$1 is as before"; else bad "$1 was not restored"; fi
}
same public.app_ad_test ""
same public.app_founder_ad_test_save "integer, integer, integer, integer, integer, integer"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, counted ad, setting, ledger row, real campaign and switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
