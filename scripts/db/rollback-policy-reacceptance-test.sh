#!/usr/bin/env bash
# Tests the staging rollback of 20261231200000 (existing members accept a later
# required document version in the app),
# scripts/db/staging-rollback-policy-reacceptance.sql, against a LOCAL Supabase
# database. Local only. Called by scripts/db/rollback-test.sh first (it is the
# newest migration).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-policy-reacceptance.sql
PHRASE='REMOVE STAGING POLICY REACCEPTANCE'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  policy re-acceptance rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  policy re-acceptance rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231200000') and to_regprocedure('public.app_accept_current_policies(text, jsonb)') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
want_check="CHECK ((source = 'registration'::text))"

[ "$(present)" = t ] || { bad "20261231200000 is not applied here"; echo "Policy re-acceptance rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# An in-app acceptance makes the rollback refuse (acceptances are permanent); one is written here only for the test, then removed.
u=$(q "select id from auth.users limit 1")
if [ -n "$u" ]; then
  q "insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) values ('$u', 'rewards', '9.9-rollbacktest', 'reaccept-v1', now(), 'in_app')" >/dev/null
  refuses "once a member has accepted in the app" "check" "" "acceptances are permanent"
  q "delete from ops.policy_acceptances where version = '9.9-rollbacktest'" >/dev/null
else
  bad "no account to write a test acceptance for"
fi

kept() { q "select concat_ws('|', (select count(*) from ops.policy_acceptances), (select count(*) from ops.policy_requirements), (select count(*) from ops.policy_requirement_events), (select count(*) from ops.member_access))"; }
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regprocedure('public.app_my_policy_status()') is null and to_regprocedure('public.app_accept_current_policies(text, jsonb)') is null")" = t ] && ok "both functions are removed" || bad "a function is still there"
[ "$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.policy_acceptances'::regclass and conname = 'policy_acceptances_source_check'")" = "$want_check" ] && ok "the source is registration only, as 20261229000000 wrote it" || bad "the source check was not restored"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231200000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every acceptance, requirement, requirement change and membership is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: the qualification basis guard.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-qualification-basis-guard.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the qualification basis guard rollback check then passes" || bad "qualification basis guard rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Policy re-acceptance rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
