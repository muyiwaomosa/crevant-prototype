#!/usr/bin/env bash
# Tests the staging rollback of 20270104200000 (SP-MVP-EXT-001 stream A
# foundations, the creator profile store behind the creator_profiles switch),
# scripts/db/staging-rollback-creator-profile-store.sql, against a LOCAL
# Supabase database. Local only. Called by scripts/db/rollback-test.sh,
# newest migration first.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-creator-profile-store.sql
PHRASE='REMOVE STAGING CREATOR PROFILE STORE'
V=20270104200000
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  creator profile store rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  creator profile store rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '$V') and exists (select 1 from ops.feature_switches where feature = 'creator_profiles') and to_regprocedure('public.app_my_creator_profile()') is not null and to_regclass('social.creator_background') is not null"; }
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
kept() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.creator_topics), (select count(*) from social.content_actions),
                                (select count(*) from ops.feature_switch_events),
                                (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'creator_profiles'),
                                (select count(*) from ops.feature_switches))"; }
list() { q "select pg_get_constraintdef(oid) from pg_constraint where conname = '$1'"; }
NEWMEMBER="insert into auth.users (id, email) values ('00000000-0000-4000-8000-0e0200000099', 'cp-rollback@example.test');
insert into public.profiles (id) values ('00000000-0000-4000-8000-0e0200000099') on conflict do nothing;"

[ "$(present)" = t ] || { bad "$V is not applied here"; echo "Creator profile store rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270199000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270199000000'" >/dev/null
q "update ops.feature_switches set enabled = true where feature = 'creator_profiles'" >/dev/null
refuses "while creator profiles are switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'creator_profiles'" >/dev/null
refuses_with "a recorded switch change" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('creator_profiles', false, 'rollback test', 'test');" "switch was changed"
refuses_with "a stored creator profile" "$NEWMEMBER insert into social.creator_profile_settings (user_id) values ('00000000-0000-4000-8000-0e0200000099');" "creator profiles or their changes"
refuses_with "a stored background" "$NEWMEMBER insert into social.creator_background (user_id, background_type) values ('00000000-0000-4000-8000-0e0200000099', 'bkg.professional');" "creator profiles or their changes"
refuses_with "a recorded profile change" "$NEWMEMBER insert into social.content_actions (member_id, action) values ('00000000-0000-4000-8000-0e0200000099', 'creator_profile');" "creator profiles or their changes"
refuses_with "another function using the store" "create function public.zz_uses_creator_profile() returns bigint language sql as 'select count(*) from social.creator_purposes';" "another function uses"

before=$(kept)
switches_before=$(list feature_switches_feature_check)
actions_before=$(list content_actions_action_check)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regprocedure('public.app_my_creator_profile()') is null and to_regprocedure('public.app_set_creator_profile(jsonb)') is null
          and to_regprocedure('public.app_clear_creator_profile()') is null and to_regprocedure('public.app_creator_profile(uuid)') is null
          and to_regprocedure('taxonomy.creator_profile_view(uuid, boolean)') is null
          and to_regclass('social.creator_purposes') is null and to_regclass('social.creator_subjects') is null and to_regclass('social.creator_outcomes') is null
          and to_regclass('social.creator_background') is null and to_regclass('social.creator_profile_settings') is null
          and to_regclass('social.creator_topics') is not null and to_regclass('taxonomy.nodes') is not null")" = t ] \
  && ok "the member functions, the view helper and the five tables are removed; social.creator_topics and the taxonomy stay" || bad "an object of $V is still there, or too much was removed"
[ "$(list feature_switches_feature_check)" = "$(sed "s/, 'creator_profiles'::text//" <<<"$switches_before")" ] && [[ "$switches_before" == *creator_profiles* ]] \
  && [ "$(list content_actions_action_check)" = "$(sed "s/, 'creator_profile'::text//" <<<"$actions_before")" ] && [[ "$actions_before" == *creator_profile* ]] \
  && ok "only creator_profiles left the switch list and only creator_profile the content action names" || bad "a list was not narrowed as expected: $(list feature_switches_feature_check)"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '$V'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every member, creator topic, action and other switch is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-focus-store.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the member focus store rollback check then passes" || bad "the member focus store rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Creator profile store rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
