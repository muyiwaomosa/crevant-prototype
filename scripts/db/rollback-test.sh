#!/usr/bin/env bash
# Tests scripts/db/staging-rollback-waitlist.sql against a LOCAL Supabase
# database (supabase start, or scripts/ci/start-local-supabase.sh), the same
# image and the same non-superuser postgres login the staging workflow uses.
# Local only: it refuses any other database.
#
#   1. Every refusal: registrations, consent records, selections, rate limit
#      records, a notice version, open submissions, extra settings, a later
#      migration, extra objects in waitlist_api, an outside view or function,
#      an outside privilege, a role membership, an open session, a missing
#      object, a bad mode, a missing or wrong confirmation. Each one must
#      refuse in both modes and leave everything exactly as it was.
#   2. mode=check on a clean database succeeds and changes nothing.
#   3. mode=apply removes exactly the inventory and nothing from the earlier
#      migrations.
#   4. The migrations then apply again cleanly (supabase migration up), the
#      staging-safe checks pass, and a new check run succeeds.
#
# Later migrations follow the waitlist: SP-ACT-001's sample media 20270125000000,
# scripts/db/rollback-sample-media-test.sh; the referral auto confirmation 20270124300000,
# scripts/db/rollback-referral-auto-confirm-test.sh; SP-ACT-001's rehearsal acceptance order 20270124200000,
# scripts/db/rollback-rehearsal-acceptance-order-test.sh; its creator insights thresholds 20270124100000,
# scripts/db/rollback-creator-insights-thresholds-test.sh; its founder reporting identity 20270124000000,
# scripts/db/rollback-founder-reporting-identity-test.sh; its referral visibility 20270123000000,
# scripts/db/rollback-referral-visibility-test.sh; its sample economics 20270122000000,
# scripts/db/rollback-sample-economics-test.sh; its sample creators 20270121000000,
# scripts/db/rollback-sample-creators-test.sh; SP-ACT-001 Release 1's required policy versions 20270120000000,
# scripts/db/rollback-required-policy-versions-test.sh; its registration journey 20270119000000,
# scripts/db/rollback-registration-journey-test.sh; SP-UX-003's Discover eligibility 20270118100000,
# scripts/db/rollback-discover-eligibility-test.sh; its reading-v3 20270118000000, scripts/db/rollback-reading-v3-test.sh;
# SP-MVP-EXT-001 (Wave 2's creator post labels and D4 20270117000000,
# scripts/db/rollback-creator-post-labels-test.sh; round 3's legacy handover 20270116000000,
# scripts/db/rollback-loyalty-legacy-handover-test.sh; round 3's audience source privacy fix 20270115000000,
# scripts/db/rollback-audience-source-privacy-test.sh; round 3 stream A's classification
# fail-closed gate 20270114000000, scripts/db/rollback-classification-fail-closed-test.sh; round 3 stream L's
# loyalty structure 20270113000000, scripts/db/rollback-loyalty-structure-test.sh; stream T's taxonomy review
# 20270112000000, scripts/db/rollback-taxonomy-review-test.sh; stream D's Discover ranking 20270111000000,
# scripts/db/rollback-discover-ranking-test.sh; C2's Clique loyalty engine 20270110000000,
# scripts/db/rollback-clique-loyalty-test.sh; B2 classification corrections 20270109000000,
# scripts/db/rollback-classification-corrections-test.sh; stream A2's member preferences 20270108000000,
# scripts/db/rollback-member-preferences-test.sh; the integration 20270106500000,
# scripts/db/rollback-intelligence-integration-test.sh; stream C's reading sessions
# 20270106000000, scripts/db/rollback-reading-sessions-test.sh; stream B's classification
# queue 20270105000000, scripts/db/rollback-classification-queue-test.sh; stream A's
# foundations) and SP-UX-002's migrations, newest first (the UX2_CHAIN list below: the creator
# profile store 20270104200000, scripts/db/rollback-creator-profile-store-test.sh;
# the member focus store 20270104100000, scripts/db/rollback-member-focus-store-test.sh;
# the taxonomy foundation 20270104000000, scripts/db/rollback-taxonomy-foundation-test.sh;
# the ads lifecycle 20261231920000,
# scripts/db/rollback-ads-lifecycle-test.sh; the Post Connection Score 20261231910000,
# scripts/db/rollback-post-connection-score-test.sh; Discover affinity 20261231900000,
# scripts/db/rollback-discover-affinity-test.sh; the pilot cap configuration
# 20261231800000, scripts/db/rollback-pilot-caps-config-test.sh; Home reposts
# 20261231700000, scripts/db/rollback-home-feed-reposts-test.sh),
# the viewer counts switch
# (20261231600000, scripts/db/rollback-viewer-counts-switch-test.sh),
# the SP-UX-001 refinement
# (20261231500000, scripts/db/rollback-ux-refinement-test.sh),
# the SP-UX-001 baseline
# (20261231400000, scripts/db/rollback-ux-baseline-test.sh),
# policy acceptance enforcement
# (20261231300000, scripts/db/rollback-policy-acceptance-enforcement-test.sh), policy re-acceptance
# (20261231200000, scripts/db/rollback-policy-reacceptance-test.sh), the qualification basis guard
# (20261231100000, scripts/db/rollback-qualification-basis-guard-test.sh), the Discover corrections
# (20261231000000, scripts/db/rollback-discovery-corrections-test.sh), then connection and rewards progression
# (20261230000000, scripts/db/rollback-connection-progression-test.sh, the
# newest, so it goes first), member policy acceptance
# (20261229000000, scripts/db/rollback-policy-acceptance-test.sh), the early access cohort and pilot baseline
# (20261228000000, scripts/db/rollback-acquisition-cohort-test.sh), the official account's acceptance
# refinements (20261227000000, scripts/db/rollback-official-refinements-test.sh),
# sponsored distribution to several
# categories (20261226000000, scripts/db/rollback-ads-multi-category-test.sh),
# the official account (20261225000000,
# scripts/db/rollback-official-account-test.sh), waitlist review and invitations
# (20261224000000, scripts/db/rollback-waitlist-invitations-test.sh), waitlist verification and the handoff (20261223000000,
# scripts/db/rollback-waitlist-handoff-test.sh), public previews on by default
# (20261222000000, scripts/db/rollback-preview-default-test.sh), link in bio (20261221000000, scripts/db/rollback-profile-link-test.sh),
# the video release decision (20261220000000, scripts/db/rollback-video-release-test.sh),
# pilot closure (20261219000000, scripts/db/rollback-pilot-closure-test.sh),
# progression rules (20261218000000, scripts/db/rollback-progression-rules-test.sh),
# progression (20261217000000, scripts/db/rollback-progression-test.sh),
# the deletion register (20261216000000, scripts/db/rollback-deletion-register-test.sh),
# founder decisions (20261215000000, scripts/db/rollback-founder-decisions-test.sh),
# release hardening (20261214000000, scripts/db/rollback-release-hardening-test.sh),
# video posts (20261213000000, scripts/db/rollback-video-posts-test.sh),
# privacy requests and switches (20261212000000, scripts/db/rollback-privacy-switches-test.sh),
# unified onboarding (20261211000000, scripts/db/rollback-unified-onboarding-test.sh),
# intelligence (20261210000000, scripts/db/rollback-intelligence-test.sh),
# ad creatives (20261209000000, scripts/db/rollback-ad-creatives-test.sh),
# advertising (20261208000000, scripts/db/rollback-advertising-test.sh),
# governance refinements (20261207000000, scripts/db/rollback-governance-refinements-test.sh),
# governance (20261206000000, scripts/db/rollback-governance-test.sh),
# rewards (20261205000000, scripts/db/rollback-rewards-test.sh),
# previews and search (20261204000000, scripts/db/rollback-previews-test.sh),
# discovery (20261203000000, scripts/db/rollback-discovery-test.sh),
# content (20261202000000, scripts/db/rollback-content-test.sh),
# relationships (20261201000000, scripts/db/rollback-relationships-test.sh),
# foundation v2 (20261130000000, scripts/db/rollback-foundation-v2-test.sh),
# the member launch gate (20261129000000,
# scripts/db/rollback-member-launch-gate-test.sh), the photo audience (20261128000000,
# scripts/db/rollback-photo-audience-test.sh),
# photo posts (20261127000000, scripts/db/rollback-post-photos-test.sh),
# feedback (20261126000000, scripts/db/rollback-feedback-test.sh),
# profile pictures (20261125000000, scripts/db/rollback-avatars-test.sh),
# moderation (20261124000000, scripts/db/rollback-moderation-test.sh),
# profile details (20261123000000, scripts/db/rollback-profile-details-test.sh),
# pilot membership (20261122000000, scripts/db/rollback-member-access-test.sh),
# viewed state (20261121000000), the Inner Clique (20261120000000,
# scripts/db/rollback-inner-clique-test.sh), publishing request ids
# (20261119000000, scripts/db/rollback-publishing-requests-test.sh), creator acquisition
# (20261116000000), the Release 1 social core (20261117000000) and platform
# function access (20261118000000). Each rollback refuses while a later
# migration is recorded, so they run newest first: platform access
# (scripts/db/rollback-platform-access-test.sh), social core
# (scripts/db/rollback-social-test.sh), creator acquisition
# (scripts/db/rollback-acquisition-test.sh), then this one. After
# reapplying, this test proves the order holds: each rollback refuses until
# the later ones have run.
# rollback has run.
#
# Requires: psql, and the Supabase CLI on PATH for step 4.
set -uo pipefail
cd "$(dirname "$0")/../.."

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-waitlist.sql
PHRASE='DELETE THE STAGING WAITLIST'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
SUBMIT='waitlist_api.submit(text,text[],text,text,text,text,boolean,boolean,text,text,text)'
pass=0; failed=0
ok()   { echo "PASS  $1"; pass=$((pass + 1)); }
bad()  { echo "FAIL  $1"; failed=$((failed + 1)); }

rollback() { # mode confirm -> prints output, returns psql's exit code
  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1
}
# A fingerprint of everything the rollback could touch, to prove a refusal
# changed nothing.
state() {
  "${PSQL[@]}" -c "select concat_ws('|',
    to_regprocedure('$SUBMIT') is not null, to_regnamespace('waitlist_api') is not null,
    (select count(*) from pg_roles where rolname in ('waitlist_writer', 'waitlist_admin')),
    (select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations),
    (select count(*) from pg_trigger where tgname in ('invitations_require_verified_waitlist_email', 'waitlist_selections_require_verified')),
    (select count(*) from pg_proc where pronamespace in ('ops'::regnamespace, 'waitlist_api'::regnamespace)),
    (select count(*) from pg_class where relnamespace = 'ops'::regnamespace))"
}
data() {
  "${PSQL[@]}" -c "select concat_ws('|', (select count(*) from ops.waitlist), (select count(*) from ops.waitlist_consents),
    (select count(*) from ops.waitlist_selections), (select count(*) from ops.waitlist_rate_limits),
    (select string_agg(key || ':' || enabled || ':' || coalesce(value, '-'), ',' order by key) from ops.settings))"
}

