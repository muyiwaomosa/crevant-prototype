#!/usr/bin/env bash
# Tests the staging rollback of 20261229000000 (member policy acceptance),
# scripts/db/staging-rollback-policy-acceptance.sql, against a LOCAL Supabase
# database. Local only. Called by scripts/db/rollback-test.sh once connection
# and rewards progression (20261230000000) is rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-policy-acceptance.sql
PHRASE='REMOVE STAGING POLICY ACCEPTANCE'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  policy acceptance rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  policy acceptance rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261229000000') and to_regclass('ops.policy_acceptances') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# The hook's body as 20261130000000 wrote it.
want_hook=$(awk 's==0 && /^create function public.hook_before_user_created/{s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' supabase/migrations/20261130000000_foundation_v2.sql | md5sum | cut -d' ' -f1)
hook_md5() { q "select md5(btrim(prosrc, E'\n') || E'\n') from pg_proc where oid = 'public.hook_before_user_created(jsonb)'::regprocedure"; }

[ "$(present)" = t ] || { bad "20261229000000 is not applied here"; echo "Policy acceptance rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20261231000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20261231000000'" >/dev/null
# Versions required here (and recorded) are never silently discarded.
q "select ops.set_policy_requirements('rollback-test', '1.0', '1.0', '1.0', '1.0', 'rollback test')" >/dev/null
refuses "while versions are required" "apply" "$PHRASE" "would be lost"
q "begin; select ops.set_policy_requirements('rollback-test', null, null, null, null, 'rollback test'); alter table ops.policy_requirement_events disable trigger policy_requirement_events_no_update; delete from ops.policy_requirement_events where changed_by = 'rollback-test'; alter table ops.policy_requirement_events enable trigger policy_requirement_events_no_update; commit;" >/dev/null

kept() { q "select concat_ws('|', (select count(*) from ops.member_access), (select count(*) from ops.registrations), (select count(*) from auth.users), (select count(*) from ops.age_attestations))"; }
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
left=$(q "select (to_regclass('ops.policy_acceptances') is not null or to_regclass('ops.policy_requirements') is not null or to_regclass('ops.policy_requirement_events') is not null)::int
             + (to_regprocedure('ops.policies_accepted(jsonb)') is not null or to_regprocedure('ops.required_policies()') is not null
                or to_regprocedure('ops.set_policy_requirements(text, text, text, text, text, text)') is not null
                or to_regprocedure('ops.member_access_requires_policies()') is not null or to_regprocedure('ops.policy_acceptances_permanent()') is not null)::int * 10
             + (exists (select 1 from pg_trigger where tgrelid = 'ops.member_access'::regclass and tgname = 'member_access_requires_policies'))::int * 100
             + (select count(*) from supabase_migrations.schema_migrations where version = '20261229000000')::int * 1000
             + (has_function_privilege('supabase_auth_admin', 'public.hook_before_user_created(jsonb)', 'EXECUTE'))::int * 10000
             + (has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'EXECUTE'))::int * 100000")
[ "$left" = 10000 ] && ok "apply removed the requirement, the records, the membership check and the record; Auth can still call the hook and members still can't" || bad "left behind (code $left)"
[ "$(hook_md5)" = "$want_hook" ] && ok "the account creation hook is exactly as 20261130000000 wrote it" || bad "the hook differs from 20261130000000"
[ "$(kept)" = "$before" ] && ok "every account, membership, registration and adult confirmation is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-acquisition-cohort.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the acquisition cohort rollback check then passes" || bad "acquisition cohort rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Policy acceptance rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
