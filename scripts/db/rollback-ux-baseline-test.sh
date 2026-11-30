#!/usr/bin/env bash
# Tests the staging rollback of 20261231400000 (the SP-UX-001 baseline, work
# package M), scripts/db/staging-rollback-ux-baseline.sql, against a LOCAL
# Supabase database. Local only. Called by scripts/db/rollback-test.sh first
# (it is the newest migration).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-ux-baseline.sql
PHRASE='REMOVE STAGING UX BASELINE'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  UX baseline rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  UX baseline rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231400000') and to_regclass('social.member_milestones') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# Everything the migration did not create, fingerprinted: the earlier functions the baseline reads beside
# (Discovery, Home, profile posts) and the rows it reads.
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_discover_content(text, integer)'::regprocedure, 'public.app_feed_items_page(timestamptz, uuid, integer, text)'::regprocedure, 'public.app_discover_people(text, text, integer)'::regprocedure, 'social.current_member()'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reposts), (select count(*) from social.post_views), (select count(*) from social.post_opens), (select count(*) from social.follow_events), (select count(*) from social.profile_details), (select count(*) from ops.member_access))"; }

[ "$(present)" = t ] || { bad "20261231400000 is not applied here"; echo "UX baseline rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# A milestone a member recorded makes the rollback refuse (records are kept); one is written here only for the test, then removed.
u=$(q "select u.id from auth.users u where not exists (select 1 from social.member_milestones m where m.user_id = u.id) limit 1")
if [ -n "$u" ]; then
  q "insert into social.member_milestones (user_id, tour_dismissed_at) values ('$u', now())" >/dev/null
  refuses "once a member recorded a milestone" "check" "" "records are kept"
  q "delete from social.member_milestones where user_id = '$u'" >/dev/null
else
  bad "no account to write a test milestone for"
fi

fns_before=$(fns)
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regclass('social.member_milestones') is null and to_regprocedure('social.audience_figures(uuid, uuid[])') is null
          and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                          and p.proname in ('app_my_milestones', 'app_mark_milestone', 'app_member_shares_page', 'app_feed_resurfaced', 'app_discover_feed',
                                            'app_discover_empty_reason', 'app_post_insights', 'app_my_audience_summary'))")" = t ] \
  && ok "the table, the helper and the eight member functions are removed" || bad "an object of 20261231400000 is still there"
[ "$(fns)" = "$fns_before" ] && ok "Discovery, Home, people discovery and the membership check are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231400000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every post, share, view, open, follow event, profile detail and membership is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: policy acceptance enforcement.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance-enforcement.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the policy acceptance enforcement rollback check then passes" || bad "policy acceptance enforcement rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "UX baseline rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
