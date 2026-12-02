#!/usr/bin/env bash
# TEST ONLY (throwaway databases). SP-UX-002 M5 (20261231800000): undoing a
# repost and a month close never both act on one award, using two real
# database sessions. The undo takes the close lock shared and the close takes
# it exclusively, so:
#   1. a close holding its lock makes an undo wait; the undo then finds the
#      award settled and writes nothing (settled points are never clawed back);
#   2. an undo holding the lock makes a close wait; the close then finds the
#      award reversed and out of the pool, and settles nothing for it.
# The close's settling statement is run exactly as app_founder_close_month
# writes it (one settled row per award in the pool), under its lock.
# Run by scripts/db/test.sh after supabase/tests-local/470_pilot_caps.sql,
# which creates members ...0e02 and ...0e03 and creator C's posts. A test-only
# rule version with repost_undo_reverses is made active for the race and
# gam2-v1 is made active again afterwards (with the unified economy off again).
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;;
esac
PSQL=(psql "$DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1)
R2=00000000-0000-4000-8000-0b4700000e02
R3=00000000-0000-4000-8000-0b4700000e03
P2=00000000-0000-4000-8000-0b470100001f
P3=00000000-0000-4000-8000-0b4701000020

as_member() { # member, sql: runs in one transaction as the member
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', '{"sub":"$1","role":"authenticated"}', true) \\gset ignored_
set local role authenticated;
$2
commit;
SQL
}
# The close's settling statement (app_founder_close_month, 20261230000000), under its exclusive lock.
close_sql() { # member, month offset, extra sql before commit
  cat <<SQL
begin;
select pg_advisory_xact_lock(hashtextextended('splitpost:sim_close', 0)) \\gset ignored_
insert into sim.settlements (month, pool_cents, points, closed_by) values (date_trunc('month', now() - interval '$2 months')::date, 100, 5, 'founder:race-test');
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id, economy)
select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, (select max(id) from sim.settlements), l.economy
from sim.points_ledger l
where l.redeemable and l.reverses is null and sim.in_pool(l.id) and l.member_id = '$1';
$3
commit;
SQL
}
award() { "${PSQL[@]}" -c "select id from sim.points_ledger where source_key = 'repost:$1:$2' and reverses is null"; }

"${PSQL[@]}" >/dev/null <<'SQL'
insert into sim.point_rules select (jsonb_populate_record(null::sim.point_rules, to_jsonb(r) || '{"version": "race-t1"}')).* from sim.point_rules r where r.version = 'gam2-v1';
insert into sim.connection_rules select (jsonb_populate_record(null::sim.connection_rules, to_jsonb(c) || '{"version": "race-t1", "repost_undo_reverses": true}')).*
from sim.connection_rules c where c.version = 'gam2-v1';
insert into sim.connection_levels select (jsonb_populate_record(null::sim.connection_levels, to_jsonb(l) || '{"version": "race-t1"}')).* from sim.connection_levels l where l.version = 'gam2-v1';
select ops.set_rule_version('race-test', 'race-t1', 'Repost undo and close race test (throwaway database)');
select ops.set_economy_setting('race-test', 'unified_economy', true, 'Repost undo and close race test (throwaway database)');
SQL
as_member "$R2" "select public.app_repost('$P2');" >/dev/null
as_member "$R3" "select public.app_repost('$P3');" >/dev/null
A2=$(award "$R2" "$P2"); A3=$(award "$R3" "$P3")
[ -n "$A2" ] && [ -n "$A3" ] || { echo "FAIL: repost undo race: setup (awards '$A2', '$A3')" >&2; exit 1; }

# 1. The close first: the undo waits, then finds the award settled.
"${PSQL[@]}" < <(close_sql "$R2" 7 "select pg_sleep(2);") >/dev/null &
pid=$!
sleep 0.5
start=$(date +%s%N)
as_member "$R2" "select public.app_unrepost('$P2');" >/dev/null
waited=$(( ($(date +%s%N) - start) >= 1000000000 ))
wait "$pid"
res=$("${PSQL[@]}" -c "select sim.award_state($A2) || ':' || (select count(*) from sim.points_ledger where reverses = $A2 and status = 'reversal')")
if [ "$res" = "settled:0" ] && [ "$waited" = 1 ]; then
  echo "PASS: repost undo during a month close waits for it, then finds the award settled and reverses nothing"
else
  echo "FAIL: repost undo during a close: state and reversals '$res', waited '$waited'" >&2; exit 1
fi

# 2. The undo first: the close waits, then finds the award reversed and settles nothing for it.
as_member "$R3" "select public.app_unrepost('$P3'); select pg_sleep(2);" >/dev/null &
pid=$!
sleep 0.5
start=$(date +%s%N)
"${PSQL[@]}" < <(close_sql "$R3" 8 "") >/dev/null
waited=$(( ($(date +%s%N) - start) >= 1000000000 ))
wait "$pid"
res=$("${PSQL[@]}" -c "select sim.award_state($A3) || ':' || (select count(*) from sim.points_ledger where reverses = $A3 and status = 'settled')")
if [ "$res" = "reversal:0" ] && [ "$waited" = 1 ]; then
  echo "PASS: a month close during a repost undo waits for it, then finds the award reversed and settles nothing for it"
else
  echo "FAIL: close during a repost undo: state and settled rows '$res', waited '$waited'" >&2; exit 1
fi

"${PSQL[@]}" >/dev/null <<'SQL'
select ops.set_economy_setting('race-test', 'unified_economy', false, 'Repost undo and close race test done');
select ops.set_rule_version('race-test', 'gam2-v1', 'Repost undo and close race test done');
SQL
