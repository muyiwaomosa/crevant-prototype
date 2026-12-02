#!/usr/bin/env bash
# TEST ONLY: SP-UX-002 UX-41 real-time Connection Points feedback. Builds the
# Connection screenshot harness (e2e/harness/connection, never deployed) into
# e2e-dist/, serves it locally and runs e2e/points-feedback-screenshots.cjs:
# the float equals the ledger row, a like shows nothing, a level on the chip,
# pending apart, one balance on the chip, My Split and Boost, the paused
# wording with no CP, reduced motion, each with axe and no sideways scroll at
# 360 to 1440 px. Sample data only; no Supabase.
# Needs Playwright with Chromium (NODE_PATH may point at a global install).
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${HARNESS_PORT:-4182}"
node_modules/.bin/vite build --config e2e/harness/connection.vite.config.ts --logLevel error
node_modules/.bin/vite preview --config e2e/harness/connection.vite.config.ts --host 127.0.0.1 --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$PORT/app" >/dev/null 2>&1 && break; sleep 0.2; done
HARNESS_URL="http://127.0.0.1:$PORT" node e2e/points-feedback-screenshots.cjs
