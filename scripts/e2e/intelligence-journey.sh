#!/usr/bin/env bash
# SP-MVP-EXT-001 end-to-end intelligence journey on a LOCAL Supabase stack:
# the draft taxonomy loaded and activated, member focus areas with consent, a
# creator's declared profile, three posts classified by the classify-posts
# worker module with the stub provider, the observed creator profile, edits,
# deletion, separation from Discover, ads and rewards, and a reading
# qualification that awards nothing. Driver: scripts/e2e/intelligence-journey.mjs.
#
# Point it at a running local stack that has every migration applied (its own
# project id and ports; never a shared or hosted one):
#   API_URL           http://127.0.0.1:<api port>
#   DB_URL            postgresql://postgres:postgres@127.0.0.1:<db port>/postgres
#   SERVICE_ROLE_KEY  the stack's service role key (supabase status)
#   JWT_SECRET        the stack's JWT secret       (supabase status)
#   SEED_DIR          the draft taxonomy seeds (default docs/sp-mvp-ext-001/taxonomy;
#                     if absent, taken from origin/claude/mvp-ext-taxonomy)
# The launch gate must be open (test databases only). It switches the
# SP-MVP-EXT-001 switches ON in that local database and leaves them on.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${API_URL:?}" "${DB_URL:?}" "${SERVICE_ROLE_KEY:?}" "${JWT_SECRET:?}"
case "$DB_URL" in *@127.0.0.1:54322/*|*@localhost:54322/*) echo "Refusing: 54322 is the shared default stack; use your own." >&2; exit 1 ;; esac
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Refusing: local databases only." >&2; exit 1 ;; esac
SEED_DIR="${SEED_DIR:-docs/sp-mvp-ext-001/taxonomy}"
tmp=""
if [ ! -d "$SEED_DIR" ]; then
  tmp=$(mktemp -d)
  for f in content-taxonomy.v0.1.json needs-matrix.v0.1.json; do
    git show "origin/claude/mvp-ext-taxonomy:docs/sp-mvp-ext-001/taxonomy/$f" > "$tmp/$f"
  done
  SEED_DIR="$tmp"
fi
trap '[ -n "$tmp" ] && rm -rf "$tmp"' EXIT
API_URL="$API_URL" DB_URL="$DB_URL" SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" JWT_SECRET="$JWT_SECRET" SEED_DIR="$SEED_DIR" \
  node scripts/e2e/intelligence-journey.mjs
