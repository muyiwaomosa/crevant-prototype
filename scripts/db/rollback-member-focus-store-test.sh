#!/usr/bin/env bash
# Tests the staging rollback of 20270104100000 (SP-MVP-EXT-001 stream A
# foundations, the private member focus store behind the focus_areas switch),
# scripts/db/staging-rollback-member-focus-store.sql, against a LOCAL
# Supabase database. Local only. Called by scripts/db/rollback-test.sh,
# newest migration first.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-member-focus-store.sql
PHRASE='REMOVE STAGING MEMBER FOCUS STORE'
V=20270104100000
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  member focus store rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  member focus store rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '$V') and exists (select 1 from ops.feature_switches where feature = 'focus_areas') and to_regprocedure('public.app_my_focus()') is not null and to_regclass('focus.member_selections') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# Refused inside a transaction that sets something up first (rolled back with it).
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
kept() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.content_actions), (select count(*) from ops.deletion_register),
                                (select count(*) from ops.feature_switch_events),
                                (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'focus_areas'),
                                (select count(*) from ops.feature_switches))"; }
list() { q "select pg_get_constraintdef(oid) from pg_constraint where conname = '$1'"; }
NEWMEMBER="insert into auth.users (id, email) values ('00000000-0000-4000-8000-0e0100000099', 'focus-rollback@example.test');
insert into public.profiles (id) values ('00000000-0000-4000-8000-0e0100000099') on conflict do nothing;"

[ "$(present)" = t ] || { bad "$V is not applied here"; echo "Member focus store rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270199000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270199000000'" >/dev/null
q "update ops.feature_switches set enabled = true where feature = 'focus_areas'" >/dev/null
refuses "while focus areas are switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'focus_areas'" >/dev/null
refuses_with "a recorded switch change" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('focus_areas', false, 'rollback test', 'test');" "switch was changed"
refuses_with "a stored focus area" "$NEWMEMBER insert into focus.member_selections (member_id, node_id, kind, dimension_id) values ('00000000-0000-4000-8000-0e0100000099', 'dim.career', 'dimension', 'dim.career');" "focus answers"
refuses_with "a stored intent" "$NEWMEMBER insert into focus.member_intents (member_id, intent_id) values ('00000000-0000-4000-8000-0e0100000099', 'itn.learn_grow');" "focus answers"
refuses_with "a stored consent" "$NEWMEMBER insert into focus.member_consents (member_id, dimension_id, consent_text_id) values ('00000000-0000-4000-8000-0e0100000099', 'dim.health', 'focus-consent-v1');" "focus answers"
refuses_with "a recorded pause" "$NEWMEMBER insert into focus.member_settings (member_id, personalisation_paused) values ('00000000-0000-4000-8000-0e0100000099', false);" "focus answers"
refuses_with "a recorded focus change" "$NEWMEMBER insert into social.content_actions (member_id, action) values ('00000000-0000-4000-8000-0e0100000099', 'focus_setting');" "focus answers"
refuses_with "a focus deletion register row" "insert into ops.deletion_register (kind, target_id, event) values ('focus_areas', '00000000-0000-4000-8000-0e0100000099', 'changed');" "focus answers"
refuses_with "another function reading the store" "create function public.zz_ads_reads_focus() returns bigint language sql as 'select count(*) from focus.member_selections';" "another function uses"

before=$(kept)
switches_before=$(list feature_switches_feature_check)
actions_before=$(list content_actions_action_check)
kinds_before=$(list deletion_register_kind_check)
changes_before=$(list deletion_register_event_check)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regprocedure('public.app_my_focus()') is null and to_regprocedure('public.app_set_focus_areas(jsonb)') is null
          and to_regprocedure('public.app_set_focus_intents(text[])') is null and to_regprocedure('public.app_remove_focus_area(text)') is null
          and to_regprocedure('public.app_grant_focus_consent(text, text)') is null and to_regprocedure('public.app_withdraw_focus_consent(text)') is null
          and to_regprocedure('public.app_clear_my_focus()') is null and to_regprocedure('public.app_set_focus_paused(boolean)') is null
          and to_regprocedure('ops.reapply_focus_deletions(jsonb, timestamptz)') is null
          and not exists (select 1 from pg_namespace where nspname = 'focus')
          and to_regprocedure('ops.reapply_deletions(jsonb, timestamptz)') is not null and to_regclass('taxonomy.nodes') is not null")" = t ] \
  && ok "the member functions, the restore function and the focus schema are removed; ops.reapply_deletions and the taxonomy stay" || bad "an object of $V is still there, or too much was removed"
[ "$(list feature_switches_feature_check)" = "$(sed "s/, 'focus_areas'::text//" <<<"$switches_before")" ] && [[ "$switches_before" == *focus_areas* ]] \
  && [ "$(list content_actions_action_check)" = "$(sed "s/, 'focus_setting'::text//" <<<"$actions_before")" ] && [[ "$actions_before" == *focus_setting* ]] \
  && [ "$(list deletion_register_kind_check)" = "$(sed "s/, 'focus_areas'::text//" <<<"$kinds_before")" ] && [[ "$kinds_before" == *focus_areas* ]] \
  && [ "$(list deletion_register_event_check)" = "$(sed "s/, 'changed'::text//" <<<"$changes_before")" ] && [[ "$changes_before" == *changed* ]] \
  && ok "only focus_areas left the switch list and the register kinds, only focus_setting the content action names, only changed the register changes" || bad "a list was not narrowed as expected"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '$V'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every member, action, deletion register row and other switch is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-taxonomy-foundation.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the taxonomy foundation rollback check then passes" || bad "the taxonomy foundation rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Member focus store rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
