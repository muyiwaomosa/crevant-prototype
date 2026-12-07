#!/usr/bin/env bash
# TEST ONLY (throwaway databases). 20270124300000: a qualified referral is decided at
# most once, using two real database sessions.
#   1. The founder's decision in progress (holding the per-award lock) makes the
#      automatic confirmation wait; it then finds the referral decided and writes nothing.
#   2. Two reconciliations at once: one confirms, the other waits for it and
#      confirms nothing.
# Run by scripts/db/test.sh after the local tests. Creates its own accounts
# (committed, throwaway database), turns referral_auto_confirm on for the race and
# off again, and leaves no referral pending.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;;
esac
PSQL=(psql "$DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1)
R=00000000-0000-4000-8000-0c79000000a4
J1=00000000-0000-4000-8000-0c79000000b1
J2=00000000-0000-4000-8000-0c79000000b2
F=00000000-0000-4000-8000-0c79000000f1

"${PSQL[@]}" >/dev/null <<SQL
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('$R', 'rfc-r@example.test', now(), '{}'), ('$J1', 'rfc-j1@example.test', now(), '{}'), ('$J2', 'rfc-j2@example.test', now(), '{}'),
  ('$F', 'rfc-f@example.test', now(), '{}');
reset role;
select ops.grant_member_access(x, 'fan', 'rfc-test') from unnest(array['$R', '$J1', '$J2']::uuid[]) x;
insert into ops.age_attestations (user_id, wording_version, source) select x, 'adult-v1', 'test' from unnest(array['$R', '$J1', '$J2']::uuid[]) x
on conflict do nothing;
insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at)
select x, 'referral', '$R', 'fan', now() from unnest(array['$J1', '$J2']::uuid[]) x;
SQL
# Each award is written while the switch is off (so it waits), as sim.referral_award writes it.
award() { "${PSQL[@]}" -c "select sim.referral_award('$R', 'qualified_referral', 'referral:$1', null)" >/dev/null
          "${PSQL[@]}" -c "select id from sim.points_ledger where source_key = 'referral:$1' and reverses is null"; }
decisions() { "${PSQL[@]}" -c "select coalesce(string_agg(status || '@' || split_part(source_key, ':', 3), ',' order by id), '') from sim.points_ledger where reverses = $1 and status in ('approved', 'rejected')"; }
policies_none() { "${PSQL[@]}" -c "select count(*) = 0 from ops.policy_requirements"; }
[ "$(policies_none)" = t ] || "${PSQL[@]}" -c "select ops.set_policy_requirements('founder', null, null, null, null, 'rfc test: none required')" >/dev/null
"${PSQL[@]}" -c "update sim.reward_settings set paused = false where id" >/dev/null
A1=$(award "$J1"); A2=$(award "$J2")
[ -n "$A1" ] && [ -n "$A2" ] || { echo "FAIL: referral auto confirm race: setup (awards '$A1', '$A2')" >&2; exit 1; }
"${PSQL[@]}" -c "update ops.feature_switches set enabled = true where feature = 'referral_auto_confirm'" >/dev/null

# 1. The founder's decision first (rejecting, holding the lock): the automatic confirmation waits, then decides nothing.
"${PSQL[@]}" >/dev/null <<SQL &
begin;
select sim.review_referral($A1, false, '$F');
select pg_sleep(2);
commit;
SQL
pid=$!
sleep 0.5
start=$(date +%s%N)
got=$("${PSQL[@]}" -c "select sim.referral_auto_confirm($A1, 'auto')")
waited=$(( ($(date +%s%N) - start) >= 1000000000 ))
wait "$pid"
if [ "$got" = already_decided ] && [ "$waited" = 1 ] && [ "$(decisions "$A1")" = "rejected@$F" ]; then
  echo "PASS: referral auto confirm race: the automatic confirmation waits for the founder's decision in progress, then decides nothing"
else
  echo "FAIL: referral auto confirm race: answer '$got', waited '$waited', decisions '$(decisions "$A1")'" >&2; exit 1
fi

# 2. Two reconciliations at once: exactly one confirms the referral.
OUT=$(mktemp)
"${PSQL[@]}" > "$OUT" <<SQL &
begin;
select ops.reconcile_referral_auto_confirm('race-test', 'rfc test: first') ->> 'confirmed_awards';
select pg_sleep(2);
commit;
SQL
pid=$!
sleep 0.5
second=$("${PSQL[@]}" -c "select ops.reconcile_referral_auto_confirm('race-test', 'rfc test: second') ->> 'confirmed_awards'")
wait "$pid"
first=$(head -1 "$OUT"); rm -f "$OUT"
if grep -qw "$A2" <<<"$first" && ! grep -qw "$A2" <<<"$second" && [ "$(decisions "$A2")" = "approved@system" ]; then
  echo "PASS: referral auto confirm race: two reconciliations at once confirm the referral once"
else
  echo "FAIL: referral auto confirm race: first '$first', second '$second', decisions '$(decisions "$A2")'" >&2; exit 1
fi
"${PSQL[@]}" -c "update ops.feature_switches set enabled = false where feature = 'referral_auto_confirm'" >/dev/null
