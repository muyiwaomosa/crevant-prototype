#!/usr/bin/env bash
# Tests the staging rollback of 20270104000000 (SP-MVP-EXT-001 stream A
# foundations, the versioned taxonomy),
# scripts/db/staging-rollback-taxonomy-foundation.sql, against a LOCAL
# Supabase database. Local only. Called by scripts/db/rollback-test.sh after
# the newer migrations are rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-taxonomy-foundation.sql
PHRASE='REMOVE STAGING TAXONOMY FOUNDATION'
V=20270104000000
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  taxonomy foundation rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  taxonomy foundation rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '$V') and to_regprocedure('public.app_taxonomy()') is not null and to_regclass('taxonomy.nodes') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
refuses_with() {
  local out code before
  before=$(kept)
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<EOF
begin;
$2
\set mode check
\set confirm ''
\i $SQL
EOF
); code=$?
  [ $code -ne 0 ] && grep -q "$3" <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
    && ok "refuses with $1, changing nothing" || bad "did not refuse with $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
}
kept() { q "select concat_ws('|', (select count(*) from public.profiles), (select md5(string_agg(t::text, ',' order by t::text)) from social.topics t),
                                (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches),
                                (select pg_get_constraintdef(oid) from pg_constraint where conname = 'feature_switches_feature_check'))"; }
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('ops.feature_on(text)'::regprocedure, 'ops.history_append_only()'::regprocedure, 'social.current_founder()'::regprocedure, 'public.app_topics()'::regprocedure)"; }

[ "$(present)" = t ] || { bad "$V is not applied here"; echo "Taxonomy foundation rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270199000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270199000000'" >/dev/null
refuses_with "a loaded version" "select taxonomy.load_version('{\"release\": \"rollback-test\", \"nodes\": [{\"id\": \"dim.career\", \"kind\": \"dimension\", \"label\": \"Career\"}]}'::jsonb, 'test', 'rollback test');" "a taxonomy version was loaded"
refuses_with "another function using the taxonomy" "create function public.zz_uses_taxonomy() returns bigint language sql as 'select count(*) from taxonomy.nodes';" "another function uses"

before=$(kept)
fns_before=$(fns)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regprocedure('public.app_taxonomy()') is null and not exists (select 1 from pg_proc where proname like 'app\_founder\_taxonomy\_%')
          and not exists (select 1 from pg_namespace where nspname = 'taxonomy')")" = t ] \
  && ok "the member read, the founder functions and the taxonomy schema are removed" || bad "an object of $V is still there"
[ "$(kept)" = "$before" ] && ok "every member, social.topics and every switch is kept" || bad "rows changed: $before then $(kept)"
[ "$(fns)" = "$fns_before" ] && ok "the switch, history, founder and topics functions are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '$V'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration still recorded: its rollback check then passes.
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231920000')")" = t ]; then
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ads-lifecycle.sql 2>&1); code=$?
  [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the ads lifecycle rollback check then passes" || bad "the ads lifecycle rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
fi

echo "Taxonomy foundation rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
