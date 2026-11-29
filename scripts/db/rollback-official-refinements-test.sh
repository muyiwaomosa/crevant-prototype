#!/usr/bin/env bash
# Tests the staging rollback of 20261227000000 (SP-UX-004 acceptance
# refinements to the official Splitpost account),
# scripts/db/staging-rollback-official-refinements.sql, against a LOCAL
# Supabase database. Local only. Called by scripts/db/rollback-test.sh once
# the early access cohort and pilot baseline (20261228000000) is rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-official-refinements.sql
PHRASE='REMOVE STAGING OFFICIAL REFINEMENTS'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  official refinements rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  official refinements rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261227000000') and to_regprocedure('ops.official_no_creator_revenue()') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}

[ "$(present)" = t ] || { bad "20261227000000 is not applied here"; echo "Official refinements rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20261231000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20261231000000'" >/dev/null

# The official account's details, if it is set up here (as on staging).
details() { q "select coalesce((select format('%s|%s|%s|%s|%s|%s', d.bio, d.website, d.identity, d.follow_reason, d.onboarded_at, d.hidden_at) from social.official_account o join social.profile_details d on d.user_id = o.user_id where o.id), 'none')"; }
others() { q "select coalesce((select format('%s|%s|%s|%s', d.identity, d.follow_reason, d.onboarded_at, d.hidden_at) from social.official_account o join social.profile_details d on d.user_id = o.user_id where o.id), 'none')"; }
kept() { q "select concat_ws('|', (select count(*) from ads.impressions), (select count(*) from sim.revenue_entries), (select count(*) from social.official_account), (select count(*) from social.profile_details))"; }
before=$(kept); before_d=$(details); before_o=$(others)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(details)" = "$before_d" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
left=$(q "select (to_regprocedure('ops.official_no_creator_revenue()') is not null or to_regprocedure('social.set_official_bio_and_link(uuid)') is not null)::int
             + (exists (select 1 from pg_trigger where tgrelid = 'sim.revenue_entries'::regclass and tgname = 'revenue_entries_not_official'))::int * 10
             + (position('is_official' in (select prosrc from pg_proc where oid = 'public.app_ad_for(text, uuid)'::regprocedure)) > 0)::int * 100
             + (position('matched_category' in (select prosrc from pg_proc where oid = 'public.app_ad_for(text, uuid)'::regprocedure)) = 0)::int * 100
             + (position('set_official_bio_and_link' in (select prosrc from pg_proc where oid = 'ops.setup_official_account(uuid, text)'::regprocedure)) > 0)::int * 1000
             + (exists (select 1 from social.official_account o join social.profile_details d on d.user_id = o.user_id
                        where d.bio like 'Don''t just post.%' or d.website = 'https://splitpost.ca'))::int * 10000
             + (select count(*) from supabase_migrations.schema_migrations where version = '20261227000000')::int * 100000
             + (has_function_privilege('authenticated', 'public.app_ad_for(text, uuid)', 'EXECUTE'))::int * 1000000
             + (has_function_privilege('authenticated', 'ops.setup_official_account(uuid, text)', 'EXECUTE'))::int * 10000000")
[ "$left" = 1000000 ] && ok "apply restored ad serving (20261226000000) and the official setup (20261225000000), removed the revenue guard, the official bio and link and the record; members can still be served and still can't run the setup" || bad "left behind (code $left)"
[ "$(kept)" = "$before" ] && ok "every served ad, revenue entry, official record and details row is kept" || bad "rows changed: $before then $(kept)"
if [ "$before_d" != none ]; then
  [ "$(others)" = "$before_o" ] && [ "$(details)" = "||$before_o" ] && ok "the official account's bio and link are cleared and its other details are unchanged" || bad "official details: $before_d then $(details)"
fi
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ads-multi-category.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the ads multi category rollback check then passes" || bad "ads multi category rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Official refinements rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
