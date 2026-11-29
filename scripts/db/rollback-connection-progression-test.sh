#!/usr/bin/env bash
# Tests the staging rollback of 20261230000000 (SP-GAM-002/003, the
# connection economy), scripts/db/staging-rollback-connection-progression.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh first (it is the newest migration).
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-connection-progression.sql
PHRASE='REMOVE STAGING CONNECTION PROGRESSION'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  connection progression rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  connection progression rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261230000000') and to_regclass('sim.connection_rules') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# sim.award's body as 20261214000000 wrote it.
want_award=$(awk 's==0 && /^create or replace function sim.award\(/{s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' supabase/migrations/20261214000000_release_hardening.sql | md5sum | cut -d' ' -f1)
award_md5() { q "select md5(btrim(prosrc, E'\n') || E'\n') from pg_proc where oid = 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure"; }
# sim.outstanding and the month close as 20261205000000 wrote them.
want_out=$(awk 's==0 && /^create function sim.outstanding\(\)/{s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' supabase/migrations/20261205000000_rewards.sql | md5sum | cut -d' ' -f1)
want_close=$(awk 's==0 && /^create function public.app_founder_close_month\(/{s=1} s==1 && /^as \$\$$/{s=2; next} s==2 && /^\$\$;$/{exit} s==2{print}' supabase/migrations/20261205000000_rewards.sql | md5sum | cut -d' ' -f1)
fn_md5() { q "select md5(btrim(prosrc, E'\n') || E'\n') from pg_proc where oid = '$1'::regprocedure"; }

[ "$(present)" = t ] || { bad "20261230000000 is not applied here"; echo "Connection progression rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20991231000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20991231000000'" >/dev/null
# Ledger history written under gam2-v1 is never discarded.
q "insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key) values (null, 'like', 1, false, 'recognized', 'gam2-v1', 'rollback-test:like')" >/dev/null
refuses "while a gam2-v1 award exists" "apply" "$PHRASE" "rows were recorded under 20261230000000"
q "begin; alter table sim.points_ledger disable trigger points_ledger_append_only; delete from sim.points_ledger where source_key = 'rollback-test:like'; alter table sim.points_ledger enable trigger points_ledger_append_only; commit;" >/dev/null
# A recorded economy setting change is never discarded.
q "select ops.set_economy_setting('rollbacktest', 'unified_economy', false, 'rollback test')" >/dev/null
refuses "while an economy setting change is recorded" "apply" "$PHRASE" "rows were recorded under 20261230000000"
q "begin; alter table sim.economy_events disable trigger economy_events_append_only; delete from sim.economy_events where actor = 'rollbacktest'; alter table sim.economy_events enable trigger economy_events_append_only; commit;" >/dev/null
# A recorded change of the profile_scores switch is never discarded.
q "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('profile_scores', false, 'rollback test', 'rollback-test')" >/dev/null
refuses "while the profile_scores switch was changed" "apply" "$PHRASE" "profile_scores switch was changed"
q "begin; alter table ops.feature_switch_events disable trigger user; delete from ops.feature_switch_events where changed_by = 'rollback-test'; alter table ops.feature_switch_events enable trigger user; commit;" >/dev/null

kept() { q "select concat_ws('|', (select count(*) from sim.points_ledger), (select coalesce(sum(points), 0) from sim.points_ledger),
                               (select string_agg(version || action || points || redeemable || coalesce(daily_cap, 0), ',' order by version, action) from sim.point_rules where version <> 'gam2-v1'),
                               (select count(*) from social.posts), (select count(*) from social.likes), (select count(*) from ops.feature_switches))"; }
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
left=$(q "select (to_regclass('sim.connection_rules') is not null or to_regclass('sim.connection_levels') is not null)::int
             + (to_regprocedure('public.app_connection_progress()') is not null or to_regprocedure('public.app_points_schedule()') is not null
                or to_regprocedure('public.app_latest_award(uuid, text)') is not null or to_regprocedure('public.app_member_connection(uuid)') is not null
                or to_regprocedure('public.app_my_referral_journey()') is not null or to_regprocedure('public.app_founder_connection_overview()') is not null)::int * 10
             + (to_regprocedure('sim.capture_connection()') is not null or to_regprocedure('sim.referral_recognition()') is not null
                or to_regprocedure('sim.connection_score(uuid)') is not null or to_regprocedure('sim.day_start(text)') is not null
                or to_regprocedure('sim.in_pool(bigint)') is not null or to_regprocedure('ops.set_economy_setting(text, text, boolean, text)') is not null
                or to_regclass('sim.unrewarded') is not null or to_regclass('sim.video_sessions') is not null or to_regclass('sim.share_links') is not null
                or to_regclass('sim.points_ledger_settled_once') is not null
                or exists (select 1 from pg_trigger where tgname in ('rewards_likes', 'rewards_posts', 'rewards_referral_recognition', 'rewards_comment_duplicates',
                                                                      'rewards_share_verification', 'rewards_connection_qualification')))::int * 100
             + (exists (select 1 from information_schema.columns where table_schema = 'sim'
                        and column_name in ('clique', 'economy', 'clique_points', 'label', 'display_order', 'unified_economy', 'original_posts_in_pool', 'basis')
                        and table_name in ('points_ledger', 'point_rules', 'reward_settings', 'qualifications')))::int * 1000
             + (exists (select 1 from sim.point_rules where version = 'gam2-v1') or exists (select 1 from ops.feature_switches where feature = 'profile_scores'))::int * 10000
             + ((select rule_version from sim.reward_settings where id) <> 'd6-v1')::int * 100000
             + (select count(*) from supabase_migrations.schema_migrations where version = '20261230000000')::int * 1000000")
[ "$left" = 0 ] && ok "apply removed the functions, capture, rules, settings, levels, columns, switch and record; d6-v1 is in force" || bad "left behind (code $left)"
[ "$(award_md5)" = "$want_award" ] && ok "sim.award is exactly as 20261214000000 wrote it" || bad "sim.award differs from 20261214000000"
[ "$(fn_md5 'sim.outstanding()')" = "$want_out" ] && [ "$(fn_md5 'public.app_founder_close_month(date)')" = "$want_close" ] \
  && ok "sim.outstanding and the month close are exactly as 20261205000000 wrote them" || bad "sim.outstanding or the month close differ from 20261205000000"
after=$(kept)
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every ledger row, earlier rule, post and like is kept (one switch removed)" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the policy acceptance rollback check then passes" || bad "policy acceptance rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Connection progression rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
