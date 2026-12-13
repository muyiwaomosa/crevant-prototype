#!/usr/bin/env bash
# TEST ONLY (local throwaway database; never Staging or Production, no Supabase cloud). PTS-2 video attention evidence:
# builds a fresh local database with every migration, opens it for test members the way the local test suite does
# (supabase/tests-local/005 and 006), and seeds one synthetic creator with one 12-second video post and one synthetic
# viewer (video-attention-evidence-seed.sql). Used by scripts/e2e/video-attention-evidence.sh.
#   VIDEO_EVIDENCE_PG   server URL without database (default postgresql://postgres:postgres@127.0.0.1:5433)
#   VIDEO_EVIDENCE_DB   database name (default video_attention_evidence; dropped and recreated)
set -euo pipefail
cd "$(dirname "$0")/../.."
SERVER="${VIDEO_EVIDENCE_PG:-postgresql://postgres:postgres@127.0.0.1:5433}"
DB="${VIDEO_EVIDENCE_DB:-video_attention_evidence}"
case "$SERVER" in
  postgresql://*@127.0.0.1:*|postgresql://*@localhost:*) ;;
  *) echo "Refusing: VIDEO_EVIDENCE_PG must be a local server (127.0.0.1 or localhost)." >&2; exit 1 ;;
esac
case "$SERVER" in *supabase.co*|*supabase.com*|*pooler*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;; esac
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Bad database name" >&2; exit 1; }

URL="$SERVER/$DB"
P=(psql "$URL" -X -q -v ON_ERROR_STOP=1)
log=$(mktemp); trap 'rm -f "$log"' EXIT

psql "$SERVER/postgres" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
"${P[@]}" -f supabase/tests-local/before-migrations.sql >/dev/null
for f in supabase/migrations/*.sql; do
  h="supabase/tests-local/before/$(basename "$f" | cut -d_ -f1).sql"
  if [ -f "$h" ]; then "${P[@]}" -f "$h" >/dev/null; fi
  "${P[@]}" -f "$f" >/dev/null 2>"$log" || { echo "FAIL  migration $f"; head "$log"; exit 1; }
done
echo "PASS  fresh local database $DB with $(ls supabase/migrations/*.sql | wc -l) migrations"
"${P[@]}" -f supabase/tests-local/005_launch_gate_open_for_tests.sql >/dev/null 2>&1
"${P[@]}" -f supabase/tests-local/006_adult_attestation_for_tests.sql >/dev/null 2>&1
"${P[@]}" -f scripts/db/video-attention-evidence-seed.sql >/dev/null 2>"$log" || { echo "FAIL  seed"; cat "$log"; exit 1; }
echo "PASS  seeded a synthetic creator with a 12-second video post and a synthetic viewer"
