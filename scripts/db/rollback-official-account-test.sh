#!/usr/bin/env bash
# Tests the staging rollback of 20261225000000 (the official Splitpost account
# and official distribution), scripts/db/staging-rollback-official-account.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh once the later migrations (20261227000000, then
# 20261226000000) are rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-official-account.sql
PHRASE='REMOVE STAGING OFFICIAL ACCOUNT'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  official account rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  official account rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261225000000') and to_regclass('social.official_account') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}

[ "$(present)" = t ] || { bad "20261225000000 is not applied here"; echo "Official account rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20261231000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20261231000000'" >/dev/null

out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
left=$(q "select (to_regclass('social.official_account') is not null)::int
             + (to_regclass('ops.official_actions') is not null)::int * 10
             + (to_regprocedure('public.app_official_feed()') is not null)::int * 100
             + (exists (select 1 from pg_trigger where tgname in ('points_ledger_not_official', 'profiles_official_names', 'member_access_not_official', 'clique_members_not_official', 'support_intents_not_official')))::int * 1000
             + (exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname in ('public', 'social', 'ops', 'sim') and (p.proname ~ 'official' or p.prosrc ~ 'official_account|is_official|official_onboarding_follow')))::int * 10000
             + (pg_get_viewdef('social.visible_members'::regclass) ~ 'official' or pg_get_viewdef('social.listed_members'::regclass) ~ 'official')::int * 100000
             + (select count(*) from supabase_migrations.schema_migrations where version = '20261225000000')::int * 1000000")
[ "$left" = 0 ] && ok "apply removed the records, guards and functions, restored Home, the North Star, the overview, activation, first-time setup and the views, and removed the record" || bad "left behind (code $left)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-waitlist-invitations.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the waitlist invitations rollback check then passes" || bad "waitlist invitations rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
echo "Official account rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
