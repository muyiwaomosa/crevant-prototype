#!/usr/bin/env bash
# Tests the staging rollback of 20261231700000 (SP-UX-002 migration M4, Home
# with one card per original post and the profile_reposts switch),
# scripts/db/staging-rollback-home-feed-reposts.sql, against a LOCAL Supabase
# database. Local only. Called by scripts/db/rollback-test.sh (newer migrations
# are rolled back before it).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-home-feed-reposts.sql
PHRASE='REMOVE STAGING HOME FEED REPOSTS'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  home feed reposts rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  home feed reposts rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231700000') and exists (select 1 from ops.feature_switches where feature = 'profile_reposts') and exists (select 1 from ops.feature_switches where feature = 'follow_lists_public') and to_regprocedure('public.app_home_feed_page(text, timestamptz, uuid, integer)') is not null and to_regprocedure('public.app_member_follow_list(uuid, text, text, timestamptz, integer)') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# A function body exactly as a migration file wrote it (the lines between "as $$" and "$$;").
body_md5() {
  awk -v start="$2" 'index($0, start) == 1 {f = 1} f && /^as \$\$$/ {b = 1; next} b && /^\$\$;$/ {exit} b {print}' "$1" | { printf '\n'; cat; } | md5sum | cut -d' ' -f1
}
m_shares_md5=$(body_md5 supabase/migrations/20261231400000_ux_baseline.sql 'create function public.app_member_shares_page(')
p_features_md5=$(body_md5 supabase/migrations/20261217000000_progression.sql 'create or replace function public.app_features()')
src_md5() { q "select md5(prosrc) from pg_proc where oid = '$1'::regprocedure"; }
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_feed_items_page(timestamptz, uuid, integer, text)'::regprocedure, 'public.app_feed_resurfaced(integer)'::regprocedure, 'public.app_home_priority(integer)'::regprocedure, 'public.app_post_viewer_counts(uuid[])'::regprocedure, 'public.app_founder_set_switch(text, boolean, text)'::regprocedure, 'social.record_repost_first()'::regprocedure, 'ops.feature_on(text)'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reposts), (select count(*) from social.repost_firsts), (select count(*) from social.follows), (select count(*) from ops.feature_switch_events), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in ('profile_reposts', 'follow_lists_public')), (select count(*) from ops.feature_switches))"; }

[ "$(present)" = t ] || { bad "20261231700000 is not applied here"; echo "Home feed reposts rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(src_md5 'public.app_member_shares_page(uuid, timestamptz, integer)')" != "$m_shares_md5" ] && [ "$(src_md5 'public.app_features()')" != "$p_features_md5" ] \
  && ok "before: app_member_shares_page and app_features are 20261231700000's" || bad "before: app_member_shares_page or app_features is not M4's"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# The switch turned on (directly, without history): refused.
q "update ops.feature_switches set enabled = true where feature = 'profile_reposts'" >/dev/null
refuses "while visitor Reposts are switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'profile_reposts'" >/dev/null
q "update ops.feature_switches set enabled = true where feature = 'follow_lists_public'" >/dev/null
refuses "while others' Followers / Following lists are switched on" "check" "" "follow_lists_public switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'follow_lists_public'" >/dev/null
# A recorded change (switch history is append-only, so this runs in a transaction that is rolled back).
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<'EOF'
begin;
insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('profile_reposts', false, 'rollback test', 'test');
\set mode check
\set confirm ''
\i scripts/db/staging-rollback-home-feed-reposts.sql
EOF
); code=$?
[ $code -ne 0 ] && grep -q 'switch was changed' <<<"$out" && [ "$(present)" = t ] && [ "$(q "select count(*) from ops.feature_switch_events where feature = 'profile_reposts'")" = 0 ] \
  && ok "refuses once the switch has a recorded change, changing nothing" || bad "did not refuse with a recorded switch change (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

fns_before=$(fns)
before=$(kept)
shares_before=$(src_md5 'public.app_member_shares_page(uuid, timestamptz, integer)')
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && [ "$(src_md5 'public.app_member_shares_page(uuid, timestamptz, integer)')" = "$shares_before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regprocedure('public.app_home_feed_page(text, timestamptz, uuid, integer)') is null")" = t ] && ok "app_home_feed_page is removed" || bad "app_home_feed_page is still there"
[ "$(q "select to_regprocedure('public.app_member_follow_list(uuid, text, text, timestamptz, integer)') is null")" = t ] && ok "app_member_follow_list is removed" || bad "app_member_follow_list is still there"
[ "$(src_md5 'public.app_member_shares_page(uuid, timestamptz, integer)')" = "$m_shares_md5" ] \
  && [ "$(q "select has_function_privilege('authenticated', 'public.app_member_shares_page(uuid, timestamptz, integer)', 'EXECUTE') and not has_function_privilege('anon', 'public.app_member_shares_page(uuid, timestamptz, integer)', 'EXECUTE')
                and obj_description('public.app_member_shares_page(uuid, timestamptz, integer)'::regprocedure, 'pg_proc') ~ 'Only the member themselves'")" = t ] \
  && ok "app_member_shares_page is exactly 20261231400000's again, for members only" || bad "app_member_shares_page was not restored"
[ "$(src_md5 'public.app_features()')" = "$p_features_md5" ] \
  && [ "$(q "select has_function_privilege('authenticated', 'public.app_features()', 'EXECUTE') and not has_function_privilege('anon', 'public.app_features()', 'EXECUTE')
                and obj_description('public.app_features()'::regprocedure, 'pg_proc') = 'Which features are switched on, so screens hide what is paused. The server enforces every switch itself.'")" = t ] \
  && ok "app_features is exactly 20261217000000's again, for members only" || bad "app_features was not restored"
[ "$(q "select not exists (select 1 from ops.feature_switches where feature in ('profile_reposts', 'follow_lists_public'))
          and (select pg_get_constraintdef(oid) !~ 'profile_reposts' and pg_get_constraintdef(oid) !~ 'follow_lists_public' and pg_get_constraintdef(oid) ~ 'post_viewer_counts' from pg_constraint where conname = 'feature_switches_feature_check')")" = t ] \
  && ok "both switches are removed and the switch list is 20261231600000's" || bad "a switch or the switch list was not restored"
[ "$(fns)" = "$fns_before" ] && ok "app_feed_items_page, resurfacing, Clique first, viewer counts, the founder switch and the first-repost trigger are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231700000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
# Two switch rows fewer (profile_reposts, follow_lists_public); everything else kept.
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 2 ))" ] && ok "every post, repost, first-repost record, follow, switch and switch history entry is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: the viewer counts switch.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-viewer-counts-switch.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the viewer counts switch rollback check then passes" || bad "viewer counts switch rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Home feed reposts rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
