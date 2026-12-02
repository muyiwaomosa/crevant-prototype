#!/usr/bin/env bash
# Tests the staging rollback of 20261231900000 (SP-UX-002 migration M6,
# Discover affinity behind the discover_affinity switch),
# scripts/db/staging-rollback-discover-affinity.sql, against a LOCAL Supabase
# database. Local only. Called by scripts/db/rollback-test.sh after newer
# migrations are rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-discover-affinity.sql
PHRASE='REMOVE STAGING DISCOVER AFFINITY'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  discover affinity rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  discover affinity rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231900000') and exists (select 1 from ops.feature_switches where feature = 'discover_affinity') and to_regprocedure('public.app_discover_settings()') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# The body 20261231500000 wrote for app_discover_feed, from the migration file itself.
m2_body_md5=$(awk '/^create or replace function public\.app_discover_feed\(p_topic text default null, p_limit integer default 30\)/ {f = 1} f && /^as \$\$$/ {b = 1; next} b && /^\$\$;$/ {exit} b {print}' \
                supabase/migrations/20261231500000_ux_refinement.sql | { printf '\n'; cat; } | md5sum | cut -d' ' -f1)
feed_md5() { q "select md5(prosrc) from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure"; }
# Earlier functions the rollback must not touch.
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('social.discover_repost_lift(uuid[])'::regprocedure, 'public.app_discover_empty_reason()'::regprocedure, 'public.app_founder_set_switch(text, boolean, text)'::regprocedure, 'ops.feature_on(text)'::regprocedure, 'social.content_rate_check(uuid, text[], integer)'::regprocedure, 'public.app_my_details()'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.saves), (select count(*) from social.reposts), (select count(*) from social.comments),
                                (select count(*) from social.profile_details), (select count(*) from social.content_actions), (select count(*) from ops.feature_switch_events),
                                (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'discover_affinity'),
                                (select count(*) from ops.feature_switches))"; }
switch_list() { q "select pg_get_constraintdef(oid) from pg_constraint where conname = 'feature_switches_feature_check' and conrelid = 'ops.feature_switches'::regclass"; }

[ "$(present)" = t ] || { bad "20261231900000 is not applied here"; echo "Discover affinity rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(feed_md5)" != "$m2_body_md5" ] && [ "$(q "select position('ops.feature_on(''discover_affinity'')' in prosrc) > 0 from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure")" = t ] \
  && ok "before: app_discover_feed is 20261231900000's (behind the switch)" || bad "before: app_discover_feed is not the switched body"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# The switch turned on (directly, without history): refused.
q "update ops.feature_switches set enabled = true where feature = 'discover_affinity'" >/dev/null
refuses "while Discover affinity is switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'discover_affinity'" >/dev/null
# A recorded switch change, then a member's choice and a settings action (append-only logs: in transactions that are
# rolled back), each for a throwaway account created in that transaction.
NEWMEMBER="insert into auth.users (id, email, instance_id, aud, role) values ('00000000-0000-4000-8000-0b4900000099', 'm6-rollback@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
insert into public.profiles (id) values ('00000000-0000-4000-8000-0b4900000099') on conflict do nothing;"
for setup in "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('discover_affinity', false, 'rollback test', 'test');|switch was changed|a recorded switch change" \
             "$NEWMEMBER insert into social.profile_details (user_id, discover_personalised) values ('00000000-0000-4000-8000-0b4900000099', false);|Discover choices|a member who turned personalisation off" \
             "$NEWMEMBER insert into social.profile_details (user_id, discover_learning_reset_at) values ('00000000-0000-4000-8000-0b4900000099', now());|Discover choices|a member who reset what Discover learned" \
             "$NEWMEMBER insert into social.content_actions (member_id, action) values ('00000000-0000-4000-8000-0b4900000099', 'discover_setting');|Discover choices|a recorded settings change"; do
  sql=${setup%%|*}; rest=${setup#*|}; want=${rest%%|*}; desc=${rest#*|}
  before=$(kept)
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<EOF
begin;
$sql
\set mode check
\set confirm ''
\i $SQL
EOF
); code=$?
  [ $code -ne 0 ] && grep -q "$want" <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
    && ok "refuses with $desc, changing nothing" || bad "did not refuse with $desc (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
done
# Another function using an object of the migration.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<EOF
begin;
create function public.zz_uses_discover() returns text[] language sql as 'select social.discover_learned_topics(null)';
\set mode check
\set confirm ''
\i $SQL
EOF
); code=$?
[ $code -ne 0 ] && grep -q 'another function uses' <<<"$out" && [ "$(q "select to_regprocedure('public.zz_uses_discover()') is null")" = t ] \
  && ok "refuses while another function uses an object of the migration" || bad "did not refuse a dependent function (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

fns_before=$(fns)
before=$(kept)
feed_before=$(feed_md5)
list_before=$(switch_list)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && [ "$(feed_md5)" = "$feed_before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(feed_md5)" = "$m2_body_md5" ] \
  && [ "$(q "select has_function_privilege('authenticated', 'public.app_discover_feed(text, integer)', 'EXECUTE') and not has_function_privilege('anon', 'public.app_discover_feed(text, integer)', 'EXECUTE')
                and obj_description('public.app_discover_feed(text, integer)'::regprocedure, 'pg_proc') !~ 'discover_affinity'")" = t ] \
  && ok "app_discover_feed is exactly 20261231500000's again, for members only" || bad "app_discover_feed was not restored"
[ "$(q "select to_regprocedure('public.app_discover_settings()') is null and to_regprocedure('public.app_set_discover_personalised(boolean)') is null
          and to_regprocedure('public.app_reset_discover_learning()') is null and to_regprocedure('social.discover_inferable_topics()') is null
          and to_regprocedure('social.discover_learned_topics(uuid)') is null
          and not exists (select 1 from pg_attribute where attrelid = 'social.profile_details'::regclass and not attisdropped and attname like 'discover\_%')
          and (select pg_get_constraintdef(oid) !~ 'discover_setting' and pg_get_constraintdef(oid) ~ 'unrepost' from pg_constraint where conname = 'content_actions_action_check')")" = t ] \
  && ok "the member functions, helpers, columns and settings action name are removed" || bad "an object of 20261231900000 is still there"
list_after=$(switch_list)
[ "$(q "select not exists (select 1 from ops.feature_switches where feature = 'discover_affinity')")" = t ] && [[ "$list_before" == *discover_affinity* ]] \
  && [ "$list_after" = "$(sed "s/, 'discover_affinity'::text//" <<<"$list_before")" ] \
  && ok "the switch is removed and only its name left the switch list" || bad "the switch or the switch list was not restored: $list_after"
[ "$(fns)" = "$fns_before" ] && ok "the repost lift, empty reason, founder switch, rate limit and details functions are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231900000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
# One switch row fewer (discover_affinity); everything else kept.
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every post, save, repost, comment, profile detail, action and other switch is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration still recorded: its rollback check then passes (newest first).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231800000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-pilot-caps-config.sql; next_label='the pilot cap configuration'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231700000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-home-feed-reposts.sql; next_label='the Home reposts'
else
  next_sql=scripts/db/staging-rollback-viewer-counts-switch.sql; next_label='the viewer counts switch'
fi
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next_sql" 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "$next_label rollback check then passes" || bad "$next_label rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Discover affinity rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
