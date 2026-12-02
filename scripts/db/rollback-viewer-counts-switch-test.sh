#!/usr/bin/env bash
# Tests the staging rollback of 20261231600000 (SP-UX-001 migration M3, the
# post_viewer_counts switch), scripts/db/staging-rollback-viewer-counts-switch.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh after the later SP-UX-002 migrations (newest first,
# down to Home reposts, 20261231700000) are rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-viewer-counts-switch.sql
PHRASE='REMOVE STAGING VIEWER COUNTS SWITCH'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  viewer counts switch rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  viewer counts switch rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231600000') and exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts')"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# The body 20261231500000 wrote for app_post_viewer_counts, from the migration file itself.
m2_body_md5=$(awk '/^create function public\.app_post_viewer_counts\(p_posts uuid\[\]\)/ {f = 1} f && /^as \$\$$/ {b = 1; next} b && /^\$\$;$/ {exit} b {print}' \
                supabase/migrations/20261231500000_ux_refinement.sql | { printf '\n'; cat; } | md5sum | cut -d' ' -f1)
counts_md5() { q "select md5(prosrc) from pg_proc where oid = 'public.app_post_viewer_counts(uuid[])'::regprocedure"; }
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_post_insights(uuid)'::regprocedure, 'social.post_viewer_counts(uuid[])'::regprocedure, 'public.app_founder_set_switch(text, boolean, text)'::regprocedure, 'public.app_features()'::regprocedure, 'public.app_cover_begin()'::regprocedure, 'ops.feature_on(text)'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.post_views), (select count(*) from ops.feature_switch_events), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'post_viewer_counts'), (select count(*) from ops.feature_switches))"; }

[ "$(present)" = t ] || { bad "20261231600000 is not applied here"; echo "Viewer counts switch rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(counts_md5)" != "$m2_body_md5" ] && [ "$(q "select position('ops.feature_on(''post_viewer_counts'')' in prosrc) > 0 from pg_proc where oid = 'public.app_post_viewer_counts(uuid[])'::regprocedure")" = t ] \
  && ok "before: app_post_viewer_counts is 20261231600000's (gated)" || bad "before: app_post_viewer_counts is not the gated body"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# The switch turned on (directly, without history): refused.
q "update ops.feature_switches set enabled = true where feature = 'post_viewer_counts'" >/dev/null
refuses "while viewer counts are switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'post_viewer_counts'" >/dev/null
# A recorded change (switch history is append-only, so this runs in a transaction that is rolled back).
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<'EOF'
begin;
insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('post_viewer_counts', false, 'rollback test', 'test');
\set mode check
\set confirm ''
\i scripts/db/staging-rollback-viewer-counts-switch.sql
EOF
); code=$?
[ $code -ne 0 ] && grep -q 'switch was changed' <<<"$out" && [ "$(present)" = t ] && [ "$(q "select count(*) from ops.feature_switch_events where feature = 'post_viewer_counts'")" = 0 ] \
  && ok "refuses once the switch has a recorded change, changing nothing" || bad "did not refuse with a recorded switch change (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

fns_before=$(fns)
before=$(kept)
counts_before=$(counts_md5)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && [ "$(counts_md5)" = "$counts_before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(counts_md5)" = "$m2_body_md5" ] \
  && [ "$(q "select has_function_privilege('authenticated', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE') and not has_function_privilege('anon', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE')
                and obj_description('public.app_post_viewer_counts(uuid[])'::regprocedure, 'pg_proc') !~ 'switch'")" = t ] \
  && ok "app_post_viewer_counts is exactly 20261231500000's again, for members only" || bad "app_post_viewer_counts was not restored"
[ "$(q "select not exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts')
          and (select pg_get_constraintdef(oid) !~ 'post_viewer_counts' and pg_get_constraintdef(oid) ~ 'profile_covers' from pg_constraint where conname = 'feature_switches_feature_check')")" = t ] \
  && ok "the switch is removed and the switch list is 20261231500000's" || bad "the switch or the switch list was not restored"
[ "$(fns)" = "$fns_before" ] && ok "insights, the count helper, the founder switch functions and covers are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231600000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
# One switch row fewer (post_viewer_counts); everything else kept.
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every post, view, switch and switch history entry is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: the SP-UX-001 refinement.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-refinement.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the SP-UX-001 refinement rollback check then passes" || bad "UX refinement rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Viewer counts switch rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
