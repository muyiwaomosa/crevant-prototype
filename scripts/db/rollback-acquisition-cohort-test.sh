#!/usr/bin/env bash
# Tests the staging rollback of 20261228000000 (early access cohort and pilot
# baseline), scripts/db/staging-rollback-acquisition-cohort.sql, against a
# LOCAL Supabase database. Local only. Called by scripts/db/rollback-test.sh once
# member policy acceptance (20261229000000) is rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-acquisition-cohort.sql
PHRASE='REMOVE STAGING ACQUISITION COHORT'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  acquisition cohort rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  acquisition cohort rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261228000000') and to_regclass('ops.pilot_baseline') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}

[ "$(present)" = t ] || { bad "20261228000000 is not applied here"; echo "Acquisition cohort rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20261231000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20261231000000'" >/dev/null
# A pilot start set here (and recorded) is never silently discarded.
q "select ops.set_pilot_start('rollback-test', now() + interval '30 days', 'rollback test')" >/dev/null
refuses "while a pilot start is set" "apply" "$PHRASE" "a pilot start was set here"
q "begin; alter table ops.pilot_baseline_events disable trigger pilot_baseline_events_no_update; delete from ops.pilot_baseline_events where changed_by = 'rollback-test'; alter table ops.pilot_baseline_events enable trigger pilot_baseline_events_no_update; update ops.pilot_baseline set starts_at = null, updated_by = 'migration' where id; commit;" >/dev/null

kept() { q "select concat_ws('|', (select count(*) from ops.member_access), (select string_agg(user_id || ':' || cohort || ':' || status, ',' order by user_id) from ops.member_access), (select count(*) from ops.registrations), (select count(*) from ops.member_access_events))"; }
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
left=$(q "select (to_regclass('ops.pilot_baseline') is not null or to_regclass('ops.pilot_baseline_events') is not null)::int
             + (to_regprocedure('public.app_founder_program()') is not null or to_regprocedure('ops.program_period(timestamptz, timestamptz)') is not null)::int * 10
             + (to_regprocedure('ops.set_pilot_start(text, timestamptz, text)') is not null or to_regprocedure('ops.acquisition_cohort_at(timestamptz)') is not null
                or to_regprocedure('ops.pilot_starts_at()') is not null or to_regprocedure('ops.member_access_acquisition_cohort()') is not null)::int * 100
             + (exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'member_access' and column_name = 'acquisition_cohort'))::int * 1000
             + (exists (select 1 from pg_trigger where tgrelid = 'ops.member_access'::regclass and tgname = 'member_access_acquisition_cohort'))::int * 10000
             + (select count(*) from supabase_migrations.schema_migrations where version = '20261228000000')::int * 100000
             + (has_function_privilege('authenticated', 'public.app_founder_overview()', 'EXECUTE'))::int * 1000000")
[ "$left" = 1000000 ] && ok "apply removed the report, the cohort column and trigger, the baseline and the record; the founder overview is untouched" || bad "left behind (code $left)"
[ "$(kept)" = "$before" ] && ok "every membership, registration and membership event is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-refinements.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the official refinements rollback check then passes" || bad "official refinements rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Acquisition cohort rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
