#!/usr/bin/env bash
# Tests the staging rollback of 20261231800000 (SP-UX-002 migration M5, the
# pilot cap configuration), scripts/db/staging-rollback-pilot-caps-config.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh after any newer migration is rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-pilot-caps-config.sql
PHRASE='REMOVE STAGING PILOT CAPS CONFIG'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  pilot caps config rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  pilot caps config rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231800000') and to_regclass('sim.rule_version_events') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# Refused inside a transaction that is rolled back (the history tables are append-only).
refuses_in_tx() { # label, setup sql, expected message
  local out code
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<EOF
begin;
$2
\set mode check
\set confirm ''
\i $SQL
EOF
); code=$?
  if [ $code -ne 0 ] && grep -q "$3" <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# The body (prosrc) a migration file wrote for a function, by its create line.
body_md5() { # file, function name as written
  python3 - "$1" "$2" <<'PY' | md5sum | cut -d' ' -f1
import re, sys
t = open(sys.argv[1]).read()
out = None
for m in re.finditer(r'create\s+(or\s+replace\s+)?function\s+' + re.escape(sys.argv[2]) + r'\s*\(', t, re.I):
    i = t.index('$$', m.start()); j = t.index('$$', i + 2); out = t[i + 2:j]
sys.stdout.write(out)
PY
}
fn_md5() { q "select md5(prosrc) from pg_proc where oid = '$1'::regprocedure"; }
M=supabase/migrations
declare -A orig=(
  ['sim.award(uuid, text, text, uuid, uuid)']="$(body_md5 $M/20261231300000_policy_acceptance_enforcement.sql sim.award)"
  ['sim.award_core(uuid, text, text, uuid, uuid)']="$(body_md5 $M/20261230000000_connection_progression.sql sim.award)"
  ['ops.set_economy_setting(text, text, boolean, text)']="$(body_md5 $M/20261230000000_connection_progression.sql ops.set_economy_setting)"
  ['public.app_connection_progress()']="$(body_md5 $M/20261230000000_connection_progression.sql public.app_connection_progress)"
  ['public.app_points_schedule()']="$(body_md5 $M/20261230000000_connection_progression.sql public.app_points_schedule)"
  ['public.app_boost_overview()']="$(body_md5 $M/20261231500000_ux_refinement.sql public.app_boost_overview)"
  ['public.app_unrepost(uuid)']="$(body_md5 $M/20261202000000_content.sql public.app_unrepost)"
)
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('sim.reverse(text, text)'::regprocedure, 'public.app_founder_close_month(date)'::regprocedure, 'public.app_repost(uuid)'::regprocedure, 'sim.connection_score(uuid)'::regprocedure, 'public.app_founder_hold_award(bigint, text)'::regprocedure, 'public.app_latest_award(uuid, text)'::regprocedure, 'public.app_founder_set_rewards(boolean, integer)'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.unrewarded), (select count(*) from sim.economy_events), (select count(*) from sim.connection_rules), (select count(*) from sim.award_hold_releases), (select row(paused, rule_version, unified_economy, original_posts_in_pool)::text from sim.reward_settings where id))"; }

[ "$(present)" = t ] || { bad "20261231800000 is not applied here"; echo "Pilot caps config rollback tests: $pass passed, $failed failed"; exit 1; }
[ "$(fn_md5 'sim.award_core(uuid, text, text, uuid, uuid)')" != "${orig['sim.award_core(uuid, text, text, uuid, uuid)']}" ] \
  && [ "$(fn_md5 'public.app_unrepost(uuid)')" != "${orig['public.app_unrepost(uuid)']}" ] \
  && ok "before: the award rules and the repost undo are 20261231800000's" || bad "before: the functions are not 20261231800000's"
before=$(kept)
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
refuses_in_tx "once a cap setting was changed" \
  "select ops.set_economy_setting('rollback-test', 'aggregate_caps_enforced', false, 'rollback test');" "cap setting was changed"
refuses_in_tx "once the active rule version was changed" \
  "insert into sim.point_rules select (jsonb_populate_record(null::sim.point_rules, to_jsonb(r) || '{\"version\": \"rb-t1\"}')).* from sim.point_rules r where r.version = 'gam2-v1';
   insert into sim.connection_rules select (jsonb_populate_record(null::sim.connection_rules, to_jsonb(c) || '{\"version\": \"rb-t1\"}')).* from sim.connection_rules c where c.version = 'gam2-v1';
   insert into sim.connection_levels select (jsonb_populate_record(null::sim.connection_levels, to_jsonb(l) || '{\"version\": \"rb-t1\"}')).* from sim.connection_levels l where l.version = 'gam2-v1';
   select ops.set_rule_version('rollback-test', 'rb-t1', 'rollback test');" "active rule version was changed"
