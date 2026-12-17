#!/usr/bin/env bash
# Full sign-in journey in a real browser against a REAL local Supabase (Docker).
# Never touches a hosted project.
#
#   1. Start local Supabase from supabase/config.toml (sign-up off, email
#      confirmation on, token-hash email templates) and reset it so every
#      migration is applied to an empty database.
#   2. Build the app pointed at the local stack, serve it at
#      http://127.0.0.1:4176 (the local Site URL), and run
#      e2e/auth-journey.e2e.cjs with the vercel.json security headers applied.
#
# Requires: Docker, psql, Node 22, Playwright with Chromium, and the pinned
# Supabase CLI on PATH. Usage: scripts/e2e/auth-journey.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

EXCLUDE=realtime,imgproxy,postgres-meta,studio,logflare,vector,supavisor  # Storage and the Edge runtime run: profile pictures (Build 5.2b)
APP_PORT=4176

expected_cli="${SUPABASE_CLI_VERSION:-2.122.1}"
if [ "$(supabase --version | tr -d '[:space:]')" != "$expected_cli" ]; then
  echo "Expected Supabase CLI $expected_cli" >&2
  exit 1
fi

echo "Starting local Supabase and applying every migration to an empty database"
supabase start -x "$EXCLUDE" >/dev/null
supabase db reset --local --no-seed >/dev/null

status="$(supabase status -o json 2>/dev/null)"
val() { node -e 'const s=JSON.parse(process.argv[1]); process.stdout.write(s[process.argv[2]] || "")' "$status" "$1"; }
export API_URL="$(val API_URL)" MAILPIT_URL="$(val MAILPIT_URL)" DB_URL="$(val DB_URL)"
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh  # test databases only: the launch gate (20261129000000) starts closed
export PUBLISHABLE_KEY="$(val PUBLISHABLE_KEY)" SERVICE_ROLE_KEY="$(val SERVICE_ROLE_KEY)"
# SP-ACT-001 R2.8: every journey's pages close the floating education moments when they cover what a journey acts on.
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require $PWD/e2e/lib/education-moments.cjs"
# Onboarding correction: the four first-run welcome screens are walked as a member would wherever a journey meets them.
export NODE_OPTIONS="$NODE_OPTIONS --require $PWD/e2e/lib/welcome-screens.cjs"
case "$API_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Refusing: API_URL is not local ($API_URL)" >&2; exit 1 ;; esac
for _ in $(seq 1 60); do
  curl -fs "$API_URL/auth/v1/health" -H "apikey: $PUBLISHABLE_KEY" >/dev/null 2>&1 && break
  sleep 1
done

echo "Building the app against the local stack"
VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_PUBLISHABLE_KEY="$PUBLISHABLE_KEY" npm run build >/dev/null

echo "Serving the build at http://127.0.0.1:$APP_PORT"
# Run Vite directly (not through npx) so the cleanup below stops the server itself.
node_modules/.bin/vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort >/dev/null 2>&1 &
preview_pid=$!
trap 'kill "$preview_pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  curl -fs "http://127.0.0.1:$APP_PORT/" >/dev/null 2>&1 && break
  sleep 0.5
done

