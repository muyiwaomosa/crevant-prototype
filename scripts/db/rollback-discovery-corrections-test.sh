#!/usr/bin/env bash
# Tests the staging rollback of 20261231000000 (Discover corrections,
# SP-GAM-002 section 10), scripts/db/staging-rollback-discovery-corrections.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh first (it is the newest migration).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-discovery-corrections.sql
PHRASE='REMOVE STAGING DISCOVERY CORRECTIONS'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  discovery corrections rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  discovery corrections rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
FN="public.app_discover_people(text, text, integer)"
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231000000') and position('social.creator_topics' in (select prosrc from pg_proc where oid = '$FN'::regprocedure)) > 0"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# People search's body as 20261124000000 wrote it.
want_fn=$(awk 's==0 && /^create or replace function public.app_discover_people/{s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' supabase/migrations/20261124000000_moderation.sql | md5sum | cut -d' ' -f1)
fn_md5() { q "select md5(btrim(prosrc, E'\n') || E'\n') from pg_proc where oid = '$FN'::regprocedure"; }

[ "$(present)" = t ] || { bad "20261231000000 is not applied here"; echo "Discovery corrections rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(fn_md5)" != "$want_fn" ] && ok "before the rollback, people search is the corrected one" || bad "people search is already the 20261124000000 one"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null

kept() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.profile_details), (select count(*) from social.member_topics), (select count(*) from social.creator_topics), (select count(*) from social.posts), (select count(*) from ops.member_access))"; }
grants() { q "select concat_ws('|', has_function_privilege('anon', '$FN', 'EXECUTE'), has_function_privilege('authenticated', '$FN', 'EXECUTE'), (select prosecdef from pg_proc where oid = '$FN'::regprocedure), (select proconfig::text from pg_proc where oid = '$FN'::regprocedure))"; }
before=$(kept); before_grants=$(grants)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(fn_md5)" = "$want_fn" ] && ok "people search is exactly as 20261124000000 wrote it" || bad "people search differs from 20261124000000"
[ "$(q "select obj_description('$FN'::regprocedure, 'pg_proc')")" = 'Other visible members, by name and topic, shared interests first.' ] && ok "its comment is the 20261123000000 one" || bad "the comment was not restored"
[ "$(grants)" = "$before_grants" ] && [ "$before_grants" = 'f|t|t|{"search_path=\"\""}' ] && ok "members only, security definer, empty search path, as before" || bad "privileges changed: $before_grants then $(grants)"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231000000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every profile, detail, interest, posting topic, post and membership is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: connection progression (20261230000000) when recorded, else policy acceptance.
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261230000000')")" = t ]; then
  next=scripts/db/staging-rollback-connection-progression.sql; next_name="connection progression"
else
  next=scripts/db/staging-rollback-policy-acceptance.sql; next_name="policy acceptance"
fi
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next" 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the $next_name rollback check then passes" || bad "$next_name rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Discovery corrections rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
