#!/usr/bin/env bash
# Browser compatibility sweep: this frontend against a database built at
# EXACTLY member Production's applied set. Never touches a hosted project.
#
# Merging to main deploys the member frontend to member Production
# (app.splitpost.ca), whatever migrations that database has. PR #193 shipped
# own-profile Followers / Following links and an ads field that needed
# migrations member Production lacked; PR #194 fixed them. This catches that
# class in a real browser before merge:
#
#   1. Prepares a Supabase project folder with the member subset
#      (scripts/db/members-subset.sh prepare: never the held migrations) up to
#      and including appliedThrough in config/member-production-schema.json,
#      and checks it is exactly the set scripts/check-rpc-compat.mjs uses.
#   2. Starts its own local Supabase from that folder (its own project id and
#      ports, so it never meets another local stack), opens the launch gate
#      (test databases only), and checks the recorded migrations are that set.
#   3. Builds the app against it, serves it, and runs
#      e2e/production-schema-compat.e2e.cjs: every member page as the founder,
#      a member and a new member at 390px.
#   4. Stops the stack and removes its volumes.
#
# Settings (defaults suit CI, where nothing else runs):
#   COMPAT_PROJECT_ID  local Supabase project id      (splitpost-prodcompat)
#   COMPAT_PORT_SHIFT  added to every port in supabase/config.toml (0)
#   COMPAT_APP_PORT    the app's port                 (4186)
#   COMPAT_KEEP=1      leave the stack running afterwards (local debugging)
#
# Requires: Docker, psql, Node 22, Playwright with Chromium, and the pinned
# Supabase CLI on PATH. Usage: scripts/e2e/production-schema-compat.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"

PROJECT_ID="${COMPAT_PROJECT_ID:-splitpost-prodcompat}"
SHIFT="${COMPAT_PORT_SHIFT:-0}"
APP_PORT="${COMPAT_APP_PORT:-4186}"
EXCLUDE=realtime,imgproxy,postgres-meta,studio,logflare,vector,supavisor  # as the Browser job: Storage and the Edge runtime run
case "$PROJECT_ID" in
  crevant-prototype|crevant-m4|crevant-compat) echo "Refusing: $PROJECT_ID is another stack's project id" >&2; exit 1 ;;
esac
[[ "$SHIFT" =~ ^[0-9]+$ && "$APP_PORT" =~ ^[0-9]+$ ]] || { echo "COMPAT_PORT_SHIFT and COMPAT_APP_PORT must be numbers" >&2; exit 1; }

expected_cli="${SUPABASE_CLI_VERSION:-2.122.1}"
if [ "$(supabase --version | tr -d '[:space:]')" != "$expected_cli" ]; then
  echo "Expected Supabase CLI $expected_cli" >&2
  exit 1
fi

APPLIED_THROUGH="$(node -p 'require("./config/member-production-schema.json").appliedThrough')"
WORK="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/prodcompat.XXXXXX")"
SB=(supabase --workdir "$WORK")
preview_pid=""
cleanup() {
  [ -z "$preview_pid" ] || kill "$preview_pid" 2>/dev/null || true
  if [ "${COMPAT_KEEP:-}" != 1 ]; then
    "${SB[@]}" stop --no-backup >/dev/null 2>&1 || true
    rm -rf "$WORK"
  else
    echo "COMPAT_KEEP=1: the stack is still running (supabase --workdir $WORK stop --no-backup)"
  fi
}
trap cleanup EXIT