refuses_in_tx "while a rule version reverses reposts" \
  "insert into sim.connection_rules select (jsonb_populate_record(null::sim.connection_rules, to_jsonb(c) || '{\"version\": \"rb-t2\", \"repost_undo_reverses\": true}')).* from sim.connection_rules c where c.version = 'gam2-v1';" \
  "reverses reposts"
refuses_in_tx "once an exclusion recorded its would-be points" \
  "insert into auth.users (id, email) values ('00000000-0000-4000-8000-0b4700fb0001', 'pilot-caps-rollback@example.test');
   insert into sim.unrewarded (source_key, member_id, action, reason, rule_version, points)
   values ('rollback-test', '00000000-0000-4000-8000-0b4700fb0001', 'save', 'creator_daily_limit', 'gam2-v1', 10);" \
  "would-be points"

fns_before=$(fns)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] \
  && [ "$(fn_md5 'sim.award_core(uuid, text, text, uuid, uuid)')" != "${orig['sim.award_core(uuid, text, text, uuid, uuid)']}" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
restored=1
for f in "${!orig[@]}"; do
  if [ "$(fn_md5 "$f")" != "${orig[$f]}" ]; then bad "$f is not the earlier body"; restored=0; fi
done
[ $restored = 1 ] && ok "sim.award, sim.award_core, ops.set_economy_setting, the three member reads and app_unrepost are exactly as their earlier migrations wrote them"
[ "$(q "select has_function_privilege('authenticated', 'public.app_boost_overview()', 'EXECUTE') and not has_function_privilege('anon', 'public.app_boost_overview()', 'EXECUTE')
          and has_function_privilege('authenticated', 'public.app_unrepost(uuid)', 'EXECUTE') and not has_function_privilege('anon', 'public.app_unrepost(uuid)', 'EXECUTE')
          and has_function_privilege('authenticated', 'public.app_connection_progress()', 'EXECUTE') and has_function_privilege('authenticated', 'public.app_points_schedule()', 'EXECUTE')
          and not has_function_privilege('authenticated', 'sim.award(uuid, text, text, uuid, uuid)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'sim.award_core(uuid, text, text, uuid, uuid)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'ops.set_economy_setting(text, text, boolean, text)', 'EXECUTE')
          and obj_description('sim.award(uuid, text, text, uuid, uuid)'::regprocedure, 'pg_proc') !~ '20261231800000'
          and obj_description('public.app_unrepost(uuid)'::regprocedure, 'pg_proc') = 'Undoes the member''s repost. Does nothing if there was none.'")" = t ] \
  && ok "their privileges and comments are as before" || bad "privileges or comments were not restored"
[ "$(q "select to_regclass('sim.rule_version_events') is null
          and to_regprocedure('ops.set_rule_version(text, text, text)') is null and to_regprocedure('sim.reverse_repost(uuid, uuid)') is null
          and to_regprocedure('sim.pilot_shadow(timestamp with time zone, timestamp with time zone)') is null
          and to_regprocedure('sim.reward_settings_cap_mode_guard()') is null and to_regprocedure('sim.cap_enforced_at(text, timestamp with time zone)') is null
          and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                          and p.proname in ('app_founder_pilot_caps', 'app_founder_creator_cap', 'app_founder_pilot_concentration', 'app_founder_time_to_qualify',
                                            'app_founder_engagement_vs_issuance', 'app_founder_cohort_trends', 'app_founder_pilot_patterns', 'app_founder_pilot_operations'))
          and not exists (select 1 from information_schema.columns where (table_schema, table_name, column_name) in
                          (('sim', 'reward_settings', 'aggregate_caps_enforced'), ('sim', 'reward_settings', 'creator_cap_enforced'),
                           ('sim', 'unrewarded', 'points'), ('sim', 'connection_rules', 'repost_undo_reverses')))
          and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'economy_events_setting_check')
              = 'CHECK ((setting = ANY (ARRAY[''unified_economy''::text, ''original_posts_in_pool''::text])))'")" = t ] \
  && ok "the settings, columns, guard, setter, history table, reversal and founder reads are removed; the setting list is 20261230000000's" \
  || bad "an object of 20261231800000 is still there, or the setting list was not restored"
[ "$(fns)" = "$fns_before" ] && ok "the reversal, close, repost, score, hold, latest award and pause functions are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231800000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
[ "$(kept)" = "$before" ] && ok "every award, exclusion, setting change, rule version and hold release is kept" || bad "rows changed: $before then $(kept)"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration still recorded: its rollback check then passes (newest first).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231700000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-home-feed-reposts.sql; next_label='the Home reposts'
else
  next_sql=scripts/db/staging-rollback-viewer-counts-switch.sql; next_label='the viewer counts switch'
fi
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next_sql" 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "$next_label rollback check then passes" || bad "$next_label rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Pilot caps config rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
