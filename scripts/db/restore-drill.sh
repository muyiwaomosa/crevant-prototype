#!/usr/bin/env bash
# Backup and restore drill, LOCAL only. It reads the local Supabase database
# and restores it on its OWN throwaway server; it never writes to the stack.
#
# What a restore does on Supabase (a backup restored into a new project) is
# done here end to end, against a database full of journey data:
#
#   1. a full pg_dump of the app database (custom format, as Supabase backups),
#      read from the local stack's database container and kept on the host;
#   2. a NEW throwaway Postgres server started for this drill only: a
#      container named crevant-restore-drill-*, from the same image as the
#      stack's database, labelled with this run's id, with its data in memory
#      (tmpfs) and no network; the stack's roles are copied onto it;
#   3. the backup restored into a new, empty database there (restore_drill);
#   4. every table's row count compared, schema by schema (auth, public,
#      social, sim, ads, ops, storage);
#   5. the financial and advertising reconciliation
#      (scripts/db/audit/reconciliation.sql) run on both: every check must
#      pass, and the restored answers must equal the originals;
#   6. the member authorization surface audit run on the restored copy, so
#      grants, security definer functions and RLS survive a restore;
#   7. the throwaway server removed.
#
# Why its own server: the local stack is shared. The browser journeys, the
# integration tests and other runs rely on its data, and an earlier version
# of this drill created and dropped a database and wrote files on that shared
# server. Now only read-only queries reach the stack (pg_dump, pg_dumpall
# --roles-only, row counts, the reconciliation), and the drill REFUSES,
# before it starts or writes anything, unless the restore target is a fresh
# container it creates itself:
#   * a target that is the stack's own database container (DB_CONTAINER);
#   * a target that belongs to any Supabase stack (com.supabase.cli.project);
#   * a target whose name is not crevant-restore-drill-*;
#   * a target that already exists (it would not be this drill's throwaway).
# scripts/db/restore-drill-refusal-test.sh proves each refusal changes nothing.
#
# It never connects to a hosted project. Photos and videos live in Storage,
# outside the database; their rows (storage.objects) are covered, their files
# are not (Supabase Storage keeps those).
#
#   scripts/db/restore-drill.sh
#   DB_CONTAINER=<stack db container> RESTORE_DRILL_CONTAINER=crevant-restore-drill-<name> scripts/db/restore-drill.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

SRC="${DB_CONTAINER:-supabase_db_crevant-prototype}"
RUN_ID="$$-$(date +%s)"
TGT="${RESTORE_DRILL_CONTAINER:-crevant-restore-drill-$RUN_ID}"
DRILL=restore_drill
fail() { echo "FAIL: $1" >&2; exit 1; }
refuse() { echo "REFUSED, nothing changed: $1" >&2; exit 3; }

# Refusals first: nothing has been read, started or written yet.
[ "$TGT" != "$SRC" ] || refuse "the restore target $TGT is the local stack's own database container; the drill restores only on its own throwaway server"
if docker inspect "$TGT" >/dev/null 2>&1; then
  project="$(docker inspect -f '{{ with index .Config.Labels "com.supabase.cli.project" }}{{ . }}{{ end }}' "$TGT" 2>/dev/null || true)"
  [ -z "$project" ] || refuse "the restore target $TGT belongs to the local Supabase stack '$project', which other runs share"
  refuse "the restore target $TGT already exists, so it is not a throwaway this drill created; the drill starts its own"
fi
case "$TGT" in
  crevant-restore-drill-*) ;;
  *) refuse "the restore target $TGT is not named crevant-restore-drill-*, the drill's own throwaway servers" ;;
esac
docker inspect "$SRC" >/dev/null 2>&1 || fail "the local database container $SRC is not running"

