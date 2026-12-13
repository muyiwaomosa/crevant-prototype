#!/usr/bin/env bash
# TEST ONLY: PTS-2 video attention evidence, end to end, entirely local (never Staging or Production, no Supabase
# cloud). 1. scripts/db/video-attention-evidence.sh builds and seeds a throwaway local database. 2. Builds the
# harness (e2e/harness/video-attention, never deployed), serves it on 127.0.0.1 and runs e2e/video-attention-evidence.cjs:
# the member app's own video tracker in Chromium, playing a real 12-second video at 1.5x and with a slow session start,
# against the real database functions. EXPECT=before runs the same journeys on a checkout without PTS-2 and passes
# when both false positives are reproduced.
# Needs Playwright with Chromium and the local Postgres (VIDEO_EVIDENCE_PG, default postgresql://postgres:postgres@127.0.0.1:5433).
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${HARNESS_PORT:-4191}"
SERVER="${VIDEO_EVIDENCE_PG:-postgresql://postgres:postgres@127.0.0.1:5433}"
DB="${VIDEO_EVIDENCE_DB:-video_attention_evidence}"
VIDEO_EVIDENCE_PG="$SERVER" VIDEO_EVIDENCE_DB="$DB" scripts/db/video-attention-evidence.sh
node_modules/.bin/vite build --config e2e/harness/video-attention.vite.config.ts --logLevel error
node_modules/.bin/vite preview --config e2e/harness/video-attention.vite.config.ts --host 127.0.0.1 --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS "http://127.0.0.1:$PORT/" >/dev/null 2>&1 && break; sleep 0.2; done
HARNESS_URL="http://127.0.0.1:$PORT" VIDEO_EVIDENCE_URL="$SERVER/$DB" node e2e/video-attention-evidence.cjs
