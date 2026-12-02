#!/usr/bin/env bash
# Tests the staging rollback of 20261231920000 (SP-UX-002 UX-47 build B, the
# ads campaign lifecycle and total delivery limit),
# scripts/db/staging-rollback-ads-lifecycle.sql, against a LOCAL Supabase
# database. Local only. Called by scripts/db/rollback-test.sh first (it is
# the newest migration here).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-ads-lifecycle.sql
PHRASE='REMOVE STAGING ADS LIFECYCLE'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  ads lifecycle rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  ads lifecycle rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231920000') and to_regclass('ads.campaign_status_events') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# A function body as an earlier migration wrote it, from the migration file itself.
body_md5() { # file, header regex
  awk -v h="$2" '$0 ~ h {f = 1} f && /^as \$\$$/ {b = 1; next} b && /^\$\$;$/ {exit} b {print}' "$1" | { printf '\n'; cat; } | md5sum | cut -d' ' -f1
}
fn_md5() { q "select md5(prosrc) from pg_proc where oid = '$1'::regprocedure"; }
choose_md5=$(body_md5 supabase/migrations/20261212000000_privacy_and_switches.sql '^create or replace function ads[.]choose[(]')
save_md5=$(body_md5 supabase/migrations/20261209000000_ad_creatives_and_caps.sql '^create or replace function public[.]app_founder_save_campaign[(]')
status_md5=$(body_md5 supabase/migrations/20261209000000_ad_creatives_and_caps.sql '^create or replace function public[.]app_founder_set_campaign_status[(]')
others() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_ad_for(text, uuid)'::regprocedure, 'ads.campaign_report(uuid)'::regprocedure, 'public.app_founder_ads()'::regprocedure, 'public.app_ad_event(uuid, text)'::regprocedure, 'ads.creative_ready(uuid)'::regprocedure, 'public.app_founder_campaign_report(uuid)'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from ads.advertisers), (select string_agg(id::text || status, ',' order by id) from ads.campaigns), (select count(*) from ads.impressions), (select count(*) from ads.preferences), (select count(*) from ops.feature_switch_events))"; }

[ "$(present)" = t ] || { bad "20261231920000 is not applied here"; echo "Ads lifecycle rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(fn_md5 'ads.choose(uuid, text, text)')" != "$choose_md5" ] && [ "$(fn_md5 'public.app_founder_save_campaign(jsonb)')" != "$save_md5" ] \
  && ok "before: ads.choose and app_founder_save_campaign are 20261231920000's" || bad "before: the lifecycle bodies are not in place"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# A delivery limit or a status log entry would be lost: refused (each in a transaction that is rolled back).
for setup in \
  "insert into ads.advertisers (id, name, website, offering, problem_solved, desired_outcome, customer_needs, objective, conversion_action, status) values ('00000000-0000-4000-8000-0000000ad1fe', 'Rb', 'https://rb.example', 'x', 'x', 'x', 'x', 'traffic', 'x', 'approved'); insert into ads.campaigns (advertiser_id, name, placement, starts_on, ends_on, headline, body, cta_label, landing_url, delivery_limit) values ('00000000-0000-4000-8000-0000000ad1fe', 'Rb', 'feed', current_date, current_date + 1, 'h', 'b', 'c', 'https://rb.example/x', 10);|delivery limit" \
  "insert into ads.advertisers (id, name, website, offering, problem_solved, desired_outcome, customer_needs, objective, conversion_action, status) values ('00000000-0000-4000-8000-0000000ad1fe', 'Rb', 'https://rb.example', 'x', 'x', 'x', 'x', 'traffic', 'x', 'approved'); insert into ads.campaigns (id, advertiser_id, name, placement, starts_on, ends_on, headline, body, cta_label, landing_url) values ('00000000-0000-4000-8000-0000000ad1ff', '00000000-0000-4000-8000-0000000ad1fe', 'Rb', 'feed', current_date, current_date + 1, 'h', 'b', 'c', 'https://rb.example/x'); insert into ads.campaign_status_events (campaign_id, to_status, reason, changed_by) values ('00000000-0000-4000-8000-0000000ad1ff', 'draft', 'rollback test', 'test');|status log has entries"; do
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<EOF
begin;
${setup%|*}
\set mode check
\set confirm ''
\i $SQL
EOF
); code=$?
  [ $code -ne 0 ] && grep -q "${setup##*|}" <<<"$out" && [ "$(present)" = t ] && [ "$(q "select count(*) from ads.advertisers where name = 'Rb'")" = 0 ] \
    && ok "refuses while a ${setup##*|} exists, changing nothing" || bad "did not refuse with ${setup##*|} (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
done

others_before=$(others)
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(fn_md5 'ads.choose(uuid, text, text)')" = "$choose_md5" ] && [ "$(fn_md5 'public.app_founder_save_campaign(jsonb)')" = "$save_md5" ] \
  && [ "$(fn_md5 'public.app_founder_set_campaign_status(uuid, text)')" = "$status_md5" ] \
  && ok "ads.choose is 20261212000000's, saving and status changes are 20261209000000's again" || bad "a function was not restored exactly"
[ "$(q "select has_function_privilege('authenticated', 'public.app_founder_set_campaign_status(uuid, text)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.app_founder_set_campaign_status(uuid, text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'public.app_founder_save_campaign(jsonb)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'ads.choose(uuid, text, text)', 'EXECUTE')
          and obj_description('public.app_founder_set_campaign_status(uuid, text)'::regprocedure, 'pg_proc') ~ '^Founder: activates'")" = t ] \
  && ok "privileges and comments are as before" || bad "privileges or comments were not restored"
[ "$(q "select to_regprocedure('public.app_founder_set_campaign_status(uuid, text, text)') is null and to_regprocedure('public.app_founder_ads_lifecycle()') is null
          and to_regclass('ads.campaign_status_events') is null and to_regprocedure('ads.enforce_delivery_limit()') is null
          and not exists (select 1 from pg_trigger where tgname = 'impressions_delivery_limit')
          and not exists (select 1 from pg_attribute where attrelid = 'ads.campaigns'::regclass and attname = 'delivery_limit' and not attisdropped)")" = t ] \
  && ok "the new functions, trigger, log and limit column are removed" || bad "a lifecycle object is still there"
[ "$(others)" = "$others_before" ] && ok "app_ad_for, ads.campaign_report and the other ad functions are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231920000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every advertiser, campaign, impression and preference is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration still recorded: its rollback check then passes (newest first).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231910000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-post-connection-score.sql; next_label='the Post Connection Score'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231900000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-discover-affinity.sql; next_label='Discover affinity'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231800000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-pilot-caps-config.sql; next_label='the pilot cap configuration'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231700000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-home-feed-reposts.sql; next_label='the Home reposts'
else
  next_sql=scripts/db/staging-rollback-viewer-counts-switch.sql; next_label='the viewer counts switch'
fi
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next_sql" 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "$next_label rollback check then passes" || bad "$next_label rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Ads lifecycle rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
