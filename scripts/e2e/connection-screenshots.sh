#!/usr/bin/env bash
# TEST ONLY: builds the Connection progression (SP-GAM-002/003) screenshot
# harness (e2e/harness/connection, never deployed) into e2e-dist/, serves it
# locally, photographs the Home card, the post feedback (including video
# completion), My Split (one-currency and member Production) and the profile
# level, and runs axe at 390 and 320 px. Sample data only; no Supabase.
# SCREENSHOT_DIR: where the PNGs go (default e2e-dist/connection-screens, not
# committed). VIDEO_FILE: a local WebM for the video completion shot.
# Needs Playwright with Chromium (NODE_PATH may point at a global install).
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${HARNESS_PORT:-4181}"
node_modules/.bin/vite build --config e2e/harness/connection.vite.config.ts --logLevel error
node_modules/.bin/vite preview --config e2e/harness/connection.vite.config.ts --host 127.0.0.1 --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$PORT/app" >/dev/null 2>&1 && break; sleep 0.2; done
HARNESS_URL="http://127.0.0.1:$PORT" node e2e/connection-screenshots.cjs
