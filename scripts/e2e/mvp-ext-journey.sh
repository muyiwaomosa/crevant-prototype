#!/usr/bin/env bash
# SP-MVP-EXT-001 end-to-end journey (rounds 1 to 3) on a LOCAL Supabase
# stack, in one repeatable run:
#   1. the round 2 switches off (mvp-ext-journey.mjs reset), then the original
#      intelligence journey (26 checks; it expects a reading qualification to
#      award nothing, which is true while clique_loyalty is off);
#   2. every SP-MVP-EXT switch on locally, then the round 2 journey
#      (mvp-ext-journey.mjs): onboarding preferences, creator display choices
#      and P18, the meaningful-content check, a label proposal, the Discover
#      ranking, Clique loyalty under loyalty-eb2 (local test only, not
#      approved) and Home unchanged. It puts back everything it changed.
#      With 20270113000000 (round 3, stream L) applied it delegates its actor
#      through the founder (recorded, one day), puts loyalty-eb2 in force only
#      with the candidate's typed phrase, and adds the round 3 cases: an open
#      earns nothing, a late reading never pays its own bonus, a block costs
#      no Clique slot, and the emergency controls' authority and review date.
#      Integration 3 adds, when applied: stream T (the Ask purpose in member
#      wording, cultural community consent, the Discover settings in the
#      access copy and on the deletion register) and stream A (the
#      classification gate failing closed with the stand-in provider).
#
# Point it at a running local stack that has every migration applied (its own
# project id and ports; never a shared or hosted one):
#   API_URL, DB_URL, SERVICE_ROLE_KEY, JWT_SECRET   (supabase status)
#   SEED_DIR   optional, as for intelligence-journey.sh
# The launch gate must be open (test databases only: scripts/db/local-open-launch-gate.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${API_URL:?}" "${DB_URL:?}" "${SERVICE_ROLE_KEY:?}" "${JWT_SECRET:?}"
case "$DB_URL" in *@127.0.0.1:54322/*|*@localhost:54322/*) echo "Refusing: 54322 is the shared default stack; use your own." >&2; exit 1 ;; esac
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Refusing: local databases only." >&2; exit 1 ;; esac
export API_URL DB_URL SERVICE_ROLE_KEY JWT_SECRET
node scripts/e2e/mvp-ext-journey.mjs reset
scripts/e2e/intelligence-journey.sh
node scripts/e2e/mvp-ext-journey.mjs