# Read only on the stack.
src() { docker exec -i -e PGOPTIONS="-c client_min_messages=warning -c default_transaction_read_only=on" "$SRC" psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 -At "$@"; }
# The throwaway server.
tgt() { docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$TGT" psql -U supabase_admin -d "$1" -X -q -v ON_ERROR_STOP=1 -At "${@:2}"; }

WORK="$(mktemp -d)"
cleanup() {
  # Remove the target only if it is the one this run started (its label says so).
  if [ "$(docker inspect -f '{{ with index .Config.Labels "crevant.restore-drill" }}{{ . }}{{ end }}' "$TGT" 2>/dev/null || true)" = "$RUN_ID" ]; then
    docker rm -f -v "$TGT" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

COUNTS="select n.nspname || '.' || c.relname || '=' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname in ('auth', 'public', 'social', 'sim', 'ads', 'ops', 'storage')
order by 1"

before_counts="$(src -c "$COUNTS")"
before_recon="$(src < scripts/db/audit/reconciliation.sql)"
[ -n "$before_counts" ] || fail "no tables found"
grep -q '|f|' <<<"$before_recon" && fail "the reconciliation fails before the backup:
$(grep '|f|' <<<"$before_recon")"
rows="$(awk -F= '{s += $2} END {print s}' <<<"$before_counts")"
echo "PASS: before the backup, every reconciliation check passes ($(wc -l <<<"$before_recon") checks, $rows rows in $(wc -l <<<"$before_counts") tables)"

docker exec "$SRC" pg_dump -U supabase_admin -d postgres -Fc > "$WORK/drill.dump"
docker exec "$SRC" pg_dumpall -U supabase_admin --roles-only --no-role-passwords > "$WORK/roles.sql"
echo "PASS: full backup taken ($(wc -c < "$WORK/drill.dump" | tr -d ' ') bytes), read only on $SRC"

# The drill's own server: same image as the stack's database, data in memory,
# no network, a password and JWT secret made up for this run only.
image="$(docker inspect -f '{{.Config.Image}}' "$SRC")"
throwaway="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
docker run -d --name "$TGT" --label "crevant.restore-drill=$RUN_ID" --network none \
  --tmpfs /var/lib/postgresql/data:rw,size=4g \
  -e POSTGRES_PASSWORD="$throwaway" -e JWT_SECRET="$throwaway$throwaway" -e JWT_EXP=3600 \
  "$image" >/dev/null
for _ in $(seq 1 180); do
  docker exec "$TGT" pg_isready -U supabase_admin -h 127.0.0.1 -q >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$TGT" pg_isready -U supabase_admin -h 127.0.0.1 -q >/dev/null 2>&1 || fail "the throwaway server $TGT did not start"
tgt postgres -c "select 1" >/dev/null
# The stack's roles: those the image already has report "already exists", which is expected.
docker exec -i "$TGT" psql -U supabase_admin -d postgres -X -q < "$WORK/roles.sql" >/dev/null 2>&1 || true
missing="$(comm -23 <(src -c "select rolname from pg_roles order by 1") <(tgt postgres -c "select rolname from pg_roles order by 1"))"
[ -z "$missing" ] || fail "roles missing on the throwaway server: $missing"
echo "PASS: started the drill's own throwaway server $TGT ($image) with the stack's roles"

tgt postgres -c "create database $DRILL" >/dev/null
if ! out="$(docker exec -i "$TGT" pg_restore -U supabase_admin -d "$DRILL" < "$WORK/drill.dump" 2>&1)"; then
  fail "the restore reported errors:
$(grep 'error' <<<"$out" | head -20)"
fi
echo "PASS: restored into a new, empty database with no errors"

after_counts="$(tgt "$DRILL" -c "$COUNTS")"
after_recon="$(tgt "$DRILL" < scripts/db/audit/reconciliation.sql)"
if [ "$before_counts" != "$after_counts" ]; then
  diff <(echo "$before_counts") <(echo "$after_counts") | head -20 >&2
  fail "row counts differ after the restore"
fi
echo "PASS: every table has the same row count after the restore"
[ "$before_recon" = "$after_recon" ] || fail "the reconciliation differs after the restore:
$(diff <(echo "$before_recon") <(echo "$after_recon"))"
echo "PASS: the restored reconciliation matches the original, every check passing"

docker exec "$TGT" sh -c 'rm -rf /tmp/drill-audit && mkdir -p /tmp/drill-audit'
docker cp scripts/db/audit/member-surface.sql "$TGT:/tmp/drill-audit/member-surface.sql" >/dev/null
docker cp scripts/db/audit/member-surface-checks.sql "$TGT:/tmp/drill-audit/member-surface-checks.sql" >/dev/null
# The audit reads policy text, which names auth.uid() only when auth is not on
# the search path, so it runs with the search path the CI audit uses.
if ! audit="$(docker exec -e PGOPTIONS='-c search_path=public,extensions' "$TGT" psql -U supabase_admin -d "$DRILL" -X -q -v ON_ERROR_STOP=1 -f /tmp/drill-audit/member-surface.sql 2>&1)"; then
  fail "the member surface audit fails on the restored copy:
$(grep -E 'FAIL|ERROR' <<<"$audit" | head -10)"
fi
echo "PASS: grants, security definer functions and row level security survive the restore (member surface audit)"

cleanup
trap - EXIT
docker inspect "$TGT" >/dev/null 2>&1 && fail "the throwaway server $TGT was not removed"
echo "Restore drill passed (the stack was only read; the throwaway server is removed)"