# Release 1: the social core (posts, follows, the Clique, likes and comments) on the same stack and build.
# It runs first and uses only three sign-ins, so both journeys stay under the local sign-in rate limit.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/social-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/moderation-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/avatar-journey.e2e.cjs
# SP-UX-001 UX-19 (20261231500000): profile covers, with the profile_covers switch on for the journey and off again at its end.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/cover-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/feedback-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/photo-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/auth-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/registration-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/relationships-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/content-journey.e2e.cjs
# SP-UX-001 baseline (20261231400000): Discover tiers and empty reasons, aggregate post insights.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/ux-baseline-journey.e2e.cjs
# SP-UX-002 M4 (20261231700000): Home, one card per original post; the multi-account repost acceptance journey.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/home-reposts-journey.e2e.cjs
# SP-PRODUCT-004A: the release configuration in isolation (design_v2, home_own_posts, mentions, profile_grid,
# video_autoplay and reactions on; the 004B switches off), set as the local founder and put back as recorded at its end.
# Create, Home, React to this, mentions and Activity, light and dark. Never touches the hosted Staging switches.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/sp004a-config-journey.e2e.cjs
# SP-UX-001 refinement (20261231500000): the interactive tour with no demonstration write, and Boost your score.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/tour-boost-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/preview-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/governance-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/rewards-journey.e2e.cjs
# Progression (20261217000000): switched on for the journey and off again at its end.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/progression-journey.e2e.cjs
# Policy re-acceptance (20261231200000, 20261231300000): a later required version, accepted in the app; requirements cleared at its end.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/policy-reacceptance.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/advertising-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/intelligence-journey.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/video-journey.e2e.cjs
# The four stakeholder journeys (creator, consumer, advertiser, founder): each one continuous story
# through the real UI across every business engine, after the feature journeys above.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/stakeholder-creator.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/stakeholder-consumer.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/stakeholder-advertiser.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/stakeholder-founder.e2e.cjs
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/ads-lifecycle-journey.e2e.cjs
# SP-ACT-001 R2.5: a sample creator provisioned and published exactly as the founder's guide says (queue state put
# back), then met by a member: the badge on the profile and Home, the disclosure, About sample creators from Help,
# following as for anyone; retired at the end so no later journey sees it.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/sample-creators-journey.e2e.cjs
# With every journey's data in place: back it up, restore it on the drill's own
# throwaway server (never on this shared stack), and check counts, the
# financial and advertising reconciliation and the member authorization audit
# on the restored copy. First prove the drill refuses any other restore target
# and that refusing changes nothing.
scripts/db/restore-drill-refusal-test.sh
scripts/db/restore-drill.sh
# Deleted accounts and posts stay deleted after a restore: back up, delete,
# run the real drain (which logs the deletion register outside the database),
# restore, reconcile from the log, and check (docs/RECOVERY.md).
scripts/db/recovery-exercise.sh
# Legacy Connection Points feedback (SP-UX-002 UX-41), before the loyalty handover below: "+X CP" beside save,
# repost and a real video watch-through (its signed link from the real post-media function), the chip moving to
# the server's score, and the paused state (rewards switched on, then paused, and put back as they were).
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/points-feedback-journey.e2e.cjs
# Publishing progress states (SP-UX-002): held, throttled and interrupted requests against the real database,
# Storage and post-media function; video posts on for the journey and put back at its end. Needs ffmpeg.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/publishing-journey.e2e.cjs
# SP-PRODUCT-004B, the published reaction (founder decision, Dec 16): a reaction recorded with Chromium's fake camera
# against a real video post, shared, then seen after a reload and a sign-out by its author and from another account:
# the original the main picture (its frame where the reaction begins) and the reaction in a corner before Play, in
# step through pause, resume, seek and Watch again, swap, move and full screen, and nothing earned. The 004B switches
# are set as the local founder and put back as recorded at its end. Needs ffmpeg.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/sp004b-reaction-journey.e2e.cjs
# Points reversal and account deletion: a moderator-removed post reverses the save it earned (chip and My Split
# follow); a member asks to delete her account in Settings, the founder confirms, and she can no longer sign in.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/reversal-deletion-journey.e2e.cjs
# Clique loyalty, last: it turns reading_sessions and clique_loyalty on exactly as
# staging-loyalty-activate.sql does, reads new Clique posts in the browser and
# checks the award, the ledger, the one balance, the toast and My Split, earning
# paused (nothing earned, the chip says so) and a held award (pending apart from
# the balance, then released); then it turns both off, restores legacy awards
# and puts the fallback config back.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/loyalty-reading-journey.e2e.cjs
# Wave 2 integrated acceptance (20270117000000), after the loyalty journey put everything back: the switches as the
# founder sets them for staging acceptance (tx-0.2 active; reading_sessions, clique_loyalty, focus_areas,
# member_preferences, creator_profiles and goal_discover on; AI classification, paid AI, the unified economy and
# advertising off). Registration with preferences, creator post labels in the composer, Discover For you, the Clique
# read, a referral, the consolidated Connection Points and a simulated month close with its Toronto cutoff (a past
# month it controls, backdated on this local database only); then it puts the switches, legacy awards and the
# fallback back. It leaves tx-0.2 active if it loaded it.
APP_URL="http://127.0.0.1:$APP_PORT" node e2e/wave2-integrated-journey.e2e.cjs