# refuses <description> <expected message> <setup sql> <teardown sql> [mode confirm]
refuses() {
  local desc=$1 want=$2 setup=$3 teardown=$4 before_s before_d out code m c
  "${PSQL[@]}" -c "$setup" >/dev/null || { bad "$desc (setup failed)"; return; }
  before_s=$(state); before_d=$(data)
  for mc in "check|" "apply|$PHRASE"; do
    m=${5-${mc%%|*}}; c=${6-${mc#*|}}
    out=$(rollback "$m" "$c"); code=$?
    if [ $code -eq 0 ] || ! grep -qi -- "$want" <<<"$out"; then
      bad "$desc (mode=$m exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
      "${PSQL[@]}" -c "$teardown" >/dev/null 2>&1; return
    fi
    if [ "$(state)" != "$before_s" ] || [ "$(data)" != "$before_d" ]; then
      bad "$desc (mode=$m changed something although it refused)"
      "${PSQL[@]}" -c "$teardown" >/dev/null 2>&1; return
    fi
    [ -n "${5-}" ] && break
  done
  "${PSQL[@]}" -c "$teardown" >/dev/null || { bad "$desc (teardown failed)"; return; }
  ok "refuses, changing nothing: $desc"
}

"${PSQL[@]}" -c "select 1" >/dev/null || { echo "Local database not reachable" >&2; exit 1; }
[ "$("${PSQL[@]}" -c "select rolsuper from pg_roles where rolname = current_user")" = f ] \
  && ok "runs as a non-superuser postgres login, as on hosted Supabase" || bad "expected a non-superuser login"
# Start from the clean state the staging project will be in.
"${PSQL[@]}" -c "delete from ops.waitlist where email like '%@e2e.test'; delete from ops.waitlist_rate_limits;
  update ops.settings set enabled = false, value = null where key in ('waitlist_submissions', 'waitlist_notice_version')" >/dev/null

# Later migrations first, newest first: each refuses while a later one is
# recorded. The social core (20261117000000), then creator acquisition
# (20261116000000).
REFINE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261227000000')")
ADSMULTI=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261226000000')")
OFFICIAL=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261225000000')")
COHORT=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261228000000')")
POLICIES=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261229000000')")
CORRECTIONS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231000000')")
CONNECTION=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261230000000')")
GUARD=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231100000')")
REACCEPT=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231200000')")
ENFORCE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231300000')")
UXBASE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231400000')")
UXREF=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231500000')")
VIEWSW=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231600000')")
# SP-UX-002's migrations, newest first: version|staging rollback|rollback test|label|what the test proves.
UX2_CHAIN=(
  "20270207000000|scripts/db/staging-rollback-creator-path.sql|scripts/db/rollback-creator-path-test.sh|the creator path and active points|the rollback refuses while a later migration exists, either switch is on, an object is missing or another function uses one; app_features is word for word as before; views, comments, Cliques, every other ledger and every other switch are kept"
  "20270206000000|scripts/db/staging-rollback-shared-posts.sql|scripts/db/rollback-shared-posts-test.sh|shared posts and notification pictures|the rollback refuses while a later migration exists, previews are on, an object is missing or another function uses one; app_public_post is word for word as before; every choice, visit and acceptance is kept"
  "20270205000000|scripts/db/staging-rollback-video-ads.sql|scripts/db/rollback-video-ads-test.sh|the test ads in videos|the rollback refuses while a later migration exists, ad_test_video is on, an object is missing or another function uses one; app_features, app_ad_test and the lab are word for word as before; feed ads, campaigns, plays and every other switch are kept"
  "20270204000000|scripts/db/staging-rollback-ad-campaigns.sql|scripts/db/rollback-ad-campaigns-test.sh|the test advertisers and campaigns|the rollback refuses while a later migration exists, an ad for a real business or Discover is on, an object is missing or another function uses one; app_ad_test and the settings are as 20270201000000 wrote them; what was counted is kept"
  "20270203000000|scripts/db/staging-rollback-long-video-pilot.sql|scripts/db/rollback-long-video-pilot-test.sh|the pilot of longer videos|the rollback refuses while a later migration exists, long_videos is on, an object is missing, another function uses one or anything stored is past the old limits, and otherwise restores the four video functions (20261213000000) and the two reaction functions (20270131970000) exactly, the checks and the bucket limit, drops the list, the founder functions and the switch, and keeps every member, post, upload, reaction, ledger row and other switch"
  "20270202000000|scripts/db/staging-rollback-video-measurement.sql|scripts/db/rollback-video-measurement-test.sh|the video measurement|the rollback refuses while a later migration exists, video_measurement is on, an object is missing or another function uses one, and otherwise deletes the recorded plays and the assumptions, restores app_features (20270201000000) exactly, drops the functions, the two tables and the switch, and keeps every member, post, video, viewing session, ledger row, test ad and other switch"
  "20270201000000|scripts/db/staging-rollback-ad-test.sql|scripts/db/rollback-ad-test-test.sh|the test ads|the rollback refuses while a later migration exists, ad_test is on, an object is missing or another function uses one, and otherwise deletes the recorded test ad views, restores app_features (20270131990000) exactly, drops the functions, the table and the switch, and keeps every member, post, view, ledger row, ad impression and other switch"
  "20270131990000|scripts/db/staging-rollback-push-notifications.sql|scripts/db/rollback-push-notifications-test.sh|the phone notifications|the rollback refuses while a later migration exists, push_notifications is on, an object is missing or another function uses one, and otherwise deletes the choices and registered browsers, restores app_features (20270131980000) exactly, drops the functions, the three tables and the switch, and keeps every member, post, comment, report, ledger row and other switch"
  "20270131980000|scripts/db/staging-rollback-v83-comment-photos.sql|scripts/db/rollback-v83-comment-photos-test.sh|the Splitpost v8.3 photos in comments|the rollback refuses while a later migration exists, comment_photos is on, an object is missing, the conversation no longer reads photos or another function uses one, and otherwise soft-deletes photo-only comments, keeps the words of the others, queues every comment photo's files, restores app_features (20270131100000), app_conversation (20270127200000) and app_report (20270131600000) exactly, drops the functions, triggers, helpers, social.comment_media, the attachment_kind column and the switch, restores comments_body_valid, and keeps every member, post, comment row, upload row, report, ledger row and other switch"
  "20270131970000|scripts/db/staging-rollback-v83-video-only-reactions.sql|scripts/db/rollback-v83-video-only-reactions-test.sh|the Splitpost v8.3 video-only reactions|the rollback refuses while a later migration exists, either take function is not the one 20270131970000 wrote or another function uses its mark or refusal, and otherwise restores app_create_reaction and app_create_sequenced_reaction exactly as 20270130500000 and 20270128300000 wrote them and the server key's insert on the take tables, and keeps every member, post, take, piece, comment share, upload, ledger row and switch"
  "20270131800000|scripts/db/rollback-v81-reactions-member.sql|scripts/db/rollback-v81-reactions-member-test.sh|the Splitpost v8.1 reactions for member Production|the rollback refuses while a later migration exists or a reactions function is missing, and otherwise (20270131200000 recorded, so 20270131800000 changed nothing) removes only the migration record, leaving the five functions exactly as 20270131200000 wrote them"
  "20270131700000|scripts/db/rollback-v81-champions-member.sql|scripts/db/rollback-v81-champions-member-test.sh|the Splitpost v8.1 Champions for member Production|the rollback refuses while a later migration exists, community_champions is on, only some held Champions migrations are recorded or the board is not the one 20270131700000 wrote, and otherwise (every held Champions migration recorded) restores sim.champions_board exactly as 20270131400000 wrote it and keeps every member, Champions choice, total, approved privacy version, ledger row and switch"
  "20270131600000|scripts/db/staging-rollback-v81-post-extras.sql|scripts/db/rollback-v81-post-extras-test.sh|the Splitpost v8.1 post skins and stories|the rollback refuses while a later migration exists, an object is missing, reports no longer keep the story or another function uses one, and otherwise restores app_report exactly as 20270128400000 wrote it, drops app_set_post_extras, app_post_extras, social.post_extra_edits and social.post_extras (every saved skin and story), and keeps every member, post, caption edit, report, ledger row and switch"
  "20270131400000|scripts/db/staging-rollback-v8-champions-avatars.sql|scripts/db/rollback-v8-champions-avatars-test.sh|the premium redesign v8 Champions photos|the rollback refuses while a later migration exists, an object is missing or another function uses one, and otherwise restores the three Champions boards and app_champions_set_show(boolean) as they were, drops the wording overload, helpers, recorded fields and the opt_in_wording column, and keeps every total, ledger row, preference, acceptance and switch"
  "20270131300000|scripts/db/staging-rollback-v8-small-reads.sql|scripts/db/rollback-v8-small-reads-test.sh|the premium redesign v8 small reads|the rollback refuses while a later migration exists, a read is missing or another function uses one, and otherwise drops app_member_since, app_insights_totals, app_activity_new_posts and app_posts_takes and keeps every member, post, reaction, like, Activity read mark, ledger row and switch"
  "20270131200000|scripts/db/staging-rollback-v8-reactions.sql|scripts/db/rollback-v8-reactions-test.sh|the premium redesign v8 reactions reads|the rollback refuses while a later migration exists, a read or helper is missing or another function uses one, and otherwise drops app_reactions_feed, app_top_reactions and their three server-only helpers (nothing was stored or replaced) and keeps every member, post, reaction, like, ledger row and switch"
  "20270131100000|scripts/db/staging-rollback-design-v3.sql|scripts/db/rollback-design-v3-test.sh|the premium redesign design_v3 switch|the rollback refuses while a later migration exists, the switch was changed or another function reads it, and otherwise restores app_features exactly as 20270130500000 wrote it, drops the design_v3 switch, and keeps every member, post, comment, ledger row and other switch"
  "20270131000000|scripts/db/staging-rollback-ux13-first-run-interests.sql|scripts/db/rollback-ux13-first-run-interests-test.sh|the SP-UX-002 v1.3 first-run interests correction|the rollback refuses while a later migration exists or the function is not the one 20270131000000 wrote, and otherwise restores app_set_profile_details exactly as 20270116000000 wrote it (source and comment) and keeps every member, interest (My Interests included), post, ledger row and switch"
  "20270130900000|scripts/db/staging-rollback-sp007-clique-fast.sql|scripts/db/rollback-sp007-clique-fast-test.sh|the SP-PRODUCT-007 Clique strip performance|the rollback refuses while a later migration exists, another function uses the stored flag or its rule, or an object is missing, and otherwise restores app_unseen_creators exactly as 20270130500000 wrote it, drops the flag, its rule, triggers and index, and keeps every member, post, take, view, ledger row and switch"
  "20270130700000|scripts/db/staging-rollback-sp007-video-poster-runner.sql|scripts/db/rollback-sp007-video-poster-runner-test.sh|the SP-PRODUCT-007 video poster runner|the rollback refuses while a later migration exists, another function uses svc_videos_without_poster or the list is missing, and otherwise drops svc_videos_without_poster, leaves the owner backfill of 20270130600000 and svc_video_poster_stored untouched, and keeps every member, post, upload and poster already added, view, video session, ledger row and switch"
  "20270130600000|scripts/db/staging-rollback-sp007-video-poster-backfill.sql|scripts/db/rollback-sp007-video-poster-backfill-test.sh|the SP-PRODUCT-007 video poster backfill|the rollback refuses while a later migration exists, another function uses app_my_videos_without_poster, the list is missing or the poster step no longer accepts a published video, and otherwise restores app_video_upload_paths and svc_video_poster_stored exactly as 20261213000000 wrote them (source and comment) with their grants, drops app_my_videos_without_poster, and keeps every member, post, upload and poster already added, video session, ledger row and switch"
  "20270130500000|scripts/db/staging-rollback-sp007-visual-first.sql|scripts/db/rollback-sp007-visual-first-test.sh|the SP-PRODUCT-007 visual first|the rollback refuses while a later migration exists, the visual_first switch was changed, another function uses social.post_listable or the switch, or the helper is missing, and otherwise restores every function the migration replaced exactly as its earlier migration wrote it, drops social.post_listable and the visual_first switch, and keeps every member, post, take, comment, repost, like, ledger row and other switch"
  "20270130400000|scripts/db/staging-rollback-sp007-conversations-v2.sql|scripts/db/rollback-sp007-conversations-v2-test.sh|the SP-PRODUCT-007H conversations v2|the rollback refuses while a later migration exists, another function uses social.conversation_unread_comments, the helper is missing or the bell no longer reads conversations_beyond, and otherwise restores app_my_conversations exactly as 20270127200000 wrote it and app_activity_summary exactly as 20270129400000 wrote it (source and comment), drops social.conversation_unread_comments, leaves social.conversation_unread and social.bell_unread_after untouched, and keeps every member, post, comment, conversation record, Notifications time, ledger row and switch"
  "20270130300000|scripts/db/staging-rollback-sp005-dashboard-glance.sql|scripts/db/rollback-sp005-dashboard-glance-test.sh|the SP-PRODUCT-005H founder dashboard at a glance|the rollback refuses while a later migration exists, another function uses an object of the migration, the read is missing or the report no longer reads the account groups, and otherwise drops app_founder_glance and its helpers, leaves app_founder_intelligence, its report and sim.loyalty_founder_groups untouched, and keeps every member, post, award, ledger row, application, invitation, Clique membership and switch"
  "20270130200000|scripts/db/staging-rollback-sp005-dashboard-components.sql|scripts/db/rollback-sp005-dashboard-components-test.sh|the SP-PRODUCT-005H founder dashboard revised components|the rollback refuses while a later migration exists, another function uses sim.loyalty_founder_side, the helper is missing or the report no longer reads it, and otherwise restores sim.loyalty_founder_intelligence exactly as 20270129600000 wrote it (source, comment and privileges), drops sim.loyalty_founder_side, leaves public.app_founder_intelligence untouched, and keeps every member, post, award, ledger row, shadow entry, hold and switch"
  "20270130100000|scripts/db/staging-rollback-sp005-leaderboard-categories.sql|scripts/db/rollback-sp005-leaderboard-categories-test.sh|the SP-PRODUCT-005D leaderboard categories|the rollback refuses while a later migration exists, champions_periods is on, the founder recorded a source category change, another function uses an object of the migration, the category board or a trigger is missing, and otherwise drops Top Creators and Top Supporters (the member function, the board, the totals and their triggers), the source categories, their history and setter, renames the unfiltered counted entries back exactly as before (referral points count in Overall again from the next refresh), and keeps every member, preference, acceptance, Overall total, hold, ledger row, privacy approval and switch"
  "20270130000000|scripts/db/staging-rollback-sp005-revised-engine.sql|scripts/db/rollback-sp005-revised-engine-test.sh|the SP-PRODUCT-005I revised Connection Points engine|the rollback refuses while a later migration exists, live_points is on, the revised engine recorded anything (an award, a configuration change, a review alert, a closed cluster flag, a revised component or a fractional amount), another function uses an object of the migration or the member views are missing, and otherwise restores sim.loyalty_award, loyalty_expire_holds, loyalty_reconcile and loyalty_points_activity exactly as 20270129300000 wrote them, loyalty_points and loyalty_points_balance exactly as 20270110000000 wrote them the split journey functions and sim.champions_refresh exactly as 20270129400000 wrote them and sim.champions_counted_entries exactly as 20270126500000 wrote it, returns the amounts to whole numbers, drops the revised engine's tables, functions and member views, and keeps every member, post, reaction, award, amount, ledger row, shadow entry and switch"
  "20270129800000|scripts/db/staging-rollback-sp005-sequenced-mentions.sql|scripts/db/rollback-sp005-sequenced-mentions-test.sh|the SP-PRODUCT-005 B3.5 sequenced mentions|the rollback refuses while a later migration exists, another function uses the switch or the mention text, the switch was ever changed, the take_segments trigger is missing or recording does not read the mention text, and otherwise drops the trigger, its function and ops.mention_text, restores ops.record_mentions exactly as 20270128900000 wrote it (source and comment) and app_features exactly as 20270129000000 wrote it, removes the switch, and keeps every member, post, comment, reaction, piece, mention row, acceptance, ledger and other switch"
  "20270129700000|scripts/db/staging-rollback-sp005-waitlist-waves.sql|scripts/db/rollback-sp005-waitlist-waves-test.sh|the SP-PRODUCT-005A waitlist waves|the rollback refuses while a later migration exists, another function uses an object of the migration or any invitation wave or wave history exists, and otherwise restores svc_waitlist_bridge_pending exactly as 20261224000000 wrote it, drops the wave calls, steps, membership triggers and tables, and keeps every member, waitlist entry, review copy and decision, invitation, membership and switch"
  "20270129600000|scripts/db/staging-rollback-sp005-founder-intelligence.sql|scripts/db/rollback-sp005-founder-intelligence-test.sh|the SP-PRODUCT-005H founder intelligence dashboard|the rollback refuses while a later migration exists, founder_intelligence is on, another function uses an object of the migration or the founder's read is missing, and otherwise drops app_founder_intelligence and its four owner-only helpers (it stored nothing), and keeps every member, post, award, ledger row, shadow entry, hold and switch"
  "20270129580000|scripts/db/staging-rollback-sp005-reaction-permanence.sql|scripts/db/rollback-sp005-reaction-permanence-test.sh|the SP-PRODUCT-005C reaction permanence|the rollback refuses while a later migration exists, reaction_permanence is on, a creator opted in, an acceptance, permanent reaction or retained original exists, a reaction has no original creator, another function uses an object of the migration or the state source is missing, and otherwise restores the reaction guard and app_post_reactions exactly as 20270127100000 wrote them, app_post_videos and app_post_photos exactly as 20261213000000 wrote them, the media drain claim exactly as 20270128400000 wrote it and the live engine attribution exactly as 20270129300000 wrote it, puts back the original creator's cascading foreign key, drops the tables, triggers and functions, and keeps every member, post, reaction, like, media record, queued deletion, ledger row, award and switch"
  "20270129550000|scripts/db/staging-rollback-sp005-leaderboard-decisions.sql|scripts/db/rollback-sp005-leaderboard-decisions-test.sh|the SP-PRODUCT-005D leaderboard decisions|the rollback refuses while a later migration exists, champions_periods is on, the founder recorded a leaderboard privacy approval change, another function uses an object of the migration or the board is missing, and otherwise restores sim.champions_period_board and the numeric privacy check exactly as 20270129400000 wrote them and app_champions exactly as 20270126500000 wrote it, drops the approved privacy versions, their history, the setter, the approved version check and sim.champions_board, and keeps every member, preference, acceptance, Champions total, hold, ledger row and switch"
  "20270129400000|scripts/db/staging-rollback-sp005-split-journey.sql|scripts/db/rollback-sp005-split-journey-test.sh|the SP-PRODUCT-005D split journey and Champions periods|the rollback refuses while a later migration exists, split_journey or champions_periods is on, another function uses an object of the migration or the period board is missing, and otherwise restores sim.champions_refresh exactly as 20270126500000 wrote it and app_activity_summary exactly as 20270127500000 wrote it, drops the period board, points by source, achievements, their helpers and the previous period points, and keeps every member, post, comment, preference, Champions total, hold, ledger row and switch"
  "20270129300000|scripts/db/staging-rollback-sp005-live-engine.sql|scripts/db/rollback-sp005-live-engine-test.sh|the SP-PRODUCT-005I live engine extension|the rollback refuses while a later migration exists, live_points is on, the engine recorded a creator side, a creator or reaction share, a view ring hold or a configuration change, another function uses an object of the migration or the legacy ledger guard is missing, and otherwise restores sim.loyalty_award and sim.loyalty_expire_holds exactly as 20270113000000 wrote them and sim.loyalty_reconcile and sim.loyalty_points_activity exactly as 20270110000000 wrote them, drops the guard, the live functions, the earning source column, the creator side record and the configuration, and keeps every member, post, reaction, award, ledger row, shadow entry and switch"
  "20270129200000|scripts/db/staging-rollback-sp005-program-switches.sql|scripts/db/rollback-sp005-program-switches-test.sh|the SP-PRODUCT-005 program switches|the rollback refuses while a later migration exists, another function uses a switch, or a switch was ever changed, and otherwise restores app_features exactly as 20270129000000 wrote it and removes the six switches, keeping every member, post, comment, reaction, ledger, award and other switch"
  "20270129100000|scripts/db/staging-rollback-sp005-waitlist-application.sql|scripts/db/rollback-sp005-waitlist-application-test.sh|the SP-PRODUCT-005A waitlist application|the rollback refuses while a later migration exists, another function uses an object of the migration, a waitlist entry or review copy holds application answers or a review copy is deferred, and otherwise restores ops.waitlist_founder_overview and app_founder_waitlist_decide exactly as 20261224000000 wrote them and the creator details rule exactly as 20261110000000 wrote it, drops submit_v3 and the new functions and columns, and keeps every member, waitlist entry, consent, review copy, invitation, setting and switch"
  "20270129000000|scripts/db/staging-rollback-sp005-interface.sql|scripts/db/rollback-sp005-interface-test.sh|the SP-PRODUCT-005 interface foundations|the rollback refuses while a later migration exists, another function uses a switch, the read state or a function of it, a switch was ever changed or a member has Activity read state, and otherwise restores app_features exactly as 20270128600000 wrote it and drops the switches, profile and Activity functions, item key and read state tables, keeping every member, post, comment, reaction, repost, notification record, ledger and other switch"
  "20270128900000|scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql|scripts/db/rollback-sp004-mention-recipient-acceptance-test.sh|the SP-PRODUCT-004A mention recipient acceptance|the rollback refuses while a later migration exists, a mentions trigger is missing or the acceptance rule is not in place, and otherwise restores ops.record_mentions exactly as 20270127900000 wrote it (source and comment), and keeps every member, post, comment, mention row, acceptance, requirement, report, ledger and switch"
  "20270128800000|scripts/db/staging-rollback-sp004-mention-cleanup.sql|scripts/db/rollback-sp004-mention-cleanup-test.sh|the SP-PRODUCT-004A mention cleanup|the rollback refuses while a later migration exists, another function uses the hold or release rule, or a trigger is missing, and otherwise drops the deletion triggers and their functions, restores the retention purge exactly as 20261124000000 wrote it and app_mention_suggestions exactly as 20270127900000 wrote it, and keeps every member, post, comment, mention row, report, ledger and switch"
  "20270128700000|scripts/db/staging-rollback-sp004-clique-limit.sql|scripts/db/rollback-sp004-clique-limit-test.sh|the SP-PRODUCT-004 My Clique limit|the rollback refuses while a later migration exists or another function uses the limit, and otherwise restores the clique_members guard exactly as 20261201000000 wrote it, removes app_clique_limit and clique_limit, and keeps every member, follow, Clique membership, ledger and switch"
  "20270128600000|scripts/db/staging-rollback-sp004-video-autoplay.sql|scripts/db/rollback-sp004-video-autoplay-test.sh|the SP-PRODUCT-004 video autoplay switch|the rollback refuses while a later migration exists, another function uses the switch, or video_autoplay was ever changed, and otherwise restores app_features exactly and removes the switch, keeping every member, post, upload, video session, ledger and other switch"
  "20270128500000|scripts/db/staging-rollback-sp004-live-camera.sql|scripts/db/rollback-sp004-live-camera-test.sh|the SP-PRODUCT-004 live camera switch|the rollback refuses while a later migration exists, another function uses the switch, or live_camera was ever changed, and otherwise restores app_features exactly and removes the switch, keeping every member, post, take, upload, ledger and other switch"
  "20270128400000|scripts/db/staging-rollback-sp004-take-report-evidence.sql|scripts/db/rollback-sp004-take-report-evidence-test.sh|the SP-PRODUCT-004 take report evidence|the rollback refuses while a later migration exists, another function uses the hold rule, or a kept report snapshot holds a take's pieces, and otherwise restores app_report, svc_media_drain_claim and app_mod_media_status exactly and removes the hold rule and the moderator's pieces reader, keeping every member, post, take, report, upload, ledger and switch"
  "20270128300000|scripts/db/staging-rollback-sp004-take-sequence.sql|scripts/db/rollback-sp004-take-sequence-test.sh|the SP-PRODUCT-004 sequenced takes|the rollback refuses while a later migration exists, another function uses the table, functions or switch, or take_sequencing was changed or pieces were stored, and otherwise restores app_features and queue_hidden_media exactly, removes the functions, trigger, table and switch and keeps every member, post, take, upload, ledger and other switch"
  "20270128200000|scripts/db/staging-rollback-sp004-creator-styling.sql|scripts/db/rollback-sp004-creator-styling-test.sh|the SP-PRODUCT-004 creator styling|the rollback refuses while a later migration exists, another function uses the table or switch, or creator_styling was changed, and otherwise restores app_features exactly, removes the functions, checker, table and switch and keeps every member, post, take, ledger and other switch"
  "20270128100000|scripts/db/staging-rollback-sp004-take-switches.sql|scripts/db/rollback-sp004-take-switches-test.sh|the SP-PRODUCT-004 take switches|the rollback refuses while a later migration exists, another function uses a take switch or take_v2 or take_capture was changed, and otherwise restores app_features exactly, removes both switches and keeps every member, post, take, ledger and other switch"
  "20270128000000|scripts/db/staging-rollback-sp004-design-v2.sql|scripts/db/rollback-sp004-design-v2-test.sh|the SP-PRODUCT-004 design_v2 switch|the rollback refuses while a later migration exists, another function uses the switch or design_v2 was changed, and otherwise restores app_features exactly, removes the switch and keeps every member, post, ledger and other switch"
  "20270127900000|scripts/db/staging-rollback-sp004-mentions.sql|scripts/db/rollback-sp004-mentions-test.sh|the SP-PRODUCT-004 recorded mentions|the rollback refuses while a later migration exists, another function uses the table or switch or the mentions switch was changed, and otherwise restores activity_items and app_features exactly, removes the triggers, functions, table and switch and keeps every member, post, comment, ledger and other switch"
  "20270127800000|scripts/db/staging-rollback-sp004-ui-switches.sql|scripts/db/rollback-sp004-ui-switches-test.sh|the SP-PRODUCT-004 interface switches|the rollback refuses while a later migration exists, another function uses a switch or profile_grid or composer_v2 was changed, and otherwise restores app_features exactly, removes both switches and keeps every member, post, ledger and other switch"
  "20270127700000|scripts/db/staging-rollback-sp004-home-own-posts.sql|scripts/db/rollback-sp004-home-own-posts-test.sh|the SP-PRODUCT-004 member's own posts in Home|the rollback refuses while a later migration exists, another function uses the switch or the home_own_posts switch was changed, and otherwise restores app_features, app_home_feed_page and app_home_page exactly, removes the switch and keeps every member, post, measurement record, ledger and other switch"
  "20270127600000|scripts/db/staging-rollback-pkga-earning-rules-compat.sql|scripts/db/rollback-pkga-earning-rules-compat-test.sh|the SP-PRODUCT-003 earning rules compatibility|the rollback refuses while a later migration exists or PTS-2 is missing, and otherwise restores app_earning_rules exactly as 20270126900000 wrote it and keeps every member, post, ledger, award and switch"
  "20270127500000|scripts/db/staging-rollback-pkge-bell-count.sql|scripts/db/rollback-pkge-bell-count-test.sh|the SP-PRODUCT-003 v3.1 Package E bell correction|the rollback refuses while a later migration exists or another function uses it, and otherwise restores app_activity_summary exactly as 20270127300000 wrote it, removes social.bell_unread_after and keeps every member, post, comment, conversation record, Notifications time, ledger and switch"
  "20270127400000|scripts/db/staging-rollback-pkgf-pilot-split.sql|scripts/db/rollback-pkgf-pilot-split-test.sh|the SP-PRODUCT-003 v3.1 Package F pilot view of My Split|the rollback refuses while a later migration exists, another function uses it or the pilot_split switch was changed, and otherwise restores app_features exactly, removes app_my_pilot_split and the switch, and keeps every live and shadow economy record"
  "20270127300000|scripts/db/staging-rollback-pkge-activity.sql|scripts/db/rollback-pkge-activity-test.sh|the SP-PRODUCT-003 v3.1 Package E Activity Centre|the rollback refuses while a later migration exists, another function uses it, the activity_centre switch was changed or a member opened Notifications, and otherwise restores app_features exactly, removes the Activity Centre table, functions and switch, and keeps every member, post, comment, conversation record and other switch"
  "20270127200000|scripts/db/staging-rollback-pkgd-conversations.sql|scripts/db/rollback-pkgd-conversations-test.sh|the SP-PRODUCT-003 v3.1 Package D conversations|the rollback refuses while a later migration exists, another function uses it, the conversations switch was changed or any reply, follow, read, pin, hidden comment or shared comment was recorded, and otherwise restores app_features exactly, removes the conversation tables, functions and switch, and keeps every member, post, comment, reaction and other switch"
  "20270127100000|scripts/db/staging-rollback-pkgc-reactions.sql|scripts/db/rollback-pkgc-reactions-test.sh|the SP-PRODUCT-003 v3.1 Package C reactions|the rollback refuses while a later migration exists, another function uses it, the reactions switch was changed, a take was made or a creator chose a setting, and otherwise restores app_features exactly, removes the reaction tables, functions, trigger and switch, and keeps every member, post, repost, shadow link and other switch"
  "20270127000000|scripts/db/staging-rollback-pkgb-shadow-engine.sql|scripts/db/rollback-pkgb-shadow-engine-test.sh|the SP-PRODUCT-003 v3.1 Package B shadow engine|the rollback refuses while a later migration exists, another function uses it, the shadow_engine switch was changed or the engine recorded research data, and otherwise removes the shadow engine, its tables, founder functions and switch, and keeps every member, post, live award, live ledger and other switch"
  "20270126900000|scripts/db/staging-rollback-pkga-my-split.sql|scripts/db/rollback-pkga-my-split-test.sh|the SP-PRODUCT-003 v3.1 Package A|the rollback refuses while a later migration exists, another function uses it, a Package A switch was changed, a Support Intent uses a new amount or a repost mute was recorded, and otherwise restores app_features, app_home_feed_page and the Support Intent recorder and check exactly, removes the earning rules read, interest steps, founder counts, repost mutes and the three switches, and keeps every member, post, Support Intent, event, follow, repost and other switch"
  "20270126800000|scripts/db/staging-rollback-pts2-video-attention.sql|scripts/db/rollback-pts2-video-attention-test.sh|the PTS-2 video attention time|the rollback refuses while a later migration exists, another function uses it, loyalty-eb2-b was put in force or a session was closed under the PTS-2 rule, and otherwise restores app_video_session_report as 20270116000000 and sim.loyalty_integrity as 20270110000000, removes loyalty-eb2-b and keeps every video session, flag and switch"
  "20270126700000|scripts/db/staging-rollback-ir1-registration-name-guard.sql|scripts/db/rollback-ir1-registration-name-guard-test.sh|the IR-1 registration name guard|the rollback refuses while a later migration exists or another function uses it, puts back the account creation hook and app_set_profile exactly, and keeps every account, registration and profile"
  "20270126600000|scripts/db/staging-rollback-ux13-home-recommendations.sql|scripts/db/rollback-ux13-home-recommendations-test.sh|the SP-UX-002 v1.3 Home recommendations|the rollback refuses while a later migration exists, another function uses it, ux13_home_suggestions is on, an alert or automatic suspension is recorded, the comparison share was changed or a member snoozed a topic, and otherwise removes the suggestions, coverage protection and reach evaluation and restores app_home_page exactly as 20270126100000"
  "20270126500000|scripts/db/staging-rollback-ux13-champions.sql|scripts/db/rollback-ux13-champions-test.sh|the SP-UX-002 v1.3 Community Champions|the rollback refuses while a later migration exists, another function uses it, the switch is on, a member saved a preference, a refresh ran or a setting was changed, and otherwise removes the ranking, opt-in, totals, holds and settings"
  "20270126400000|scripts/db/staging-rollback-ux13-feedback-recognition.sql|scripts/db/rollback-ux13-feedback-recognition-test.sh|the SP-UX-002 v1.3 feedback recognition|the rollback refuses while a later migration exists, another function uses it, recognition was used (an award, an audit event, recognition points or changed caps) or connection_score is not as the migration left it, and otherwise removes the recognition action, caps and functions and restores connection_score exactly"
  "20270126300000|scripts/db/staging-rollback-ux13-topics-interests.sql|scripts/db/rollback-ux13-topics-interests-test.sh|the SP-UX-002 v1.3 topics and My Interests|the rollback refuses while a later migration exists, another function uses it, one of its three switches was changed, a post carries a third topic or a member saved their own interests or preference, and otherwise removes My Interests, the topic catalog, topic pages, Popular Posts, search and Creators to Discover and restores app_set_post_labels exactly"
  "20270126100000|scripts/db/staging-rollback-ux13-home-measurement.sql|scripts/db/rollback-ux13-home-measurement-test.sh|the SP-UX-002 v1.3 Home measurement|the rollback refuses while a later migration exists, another function uses it or a measurement setting was changed, and otherwise removes app_home_page, the founder figures, the settings and the measurement records, leaving app_home_feed_page exactly as it was"
  "20270126000000|scripts/db/staging-rollback-ux13-groundwork.sql|scripts/db/rollback-ux13-groundwork-test.sh|the SP-UX-002 v1.3 groundwork|the rollback refuses while a later migration exists, another function uses it, a switch was changed, feedback uses a new type or status, a member saved their own interests or a recognition award is recorded, and otherwise removes the ten switches, post topics, my feedback, duplicate link, member interests copy and recognition record and restores app_features, feedback submit and status as before, keeping every member, feedback entry, legacy topic, post, label and other switch"
  "20270125000000|scripts/db/staging-rollback-sample-media.sql|scripts/db/rollback-sample-media-test.sh|the sample media|the rollback refuses while a later migration exists, another function uses it, or formats were set or sample images staged or applied, and otherwise removes the sample media functions, records and queue columns and restores the sample publisher and worker as 20270121000000, the photo cleanup as 20261231500000 and the picture cleanup list as 20261125000000 wrote them, keeping every member, post and switch"
  "20270124300000|scripts/db/staging-rollback-referral-auto-confirm.sql|scripts/db/rollback-referral-auto-confirm-test.sh|the referral auto confirmation|the rollback refuses while a later migration exists, another function uses it, the switch was changed or the system decided or kept a referral, and otherwise removes the trigger, functions, records and switch and restores the founder review and queue exactly as 20261205000000 wrote them, keeping every referral award and decision, member and other switch"
  "20270124200000|scripts/db/staging-rollback-rehearsal-acceptance-order.sql|scripts/db/rollback-rehearsal-acceptance-order-test.sh|the rehearsal acceptance order|the rollback refuses while a later migration exists, and otherwise restores ops.synthetic_settlement_rehearsal exactly as 20270122000000 wrote it (membership before documents), with its comment and grants, keeping every member, acceptance, required document, rehearsal report, sample account and switch"
  "20270124100000|scripts/db/staging-rollback-creator-insights-thresholds.sql|scripts/db/rollback-creator-insights-thresholds-test.sh|the creator insights thresholds|the rollback refuses while a later migration exists, and otherwise restores app_creator_insights exactly as 20270122000000 wrote it (raw counts; the app still hides small ones), with its grants, and removes only ops.creator_insights_thresholded, keeping every member, post, follow, view and switch"
  "20270124000000|scripts/db/staging-rollback-founder-reporting-identity.sql|scripts/db/rollback-founder-reporting-identity-test.sh|the founder reporting identity|the rollback refuses while a later migration exists, and otherwise restores the reporting classes and activation measures reports and the founder descriptions exactly as 20270122000000 wrote them (no founder_activity), keeping every member, post, follow, point, settlement, qualification and switch"
  "20270123000000|scripts/db/staging-rollback-referral-visibility.sql|scripts/db/rollback-referral-visibility-test.sh|the referral visibility|the rollback refuses while a later migration exists or another function uses it, and otherwise removes only public.app_my_referral_visibility, keeping every referral link, registration, member, block and registration setting"
  "20270122000000|scripts/db/staging-rollback-sample-economics.sql|scripts/db/rollback-sample-economics-test.sh|the sample economics|the rollback refuses while a later migration exists, a run was recorded (an earnings refresh or a rehearsal), a synthetic account exists or another function uses its objects, and otherwise restores class_for, the North Star, the founder overview and activation and creator insights exactly as the migrations before it wrote them and removes only its founder functions, views, functions, tables and record, keeping every member, post, follow, Clique membership, point, revenue entry, settlement, qualification and sample account"
  "20270121000000|scripts/db/staging-rollback-sample-creators.sql|scripts/db/rollback-sample-creators-test.sh|the sample creators|the rollback refuses while a later migration exists, anything was recorded under it (a sample account, an action, a queued post, an attempt, the switch changed), a pg_cron job calls the worker or another function uses its objects, and otherwise restores the member views exactly as 20261225000000 wrote them and removes only its guards, functions, tables and record, keeping every member, post, follow, Clique membership and point"
  "20270120000000|scripts/db/staging-rollback-required-policy-versions.sql|scripts/db/rollback-required-policy-versions-test.sh|the required policy versions|the rollback refuses while a later migration exists or another function uses it, and otherwise removes only public.app_required_policies, keeping the required versions, every acceptance, member, registration and switch"
  "20270119000000|scripts/db/staging-rollback-registration-journey.sql|scripts/db/rollback-registration-journey-test.sh|the registration journey|the rollback refuses while a later migration exists, the funnel switch was changed, funnel events or counts are recorded, an account accepted documents when finishing joining or another function uses its objects, and otherwise removes only its seven functions, two funnel tables and the switch and restores the acceptance source check, keeping every member, registration, link, confirmation and acceptance"
  "20270118100000|scripts/db/staging-rollback-discover-eligibility.sql|scripts/db/rollback-discover-eligibility-test.sh|the Discover eligibility|the rollback refuses while a later migration exists or another function uses its new reads, and otherwise restores Discover exactly as it was (a legacy topic required, creator subjects behind goal_discover), removes only its three reads, its helper and its record, keeping every post, topic and label"
  "20270118000000|scripts/db/staging-rollback-reading-v3.sql|scripts/db/rollback-reading-v3-test.sh|reading-v3|the rollback refuses while a later migration exists, the reading version in force was changed, reading-v3 was used or another function uses its objects, and otherwise restores the three reading session functions exactly as 20270106000000 wrote them, removes only reading-v3, its columns and helpers, and puts reading-v1 back in force, keeping every session, qualification and earlier rule version"
  "20270117000000|scripts/db/staging-rollback-creator-post-labels.sql|scripts/db/rollback-creator-post-labels-test.sh|the creator post labels|the rollback refuses while a later migration exists, a creator set labels through it, the reading version in force was changed or reading-v1 used, loyalty-eb2-a was put in force, recorded or designated, or another function uses its objects, and otherwise restores Discover, its label reader and the post deletion trigger exactly as they were, removes only its functions, record and the two approved copies, and puts reading-v0 back in force, keeping every post, topic and other label"
  "20270116000000|scripts/db/staging-rollback-loyalty-legacy-handover.sql|scripts/db/rollback-loyalty-legacy-handover-test.sh|the loyalty legacy handover|the rollback refuses while a later migration exists, once the handover has happened (clique_loyalty enabled, now or since, or a handover ever recorded) or another function uses its objects, and otherwise restores the ten functions exactly as they were and removes only the handover record, its functions, trigger and audit setting, keeping every ledger entry, refusal and audit record"
  "20270115000000|scripts/db/staging-rollback-audience-source-privacy.sql|scripts/db/rollback-audience-source-privacy-test.sh|the audience source privacy|the rollback refuses while a later migration exists, the thresholds were changed or another function uses them, and otherwise restores the 20261201000000 app_my_audience and removes only the thresholds, keeping every follow and follow event"
  "20270114000000|scripts/db/staging-rollback-classification-fail-closed.sql|scripts/db/rollback-classification-fail-closed-test.sh|the classification fail-closed gate|the rollback refuses while a later migration exists or the real provider switch is on, and otherwise restores the 20270109000000 gate and keeps every setting, job, label and ledger entry"
  "20270113000000|scripts/db/staging-rollback-loyalty-structure.sql|scripts/db/rollback-loyalty-structure-test.sh|the loyalty structure|the rollback refuses while a later migration exists, any control change, award, ledger entry or delegation is recorded, the designations, configurations or emergency review date were changed or another function uses its objects, and otherwise removes only its tables, functions, triggers, columns and constraint and restores the five C2 functions exactly as 20270110000000 wrote them"
  "20270112000000|scripts/db/staging-rollback-taxonomy-review.sql|scripts/db/rollback-taxonomy-review-test.sh|the taxonomy review|the rollback refuses while a later migration exists, the switch was changed, a delegate, a delegated decision or a discover_settings register row is recorded or another function uses its objects, and otherwise removes only its tables, functions, triggers, switch and register kind, leaving the taxonomy, every mapping and the stores untouched"
  "20270111000000|scripts/db/staging-rollback-discover-ranking.sql|scripts/db/rollback-discover-ranking-test.sh|the Discover ranking|the rollback refuses while a later migration exists, the switch was changed, a member setting or another ranking version is recorded or another function uses its objects, and otherwise removes only its schema, its seven functions and its switch, leaving today's Discover and Home untouched"
  "20270110000000|scripts/db/staging-rollback-clique-loyalty.sql|scripts/db/rollback-clique-loyalty-test.sh|the Clique loyalty engine|the rollback refuses while a later migration exists, the switch, configuration or emergency controls were changed, any award, ledger entry, signal or control change is recorded or another function uses its records, and otherwise removes only its tables, functions (the one balance and Points activity included) and triggers, leaves the legacy ledger untouched and restores app_features"
  "20270109000000|scripts/db/staging-rollback-classification-corrections.sql|scripts/db/rollback-classification-corrections-test.sh|the classification corrections|the rollback refuses while a later migration exists, a switch or the rules were changed, or any proposal, capability label or founder record exists, and otherwise restores the five functions it replaced and removes only its own objects"
  "20270108000000|scripts/db/staging-rollback-member-preferences.sql|scripts/db/rollback-member-preferences-test.sh|the member preferences|the rollback refuses while a later migration exists, a switch was changed, an introduction, opt-in, review, intention type or mapping detail is recorded or another function uses its objects, and otherwise restores the twelve functions and removes only its own objects and names"
  "20270106500000|scripts/db/staging-rollback-intelligence-integration.sql|scripts/db/rollback-intelligence-integration-test.sh|the intelligence integration|the rollback refuses while a later migration exists or a backfill is recorded, and otherwise removes only the snapshot, the observed profile and the backfill"
  "20270106000000|scripts/db/staging-rollback-reading-sessions.sql|scripts/db/rollback-reading-sessions-test.sh|the reading sessions|the rollback refuses while a later migration exists, the switch, rules or settings were changed or another function uses its records, and otherwise removes only its tables, functions and hook and restores app_features"
  "20270105000000|scripts/db/staging-rollback-classification-queue.sql|scripts/db/rollback-classification-queue-test.sh|the classification queue|the rollback refuses while a later migration exists, the switch or settings were changed or any job, label or record exists, and otherwise removes only the intel schema, its triggers and functions and its switch"
  "20270104200000|scripts/db/staging-rollback-creator-profile-store.sql|scripts/db/rollback-creator-profile-store-test.sh|the creator profile store|the rollback refuses while a later migration exists, the switch was changed or any profile or change is recorded, and otherwise removes only its tables, functions, switch and action name"
  "20270104100000|scripts/db/staging-rollback-member-focus-store.sql|scripts/db/rollback-member-focus-store-test.sh|the member focus store|the rollback refuses while a later migration exists, the switch was changed or any answer, change or register row is recorded, and otherwise removes only the focus schema, its functions and the names it added to the switch, action and register lists"
  "20270104000000|scripts/db/staging-rollback-taxonomy-foundation.sql|scripts/db/rollback-taxonomy-foundation-test.sh|the taxonomy foundation|the rollback refuses while a later migration exists or a version was loaded, and otherwise removes only the taxonomy schema and its member and founder functions"
  "20261231920000|scripts/db/staging-rollback-ads-lifecycle.sql|scripts/db/rollback-ads-lifecycle-test.sh|the ads lifecycle|the rollback refuses while a later migration, a delivery limit or a status log entry exists, and otherwise restores ads.choose, saving and status changes and removes only the lifecycle"
  "20261231910000|scripts/db/staging-rollback-post-connection-score.sql|scripts/db/rollback-post-connection-score-test.sh|the Post Connection Score|the rollback refuses while a later migration exists or the switch was changed, and otherwise removes only its functions, indexes and switch"
  "20261231900000|scripts/db/staging-rollback-discover-affinity.sql|scripts/db/rollback-discover-affinity-test.sh|Discover affinity|the rollback refuses while a later migration exists, the switch was changed or members' choices are recorded, and otherwise restores M2's app_discover_feed and removes only its own objects"
  "20261231800000|scripts/db/staging-rollback-pilot-caps-config.sql|scripts/db/rollback-pilot-caps-config-test.sh|the pilot cap configuration|the rollback refuses while a later migration exists or anything was recorded under it, and otherwise restores the award functions, member reads, economy switch and repost undo and removes only its own objects"
  "20261231700000|scripts/db/staging-rollback-home-feed-reposts.sql|scripts/db/rollback-home-feed-reposts-test.sh|the Home reposts migration|the rollback refuses while a later migration exists or the switch was changed, and otherwise removes app_home_feed_page and the switch and restores M's Reposts list and app_features"
)
UX2_RECORDED=()
for e in "${UX2_CHAIN[@]}"; do
  [ "$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '${e%%|*}')")" = t ] && UX2_RECORDED+=("$e")
done
for i in "${!UX2_RECORDED[@]}"; do
  IFS='|' read -r _ ux2_sql ux2_test ux2_label ux2_proves <<<"${UX2_RECORDED[$i]}"
  # The next older migration still recorded refuses its rollback while this one is recorded.
  if [ $((i + 1)) -lt ${#UX2_RECORDED[@]} ]; then
    IFS='|' read -r _ next_sql _ next_label _ <<<"${UX2_RECORDED[$((i + 1))]}"
  elif [ "$VIEWSW" = t ]; then
    next_sql=scripts/db/staging-rollback-viewer-counts-switch.sql; next_label='the viewer counts switch'
  else
    next_sql=
  fi
  if [ -n "$next_sql" ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next_sql" 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "$next_label rollback refuses while $ux2_label is recorded" \
      || bad "$next_label rollback did not refuse while $ux2_label is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash "$ux2_test"; then
    ok "$ux2_label: $ux2_proves"
  else
    bad "the rollback tests of $ux2_label failed"
  fi
done
if [ "$VIEWSW" = t ]; then
  # Then the viewer counts switch (SP-UX-001 M3).
  if [ "$UXREF" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-refinement.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the SP-UX-001 refinement rollback refuses while the viewer counts switch is recorded" \
      || bad "the SP-UX-001 refinement rollback did not refuse while the viewer counts switch is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-viewer-counts-switch-test.sh; then
    ok "viewer counts switch: the rollback refuses while a later migration exists or the switch was changed, and otherwise restores M2's app_post_viewer_counts and removes only the switch"
  else
    bad "the viewer counts switch rollback tests failed"
  fi
fi
if [ "$UXREF" = t ]; then
  # Then the SP-UX-001 refinement.
  if [ "$UXBASE" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-baseline.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the SP-UX-001 baseline rollback refuses while the SP-UX-001 refinement is recorded" \
      || bad "the SP-UX-001 baseline rollback did not refuse while the SP-UX-001 refinement is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-ux-refinement-test.sh; then
    ok "SP-UX-001 refinement: the rollback refuses while a later migration exists or cover, tour or switch records exist, and otherwise removes only its own objects, restoring resurfacing and the drain claim"
  else
    bad "the SP-UX-001 refinement rollback tests failed"
  fi
fi
if [ "$UXBASE" = t ]; then
  # Then the SP-UX-001 baseline.
  if [ "$ENFORCE" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance-enforcement.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the policy acceptance enforcement rollback refuses while the SP-UX-001 baseline is recorded" \
      || bad "the policy acceptance enforcement rollback did not refuse while the SP-UX-001 baseline is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-ux-baseline-test.sh; then
    ok "SP-UX-001 baseline: the rollback refuses while a later migration exists or a member recorded a milestone, and otherwise removes only its own objects, keeping every record and the earlier functions"
  else
    bad "the SP-UX-001 baseline rollback tests failed"
  fi
fi
if [ "$ENFORCE" = t ]; then
  # Then policy acceptance enforcement.
  if [ "$REACCEPT" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-reacceptance.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the policy re-acceptance rollback refuses while policy acceptance enforcement is recorded" \
      || bad "the policy re-acceptance rollback did not refuse while policy acceptance enforcement is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-policy-acceptance-enforcement-test.sh; then
    ok "policy acceptance enforcement: the rollback refuses while a later migration exists or a contribution was recorded as policies_not_accepted, and otherwise restores member access and sim.award exactly, keeping every record"
  else
    bad "the policy acceptance enforcement rollback tests failed"
  fi
fi
if [ "$REACCEPT" = t ]; then
  # Then policy re-acceptance.
  if [ "$GUARD" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-qualification-basis-guard.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the qualification basis guard rollback refuses while policy re-acceptance is recorded" \
      || bad "the qualification basis guard rollback did not refuse while policy re-acceptance is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-policy-reacceptance-test.sh; then
    ok "policy re-acceptance: the rollback refuses while a later migration exists or a member accepted in the app, and otherwise removes both functions and restores the source check, keeping every acceptance"
  else
    bad "the policy re-acceptance rollback tests failed"
  fi
fi
if [ "$GUARD" = t ]; then
  # Then the qualification basis guard.
  if [ "$CORRECTIONS" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discovery-corrections.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the Discover corrections rollback refuses while the qualification basis guard is recorded" \
      || bad "the Discover corrections rollback did not refuse while the qualification basis guard is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-qualification-basis-guard-test.sh; then
    ok "qualification basis guard: the rollback refuses while a later migration exists, and otherwise restores both functions exactly as 20261218000000 wrote them, keeping every row"
  else
    bad "the qualification basis guard rollback tests failed"
  fi
fi
if [ "$CORRECTIONS" = t ]; then
  # Then the Discover corrections.
  if [ "$CONNECTION" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-connection-progression.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the connection progression rollback refuses while the Discover corrections are recorded" \
      || bad "the connection progression rollback did not refuse while the Discover corrections are recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-discovery-corrections-test.sh; then
    ok "Discover corrections: the rollback refuses while a later migration exists, and otherwise restores people search exactly as 20261124000000 wrote it, keeping every row"
  else
    bad "the Discover corrections rollback tests failed"
  fi
fi
if [ "$CONNECTION" = t ]; then
  # Then connection and rewards progression.
  if [ "$POLICIES" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the policy acceptance rollback refuses while connection progression is recorded" \
      || bad "the policy acceptance rollback did not refuse while connection progression is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-connection-progression-test.sh; then
    ok "connection progression: the rollback refuses while a later migration exists, gam2-v1 awards exist or the profile_scores switch was changed, and otherwise restores sim.award and d6-v1 exactly and removes the rest"
  else
    bad "the connection progression rollback tests failed"
  fi
fi
if [ "$POLICIES" = t ]; then
  # Then member policy acceptance.
  if [ "$COHORT" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-acquisition-cohort.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the acquisition cohort rollback refuses while policy acceptance is recorded" \
      || bad "the acquisition cohort rollback did not refuse while policy acceptance is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-policy-acceptance-test.sh; then
    ok "policy acceptance: the rollback refuses while a later migration exists or versions were required, and otherwise restores the account creation hook and removes the requirement and records exactly"
  else
    bad "the policy acceptance rollback tests failed"
  fi
fi
if [ "$COHORT" = t ]; then
  # Then the early access cohort and pilot baseline.
  if [ "$REFINE" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-refinements.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the official refinements rollback refuses while the acquisition cohort is recorded" \
      || bad "the official refinements rollback did not refuse while the acquisition cohort is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-acquisition-cohort-test.sh; then
    ok "acquisition cohort: the rollback refuses while a later migration exists or a pilot start was set, and otherwise removes the cohort, the baseline and the report exactly"
  else
    bad "the acquisition cohort rollback tests failed"
  fi
fi
if [ "$REFINE" = t ]; then
  # Then the official account's acceptance refinements.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ads-multi-category.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the ads multi category rollback refuses while the official refinements are recorded" \
    || bad "the ads multi category rollback did not refuse while the official refinements are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-official-refinements-test.sh; then
    ok "official refinements: the rollback refuses while a later migration exists, and otherwise restores ad serving and the official setup and removes the revenue guard and the official bio and link exactly"
  else
    bad "the official refinements rollback tests failed"
  fi
fi
if [ "$ADSMULTI" = t ]; then
  if [ "$OFFICIAL" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-account.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the official account rollback refuses while ads multi category is recorded" \
      || bad "the official account rollback did not refuse while ads multi category is recorded (exit $code)"
  fi
  # Then sponsored distribution to several categories.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-waitlist-invitations.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the waitlist invitations rollback refuses while ads multi category is recorded" \
    || bad "the waitlist invitations rollback did not refuse while ads multi category is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-ads-multi-category-test.sh; then
    ok "ads multi category: the rollback refuses while a later migration exists, and otherwise restores targeting, serving and reports exactly"
  else
    bad "the ads multi category rollback tests failed"
  fi
fi
if [ "$OFFICIAL" = t ]; then
  # Then the official account.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-waitlist-invitations.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the waitlist invitations rollback refuses while the official account is recorded" \
    || bad "the waitlist invitations rollback did not refuse while the official account is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-official-account-test.sh; then
    ok "official account: the rollback refuses while a later migration exists, and otherwise restores the earlier definitions and removes the official records exactly"
  else
    bad "the official account rollback tests failed"
  fi
fi
INVITES=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261224000000')")
if [ "$INVITES" = t ]; then
  # Then waitlist review and invitations.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-waitlist-handoff.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the waitlist handoff rollback refuses while the waitlist invitations are recorded" \
    || bad "the waitlist handoff rollback did not refuse while the waitlist invitations are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-waitlist-invitations-test.sh; then
    ok "waitlist invitations: the rollback refuses while a later migration exists, and otherwise removes the review copies and tracking exactly"
  else
    bad "the waitlist invitations rollback tests failed"
  fi
fi
HANDOFF=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261223000000')")
if [ "$HANDOFF" = t ]; then
  # Then waitlist verification and the handoff.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-preview-default.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the preview default rollback refuses while the waitlist handoff is recorded" \
    || bad "the preview default rollback did not refuse while the waitlist handoff is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-waitlist-handoff-test.sh; then
    ok "waitlist handoff: the rollback refuses while a later migration exists, and otherwise removes verification links, the handoff and its login exactly"
  else
    bad "the waitlist handoff rollback tests failed"
  fi
fi
PREVIEWDEF=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261222000000')")
if [ "$PREVIEWDEF" = t ]; then
  # Then public previews on by default.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-profile-link.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the profile link rollback refuses while the preview default is recorded" \
    || bad "the profile link rollback did not refuse while the preview default is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-preview-default-test.sh; then
    ok "public previews on by default: the rollback refuses while a later migration exists, and otherwise restores opt-in previews exactly"
  else
    bad "the preview default rollback tests failed"
  fi
fi
LINK=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261221000000')")
if [ "$LINK" = t ]; then
  # Then link in bio.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-video-release.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the video release rollback refuses while link in bio is recorded" \
    || bad "the video release rollback did not refuse while link in bio is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-profile-link-test.sh; then
    ok "link in bio: the rollback refuses while a later migration exists, and otherwise removes exactly its column and functions"
  else
    bad "the profile link rollback tests failed"
  fi
fi
RELEASE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261220000000')")
if [ "$RELEASE" = t ]; then
  # Then the video release decision.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pilot-closure.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the pilot closure rollback refuses while the video release decision is recorded" \
    || bad "the pilot closure rollback did not refuse while the video release decision is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-video-release-test.sh; then
    ok "video release decision: the rollback refuses while a later migration exists, and otherwise restores the device-test gate exactly"
  else
    bad "the video release rollback tests failed"
  fi
fi
CLOSURE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261219000000')")
if [ "$CLOSURE" = t ]; then
  # Then the pilot closure.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-progression-rules.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the progression rules rollback refuses while the pilot closure is recorded" \
    || bad "the progression rules rollback did not refuse while the pilot closure is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-pilot-closure-test.sh; then
    ok "pilot closure: the rollback refuses while a closure or a later migration exists, and otherwise restores deletion and the review queue exactly"
  else
    bad "the pilot closure rollback tests failed"
  fi
fi
RULES=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261218000000')")
if [ "$RULES" = t ]; then
  # Then the progression rules.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-progression.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the progression rollback refuses while the progression rules are recorded" \
    || bad "the progression rollback did not refuse while the progression rules are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-progression-rules-test.sh; then
    ok "progression rules: the rollback refuses while history or a later migration exists, and otherwise restores progression exactly"
  else
    bad "the progression rules rollback tests failed"
  fi
fi
PROGRESSION=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261217000000')")
if [ "$PROGRESSION" = t ]; then
  # Then progression.
  "${PSQL[@]}" -c "select public.svc_deletion_register_reported(array(select id from ops.deletion_register where reported_at is null))" >/dev/null
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-deletion-register.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the deletion register rollback refuses while progression is recorded" \
    || bad "the deletion register rollback did not refuse while progression is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-progression-test.sh; then
    ok "progression: the rollback refuses while the switch is on, history is recorded or a later migration exists, and otherwise removes exactly progression"
  else
    bad "the progression rollback tests failed"
  fi
fi
REGISTER=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261216000000')")
if [ "$REGISTER" = t ]; then
  # Then the deletion register.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-founder-decisions.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the founder decisions rollback refuses while the deletion register is recorded" \
    || bad "the founder decisions rollback did not refuse while the deletion register is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-deletion-register-test.sh; then
    ok "deletion register: the rollback refuses while a deletion is not yet logged or a later migration exists, and otherwise removes exactly the register"
  else
    bad "the deletion register rollback tests failed"
  fi
fi
DECISIONS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261215000000')")
if [ "$DECISIONS" = t ]; then
  # Then the founder decisions.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-release-hardening.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the release hardening rollback refuses while the founder decisions are recorded" \
    || bad "the release hardening rollback did not refuse while the founder decisions are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-founder-decisions-test.sh; then
    ok "founder decisions: the rollback refuses while own-audience awards or a later migration exist, and otherwise restores exactly the earlier state"
  else
    bad "the founder decisions rollback tests failed"
  fi
fi
HARDENING=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261214000000')")
if [ "$HARDENING" = t ]; then
  # Then release hardening.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-video-posts.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the video posts rollback refuses while release hardening is recorded" \
    || bad "the video posts rollback did not refuse while release hardening is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-release-hardening-test.sh; then
    ok "release hardening: the rollback refuses while deleted accounts' simulated rows or a later migration exist, and otherwise restores exactly the earlier state"
  else
    bad "the release hardening rollback tests failed"
  fi
fi
VIDEO=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261213000000')")
if [ "$VIDEO" = t ]; then
  # Then video posts.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-privacy-switches.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the privacy and switches rollback refuses while video posts are recorded" \
    || bad "the privacy and switches rollback did not refuse while video posts are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-video-posts-test.sh; then
    ok "video posts: the rollback refuses while video uploads, device tests, queued files, a cap, the switch or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the video posts rollback tests failed"
  fi
fi
PRIVACY=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261212000000')")
if [ "$PRIVACY" = t ]; then
  # Then privacy requests and switches.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-unified-onboarding.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the unified onboarding rollback refuses while privacy and switches are recorded" \
    || bad "the unified onboarding rollback did not refuse while privacy and switches are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-privacy-switches-test.sh; then
    ok "privacy and switches: the rollback refuses while requests, switch changes or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the privacy and switches rollback tests failed"
  fi
fi
ONBOARDING=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261211000000')")
if [ "$ONBOARDING" = t ]; then
  # Then unified onboarding.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-intelligence.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the intelligence rollback refuses while unified onboarding is recorded" \
    || bad "the intelligence rollback did not refuse while unified onboarding is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-unified-onboarding-test.sh; then
    ok "unified onboarding: the rollback refuses while posting topics, member advertising requests or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the unified onboarding rollback tests failed"
  fi
fi
INTELLIGENCE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261210000000')")
if [ "$INTELLIGENCE" = t ]; then
  # Then intelligence.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ad-creatives.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the ad creatives rollback refuses while intelligence is recorded" \
    || bad "the ad creatives rollback did not refuse while intelligence is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-intelligence-test.sh; then
    ok "intelligence: the rollback refuses while post opens, self-reported conversions or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the intelligence rollback tests failed"
  fi
fi
CREATIVES=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261209000000')")
if [ "$CREATIVES" = t ]; then
  # Then ad creatives.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-advertising.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the advertising rollback refuses while ad creatives are recorded" \
    || bad "the advertising rollback did not refuse while ad creatives are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-ad-creatives-test.sh; then
    ok "ad creatives: the rollback refuses while image or video campaigns, uploads, plays or a later migration exist, and otherwise restores the earlier functions"
  else
    bad "the ad creatives rollback tests failed"
  fi
fi
ADVERTISING=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261208000000')")
if [ "$ADVERTISING" = t ]; then
  # Then advertising.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-governance-refinements.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the governance refinements rollback refuses while advertising is recorded" \
    || bad "the governance refinements rollback did not refuse while advertising is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-advertising-test.sh; then
    ok "advertising: its rollback refuses while advertisers, preferences, exclusions, served ads, revenue or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the advertising rollback tests failed"
  fi
fi
REFINEMENTS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261207000000')")
if [ "$REFINEMENTS" = t ]; then
  # Then the governance refinements.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-governance.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the governance rollback refuses while the refinements are recorded" \
    || bad "the governance rollback did not refuse while the refinements are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-governance-refinements-test.sh; then
    ok "governance refinements: their rollback refuses while restored points, immediate enforcement, sole-moderator decisions or a later migration exist, and otherwise restores the 20261206000000 functions"
  else
    bad "the governance refinements rollback tests failed"
  fi
fi
GOVERNANCE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261206000000')")
if [ "$GOVERNANCE" = t ]; then
  # Then governance.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-rewards.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the rewards rollback refuses while governance is recorded" \
    || bad "the rewards rollback did not refuse while governance is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-governance-test.sh; then
    ok "governance: its rollback refuses while blocks, enforcement, notices, appeals, hidden or reported comments or a later migration exist, and otherwise removes exactly its own objects and restores the earlier view and functions"
  else
    bad "the governance rollback tests failed"
  fi
fi
REWARDS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261205000000')")
if [ "$REWARDS" = t ]; then
  # Then rewards.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-previews.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the previews rollback refuses while rewards is recorded" \
    || bad "the previews rollback did not refuse while rewards is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-rewards-test.sh; then
    ok "rewards: its rollback refuses while points, simulated revenue, settlements or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the rewards rollback tests failed"
  fi
fi
PREVIEWS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261204000000')")
if [ "$PREVIEWS" = t ]; then
  # Then previews and search.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discovery.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the discovery rollback refuses while previews are recorded" \
    || bad "the discovery rollback did not refuse while previews are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-previews-test.sh; then
    ok "previews and search: its rollback refuses while data, an open switch or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the previews rollback tests failed"
  fi
fi
DISCOVERY=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261203000000')")
if [ "$DISCOVERY" = t ]; then
  # Then discovery.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-content.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the content rollback refuses while discovery is recorded" \
    || bad "the content rollback did not refuse while discovery is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-discovery-test.sh; then
    ok "discovery: its rollback refuses while shares or a later migration exist, and otherwise removes exactly its own objects"
  else
    bad "the discovery rollback tests failed"
  fi
fi
CONTENT=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261202000000')")
if [ "$CONTENT" = t ]; then
  # Then content.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-relationships.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the relationships rollback refuses while content is recorded" \
    || bad "the relationships rollback did not refuse while content is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-content-test.sh; then
    ok "content: its rollback refuses while member data or a later migration exists, and otherwise removes exactly its own objects"
  else
    bad "the content rollback tests failed"
  fi
fi
RELATIONSHIPS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261201000000')")
if [ "$RELATIONSHIPS" = t ]; then
  # Then relationships.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-foundation-v2.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the foundation v2 rollback refuses while relationships is recorded" \
    || bad "the foundation v2 rollback did not refuse while relationships is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-relationships-test.sh; then
    ok "relationships: its rollback refuses while member data, a Clique above 25 or a later migration exists, and otherwise removes exactly its own objects and restores every replaced function"
  else
    bad "the relationships rollback tests failed"
  fi
fi
FOUNDATION=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261130000000')")
if [ "$FOUNDATION" = t ]; then
  # Then foundation v2.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-launch-gate.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the member launch gate rollback refuses while foundation v2 is recorded" \
    || bad "the member launch gate rollback did not refuse while foundation v2 is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-foundation-v2-test.sh; then
    ok "foundation v2: its rollback refuses while member data or a later migration exists, and otherwise removes exactly its own objects and restores the access check"
  else
    bad "the foundation v2 rollback tests failed"
  fi
fi
GATE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261129000000')")
if [ "$GATE" = t ]; then
  # Next newest: the member launch gate.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-photo-audience.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the photo audience rollback refuses while the member launch gate is recorded" \
    || bad "the photo audience rollback did not refuse while the member launch gate is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-member-launch-gate-test.sh; then
    ok "the member launch gate: no trigger bypass for postgres or service_role, the founder set only when unambiguous, existing access kept, and its rollback refuses safely and removes exactly its own objects"
  else
    bad "the member launch gate tests failed"
  fi
fi
AUDIENCE=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261128000000')")
if [ "$AUDIENCE" = t ]; then
  # Then the photo audience.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-post-photos.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the photo posts rollback refuses while the photo audience is recorded" \
    || bad "the photo posts rollback did not refuse while the photo audience is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-photo-audience-test.sh; then
    ok "the photo audience rollback refuses while photos are on or an audience change is recorded, and removes exactly its own objects"
  else
    bad "the photo audience rollback tests failed"
  fi
fi
PHOTOS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261127000000')")
if [ "$PHOTOS" = t ]; then
  # Then photo posts.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-feedback.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the feedback rollback refuses while photo posts are recorded" \
    || bad "the feedback rollback did not refuse while photo posts are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-post-photos-test.sh; then
    ok "the photo posts rollback refuses safely (including once any photo record or file exists) and restores the post readers exactly"
  else
    bad "the photo posts rollback tests failed"
  fi
fi
FEEDBACK=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261126000000')")
if [ "$FEEDBACK" = t ]; then
  # Then feedback.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-avatars.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the profile pictures rollback refuses while feedback is recorded" \
    || bad "the profile pictures rollback did not refuse while feedback is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-feedback-test.sh; then
    ok "the feedback rollback refuses safely (including once any feedback, note or audit entry exists) and removes exactly its own objects"
  else
    bad "the feedback rollback tests failed"
  fi
fi
AVATARS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261125000000')")
if [ "$AVATARS" = t ]; then
  # Then profile pictures.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-moderation.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the moderation rollback refuses while profile pictures are recorded" \
    || bad "the moderation rollback did not refuse while profile pictures are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-avatars-test.sh; then
    ok "the profile pictures rollback refuses safely (including once any picture record or file exists) and removes exactly its own objects"
  else
    bad "the profile pictures rollback tests failed"
  fi
fi
MODERATION=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261124000000')")
if [ "$MODERATION" = t ]; then
  # Then moderation.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-profile-details.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the profile details rollback refuses while moderation is recorded" \
    || bad "the profile details rollback did not refuse while moderation is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-moderation-test.sh; then
    ok "the moderation rollback refuses safely (including once any report, moderator, action or hidden item exists) and restores exactly the previous state"
  else
    bad "the moderation rollback tests failed"
  fi
fi
DETAILS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261123000000')")
if [ "$DETAILS" = t ]; then
  # Then profile details.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-access.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the pilot membership rollback refuses while profile details are recorded" \
    || bad "the pilot membership rollback did not refuse while profile details are recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-profile-details-test.sh; then
    ok "the profile details rollback refuses safely (including once a member has saved details) and removes exactly its own objects"
  else
    bad "the profile details rollback tests failed"
  fi
fi
MEMBER=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261122000000')")
if [ "$MEMBER" = t ]; then
  # Then pilot membership.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-viewed-state.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the viewed state rollback refuses while pilot membership is recorded" \
    || bad "the viewed state rollback did not refuse while pilot membership is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-member-access-test.sh; then
    ok "the pilot membership rollback refuses safely (including once membership or its history exists) and restores exactly the previous state"
  else
    bad "the pilot membership rollback tests failed"
  fi
fi
VIEWED=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261121000000')")
if [ "$VIEWED" = t ]; then
  # Then viewed state.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-inner-clique.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the Inner Clique rollback refuses while viewed state is recorded" \
    || bad "the Inner Clique rollback did not refuse while viewed state is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-viewed-state-test.sh; then
    ok "the viewed state rollback refuses safely (including once views exist) and removes exactly its own objects"
  else
    bad "the viewed state rollback tests failed"
  fi
fi
INNER=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261120000000')")
if [ "$INNER" = t ]; then
  # Then the Inner Clique.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-publishing-requests.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the publishing request ids rollback refuses while the Inner Clique is recorded" \
    || bad "the publishing request ids rollback did not refuse while the Inner Clique is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-inner-clique-test.sh; then
    ok "the Inner Clique rollback refuses safely and restores exactly the earlier definitions"
  else
    bad "the Inner Clique rollback tests failed"
  fi
fi
REQUESTS=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261119000000')")
if [ "$REQUESTS" = t ]; then
  # Then publishing request ids.
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-platform-access.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the platform function access rollback refuses while publishing request ids is recorded" \
    || bad "the platform function access rollback did not refuse while publishing request ids is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-publishing-requests-test.sh; then
    ok "the publishing request ids rollback refuses safely and removes exactly its own objects"
  else
    bad "the publishing request ids rollback tests failed"
  fi
fi
PLATFORM=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261118000000')")
SOCIAL_APPLIED=$("${PSQL[@]}" -c "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261117000000')")
if [ "$PLATFORM" = t ]; then
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-social.sql 2>&1); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "the social core rollback refuses while platform function access is recorded" \
    || bad "the social core rollback did not refuse while platform function access is recorded (exit $code)"
  if DB_URL="$DB_URL" bash scripts/db/rollback-platform-access-test.sh; then
    ok "the platform function access rollback refuses safely and removes only its record"
  else
    bad "the platform function access rollback tests failed"
  fi
fi
ACQ=$("${PSQL[@]}" -c "select count(*) from supabase_migrations.schema_migrations where version = '20261116000000'")
if [ "$SOCIAL_APPLIED" = t ]; then
  refuses "the social core migration is still recorded (it must be removed first)" "later migration" "select 1" "select 1"
  if [ "$ACQ" = 1 ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-acquisition.sql 2>&1); code=$?
    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
      && ok "the acquisition rollback refuses while the social core is recorded" \
      || bad "the acquisition rollback did not refuse while the social core is recorded (exit $code)"
  fi
  if DB_URL="$DB_URL" bash scripts/db/rollback-social-test.sh; then
    ok "the social core rollback refuses safely and removes exactly its own objects"
  else
    bad "the social core rollback tests failed"
  fi
fi
if [ "$ACQ" = 1 ]; then
  if DB_URL="$DB_URL" bash scripts/db/rollback-acquisition-test.sh; then
    ok "the creator acquisition rollback refuses safely and removes exactly its own objects"
  else
    bad "the creator acquisition rollback tests failed"
  fi
fi

W="insert into ops.waitlist (email, age_confirmed, waitlist_consent_version, waitlist_consented_at)"
CLEAN="delete from ops.waitlist where email like '%@rollback.test'"
refuses "a registration exists" "registration" \
  "$W values ('a@rollback.test', true, 'v1', now())" "$CLEAN"
refuses "a consent record exists" "consent record" \
  "$W values ('b@rollback.test', true, 'v1', now()); insert into ops.waitlist_consents (waitlist_id, kind, granted, notice_version) select id, 'waitlist', true, 'v1' from ops.waitlist where email = 'b@rollback.test'" "$CLEAN"
refuses "a selection exists" "selection" \
  "insert into ops.waitlist (email, age_confirmed, waitlist_consent_version, waitlist_consented_at, email_verified_at) values ('c@rollback.test', true, 'v1', now(), now()); insert into ops.waitlist_selections (waitlist_id, wave, reasons) select id, 'w1', '{group_balance}' from ops.waitlist where email = 'c@rollback.test'" "$CLEAN"
refuses "a rate limit record exists" "rate limit record" \
  "insert into ops.waitlist_rate_limits (bucket, window_start, hits) values ('global', now(), 1)" "delete from ops.waitlist_rate_limits"
refuses "a privacy notice version is recorded" "notice version" \
  "update ops.settings set value = 'notice-1' where key = 'waitlist_notice_version'" "update ops.settings set value = null where key = 'waitlist_notice_version'"
refuses "submissions are switched on" "switched on" \
  "update ops.settings set enabled = true where key = 'waitlist_submissions'" "update ops.settings set enabled = false where key = 'waitlist_submissions'"
refuses "ops.settings holds another switch" "ops.settings holds" \
  "insert into ops.settings (key) values ('another_switch')" "delete from ops.settings where key = 'another_switch'"
refuses "a later migration is recorded" "later migration" \
  "insert into supabase_migrations.schema_migrations (version, name) values ('20991231000000', 'later')" "delete from supabase_migrations.schema_migrations where version = '20991231000000'"
refuses "a waitlist migration record is missing" "missing" \
  "delete from supabase_migrations.schema_migrations where version = '20261111000000'" "insert into supabase_migrations.schema_migrations (version, name) values ('20261111000000', 'waitlist_admin_tools')"
refuses "waitlist_api holds an unexpected table" "unexpected table" \
  "create table waitlist_api.extra (id int)" "drop table waitlist_api.extra"
refuses "waitlist_api holds an unexpected function" "unexpected function" \
  "create function waitlist_api.extra() returns int language sql as 'select 1'" "drop function waitlist_api.extra()"
refuses "an outside view depends on the waitlist (Postgres's own dependency check)" "depend" \
  "create view public.rollback_dep as select count(*) from ops.waitlist" "drop view public.rollback_dep"
refuses "an outside function refers to the waitlist" "refer to the waitlist" \
  "create function public.rollback_fn() returns bigint language sql as 'select count(*) from ops.waitlist'" "drop function public.rollback_fn()"
refuses "a login role holds a privilege outside waitlist_api" "outside waitlist_api" \
  "grant select on ops.admins to waitlist_writer" "revoke select on ops.admins from waitlist_writer"
refuses "a login role belongs to another role" "belongs to another role" \
  "create role rollback_group nologin; grant rollback_group to waitlist_admin" "revoke rollback_group from waitlist_admin; drop role rollback_group"
refuses "the mode is neither check nor apply" "mode must be check or apply" "select 1" "select 1" wipe "$PHRASE"
refuses "apply without the confirmation phrase" "confirmation phrase" "select 1" "select 1" apply ""
refuses "apply with a different phrase" "confirmation phrase" "select 1" "select 1" apply "delete the staging waitlist"

# An open session as a login role.
SESSION_PW=$(openssl rand -hex 16)
"${PSQL[@]}" -c "alter role waitlist_writer password '$SESSION_PW'" >/dev/null
PGPASSWORD=$SESSION_PW psql "postgresql://waitlist_writer@127.0.0.1:${DB_URL##*:}" -X -q -c "select pg_sleep(30)" >/dev/null 2>&1 &
sleeper=$!
for _ in $(seq 1 20); do
  [ "$("${PSQL[@]}" -c "select count(*) from pg_stat_activity where usename = 'waitlist_writer'")" != 0 ] && break
  sleep 0.5
done
refuses "a login role has an open session" "open session" "select 1" "select 1"
"${PSQL[@]}" -c "select pg_terminate_backend(pid) from pg_stat_activity where usename = 'waitlist_writer'; alter role waitlist_writer password null" >/dev/null
wait $sleeper 2>/dev/null || true

# An unset mode stops before anything runs.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$SQL" 2>&1); code=$?
[ $code -ne 0 ] && grep -q 'syntax error' <<<"$out" && ok "refuses to run with no mode given" || bad "ran with no mode (exit $code)"

# 2. A clean check run succeeds and changes nothing.
before=$(state)
out=$(rollback check ""); code=$?
if [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(state)" = "$before" ]; then
  ok "check mode passes on a clean database, prints the inventory, and changes nothing"
else
  bad "check mode (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"
fi
grep -qE '^ +28 \| role +\| waitlist_writer' <<<"$out" && grep -qE '^ +26 \| table +\| ops.waitlist *$' <<<"$out" \
  && ok "check mode lists every object it would remove" || bad "check mode did not list the inventory"

# 3. Apply removes exactly the inventory.
out=$(rollback apply "$PHRASE"); code=$?
after=$("${PSQL[@]}" -c "select concat_ws('|',
  to_regprocedure('$SUBMIT') is null, to_regnamespace('waitlist_api') is null, to_regclass('ops.waitlist') is null,
  to_regclass('ops.settings') is null, (select count(*) from pg_roles where rolname like 'waitlist\\_%') = 0,
  not exists (select 1 from supabase_migrations.schema_migrations where version in ('20261110000000', '20261111000000')),
  to_regclass('ops.invitations') is not null, to_regclass('ops.admins') is not null, to_regclass('public.profiles') is not null,
  to_regprocedure('ops.profiles_before_write()') is not null,
  (select count(*) from supabase_migrations.schema_migrations where version in ('20261106000000', '20261107000000')) = 2)")
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out" && [ "$after" = "t|t|t|t|t|t|t|t|t|t|t" ]; then
  ok "apply removes the waitlist objects, roles and migration records, and nothing from earlier migrations"
else
  bad "apply (exit $code, state $after): $(tail -3 <<<"$out" | tr '\n' ' ')"
fi
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'missing' <<<"$out" && ok "a second run refuses (nothing left to remove)" || bad "a second run did not refuse (exit $code)"

# 4. The migrations apply again cleanly.
if out=$(supabase migration up --local 2>&1); then
  ok "the waitlist migrations apply again cleanly"
else
  bad "reapplying the migrations failed: $(tail -3 <<<"$out" | tr '\n' ' ')"
fi
if out=$(for f in supabase/tests/*.sql; do psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" || exit 1; done 2>&1); then
  ok "the staging-safe database checks pass after reapplying"
else
  bad "database checks after reapplying: $(tail -3 <<<"$out" | tr '\n' ' ')"
fi
if [ "$AUDIENCE" = t ] || [ "$PHOTOS" = t ] || [ "$FEEDBACK" = t ] || [ "$AVATARS" = t ] || [ "$MODERATION" = t ] || [ "$DETAILS" = t ] || [ "$MEMBER" = t ] || [ "$VIEWED" = t ] || [ "$INNER" = t ] || [ "$REQUESTS" = t ] || [ "$PLATFORM" = t ] || [ "$SOCIAL_APPLIED" = t ] || [ "$ACQ" = 1 ]; then
  # Everything is back: the waitlist rollback must refuse until the later ones are removed.
  out=$(rollback check ""); code=$?
  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
    && ok "after reapplying, the waitlist rollback refuses while a later migration is recorded" \
    || bad "the waitlist rollback did not refuse while a later migration is recorded (exit $code)"
  if [ "$GATE" = t ]; then
    # The gate is back, closed as the migration leaves it; reopened (recorded) for the local tests, its own rollback check passes.
    DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh >/dev/null || bad "could not reopen the launch gate"
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-launch-gate.sql 2>&1); code=$?
    if [ "$FOUNDATION" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the member launch gate rollback refuses while foundation v2 is recorded" \
        || bad "the member launch gate rollback did not refuse after reapply while foundation v2 is recorded (exit $code)"
      out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-foundation-v2.sql 2>&1); code=$?
      if [ "$RELATIONSHIPS" = t ]; then
        [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
          && ok "after reapplying, the foundation v2 rollback refuses while relationships is recorded" \
          || bad "the foundation v2 rollback did not refuse after reapply while relationships is recorded (exit $code)"
        out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-relationships.sql 2>&1); code=$?
        if [ "$CONTENT" = t ]; then
          [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
            && ok "after reapplying, the relationships rollback refuses while content is recorded" \
            || bad "the relationships rollback did not refuse after reapply while content is recorded (exit $code)"
          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-content.sql 2>&1); code=$?
          if [ "$DISCOVERY" = t ]; then
            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
              && ok "after reapplying, the content rollback refuses while discovery is recorded" \
              || bad "the content rollback did not refuse after reapply while discovery is recorded (exit $code)"
            out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discovery.sql 2>&1); code=$?
            if [ "$PREVIEWS" = t ]; then
              [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                && ok "after reapplying, the discovery rollback refuses while previews are recorded" \
                || bad "the discovery rollback did not refuse after reapply while previews are recorded (exit $code)"
              out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-previews.sql 2>&1); code=$?
              if [ "$REWARDS" = t ]; then
                [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                  && ok "after reapplying, the previews rollback refuses while rewards is recorded" \
                  || bad "the previews rollback did not refuse after reapply while rewards is recorded (exit $code)"
                out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-rewards.sql 2>&1); code=$?
                if [ "$GOVERNANCE" = t ]; then
                  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                    && ok "after reapplying, the rewards rollback refuses while governance is recorded" \
                    || bad "the rewards rollback did not refuse after reapply while governance is recorded (exit $code)"
                  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-governance.sql 2>&1); code=$?
                  if [ "$REFINEMENTS" = t ]; then
                    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                      && ok "after reapplying, the governance rollback refuses while the refinements are recorded" \
                      || bad "the governance rollback did not refuse after reapply while the refinements are recorded (exit $code)"
                    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-governance-refinements.sql 2>&1); code=$?
                    if [ "$ADVERTISING" = t ]; then
                      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                        && ok "after reapplying, the governance refinements rollback refuses while advertising is recorded" \
                        || bad "the governance refinements rollback did not refuse after reapply while advertising is recorded (exit $code)"
                      out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-advertising.sql 2>&1); code=$?
                      if [ "$CREATIVES" = t ]; then
                        [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                          && ok "after reapplying, the advertising rollback refuses while ad creatives are recorded" \
                          || bad "the advertising rollback did not refuse after reapply while ad creatives are recorded (exit $code)"
                        out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ad-creatives.sql 2>&1); code=$?
                        if [ "$INTELLIGENCE" = t ]; then
                          [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                            && ok "after reapplying, the ad creatives rollback refuses while intelligence is recorded" \
                            || bad "the ad creatives rollback did not refuse after reapply while intelligence is recorded (exit $code)"
                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-intelligence.sql 2>&1); code=$?
                          if [ "$ONBOARDING" = t ]; then
                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                              && ok "after reapplying, the intelligence rollback refuses while unified onboarding is recorded" \
                              || bad "the intelligence rollback did not refuse after reapply while unified onboarding is recorded (exit $code)"
                            out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-unified-onboarding.sql 2>&1); code=$?
                            if [ "$PRIVACY" = t ]; then
                              [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                && ok "after reapplying, the unified onboarding rollback refuses while privacy and switches are recorded" \
                                || bad "the unified onboarding rollback did not refuse after reapply while privacy and switches are recorded (exit $code)"
                              out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-privacy-switches.sql 2>&1); code=$?
                              if [ "$VIDEO" = t ]; then
                                [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                  && ok "after reapplying, the privacy and switches rollback refuses while video posts are recorded" \
                                  || bad "the privacy and switches rollback did not refuse after reapply while video posts are recorded (exit $code)"
                                out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-video-posts.sql 2>&1); code=$?
                                if [ "$HARDENING" = t ]; then
                                  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                    && ok "after reapplying, the video posts rollback refuses while release hardening is recorded" \
                                    || bad "the video posts rollback did not refuse after reapply while release hardening is recorded (exit $code)"
                                  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-release-hardening.sql 2>&1); code=$?
                                  if [ "$DECISIONS" = t ]; then
                                    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                      && ok "after reapplying, the release hardening rollback refuses while the founder decisions are recorded" \
                                      || bad "the release hardening rollback did not refuse after reapply while the founder decisions are recorded (exit $code)"
                                    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-founder-decisions.sql 2>&1); code=$?
                                    if [ "$REGISTER" = t ]; then
                                      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                        && ok "after reapplying, the founder decisions rollback refuses while the deletion register is recorded" \
                                        || bad "the founder decisions rollback did not refuse after reapply while the deletion register is recorded (exit $code)"
                                      # Deletions made by the tests in between are reported first, as the drain would.
                                      "${PSQL[@]}" -c "select public.svc_deletion_register_reported(array(select id from ops.deletion_register where reported_at is null))" >/dev/null
                                      out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-deletion-register.sql 2>&1); code=$?
                                      if [ "$PROGRESSION" = t ]; then
                                        [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                          && ok "after reapplying, the deletion register rollback refuses while progression is recorded" \
                                          || bad "the deletion register rollback did not refuse after reapply while progression is recorded (exit $code)"
                                        out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-progression.sql 2>&1); code=$?
                                        if [ "$RULES" = t ]; then
                                          [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                            && ok "after reapplying, the progression rollback refuses while the progression rules are recorded" \
                                            || bad "the progression rollback did not refuse after reapply while the progression rules are recorded (exit $code)"
                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-progression-rules.sql 2>&1); code=$?
                                          if [ "$CLOSURE" = t ]; then
                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                              && ok "after reapplying, the progression rules rollback refuses while the pilot closure is recorded" \
                                              || bad "the progression rules rollback did not refuse after reapply while the pilot closure is recorded (exit $code)"
                                            out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pilot-closure.sql 2>&1); code=$?
                                            if [ "$RELEASE" = t ]; then
                                              [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                && ok "after reapplying, the pilot closure rollback refuses while the video release decision is recorded" \
                                                || bad "the pilot closure rollback did not refuse after reapply while the video release decision is recorded (exit $code)"
                                              out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-video-release.sql 2>&1); code=$?
                                              if [ "$LINK" = t ]; then
                                                [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                  && ok "after reapplying, the video release rollback refuses while link in bio is recorded" \
                                                  || bad "the video release rollback did not refuse after reapply while link in bio is recorded (exit $code)"
                                                out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-profile-link.sql 2>&1); code=$?
                                                if [ "$PREVIEWDEF" = t ]; then
                                                  [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                    && ok "after reapplying, the profile link rollback refuses while the preview default is recorded" \
                                                    || bad "the profile link rollback did not refuse after reapply while the preview default is recorded (exit $code)"
                                                  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-preview-default.sql 2>&1); code=$?
                                                  if [ "$HANDOFF" = t ]; then
                                                    [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                      && ok "after reapplying, the preview default rollback refuses while the waitlist handoff is recorded" \
                                                      || bad "the preview default rollback did not refuse after reapply while the waitlist handoff is recorded (exit $code)"
                                                    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-waitlist-handoff.sql 2>&1); code=$?
                                                    if [ "$INVITES" = t ]; then
                                                      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                        && ok "after reapplying, the waitlist handoff rollback refuses while the waitlist invitations are recorded" \
                                                        || bad "the waitlist handoff rollback did not refuse after reapply while the waitlist invitations are recorded (exit $code)"
                                                      out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-waitlist-invitations.sql 2>&1); code=$?
                                                      if [ "$OFFICIAL" = t ] || [ "$ADSMULTI" = t ] || [ "$REFINE" = t ]; then
                                                        [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                          && ok "after reapplying, the waitlist invitations rollback refuses while a later migration is recorded" \
                                                          || bad "the waitlist invitations rollback did not refuse after reapply while a later migration is recorded (exit $code)"
                                                        if [ "$OFFICIAL" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-account.sql 2>&1); code=$?
                                                          if [ "$ADSMULTI" = t ] || [ "$REFINE" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the official account rollback refuses while ads multi category is recorded" \
                                                              || bad "the official account rollback did not refuse after reapply while ads multi category is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the official account rollback check passes again" \
                                                              || bad "official account rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$ADSMULTI" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ads-multi-category.sql 2>&1); code=$?
                                                          if [ "$REFINE" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the ads multi category rollback refuses while the official refinements are recorded" \
                                                              || bad "the ads multi category rollback did not refuse after reapply while the official refinements are recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the ads multi category rollback check passes again" \
                                                              || bad "ads multi category rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$REFINE" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-refinements.sql 2>&1); code=$?
                                                          if [ "$COHORT" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the official refinements rollback refuses while the acquisition cohort is recorded" \
                                                              || bad "the official refinements rollback did not refuse after reapply while the acquisition cohort is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the official refinements rollback check passes again" \
                                                              || bad "official refinements rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$COHORT" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-acquisition-cohort.sql 2>&1); code=$?
                                                          if [ "$POLICIES" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the acquisition cohort rollback refuses while policy acceptance is recorded" \
                                                              || bad "the acquisition cohort rollback did not refuse after reapply while policy acceptance is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the acquisition cohort rollback check passes again" \
                                                              || bad "acquisition cohort rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$POLICIES" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance.sql 2>&1); code=$?
                                                          if [ "$CONNECTION" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the policy acceptance rollback refuses while connection progression is recorded" \
                                                              || bad "the policy acceptance rollback did not refuse after reapply while connection progression is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the policy acceptance rollback check passes again" \
                                                              || bad "policy acceptance rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$CONNECTION" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-connection-progression.sql 2>&1); code=$?
                                                          if [ "$CORRECTIONS" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the connection progression rollback refuses while the Discover corrections are recorded" \
                                                              || bad "the connection progression rollback did not refuse after reapply while the Discover corrections are recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the connection progression rollback check passes again" \
                                                              || bad "connection progression rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$CORRECTIONS" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discovery-corrections.sql 2>&1); code=$?
                                                          if [ "$GUARD" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the Discover corrections rollback refuses while the qualification basis guard is recorded" \
                                                              || bad "the Discover corrections rollback did not refuse after reapply while the qualification basis guard is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the Discover corrections rollback check passes again" \
                                                              || bad "Discover corrections rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$GUARD" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-qualification-basis-guard.sql 2>&1); code=$?
                                                          if [ "$REACCEPT" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the qualification basis guard rollback refuses while policy re-acceptance is recorded" \
                                                              || bad "the qualification basis guard rollback did not refuse after reapply while policy re-acceptance is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the qualification basis guard rollback check passes again" \
                                                              || bad "qualification basis guard rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$REACCEPT" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-reacceptance.sql 2>&1); code=$?
                                                          if [ "$ENFORCE" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the policy re-acceptance rollback refuses while policy acceptance enforcement is recorded" \
                                                              || bad "the policy re-acceptance rollback did not refuse after reapply while policy acceptance enforcement is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the policy re-acceptance rollback check passes again" \
                                                              || bad "policy re-acceptance rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$ENFORCE" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance-enforcement.sql 2>&1); code=$?
                                                          if [ "$UXBASE" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the policy acceptance enforcement rollback refuses while the SP-UX-001 baseline is recorded" \
                                                              || bad "the policy acceptance enforcement rollback did not refuse after reapply while the SP-UX-001 baseline is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the policy acceptance enforcement rollback check passes again" \
                                                              || bad "policy acceptance enforcement rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$UXBASE" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-baseline.sql 2>&1); code=$?
                                                          if [ "$UXREF" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the SP-UX-001 baseline rollback refuses while the SP-UX-001 refinement is recorded" \
                                                              || bad "the SP-UX-001 baseline rollback did not refuse after reapply while the SP-UX-001 refinement is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the SP-UX-001 baseline rollback check passes again" \
                                                              || bad "SP-UX-001 baseline rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$UXREF" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-refinement.sql 2>&1); code=$?
                                                          if [ "$VIEWSW" = t ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the SP-UX-001 refinement rollback refuses while the viewer counts switch is recorded" \
                                                              || bad "the SP-UX-001 refinement rollback did not refuse after reapply while the viewer counts switch is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the SP-UX-001 refinement rollback check passes again" \
                                                              || bad "SP-UX-001 refinement rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        if [ "$VIEWSW" = t ]; then
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-viewer-counts-switch.sql 2>&1); code=$?
                                                          if [ ${#UX2_RECORDED[@]} -gt 0 ]; then
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, the viewer counts switch rollback refuses while a later SP-UX-002 migration is recorded" \
                                                              || bad "the viewer counts switch rollback did not refuse after reapply while a later SP-UX-002 migration is recorded (exit $code)"
                                                          else
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, the viewer counts switch rollback check passes again" \
                                                              || bad "viewer counts switch rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          fi
                                                        fi
                                                        # SP-UX-002: only the newest one's rollback check passes; each older one refuses.
                                                        for i in "${!UX2_RECORDED[@]}"; do
                                                          IFS='|' read -r _ ux2_sql _ ux2_label _ <<<"${UX2_RECORDED[$i]}"
                                                          out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$ux2_sql" 2>&1); code=$?
                                                          if [ $i -eq 0 ]; then
                                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                              && ok "after reapplying, $ux2_label rollback check passes again" \
                                                              || bad "$ux2_label rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                          else
                                                            [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
                                                              && ok "after reapplying, $ux2_label rollback refuses while a later migration is recorded" \
                                                              || bad "$ux2_label rollback did not refuse after reapply while a later migration is recorded (exit $code)"
                                                          fi
                                                        done
                                                      else
                                                      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                        && ok "after reapplying, the waitlist invitations rollback check passes again" \
                                                        || bad "waitlist invitations rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                      fi
                                                    else
                                                    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                      && ok "after reapplying, the waitlist handoff rollback check passes again" \
                                                      || bad "waitlist handoff rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                    fi
                                                  else
                                                  [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                    && ok "after reapplying, the preview default rollback check passes again" \
                                                    || bad "preview default rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                  fi
                                                else
                                                [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                  && ok "after reapplying, the profile link rollback check passes again" \
                                                  || bad "profile link rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                                fi
                                              else
                                              [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                                && ok "after reapplying, the video release rollback check passes again" \
                                                || bad "video release rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                              fi
                                            else
                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                              && ok "after reapplying, the pilot closure rollback check passes again" \
                                              || bad "pilot closure rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                            fi
                                          else
                                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                              && ok "after reapplying, the progression rules rollback check passes again" \
                                              || bad "progression rules rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                          fi
                                        else
                                          [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                            && ok "after reapplying, the progression rollback check passes again" \
                                            || bad "progression rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                        fi
                                      else
                                        [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                          && ok "after reapplying, the deletion register rollback check passes again" \
                                          || bad "deletion register rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                      fi
                                    else
                                      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                        && ok "after reapplying, the founder decisions rollback check passes again" \
                                        || bad "founder decisions rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                    fi
                                  else
                                    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                      && ok "after reapplying, the release hardening rollback check passes again" \
                                      || bad "release hardening rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                  fi
                                else
                                  [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                    && ok "after reapplying, the video posts rollback check passes again" \
                                    || bad "video posts rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                                fi
                              else
                                [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                  && ok "after reapplying, the privacy and switches rollback check passes again" \
                                  || bad "privacy and switches rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                              fi
                            else
                              [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                                && ok "after reapplying, the unified onboarding rollback check passes again" \
                                || bad "unified onboarding rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                            fi
                          else
                            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                              && ok "after reapplying, the intelligence rollback check passes again" \
                              || bad "intelligence rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                          fi
                        else
                          [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                            && ok "after reapplying, the ad creatives rollback check passes again" \
                            || bad "ad creatives rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                        fi
                      else
                        [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                          && ok "after reapplying, the advertising rollback check passes again" \
                          || bad "advertising rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                      fi
                    else
                      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                        && ok "after reapplying, the governance refinements rollback check passes again" \
                        || bad "governance refinements rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                    fi
                  else
                    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                      && ok "after reapplying, the governance rollback check passes again" \
                      || bad "governance rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                  fi
                else
                  [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                    && ok "after reapplying, the rewards rollback check passes again" \
                    || bad "rewards rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
                fi
              else
                [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                  && ok "after reapplying, the previews rollback check passes again" \
                  || bad "previews rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
              fi
            else
              [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
                && ok "after reapplying, the discovery rollback check passes again" \
                || bad "discovery rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
            fi
          else
            [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
              && ok "after reapplying, the content rollback check passes again" \
              || bad "content rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
          fi
        else
          [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
            && ok "after reapplying, the relationships rollback check passes again" \
            || bad "relationships rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
        fi
      else
        [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
          && ok "after reapplying, the foundation v2 rollback check passes again" \
          || bad "foundation v2 rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
      fi
    else
      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
        && ok "after reapplying, the member launch gate rollback check passes again" \
        || bad "member launch gate rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$AUDIENCE" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-photo-audience.sql 2>&1); code=$?
    if [ "$GATE" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the photo audience rollback refuses while the member launch gate is recorded" \
        || bad "the photo audience rollback did not refuse after reapply while the gate is recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the photo audience rollback check passes again" \
      || bad "photo audience rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$PHOTOS" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-post-photos.sql 2>&1); code=$?
    if [ "$AUDIENCE" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the photo posts rollback refuses while the photo audience is recorded" \
        || bad "the photo posts rollback did not refuse after reapply while the photo audience is recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the photo posts rollback check passes again" \
      || bad "photo posts rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$FEEDBACK" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-feedback.sql 2>&1); code=$?
    if [ "$PHOTOS" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the feedback rollback refuses while photo posts are recorded" \
        || bad "the feedback rollback did not refuse after reapply while photo posts are recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the feedback rollback check passes again" \
      || bad "feedback rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$AVATARS" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-avatars.sql 2>&1); code=$?
    if [ "$FEEDBACK" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the profile pictures rollback refuses while feedback is recorded" \
        || bad "the profile pictures rollback did not refuse after reapply while feedback is recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the profile pictures rollback check passes again" \
      || bad "profile pictures rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$MODERATION" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-moderation.sql 2>&1); code=$?
    if [ "$AVATARS" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the moderation rollback refuses while profile pictures are recorded" \
        || bad "the moderation rollback did not refuse after reapply while profile pictures are recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the moderation rollback check passes again" \
      || bad "moderation rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$DETAILS" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-profile-details.sql 2>&1); code=$?
    if [ "$MODERATION" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the profile details rollback refuses while moderation is recorded" \
        || bad "the profile details rollback did not refuse after reapply while moderation is recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the profile details rollback check passes again" \
      || bad "profile details rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$MEMBER" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-access.sql 2>&1); code=$?
    if [ "$DETAILS" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the pilot membership rollback refuses while profile details are recorded" \
        || bad "the pilot membership rollback did not refuse after reapply while profile details are recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the pilot membership rollback check passes again" \
      || bad "pilot membership rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$VIEWED" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-viewed-state.sql 2>&1); code=$?
    if [ "$MEMBER" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the viewed state rollback refuses while pilot membership is recorded" \
        || bad "the viewed state rollback did not refuse after reapply while pilot membership is recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the viewed state rollback check passes again" \
      || bad "viewed state rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$INNER" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-inner-clique.sql 2>&1); code=$?
    if [ "$VIEWED" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the Inner Clique rollback refuses while viewed state is recorded" \
        || bad "the Inner Clique rollback did not refuse after reapply while viewed state is recorded (exit $code)"
    else
    [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
      && ok "after reapplying, the Inner Clique rollback check passes again" \
      || bad "Inner Clique rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
    # Relationships (20261201000000) removes the limit again once it is reapplied.
    [ "$("${PSQL[@]}" -c "select prosrc ~ '>= 25' from pg_proc where oid = 'social.clique_members_guard()'::regprocedure")" = "$([ "$RELATIONSHIPS" = t ] && echo f || echo t)" ] \
      && ok "after reapplying, the Clique guard is as the newest migration defines it" || bad "after reapplying, the Clique guard is not as the newest migration defines it"
  fi
  if [ "$REQUESTS" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-publishing-requests.sql 2>&1); code=$?
    if [ "$INNER" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the publishing request ids rollback refuses while the Inner Clique is recorded" \
        || bad "the publishing request ids rollback did not refuse after reapply while the Inner Clique is recorded (exit $code)"
    else
      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
        && ok "after reapplying, the publishing request ids rollback check passes again" \
        || bad "publishing request ids rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$PLATFORM" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-platform-access.sql 2>&1); code=$?
    if [ "$REQUESTS" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the platform function access rollback refuses while publishing request ids is recorded" \
        || bad "the platform function access rollback did not refuse after reapply while publishing request ids is recorded (exit $code)"
    else
      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
        && ok "after reapplying, the platform function access rollback check passes again" \
        || bad "platform function access rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$SOCIAL_APPLIED" = t ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-social.sql 2>&1); code=$?
    if [ "$PLATFORM" = t ]; then
      # With relationships recorded, app_follow(uuid) has a second argument, so the
      # social core rollback refuses even earlier: its inventory no longer matches.
      [ $code -ne 0 ] && grep -Eq "later migration$([ "$RELATIONSHIPS" = t ] && echo '|expected objects are missing')" <<<"$out" \
        && ok "after reapplying, the social core rollback refuses while platform function access is recorded" \
        || bad "the social core rollback did not refuse after reapply while platform function access is recorded (exit $code)"
    else
      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
        && ok "after reapplying, the social core rollback check passes again" \
        || bad "social core rollback check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
  if [ "$ACQ" = 1 ]; then
    out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-acquisition.sql 2>&1); code=$?
    if [ "$SOCIAL_APPLIED" = t ]; then
      [ $code -ne 0 ] && grep -q 'later migration' <<<"$out" \
        && ok "after reapplying, the acquisition rollback refuses while the social core is recorded" \
        || bad "the acquisition rollback did not refuse after reapply while the social core is recorded (exit $code)"
    else
      [ $code -eq 0 ] && grep -q 'Check only' <<<"$out" \
        && ok "after reapplying, the acquisition rollback check passes again" \
        || bad "acquisition check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
    fi
  fi
else
  out=$(rollback check ""); code=$?
  [ $code -eq 0 ] && ok "after reapplying, a new check run passes again" || bad "check after reapply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
fi

# Everything is reapplied, so the launch gate is closed again: reopen it (recorded) for the suites that follow.
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh >/dev/null || bad "could not reopen the launch gate for the next suites"
echo "Rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
