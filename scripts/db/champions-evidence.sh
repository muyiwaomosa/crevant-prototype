#!/usr/bin/env bash
# TEST ONLY (local throwaway database; never Staging or Production, no Supabase cloud). SP-UX-002 v1.3 S7
# Community Champions evidence: builds a fresh local database with every migration, opens it for test members the
# way the local test suite does (supabase/tests-local/005 and 006), seeds synthetic test members only
# (champions-evidence-seed.sql: "Test Champion 01" ...), runs sim.champions_refresh and prints one PASS/FAIL line
# per check (champions-evidence-checks.sql): populated week, month and all-time rankings; only opted-in members;
# contiguous positions; immediate opt-out and opt-back-in on the next call with no refresh; a held week excluded
# until released; display name, position and points only; Cache-Control: no-store.
#
# The database is left seeded (checks roll back) for scripts/e2e/champions-evidence.sh.
#   CHAMPIONS_EVIDENCE_PG   server URL without database (default postgresql://postgres:postgres@127.0.0.1:5433)
#   CHAMPIONS_EVIDENCE_DB   database name (default champions_evidence; dropped and recreated)
set -euo pipefail
cd "$(dirname "$0")/../.."
SERVER="${CHAMPIONS_EVIDENCE_PG:-postgresql://postgres:postgres@127.0.0.1:5433}"
DB="${CHAMPIONS_EVIDENCE_DB:-champions_evidence}"
case "$SERVER" in
  postgresql://*@127.0.0.1:*|postgresql://*@localhost:*) ;;
  *) echo "Refusing: CHAMPIONS_EVIDENCE_PG must be a local server (127.0.0.1 or localhost)." >&2; exit 1 ;;
esac
case "$SERVER" in *supabase.co*|*supabase.com*|*pooler*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;; esac
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Bad database name" >&2; exit 1; }

URL="$SERVER/$DB"
P=(psql "$URL" -X -q -v ON_ERROR_STOP=1)
log=$(mktemp); trap 'rm -f "$log"' EXIT

psql "$SERVER/postgres" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
"${P[@]}" -f supabase/tests-local/before-migrations.sql >/dev/null
for f in supabase/migrations/*.sql; do
  h="supabase/tests-local/before/$(basename "$f" | cut -d_ -f1).sql"
  if [ -f "$h" ]; then "${P[@]}" -f "$h" >/dev/null; fi
  "${P[@]}" -f "$f" >/dev/null 2>"$log" || { echo "FAIL  migration $f"; head "$log"; exit 1; }
done
echo "PASS  fresh local database $DB with $(ls supabase/migrations/*.sql | wc -l) migrations"

# The local test suite's own setup (opens the launch gate, records test adult confirmations): never run elsewhere.
"${P[@]}" -f supabase/tests-local/005_launch_gate_open_for_tests.sql >/dev/null 2>&1
"${P[@]}" -f supabase/tests-local/006_adult_attestation_for_tests.sql >/dev/null 2>&1
"${P[@]}" -f scripts/db/champions-evidence-seed.sql >/dev/null 2>"$log" || { echo "FAIL  seed"; cat "$log"; exit 1; }
echo "PASS  seeded synthetic test members (Test Champion 01..10, Test No Preference, Test Opted Out, Test Held Week, Test Founder) and ran sim.champions_refresh"

out=$("${P[@]}" -f scripts/db/champions-evidence-checks.sql 2>&1) || { echo "$out"; echo "FAIL  checks did not complete"; exit 1; }
echo "$out" | grep -E '^(PASS|FAIL)  '
fails=$(echo "$out" | grep -c '^FAIL  ' || true)
passes=$(echo "$out" | grep -c '^PASS  ' || true)
if [ "$fails" -ne 0 ] || [ "$passes" -lt 30 ]; then echo "RESULT: FAIL ($fails failed, $passes passed)"; exit 1; fi
echo "RESULT: PASS ($passes database checks)"
