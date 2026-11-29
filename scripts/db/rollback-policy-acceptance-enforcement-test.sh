#!/usr/bin/env bash
# Tests the staging rollback of 20261231300000 (acceptance of the required
# member documents enforced by the server),
# scripts/db/staging-rollback-policy-acceptance-enforcement.sql, against a LOCAL
# Supabase database. Local only. Called by scripts/db/rollback-test.sh first
# (it is the newest migration).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-policy-acceptance-enforcement.sql
PHRASE='REMOVE STAGING POLICY ENFORCEMENT'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  policy enforcement rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  policy enforcement rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231300000') and to_regprocedure('sim.award_core(uuid, text, text, uuid, uuid)') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
body() { awk -v start="$1" 's==0 && index($0, start)==1 {s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' "$2" | md5sum | cut -d' ' -f1; }
want_member=$(body 'create or replace function social.current_member()' supabase/migrations/20261122000000_member_access.sql)
fn_md5() { q "select md5(btrim(prosrc, E'\n') || E'\n') from pg_proc where oid = '$1'::regprocedure"; }
award_before=$(fn_md5 'sim.award_core(uuid, text, text, uuid, uuid)')
SIX="array['public.app_my_policy_status()', 'public.app_accept_current_policies(text, jsonb)', 'public.app_submit_member_request(text, text)', 'public.app_my_member_requests()', 'public.app_withdraw_member_request(bigint)', 'public.app_my_deletion_consequences()']::regprocedure[]"
# The six as they were before 20261231300000: the same, calling social.current_member().
six() { q "select string_agg(md5(concat_ws('|', $1, prosecdef, provolatile, proconfig::text, proacl::text, pg_get_function_result(oid))), ',' order by oid) from pg_proc where oid = any ($SIX)"; }
six_before=$(six "replace(prosrc, 'social.current_member_policy_exempt()', 'social.current_member()')")

[ "$(present)" = t ] || { bad "20261231300000 is not applied here"; echo "Policy enforcement rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
q "insert into sim.unrewarded (source_key, member_id, action, reason, rule_version) values ('rollbacktest:pae', null, 'save', 'policies_not_accepted', 'gam2-v1')" >/dev/null
refuses "once a contribution was recorded as policies_not_accepted" "check" "" "records are kept"
# The test record is removed again (its table is append-only, so the guard is paused for this one delete, as its owner).
q "alter table sim.unrewarded disable trigger unrewarded_append_only; delete from sim.unrewarded where source_key = 'rollbacktest:pae'; alter table sim.unrewarded enable trigger unrewarded_append_only" >/dev/null

kept() { q "select concat_ws('|', (select count(*) from ops.policy_acceptances), (select count(*) from sim.points_ledger), (select count(*) from sim.unrewarded), (select count(*) from ops.member_access))"; }
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(fn_md5 'social.current_member()')" = "$want_member" ] && ok "social.current_member is exactly as 20261122000000 wrote it" || bad "social.current_member differs from 20261122000000"
[ "$(fn_md5 'sim.award(uuid, text, text, uuid, uuid)')" = "$award_before" ] && [ "$(q "select to_regprocedure('sim.award_core(uuid, text, text, uuid, uuid)') is null")" = t ] && ok "sim.award is the award rules again, unchanged" || bad "sim.award was not restored"
[ "$(six prosrc)" = "$six_before" ] && [ "$(q "select to_regprocedure('social.current_member_policy_exempt()') is null")" = t ] && ok "the six exempt functions are as they were, and the exempt identity function is removed" || bad "the six exempt functions were not restored"
[ "$(q "select to_regprocedure('ops.policies_outstanding(uuid)') is null")" = t ] && ok "the acceptance check is removed" || bad "ops.policies_outstanding is still there"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231300000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every acceptance, ledger entry, unrewarded record and membership is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-reacceptance.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the policy re-acceptance rollback check then passes" || bad "policy re-acceptance rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Policy enforcement rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
