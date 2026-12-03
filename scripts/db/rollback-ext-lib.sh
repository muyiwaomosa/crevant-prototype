#!/usr/bin/env bash
# Shared steps of the SP-MVP-EXT-001 integration rollback tests (sourced by
# rollback-intelligence-integration-test.sh, rollback-reading-sessions-test.sh
# and rollback-classification-queue-test.sh). Local databases only. The caller
# sets NAME, SQL, PHRASE, V, PRESENT (a query that is true while the migration's
# objects are there), NEXT_SQL and NEXT_LABEL (the next older rollback, whose
# check must then pass), then calls the functions below.
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  $NAME rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  $NAME rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '$V') and ($PRESENT)"; }
# What must never change: members, posts, video sessions, every switch.
kept() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from sim.video_sessions),
                                (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# refuses_with <description> <setup sql, rolled back> <expected message>
refuses_with() {
  local out code before
  before=$(kept)
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
$2
\set mode check
\set confirm ''
\i $SQL
SQL
); code=$?
  if [ $code -ne 0 ] && grep -q "$3" <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ]; then
    ok "refuses with $1, changing nothing"
  else
    bad "did not refuse with $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
  fi
}
common_refusals() {
  [ "$(present)" = t ] || { bad "$V is not applied here"; finish; }
  refuses "a bad mode" "drop" "" "mode must be check or apply"
  refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
  refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
  q "insert into supabase_migrations.schema_migrations (version, name) values ('20279999000000', 'later')" >/dev/null
  refuses "while a later migration is recorded" "check" "" "later migration"
  q "delete from supabase_migrations.schema_migrations where version = '20279999000000'" >/dev/null
}
# check_then_apply <query that is true once the migration's objects are removed and nothing else>
check_then_apply() {
  local before out code
  before=$(kept)
  out=$(rollback check ""); code=$?
  if [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ]; then
    ok "check passes and changes nothing"
  else
    bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
  fi
  out=$(rollback apply "$PHRASE"); code=$?
  if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
  if [ "$(q "$1")" = t ]; then ok "its objects are removed and nothing else"; else bad "an object of $V is still there, or too much was removed"; fi
  KEPT_BEFORE=$before
  if [ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '$V'")" = 0 ]; then ok "the migration record is removed"; else bad "the migration record is still there"; fi
  out=$(rollback check ""); code=$?
  if [ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out"; then ok "a second run refuses"; else bad "a second run did not refuse (exit $code)"; fi
  if [ -n "${NEXT_SQL:-}" ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$NEXT_SQL" 2>&1); code=$?
    if [ $code -eq 0 ] && grep -q 'Check only' <<<"$out"; then
      ok "$NEXT_LABEL rollback check then passes"
    else
      bad "$NEXT_LABEL rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
}
finish() {
  echo "$NAME rollback tests: $pass passed, $failed failed"
  [ $failed -eq 0 ]
  exit $?
}
