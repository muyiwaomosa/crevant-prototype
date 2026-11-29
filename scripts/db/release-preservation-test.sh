#!/usr/bin/env bash
# TEST ONLY (an empty throwaway database). Proves that a database release
# preserves existing records: builds the database as it was before the
# release, fills it with realistic history by running the local test suite
# of that version (points of every state, referrals, settlements and
# allocations, qualifications and decisions, holds, corrections, governance
# and audit trails), takes scripts/db/release-snapshot.sql, applies the
# release migrations, and requires every earlier table to keep exactly the
# same rows. Also checks the new columns' values on earlier rows.
#
# Usage: DATABASE_URL=postgresql://... scripts/db/release-preservation-test.sh [before-ref] [first-release-migration]
# Defaults: a2f5271 (main before SP-GAM-003) and 20261230000000.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to an empty test database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;;
esac
REF="${1:-a2f5271}"
FIRST="${2:-20261230000000}"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X)
if [ "$("${PSQL[@]}" -At -c "select count(*) from pg_namespace where nspname = 'auth'")" != "0" ]; then
  echo "Refusing to run: the database is not empty." >&2; exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

apply() {
  local f=$1 hook
  hook="supabase/tests-local/before/$(basename "$f" | cut -d_ -f1).sql"
  if [ -f "$hook" ]; then "${PSQL[@]}" -f "$hook" >/dev/null; fi
  "${PSQL[@]}" -f "$f" >/dev/null
}

"${PSQL[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null
"${PSQL[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
if [ -f supabase/tests-local/before-migrations.sql ]; then "${PSQL[@]}" -f supabase/tests-local/before-migrations.sql >/dev/null; fi
release=()
for f in supabase/migrations/*.sql; do
  if [[ "$(basename "$f" | cut -d_ -f1)" < "$FIRST" ]]; then apply "$f"; else release+=("$f"); fi
done
echo "Applied the migrations before $FIRST; release: ${release[*]}"

# History: the local suite as it was at $REF, against the database as it was then.
mkdir -p "$work/tests"
for f in $(git ls-tree --name-only "$REF" supabase/tests-local/ | grep -E '/[0-9][^/]*\.sql$'); do
  git show "$REF:$f" > "$work/tests/$(basename "$f")"
done
n=0
for f in "$work"/tests/*.sql; do
  "${PSQL[@]}" -f "$f" >/dev/null 2>"$work/err" || { echo "History run failed in $(basename "$f"):" >&2; cat "$work/err" >&2; exit 1; }
  n=$((n + 1))
done
echo "History: ran $n test files from $REF"
"${PSQL[@]}" -At -F'|' -f scripts/db/release-snapshot.sql > "$work/before"
echo "Before: $(wc -l < "$work/before") tables; $("${PSQL[@]}" -At -c "select count(*) || ' ledger rows, ' || (select count(*) from sim.settlement_lines) || ' settlement lines, ' || (select count(*) from sim.qualifications) || ' qualifications, ' || (select count(*) from sim.qualification_decisions) || ' decisions' from sim.points_ledger")"

for f in "${release[@]}"; do apply "$f"; done
"${PSQL[@]}" -At -F'|' -f scripts/db/release-snapshot.sql > "$work/after"

fail=0
while IFS='|' read -r t rows hash; do
  after=$(grep -E "^${t//./\\.}\|" "$work/after" || true)
  if [ "$after" != "$t|$rows|$hash" ]; then
    echo "FAIL: $t changed: before $rows rows $hash; after ${after:-missing}"; fail=1
  fi
done < "$work/before"
added=$(comm -13 <(cut -d'|' -f1 "$work/before" | sort) <(cut -d'|' -f1 "$work/after" | sort) | tr '\n' ' ')
[ "$fail" = 0 ] && echo "PASS: all $(wc -l < "$work/before") earlier tables keep exactly the same rows (new tables: $added)"

check=$("${PSQL[@]}" -At -c "select (select count(*) from sim.points_ledger where economy or clique) || '|' ||
  (select count(*) from sim.qualifications where basis <> 'goals') || '|' ||
  (select count(*) from sim.reward_settings where unified_economy or original_posts_in_pool) || '|' ||
  (select rule_version from sim.reward_settings where id) || '|' ||
  (select count(*) from ops.feature_switches where feature = 'profile_scores' and not enabled)")
if [ "$check" = "0|0|0|gam2-v1|1" ]; then
  echo "PASS: earlier entries are recognition-era (economy false, Clique false, basis goals); the economy is off; gam2-v1 is active; profile scores off"
else
  echo "FAIL: after the release: $check (expected 0|0|0|gam2-v1|1)"; fail=1
fi
exit $fail
