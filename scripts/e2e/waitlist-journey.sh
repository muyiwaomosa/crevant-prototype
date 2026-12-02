#!/usr/bin/env bash
# The waitlist journey in a real browser (e2e/waitlist-journey.e2e.cjs):
#   the real /join components (test-only harness, e2e/harness/waitlist)
#   -> the real join-waitlist function in Supabase's Edge runtime
#      (e2e/edge/waitlist-e2e: only Turnstile is a stand-in)
#   -> a LOCAL Supabase database, as the restricted waitlist_writer login.
#
# Requires: local Supabase running with the migrations applied
# (scripts/ci/start-local-supabase.sh), Docker, npm dependencies and
# Playwright's Chromium. Local only: it refuses any database not on this
# machine. The two login roles get throwaway passwords, removed at the end.
set -euo pipefail
cd "$(dirname "$0")/../.."

DB_PORT="${DB_PORT:-54322}"
DB_URL="postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres"
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh  # test databases only: the launch gate (20261129000000) starts closed
EDGE_IMAGE="${EDGE_IMAGE:-supabase/edge-runtime:v1.78.1}"
EDGE_PORT="${JOURNEY_EDGE_PORT:-54410}"
HARNESS_PORT="${JOURNEY_HARNESS_PORT:-4190}"
HARNESS_URL="http://127.0.0.1:${HARNESS_PORT}"
ENDPOINT="http://127.0.0.1:${EDGE_PORT}/"
WRITER_PW="$(openssl rand -hex 24)"
ADMIN_PW="$(openssl rand -hex 24)"
SALT="$(openssl rand -hex 32)"
PSQL=(psql "$DB_URL" -v ON_ERROR_STOP=1 -q -X -At)

"${PSQL[@]}" -c "select 1" >/dev/null || { echo "Local Supabase database not reachable on 127.0.0.1:${DB_PORT}" >&2; exit 1; }

preview_pid=""
cleanup() {
  [ -n "$preview_pid" ] && kill "$preview_pid" 2>/dev/null || true
  docker rm -f crevant-waitlist-journey >/dev/null 2>&1 || true
  "${PSQL[@]}" -c "update ops.settings set enabled = false where key = 'waitlist_submissions'; update ops.settings set value = null where key = 'waitlist_notice_version'" >/dev/null 2>&1 || true
  "${PSQL[@]}" -c "alter role waitlist_writer password null; alter role waitlist_admin password null" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"${PSQL[@]}" -c "alter role waitlist_writer password '${WRITER_PW}'; alter role waitlist_admin password '${ADMIN_PW}'"

EXTRA=()
if [ -n "${HTTPS_PROXY:-}" ]; then EXTRA+=(-e HTTPS_PROXY -e HTTP_PROXY -e NO_PROXY=127.0.0.1,localhost); fi
if [ -n "${EDGE_CA_FILE:-}" ]; then EXTRA+=(-v "${EDGE_CA_FILE}:/extra-ca.crt:ro" -e DENO_CERT=/extra-ca.crt); fi

# The function's port (54410) is inside Linux's range for temporary outgoing
# connections (32768 to 60999). On CI it is reserved from them at job start
# (scripts/ci/start-local-supabase.sh), and again here; the image is pulled
# before binding; a copy left by an earlier run is removed; then the script
# waits until no socket holds the port, and fails naming the holder if one
# still does (scripts/e2e/lib/private-ports.sh), instead of starting anyway
# and failing later with "Address already in use".
# shellcheck source=lib/private-ports.sh
. scripts/e2e/lib/private-ports.sh
export PRIVATE_PORTS_REDACT="$WRITER_PW $ADMIN_PW $SALT"
private_ports_stop crevant-waitlist-journey "$EDGE_PORT"
private_ports_prepare "$EDGE_IMAGE" "$EDGE_PORT"

# The function, accepting the harness's origin and hostname only.
docker run -d --name crevant-waitlist-journey --network host "${EXTRA[@]}" \
  -e WAITLIST_DB_URL="postgresql://waitlist_writer:${WRITER_PW}@127.0.0.1:${DB_PORT}/postgres" \
  -e WAITLIST_RATE_SALT="$SALT" -e SUPABASE_URL="http://127.0.0.1:54321" -e WAITLIST_TRUSTED_PROXY_HOPS=1 \
  -e TEST_ORIGIN="$HARNESS_URL" -e TEST_HOSTNAME=127.0.0.1 \
  -v "$PWD/supabase/functions/join-waitlist:/home/deno/functions/join-waitlist:ro" \
  -v "$PWD/supabase/functions/_shared:/home/deno/functions/_shared:ro" \
  -v "$PWD/e2e/edge/waitlist-e2e:/home/deno/functions/waitlist-e2e:ro" \
  "$EDGE_IMAGE" start --main-service /home/deno/functions/waitlist-e2e --ip 127.0.0.1 --port "$EDGE_PORT" >/dev/null
private_ports_wait_http crevant-waitlist-journey "$EDGE_PORT" "${ENDPOINT}__config" 180
for _ in $(seq 1 90); do curl -fs "${ENDPOINT}__config" >/dev/null 2>&1 && break; sleep 2; done
curl -fs "${ENDPOINT}__config" | grep -q '"ok":true' || { echo "The test function did not start" >&2; private_ports_explain crevant-waitlist-journey "$EDGE_PORT"; exit 1; }

# The harness: built on its own into e2e-dist/ (never into dist/), served locally.
VITE_E2E_WAITLIST_ENDPOINT="$ENDPOINT" node_modules/.bin/vite build --config e2e/harness/vite.config.ts --logLevel error
node_modules/.bin/vite preview --config e2e/harness/vite.config.ts --host 127.0.0.1 --port "$HARNESS_PORT" --strictPort >/dev/null 2>&1 &
preview_pid=$!
for _ in $(seq 1 60); do curl -fs "$HARNESS_URL/" >/dev/null 2>&1 && break; sleep 0.5; done

HARNESS_URL="$HARNESS_URL" ENDPOINT="$ENDPOINT" DB_URL="$DB_URL" \
  ADMIN_DB_URL="postgresql://waitlist_admin:${ADMIN_PW}@127.0.0.1:${DB_PORT}/postgres" \
  node e2e/waitlist-journey.e2e.cjs