echo "Preparing member Production's applied set: the member subset through $APPLIED_THROUGH"
scripts/db/members-subset.sh prepare "$WORK" all | sed 's/^Prepared .*(all): .*/Prepared the member subset/'
for f in "$WORK"/supabase/migrations/*.sql; do
  v="$(basename "$f" | cut -c1-14)"
  if [[ "$v" > "$APPLIED_THROUGH" ]]; then rm "$f"; fi
done
want="$(node --input-type=module -e 'import { appliedSet } from "./scripts/check-rpc-compat.mjs"; console.log(appliedSet().join("\n"))')"
got="$(ls "$WORK/supabase/migrations")"
[ "$got" = "$want" ] || { echo "The prepared folder is not member Production's applied set" >&2; diff <(echo "$want") <(echo "$got") >&2 || true; exit 1; }
echo "Applied set: $(wc -l <<<"$got" | tr -d ' ') migrations, $(head -1 <<<"$got" | cut -c1-14) to $(tail -1 <<<"$got" | cut -c1-14), held ones left out"
# Member Production serves the avatar and post-media functions; the local Edge runtime serves the same code.
cp -r supabase/functions "$WORK/supabase/functions"

# Its own project id and ports, and the app's address as the Site URL.
node - "$WORK/supabase/config.toml" "$PROJECT_ID" "$SHIFT" "$APP_PORT" <<'NODE'
const fs = require('node:fs')
const [file, id, shift, app] = process.argv.slice(2)
let t = fs.readFileSync(file, 'utf8')
t = t.replace(/^project_id = ".*"$/m, `project_id = "${id}"`)
t = t.replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)/gm, (_, k, p) => `${k}${Number(p) + Number(shift)}`)
t = t.replaceAll('http://127.0.0.1:4176', `http://127.0.0.1:${app}`)
fs.writeFileSync(file, t)
NODE
PORTS="$(grep -E '^[[:space:]]*(port|shadow_port)[[:space:]]*=' "$WORK/supabase/config.toml" | grep -oE '[0-9]+$' | sort -un | paste -sd, -),$APP_PORT"
# shellcheck source=lib/private-ports.sh
. scripts/e2e/lib/private-ports.sh
private_ports_reserve "$PORTS"   # CI runners only (see the library)
# shellcheck disable=SC2046
private_ports_wait_free $(tr ',' ' ' <<<"$PORTS")

echo "Starting local Supabase ($PROJECT_ID) with member Production's migrations"
if ! "${SB[@]}" start -x "$EXCLUDE" >/dev/null; then
  echo "::warning::supabase start failed; retrying once (start-up only, the sweep is never retried)"
  "${SB[@]}" stop --no-backup >/dev/null 2>&1 || true
  "${SB[@]}" start -x "$EXCLUDE" >/dev/null
fi
status="$("${SB[@]}" status -o json 2>/dev/null)"
val() { node -e 'const s=JSON.parse(process.argv[1]); process.stdout.write(s[process.argv[2]] || "")' "$status" "$1"; }
export API_URL="$(val API_URL)" DB_URL="$(val DB_URL)" PUBLISHABLE_KEY="$(val PUBLISHABLE_KEY)" SERVICE_ROLE_KEY="$(val SERVICE_ROLE_KEY)"
case "$API_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Refusing: API_URL is not local ($API_URL)" >&2; exit 1 ;; esac
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Refusing: DB_URL is not local" >&2; exit 1 ;; esac

recorded="$(psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select version || '_' || name || '.sql' from supabase_migrations.schema_migrations order by version")"
[ "$recorded" = "$want" ] || { echo "The database's recorded migrations are not member Production's applied set" >&2; diff <(echo "$want") <(echo "$recorded") >&2 || true; exit 1; }
echo "Recorded on the database: exactly the applied set"
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh  # test databases only: the launch gate (20261129000000) starts closed
for _ in $(seq 1 60); do
  curl -fs "$API_URL/auth/v1/health" -H "apikey: $PUBLISHABLE_KEY" >/dev/null 2>&1 && break
  sleep 1
done

echo "Building the app against it"
VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_PUBLISHABLE_KEY="$PUBLISHABLE_KEY" npm run build >/dev/null
echo "Serving the build at http://127.0.0.1:$APP_PORT"
node_modules/.bin/vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort >/dev/null 2>&1 &
preview_pid=$!
for _ in $(seq 1 60); do
  curl -fs "http://127.0.0.1:$APP_PORT/" >/dev/null 2>&1 && break
  sleep 0.5
done

# Onboarding correction: the four first-run welcome screens are walked as a member would (e2e/lib/welcome-screens.cjs).
APP_URL="http://127.0.0.1:$APP_PORT" APPLIED_THROUGH="$APPLIED_THROUGH" node --require "$PWD/e2e/lib/welcome-screens.cjs" e2e/production-schema-compat.e2e.cjs
