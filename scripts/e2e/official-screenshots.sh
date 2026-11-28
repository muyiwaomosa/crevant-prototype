#!/usr/bin/env bash
# TEST ONLY: builds the official account screenshot harness (e2e/harness/official,
# never deployed) into e2e-dist/, serves it locally and photographs the welcome
# post on Home, the Official badge on the profile and the Control Center panel
# (docs/design/ux-004/official/). Sample data only; no Supabase, no network.
# Needs Playwright with Chromium (NODE_PATH may point at a global install).
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${HARNESS_PORT:-4179}"
node_modules/.bin/vite build --config e2e/harness/official.vite.config.ts --logLevel error
node_modules/.bin/vite preview --config e2e/harness/official.vite.config.ts --host 127.0.0.1 --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$PORT/app" >/dev/null 2>&1 && break; sleep 0.2; done
HARNESS_URL="http://127.0.0.1:$PORT" node e2e/official-screenshots.cjs
