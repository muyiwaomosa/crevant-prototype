#!/usr/bin/env bash
# TEST ONLY, local. Proves scripts/db/restore-drill.sh refuses to restore onto
# anything but its own throwaway server, and that each refusal changes nothing:
#
#   1. the target is the local stack's own database container (the shared
#      database the browser journeys and integration tests use);
#   2. the target is another container of that Supabase stack;
#   3. the target is an existing container named like the drill's own
#      (a decoy, created here and never started);
#   4. the target is not named crevant-restore-drill-*.
#
# For each: the drill exits 3 with "REFUSED, nothing changed"; every docker
# command it ran was a read-only `docker inspect` (it never ran psql, pg_dump,
# docker run, exec, cp or rm); and the stack's databases, the files in the
# database container's /tmp, the stack's containers and the decoy are exactly
# as before, with no drill server left behind. (Row counts are not compared:
# on a developer machine other runs may be writing to the shared stack; the
# docker log proves the drill never queried it.) Run by
# scripts/e2e/auth-journey.sh, just before the drill itself.
#
#   scripts/db/restore-drill-refusal-test.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

SRC="${DB_CONTAINER:-supabase_db_crevant-prototype}"
DECOY="crevant-restore-drill-decoy-$$"
fail() { echo "FAIL: $1" >&2; exit 1; }
docker inspect "$SRC" >/dev/null 2>&1 || fail "the local database container $SRC is not running"
project="$(docker inspect -f '{{ with index .Config.Labels "com.supabase.cli.project" }}{{ . }}{{ end }}' "$SRC")"
[ -n "$project" ] || fail "$SRC is not a Supabase stack container"

q() { docker exec -i -e PGOPTIONS="-c client_min_messages=warning -c default_transaction_read_only=on" "$SRC" psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 -At "$@"; }
state() {
  echo "-- databases"; q -c "select datname from pg_database order by 1"
  echo "-- /tmp in $SRC"; docker exec "$SRC" sh -c 'ls -la /tmp | sed 1d' | awk '{print $1, $5, $NF}'
  echo "-- stack containers"; docker ps -a --filter "label=com.supabase.cli.project=$project" --format '{{.ID}} {{.Names}} {{.State}} {{.CreatedAt}}' | sort
  echo "-- drill servers"; docker ps -a --filter "label=crevant.restore-drill" --format '{{.Names}}' | sort
  echo "-- decoy"; docker inspect -f '{{.Id}} {{.State.Status}} {{.State.StartedAt}}' "$DECOY" 2>/dev/null || echo none
}

# Every docker command the drill runs is logged, then passed to the real docker.
SHIM="$(mktemp -d)"
REAL_DOCKER="$(command -v docker)"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$*" >> "%s/calls.log"\nexec "%s" "$@"\n' "$SHIM" "$REAL_DOCKER" > "$SHIM/docker"
chmod +x "$SHIM/docker"
cleanup() { docker rm -f -v "$DECOY" >/dev/null 2>&1 || true; rm -rf "$SHIM"; }
trap cleanup EXIT
# A decoy named like the drill's own servers, created and never started.
docker create --name "$DECOY" "$(docker inspect -f '{{.Config.Image}}' "$SRC")" true >/dev/null

other="$(docker ps -a --filter "label=com.supabase.cli.project=$project" --format '{{.Names}}' | grep -vx "$SRC" | sort | head -1 || true)"
targets=("$SRC" "$DECOY" "restore-target-$$")
[ -z "$other" ] || targets+=("$other")

before="$(state)"
for t in "${targets[@]}"; do
  : > "$SHIM/calls.log"
  set +e
  out="$(PATH="$SHIM:$PATH" DB_CONTAINER="$SRC" RESTORE_DRILL_CONTAINER="$t" scripts/db/restore-drill.sh 2>&1)"
  code=$?
  set -e
  [ "$code" = 3 ] || fail "the drill did not refuse the target $t (exit $code):
$out"
  grep -q '^REFUSED, nothing changed: ' <<<"$out" || fail "the drill exited 3 for $t without its refusal:
$out"
  if grep -v '^inspect ' "$SHIM/calls.log" | grep -q .; then
    fail "refusing the target $t, the drill still ran: $(grep -v '^inspect ' "$SHIM/calls.log" | head -5)"
  fi
  after="$(state)"
  if [ "$before" != "$after" ]; then
    diff <(echo "$before") <(echo "$after") | head -20 >&2
    fail "refusing the target $t changed something"
  fi
  echo "PASS: the restore drill refuses $t, runs only docker inspect, and changes nothing ($(sed 's/^REFUSED, nothing changed: //' <<<"$out" | cut -c1-100))"
done
docker inspect "restore-target-$$" >/dev/null 2>&1 && fail "a refused target was created"
echo "Restore drill refusals passed: only its own throwaway server is ever a restore target"
