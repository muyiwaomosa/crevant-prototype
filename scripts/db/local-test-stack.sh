# shellcheck shell=bash
# Sourced by the local photo cleanup tests (staging-photo-cleanup-test.sh,
# staging-schedule-check-test.sh): picks the local Supabase stack they run
# against from an EXPLICIT project id, never a default.
#
#   LOCAL_TEST_PROJECT_ID=<your stack's project_id> scripts/db/staging-photo-cleanup-test.sh
#
# The database container (supabase_db_<id>), the storage container
# (supabase_storage_<id>) and the database address (the port that container
# publishes) all follow from that id, so a test can never run its database
# steps on one stack and its containers beside another. The shared stacks'
# ids (crevant-prototype, crevant-m4, crevant-compat, splitpost-prodcompat)
# are refused, except on a GitHub Actions runner, whose stack is its own.
# DB_URL, DB_CONTAINER and STORAGE_CONTAINER may still be given, but only
# when they agree with the id.

local_test_stack() {
  local id="${LOCAL_TEST_PROJECT_ID:-}"
  if [ -z "$id" ]; then
    echo "Refusing: set LOCAL_TEST_PROJECT_ID to the project_id of your own local Supabase stack (this test has no default stack)." >&2
    return 1
  fi
  if ! [[ "$id" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]; then
    echo "Refusing: LOCAL_TEST_PROJECT_ID is not a project id." >&2
    return 1
  fi
  case "$id" in
    crevant-prototype|crevant-m4|crevant-compat|splitpost-prodcompat)
      if [ "${GITHUB_ACTIONS:-}" != true ]; then
        echo "Refusing: $id is a shared local stack. Start your own (its own project_id and ports) and name it." >&2
        return 1
      fi ;;
  esac
  local db="supabase_db_$id" storage="supabase_storage_$id" port url
  if [ "$(docker inspect -f '{{.State.Running}}' "$db" 2>/dev/null)" != true ]; then
    echo "Refusing: $db is not running (start the stack for project $id first)." >&2
    return 1
  fi
  port=$(docker port "$db" 5432/tcp 2>/dev/null | sed -n 's/^[0-9.]*:\([0-9][0-9]*\)$/\1/p' | head -1)
  if [ -z "$port" ]; then
    echo "Refusing: $db publishes no database port on this machine." >&2
    return 1
  fi
  url="postgresql://postgres:postgres@127.0.0.1:$port/postgres"
  if [ -n "${DB_URL:-}" ] && [ "$DB_URL" != "$url" ]; then
    echo "Refusing: DB_URL is not the database of project $id (127.0.0.1:$port)." >&2
    return 1
  fi
  if [ -n "${DB_CONTAINER:-}" ] && [ "$DB_CONTAINER" != "$db" ]; then
    echo "Refusing: DB_CONTAINER is not $db." >&2
    return 1
  fi
  if [ -n "${STORAGE_CONTAINER:-}" ] && [ "$STORAGE_CONTAINER" != "$storage" ]; then
    echo "Refusing: STORAGE_CONTAINER is not $storage." >&2
    return 1
  fi
  DB_URL="$url" DB_CONTAINER="$db" STORAGE_CONTAINER="$storage" LOCAL_TEST_PROJECT_ID="$id"
}
