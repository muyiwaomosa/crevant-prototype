#!/usr/bin/env bash
# Tests the staging rollback of 20261231910000 (SP-UX-002 migration M6b, the
# Post Connection Score), scripts/db/staging-rollback-post-connection-score.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh first while it is the newest migration recorded.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-post-connection-score.sql
PHRASE='REMOVE STAGING POST CONNECTION SCORE'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  post connection score rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  post connection score rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231910000') and exists (select 1 from ops.feature_switches where feature = 'post_connection_scores') and to_regprocedure('social.post_connection_scores(uuid[])') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# Earlier functions the migration reads but never replaces.
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_post_viewer_counts(uuid[])'::regprocedure, 'social.post_viewer_counts(uuid[])'::regprocedure, 'social.post_insights_detail(uuid, uuid)'::regprocedure, 'public.app_post_insights_detail(uuid)'::regprocedure, 'public.app_founder_set_switch(text, boolean, text)'::regprocedure, 'ops.feature_on(text)'::regprocedure, 'public.app_video_session_report(uuid, jsonb, boolean)'::regprocedure, 'sim.normalized_text(text)'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.saves), (select count(*) from social.comments), (select count(*) from social.reposts), (select count(*) from sim.video_sessions), (select count(*) from sim.share_links), (select count(*) from sim.share_opens), (select count(*) from ops.feature_switch_events), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'post_connection_scores'), (select count(*) from ops.feature_switches))"; }
switch_list() { q "select pg_get_constraintdef(oid) from pg_constraint where conname = 'feature_switches_feature_check'"; }

[ "$(present)" = t ] || { bad "20261231910000 is not applied here"; echo "Post connection score rollback tests: $pass passed, $failed failed"; exit 1; }
list_before=$(switch_list)
grep -q "'post_connection_scores'" <<<"$list_before" && grep -q "'post_viewer_counts'" <<<"$list_before" \
  && ok "before: the switch list has post_connection_scores and keeps the earlier switches" || bad "before: unexpected switch list $list_before"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
q "update ops.feature_switches set enabled = true where feature = 'post_connection_scores'" >/dev/null
refuses "while the Post Connection Score is switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'post_connection_scores'" >/dev/null
# A recorded change (switch history is append-only, so this runs in a transaction that is rolled back).
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<'EOF'
begin;
insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('post_connection_scores', false, 'rollback test', 'test');
\set mode check
\set confirm ''
\i scripts/db/staging-rollback-post-connection-score.sql
EOF
); code=$?
[ $code -ne 0 ] && grep -q 'switch was changed' <<<"$out" && [ "$(present)" = t ] && [ "$(q "select count(*) from ops.feature_switch_events where feature = 'post_connection_scores'")" = 0 ] \
  && ok "refuses once the switch has a recorded change, changing nothing" || bad "did not refuse with a recorded switch change (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

fns_before=$(fns)
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && [ "$(switch_list)" = "$list_before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regprocedure('social.post_connection_scores(uuid[])') is null and to_regprocedure('public.app_post_connection_scores(uuid[])') is null
          and to_regprocedure('public.app_post_connection_score_detail(uuid)') is null
          and to_regclass('sim.video_sessions_by_post') is null and to_regclass('sim.share_links_by_post') is null")" = t ] \
  && ok "the three functions and two indexes are removed" || bad "a function or index is still there"
[ "$(switch_list)" = "$(sed "s/, 'post_connection_scores'::text//" <<<"$list_before")" ] \
  && [ "$(q "select not exists (select 1 from ops.feature_switches where feature = 'post_connection_scores')")" = t ] \
  && ok "the switch is removed and the switch list is exactly the earlier one" || bad "the switch or the switch list was not restored: $(switch_list)"
[ "$(fns)" = "$fns_before" ] && ok "viewer counts, Post Insights, the founder switch functions and video reports are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231910000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
# One switch row fewer (post_connection_scores); everything else kept.
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every post, save, comment, repost, watch, share, switch and switch history entry is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration still recorded: its rollback check then passes (newest first).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231900000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-discover-affinity.sql; next_label='Discover affinity'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231800000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-pilot-caps-config.sql; next_label='the pilot cap configuration'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231700000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-home-feed-reposts.sql; next_label='the Home reposts'
else
  next_sql=scripts/db/staging-rollback-viewer-counts-switch.sql; next_label='the viewer counts switch'
fi
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next_sql" 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "$next_label rollback check then passes" || bad "$next_label rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Post connection score rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
