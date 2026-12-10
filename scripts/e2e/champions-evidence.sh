#!/usr/bin/env bash
# TEST ONLY: SP-UX-002 v1.3 S7 Community Champions evidence, end to end, entirely local (never Staging or
# Production, no Supabase cloud). 1. scripts/db/champions-evidence.sh builds and seeds a throwaway local database with
# synthetic test members and prints the database PASS/FAIL checks. 2. Builds the Champions harness
# (e2e/harness/champions, never deployed), serves it on 127.0.0.1 and runs e2e/champions-evidence.cjs: the real
# Champions page whose Champions calls run against that local database, with screenshots (390x844 and 1440x900,
# device scale 2) into SCREENSHOT_DIR (default e2e-dist/champions-evidence, never committed).
# Needs Playwright with Chromium (NODE_PATH may point at a global install) and the local Postgres
# (CHAMPIONS_EVIDENCE_PG, default postgresql://postgres:postgres@127.0.0.1:5433).
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${HARNESS_PORT:-4187}"
SERVER="${CHAMPIONS_EVIDENCE_PG:-postgresql://postgres:postgres@127.0.0.1:5433}"
DB="${CHAMPIONS_EVIDENCE_DB:-champions_evidence}"
CHAMPIONS_EVIDENCE_PG="$SERVER" CHAMPIONS_EVIDENCE_DB="$DB" scripts/db/champions-evidence.sh
node_modules/.bin/vite build --config e2e/harness/champions.vite.config.ts --logLevel error
node_modules/.bin/vite preview --config e2e/harness/champions.vite.config.ts --host 127.0.0.1 --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$PORT/app" >/dev/null 2>&1 && break; sleep 0.2; done
HARNESS_URL="http://127.0.0.1:$PORT" CHAMPIONS_EVIDENCE_URL="$SERVER/$DB" node e2e/champions-evidence.cjs
