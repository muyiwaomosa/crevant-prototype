#!/usr/bin/env bash
# Tests the staging rollback of 20261231100000 (the qualification basis guard,
# SP-GAM-003 Production release), scripts/db/staging-rollback-qualification-basis-guard.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh first (it is the newest migration).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-qualification-basis-guard.sql
PHRASE='REMOVE STAGING QUALIFICATION GUARD'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  qualification basis guard rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  qualification basis guard rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
QS='sim.qualification_status(uuid, text)'
CQ='sim.check_qualification(uuid, text)'
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231100000') and position('connection_score' in (select prosrc from pg_proc where oid = '$QS'::regprocedure)) > 0"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# Both bodies as 20261218000000 wrote them.
body() { awk -v start="$1" 's==0 && index($0, start)==1 {s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' supabase/migrations/20261218000000_progression_rules.sql | md5sum | cut -d' ' -f1; }
want_qs=$(body 'create function sim.qualification_status')
want_cq=$(body 'create or replace function sim.check_qualification')
fn_md5() { q "select md5(btrim(prosrc, E'\n') || E'\n') from pg_proc where oid = '$1'::regprocedure"; }

[ "$(present)" = t ] || { bad "20261231100000 is not applied here"; echo "Qualification basis guard rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(fn_md5 "$QS")" != "$want_qs" ] && [ "$(fn_md5 "$CQ")" != "$want_cq" ] && ok "before the rollback, both functions are the guarded ones" || bad "a function is already the 20261218000000 one"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null

kept() { q "select concat_ws('|', (select count(*) from sim.qualifications), (select count(*) from sim.qualification_decisions), (select count(*) from sim.settlement_lines), (select count(*) from sim.allocation_states), (select count(*) from sim.points_ledger))"; }
grants() { q "select concat_ws('|', has_function_privilege('anon', '$QS', 'EXECUTE'), has_function_privilege('authenticated', '$QS', 'EXECUTE'), has_function_privilege('authenticated', '$CQ', 'EXECUTE'), (select prosecdef from pg_proc where oid = '$QS'::regprocedure), (select prosecdef from pg_proc where oid = '$CQ'::regprocedure), (select proconfig::text from pg_proc where oid = '$QS'::regprocedure))"; }
before=$(kept); before_grants=$(grants)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(fn_md5 "$QS")" = "$want_qs" ] && ok "sim.qualification_status is exactly as 20261218000000 wrote it" || bad "sim.qualification_status differs from 20261218000000"
[ "$(fn_md5 "$CQ")" = "$want_cq" ] && ok "sim.check_qualification is exactly as 20261218000000 wrote it" || bad "sim.check_qualification differs from 20261218000000"
[ "$(grants)" = "$before_grants" ] && [ "$before_grants" = 'f|f|f|t|t|{"search_path=\"\""}' ] && ok "internal only, security definer, empty search path, as before" || bad "privileges changed: $before_grants then $(grants)"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231100000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every qualification, decision, settlement line, allocation state and ledger entry is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: the Discover corrections.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discovery-corrections.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the Discover corrections rollback check then passes" || bad "Discover corrections rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Qualification basis guard rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
