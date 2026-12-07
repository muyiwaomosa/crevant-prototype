#!/usr/bin/env bash
# SP-UX-002 UX-41: the real-time Connection Points journey in a real browser
# against a REAL local Supabase (Docker), freshly reset. Never touches a
# hosted project. Rewards are switched on in the local database only, through
# the founder's app_founder_set_rewards(false), and put back at the end.
#
# SUPABASE_WORKDIR (optional): a scratch copy of the project with its own
# project_id and ports in supabase/config.toml, so this can run beside
# another local stack (its site URL must match APP_PORT). Keep that copy out
# of the repository.
# Requires: Docker, psql, Node 22, Playwright with Chromium and the
# pinned Supabase CLI. Usage: scripts/e2e/points-feedback-journey.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

EXCLUDE=realtime,imgproxy,postgres-meta,studio,logflare,vector,supavisor  # the Edge runtime runs: the real post-media function signs the video link
APP_PORT="${APP_PORT:-4176}"
WD=()
if [ -n "${SUPABASE_WORKDIR:-}" ]; then WD=(--workdir "$SUPABASE_WORKDIR"); fi

echo "Starting local Supabase and applying every migration to an empty database"
supabase start "${WD[@]}" -x "$EXCLUDE" >/dev/null
supabase db reset "${WD[@]}" --local --no-seed >/dev/null

status="$(supabase status "${WD[@]}" -o json 2>/dev/null)"
val() { node -e 'const s=JSON.parse(process.argv[1]); process.stdout.write(s[process.argv[2]] || "")' "$status" "$1"; }
export API_URL="$(val API_URL)" DB_URL="$(val DB_URL)"
case "$API_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Refusing: API_URL is not local ($API_URL)" >&2; exit 1 ;; esac
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh  # test databases only: the launch gate starts closed
export PUBLISHABLE_KEY="$(val PUBLISHABLE_KEY)" SERVICE_ROLE_KEY="$(val SERVICE_ROLE_KEY)"
for _ in $(seq 1 60); do
  curl -fs "$API_URL/auth/v1/health" -H "apikey: $PUBLISHABLE_KEY" >/dev/null 2>&1 && break
  sleep 1
done

echo "Building the app against the local stack"
VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_PUBLISHABLE_KEY="$PUBLISHABLE_KEY" npm run build >/dev/null
node_modules/.bin/vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort >/dev/null 2>&1 &
preview_pid=$!
trap 'kill "$preview_pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  curl -fs "http://127.0.0.1:$APP_PORT/" >/dev/null 2>&1 && break
  sleep 0.5
done
APP_URL="http://127.0.0.1:$APP_PORT" node --require "$PWD/e2e/lib/welcome-screens.cjs" e2e/points-feedback-journey.e2e.cjs
