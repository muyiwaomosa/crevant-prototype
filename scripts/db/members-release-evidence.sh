#!/usr/bin/env bash
# Verification evidence for ONE run of release-db-members-production.yml.
#
# The expensive throwaway verification runs once per release run. Its result is
# written here as evidence, uploaded as an artifact of that same run, and every
# later job of the run (plan, apply) validates it before it connects to member
# Production. Evidence is never taken from another run, a pull request, or
# another workflow: run_id must equal the current run's.
#
#   members-release-evidence.sh create <file>
#       Writes the evidence. Needs EXPECTED_COMMIT and RUN_ID. The checkout must
#       be at EXPECTED_COMMIT.
#   members-release-evidence.sh validate <file>
#       Refuses (exit 1, "Nothing was done.") unless the evidence is for this
#       commit and this run, is at most MAX_AGE_SECONDS old (default 86400, one
#       day), and the migrations, approvals, held list, checks and scripts it
#       was made from are byte for byte the ones checked out now. Missing,
#       expired, malformed or mismatched evidence is refused.
#
# The evidence format (one "key value" pair per line, nothing else):
#   format members-release-evidence/1
#   commit <40 hex>
#   run_id <digits>
#   verified_at <unix seconds>
#   inputs_sha256 <64 hex>
#   held <versions, space separated, or none>
set -euo pipefail
cd "$(dirname "$0")/../.."
fail() { echo "::error::$1 Nothing was done." >&2; exit 1; }
FORMAT=members-release-evidence/1

# Everything the verification depended on: a change to any of these means the
# evidence no longer describes what would be applied or checked.
inputs_sha256() {
  local files=()
  shopt -s nullglob
  files+=(supabase/migrations/*.sql supabase/approved-migrations.sha256 supabase/members-held-migrations.txt)
  [ -f supabase/members-independent-migrations.txt ] && files+=(supabase/members-independent-migrations.txt)
  files+=(supabase/members-checks.txt supabase/tests/*.sql supabase/tests-members/*.sql)
  files+=(scripts/db/*.sh scripts/db/*.sql config/member-production.json config/supabase-projects.json)
  shopt -u nullglob
  sha256sum "${files[@]}" | sha256sum | cut -d' ' -f1
}
held_words() { local h; h="$(scripts/db/members-subset.sh held)"; if [ -n "$h" ]; then tr '\n' ' ' <<<"$h" | sed 's/ $//'; else echo none; fi; }
head_commit() { git rev-parse HEAD 2>/dev/null || true; }

need_ids() {
  [[ "${EXPECTED_COMMIT:-}" =~ ^[0-9a-f]{40}$ ]] || fail "EXPECTED_COMMIT must be a full 40 character commit SHA."
  [[ "${RUN_ID:-}" =~ ^[0-9]+$ ]] || fail "RUN_ID must be the current run's id."
  [ "$(head_commit)" = "$EXPECTED_COMMIT" ] || fail "The checkout is at $(head_commit), not $EXPECTED_COMMIT."
}

create() {
  local out="${1:?usage: members-release-evidence.sh create <file>}"
  need_ids
  {
    echo "format $FORMAT"
    echo "commit $EXPECTED_COMMIT"
    echo "run_id $RUN_ID"
    echo "verified_at $(date +%s)"
    echo "inputs_sha256 $(inputs_sha256)"
    echo "held $(held_words)"
  } > "$out"
  echo "Verification evidence for $EXPECTED_COMMIT, run $RUN_ID:"
  cat "$out"
}

validate() {
  local file="${1:?usage: members-release-evidence.sh validate <file>}"
  need_ids
  [ -f "$file" ] || fail "No verification evidence ($file). The verification must pass in this run first."
  local max="${MAX_AGE_SECONDS:-86400}"
  [[ "$max" =~ ^[0-9]+$ ]] || fail "MAX_AGE_SECONDS must be a whole number of seconds."
  # Exactly the six keys, once each, in order; nothing else.
  local keys; keys="$(cut -d' ' -f1 "$file" | tr '\n' ' ' | sed 's/ $//')"
  [ "$keys" = "format commit run_id verified_at inputs_sha256 held" ] || fail "The verification evidence is malformed (keys: $keys)."
  val() { awk -v k="$1" '$1 == k { sub(/^[^ ]+ /, ""); print; exit }' "$file"; }
  [ "$(val format)" = "$FORMAT" ] || fail "The verification evidence has an unknown format."
  [ "$(val commit)" = "$EXPECTED_COMMIT" ] || fail "The verification evidence is for commit $(val commit), not $EXPECTED_COMMIT."
  [ "$(val run_id)" = "$RUN_ID" ] || fail "The verification evidence is from run $(val run_id), not this run ($RUN_ID). Evidence is never reused across runs."
  local at now age; at="$(val verified_at)"; now="$(date +%s)"
  [[ "$at" =~ ^[0-9]+$ ]] || fail "The verification evidence has no valid time."
  age=$(( now - at ))
  [ "$age" -ge 0 ] || fail "The verification evidence is dated in the future."
  [ "$age" -le "$max" ] || fail "The verification evidence is $age seconds old, over the limit of $max. Start a new release run."
  [ "$(val inputs_sha256)" = "$(inputs_sha256)" ] || fail "The migrations, approvals, held list, checks or scripts differ from those that were verified."
  [ "$(val held)" = "$(held_words)" ] || fail "The held migrations differ from those that were verified."
  echo "Verification evidence valid: commit $EXPECTED_COMMIT, run $RUN_ID, verified $age seconds ago (limit $max), inputs unchanged, held: $(val held)."
}

case "${1:-}" in
  create) create "${2:-}" ;;
  validate) validate "${2:-}" ;;
  *) echo "usage: members-release-evidence.sh create <file> | validate <file>" >&2; exit 2 ;;
esac
