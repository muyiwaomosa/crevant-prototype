// TEST ONLY: runs only against a LOCAL Supabase (CI's Integration job, via
// scripts/db/request-ids-fallback-test.sh). Skipped everywhere else.
//
// The app's real API code (createSupabaseApi, through supabase-js and
// PostgREST) against both database schemas:
//   1. The old schema (the request id versions removed with their staging
//      rollback): posting and commenting still work, once each, through the
//      fallback to the original calls.
//   2. The new schema (the migration reapplied): the same request id sent
//      twice is one post, through the server's request id.
// The later migrations (every one in LATER, through SP-UX-003's Discover eligibility 20270118100000; among them member launch gate 20261129000000, photo audience 20261128000000, photo posts 20261127000000, feedback 20261126000000, profile pictures 20261125000000, moderation 20261124000000, profile details 20261123000000, pilot membership 20261122000000, viewed state
// 20261121000000, then the Inner Clique 20261120000000) are rolled back
// first, newest first, and reapplied last,
// oldest first, because each staging rollback refuses while a later migration
// is recorded. Leaves every migration applied, as it found them.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseApi, newRequestId, type AppApi } from './api'

const { LOCAL_SUPABASE_API_URL: API, LOCAL_SUPABASE_ANON_KEY: ANON, LOCAL_SUPABASE_SERVICE_ROLE_KEY: SERVICE, LOCAL_SUPABASE_DB_URL: DB } = process.env
const enabled = !!(API && ANON && SERVICE && DB && /@(127\.0\.0\.1|localhost):/.test(DB))

const MIGRATION = 'supabase/migrations/20261119000000_publishing_request_ids.sql'
const ROLLBACK = 'scripts/db/staging-rollback-publishing-requests.sql'
// Newest first.
const LATER = [
  { version: '20270207000000', name: 'creator_path', file: 'supabase/migrations/20270207000000_creator_path.sql', rollback: 'scripts/db/staging-rollback-creator-path.sql', phrase: 'REMOVE CREATOR PATH' },
  { version: '20270206000000', name: 'shared_posts', file: 'supabase/migrations/20270206000000_shared_posts.sql', rollback: 'scripts/db/staging-rollback-shared-posts.sql', phrase: 'REMOVE SHARED POSTS' },
  { version: '20270205000000', name: 'video_ads', file: 'supabase/migrations/20270205000000_video_ads.sql', rollback: 'scripts/db/staging-rollback-video-ads.sql', phrase: 'REMOVE VIDEO ADS' },
  { version: '20270204000000', name: 'ad_campaigns', file: 'supabase/migrations/20270204000000_ad_campaigns.sql', rollback: 'scripts/db/staging-rollback-ad-campaigns.sql', phrase: 'REMOVE AD CAMPAIGNS' },
  { version: '20270203000000', name: 'long_video_pilot', file: 'supabase/migrations/20270203000000_long_video_pilot.sql', rollback: 'scripts/db/staging-rollback-long-video-pilot.sql', phrase: 'REMOVE LONG VIDEO PILOT' },
  { version: '20270202000000', name: 'video_measurement', file: 'supabase/migrations/20270202000000_video_measurement.sql', rollback: 'scripts/db/staging-rollback-video-measurement.sql', phrase: 'REMOVE VIDEO MEASUREMENT' },
  { version: '20270201000000', name: 'ad_test', file: 'supabase/migrations/20270201000000_ad_test.sql', rollback: 'scripts/db/staging-rollback-ad-test.sql', phrase: 'REMOVE TEST ADS' },
  { version: '20270131990000', name: 'push_notifications', file: 'supabase/migrations/20270131990000_push_notifications.sql', rollback: 'scripts/db/staging-rollback-push-notifications.sql', phrase: 'REMOVE PUSH NOTIFICATIONS' },
  { version: '20270131980000', name: 'v83_comment_photos', file: 'supabase/migrations/20270131980000_v83_comment_photos.sql', rollback: 'scripts/db/staging-rollback-v83-comment-photos.sql', phrase: 'REMOVE V83 COMMENT PHOTOS' },
  { version: '20270131970000', name: 'v83_video_only_reactions', file: 'supabase/migrations/20270131970000_v83_video_only_reactions.sql', rollback: 'scripts/db/staging-rollback-v83-video-only-reactions.sql', phrase: 'REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000' },
  { version: '20270131800000', name: 'v81_reactions_member', file: 'supabase/migrations/20270131800000_v81_reactions_member.sql', rollback: 'scripts/db/rollback-v81-reactions-member.sql', phrase: 'REMOVE V8.1 REACTIONS 20270131800000' },
  { version: '20270131700000', name: 'v81_champions_member', file: 'supabase/migrations/20270131700000_v81_champions_member.sql', rollback: 'scripts/db/rollback-v81-champions-member.sql', phrase: 'REMOVE V8.1 CHAMPIONS 20270131700000' },
  { version: '20270131600000', name: 'v81_post_extras', file: 'supabase/migrations/20270131600000_v81_post_extras.sql', rollback: 'scripts/db/staging-rollback-v81-post-extras.sql', phrase: 'REMOVE V81 POST EXTRAS' },
  { version: '20270131400000', name: 'v8_champions_avatars', file: 'supabase/migrations/20270131400000_v8_champions_avatars.sql', rollback: 'scripts/db/staging-rollback-v8-champions-avatars.sql', phrase: 'REMOVE STAGING V8 CHAMPIONS AVATARS' },
  { version: '20270131300000', name: 'v8_small_reads', file: 'supabase/migrations/20270131300000_v8_small_reads.sql', rollback: 'scripts/db/staging-rollback-v8-small-reads.sql', phrase: 'REMOVE STAGING V8 SMALL READS' },
  { version: '20270131200000', name: 'v8_reactions_data', file: 'supabase/migrations/20270131200000_v8_reactions_data.sql', rollback: 'scripts/db/staging-rollback-v8-reactions.sql', phrase: 'REMOVE STAGING V8 REACTIONS' },
  { version: '20270131100000', name: 'design_v3', file: 'supabase/migrations/20270131100000_design_v3.sql', rollback: 'scripts/db/staging-rollback-design-v3.sql', phrase: 'REMOVE STAGING DESIGN V3' },
  { version: '20270131000000', name: 'ux13_first_run_interests', file: 'supabase/migrations/20270131000000_ux13_first_run_interests.sql', rollback: 'scripts/db/staging-rollback-ux13-first-run-interests.sql', phrase: 'REMOVE STAGING UX13 FIRST RUN INTERESTS' },
  { version: '20270130900000', name: 'sp007_clique_fast', file: 'supabase/migrations/20270130900000_sp007_clique_fast.sql', rollback: 'scripts/db/staging-rollback-sp007-clique-fast.sql', phrase: 'REMOVE STAGING SP007 CLIQUE FAST' },
  { version: '20270130700000', name: 'sp007_video_poster_runner', file: 'supabase/migrations/20270130700000_sp007_video_poster_runner.sql', rollback: 'scripts/db/staging-rollback-sp007-video-poster-runner.sql', phrase: 'REMOVE STAGING SP007 VIDEO POSTER RUNNER' },
  { version: '20270130600000', name: 'sp007_video_poster_backfill', file: 'supabase/migrations/20270130600000_sp007_video_poster_backfill.sql', rollback: 'scripts/db/staging-rollback-sp007-video-poster-backfill.sql', phrase: 'REMOVE STAGING SP007 VIDEO POSTER BACKFILL' },
  { version: '20270130500000', name: 'sp007_visual_first', file: 'supabase/migrations/20270130500000_sp007_visual_first.sql', rollback: 'scripts/db/staging-rollback-sp007-visual-first.sql', phrase: 'REMOVE STAGING SP007 VISUAL FIRST' },
  { version: '20270130400000', name: 'sp007_conversations_v2', file: 'supabase/migrations/20270130400000_sp007_conversations_v2.sql', rollback: 'scripts/db/staging-rollback-sp007-conversations-v2.sql', phrase: 'REMOVE STAGING SP007 CONVERSATIONS V2' },
  { version: '20270130300000', name: 'sp005_dashboard_glance', file: 'supabase/migrations/20270130300000_sp005_dashboard_glance.sql', rollback: 'scripts/db/staging-rollback-sp005-dashboard-glance.sql', phrase: 'REMOVE STAGING SP005 DASHBOARD GLANCE' },
  { version: '20270130200000', name: 'sp005_dashboard_components', file: 'supabase/migrations/20270130200000_sp005_dashboard_components.sql', rollback: 'scripts/db/staging-rollback-sp005-dashboard-components.sql', phrase: 'REMOVE STAGING SP005 DASHBOARD COMPONENTS' },
  { version: '20270130100000', name: 'sp005_leaderboard_categories', file: 'supabase/migrations/20270130100000_sp005_leaderboard_categories.sql', rollback: 'scripts/db/staging-rollback-sp005-leaderboard-categories.sql', phrase: 'REMOVE STAGING SP005 LEADERBOARD CATEGORIES' },
  { version: '20270130000000', name: 'sp005_revised_engine', file: 'supabase/migrations/20270130000000_sp005_revised_engine.sql', rollback: 'scripts/db/staging-rollback-sp005-revised-engine.sql', phrase: 'REMOVE STAGING SP005 REVISED ENGINE' },
  { version: '20270129800000', name: 'sp005_sequenced_mentions', file: 'supabase/migrations/20270129800000_sp005_sequenced_mentions.sql', rollback: 'scripts/db/staging-rollback-sp005-sequenced-mentions.sql', phrase: 'REMOVE STAGING SP005 SEQUENCED MENTIONS' },
  { version: '20270129700000', name: 'sp005_waitlist_waves', file: 'supabase/migrations/20270129700000_sp005_waitlist_waves.sql', rollback: 'scripts/db/staging-rollback-sp005-waitlist-waves.sql', phrase: 'REMOVE STAGING SP005 WAITLIST WAVES' },
  { version: '20270129600000', name: 'sp005_founder_intelligence', file: 'supabase/migrations/20270129600000_sp005_founder_intelligence.sql', rollback: 'scripts/db/staging-rollback-sp005-founder-intelligence.sql', phrase: 'REMOVE STAGING SP005 FOUNDER INTELLIGENCE' },
  { version: '20270129580000', name: 'sp005_reaction_permanence', file: 'supabase/migrations/20270129580000_sp005_reaction_permanence.sql', rollback: 'scripts/db/staging-rollback-sp005-reaction-permanence.sql', phrase: 'REMOVE STAGING SP005 REACTION PERMANENCE' },
  { version: '20270129550000', name: 'sp005_leaderboard_decisions', file: 'supabase/migrations/20270129550000_sp005_leaderboard_decisions.sql', rollback: 'scripts/db/staging-rollback-sp005-leaderboard-decisions.sql', phrase: 'REMOVE STAGING SP005 LEADERBOARD DECISIONS' },
  { version: '20270129400000', name: 'sp005_split_journey', file: 'supabase/migrations/20270129400000_sp005_split_journey.sql', rollback: 'scripts/db/staging-rollback-sp005-split-journey.sql', phrase: 'REMOVE STAGING SP005 SPLIT JOURNEY' },
  { version: '20270129300000', name: 'sp005_live_engine', file: 'supabase/migrations/20270129300000_sp005_live_engine.sql', rollback: 'scripts/db/staging-rollback-sp005-live-engine.sql', phrase: 'REMOVE STAGING SP005 LIVE ENGINE' },
  { version: '20270129200000', name: 'sp005_program_switches', file: 'supabase/migrations/20270129200000_sp005_program_switches.sql', rollback: 'scripts/db/staging-rollback-sp005-program-switches.sql', phrase: 'REMOVE STAGING SP005 PROGRAM SWITCHES' },
  { version: '20270129100000', name: 'sp005_waitlist_application', file: 'supabase/migrations/20270129100000_sp005_waitlist_application.sql', rollback: 'scripts/db/staging-rollback-sp005-waitlist-application.sql', phrase: 'REMOVE STAGING SP005 WAITLIST APPLICATION' },
  { version: '20270129000000', name: 'sp005_interface', file: 'supabase/migrations/20270129000000_sp005_interface.sql', rollback: 'scripts/db/staging-rollback-sp005-interface.sql', phrase: 'REMOVE STAGING SP005 INTERFACE' },
  { version: '20270128900000', name: 'sp004_mention_recipient_acceptance', file: 'supabase/migrations/20270128900000_sp004_mention_recipient_acceptance.sql', rollback: 'scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql', phrase: 'REMOVE STAGING SP004 MENTION RECIPIENT ACCEPTANCE' },
  { version: '20270128800000', name: 'sp004_mention_cleanup', file: 'supabase/migrations/20270128800000_sp004_mention_cleanup.sql', rollback: 'scripts/db/staging-rollback-sp004-mention-cleanup.sql', phrase: 'REMOVE STAGING SP004 MENTION CLEANUP' },
  { version: '20270128700000', name: 'sp004_clique_limit', file: 'supabase/migrations/20270128700000_sp004_clique_limit.sql', rollback: 'scripts/db/staging-rollback-sp004-clique-limit.sql', phrase: 'REMOVE STAGING SP004 CLIQUE LIMIT' },
  { version: '20270128600000', name: 'sp004_video_autoplay', file: 'supabase/migrations/20270128600000_sp004_video_autoplay.sql', rollback: 'scripts/db/staging-rollback-sp004-video-autoplay.sql', phrase: 'REMOVE STAGING SP004 VIDEO AUTOPLAY' },
  { version: '20270128500000', name: 'sp004_live_camera', file: 'supabase/migrations/20270128500000_sp004_live_camera.sql', rollback: 'scripts/db/staging-rollback-sp004-live-camera.sql', phrase: 'REMOVE STAGING SP004 LIVE CAMERA' },
  { version: '20270128400000', name: 'sp004_take_report_evidence', file: 'supabase/migrations/20270128400000_sp004_take_report_evidence.sql', rollback: 'scripts/db/staging-rollback-sp004-take-report-evidence.sql', phrase: 'REMOVE STAGING SP004 TAKE REPORT EVIDENCE' },
  { version: '20270128300000', name: 'sp004_take_sequence', file: 'supabase/migrations/20270128300000_sp004_take_sequence.sql', rollback: 'scripts/db/staging-rollback-sp004-take-sequence.sql', phrase: 'REMOVE STAGING SP004 TAKE SEQUENCE' },
  { version: '20270128200000', name: 'sp004_creator_styling', file: 'supabase/migrations/20270128200000_sp004_creator_styling.sql', rollback: 'scripts/db/staging-rollback-sp004-creator-styling.sql', phrase: 'REMOVE STAGING SP004 CREATOR STYLING' },
  { version: '20270128100000', name: 'sp004_take_switches', file: 'supabase/migrations/20270128100000_sp004_take_switches.sql', rollback: 'scripts/db/staging-rollback-sp004-take-switches.sql', phrase: 'REMOVE STAGING SP004 TAKE SWITCHES' },
  { version: '20270128000000', name: 'sp004_design_v2', file: 'supabase/migrations/20270128000000_sp004_design_v2.sql', rollback: 'scripts/db/staging-rollback-sp004-design-v2.sql', phrase: 'REMOVE STAGING SP004 DESIGN V2' },
  { version: '20270127900000', name: 'sp004_mentions', file: 'supabase/migrations/20270127900000_sp004_mentions.sql', rollback: 'scripts/db/staging-rollback-sp004-mentions.sql', phrase: 'REMOVE STAGING SP004 MENTIONS' },
  { version: '20270127800000', name: 'sp004_ui_switches', file: 'supabase/migrations/20270127800000_sp004_ui_switches.sql', rollback: 'scripts/db/staging-rollback-sp004-ui-switches.sql', phrase: 'REMOVE STAGING SP004 UI SWITCHES' },
  { version: '20270127700000', name: 'sp004_home_own_posts', file: 'supabase/migrations/20270127700000_sp004_home_own_posts.sql', rollback: 'scripts/db/staging-rollback-sp004-home-own-posts.sql', phrase: 'REMOVE STAGING HOME OWN POSTS' },
  { version: '20270127600000', name: 'pkga_earning_rules_compat', file: 'supabase/migrations/20270127600000_pkga_earning_rules_compat.sql', rollback: 'scripts/db/staging-rollback-pkga-earning-rules-compat.sql', phrase: 'REMOVE STAGING EARNING RULES COMPAT' },
  { version: '20270127500000', name: 'pkge_bell_count', file: 'supabase/migrations/20270127500000_pkge_bell_count.sql', rollback: 'scripts/db/staging-rollback-pkge-bell-count.sql', phrase: 'REMOVE STAGING PACKAGE E BELL FIX' },
  { version: '20270127400000', name: 'pkgf_pilot_split', file: 'supabase/migrations/20270127400000_pkgf_pilot_split.sql', rollback: 'scripts/db/staging-rollback-pkgf-pilot-split.sql', phrase: 'REMOVE STAGING PACKAGE F' },
  { version: '20270127300000', name: 'pkge_activity', file: 'supabase/migrations/20270127300000_pkge_activity.sql', rollback: 'scripts/db/staging-rollback-pkge-activity.sql', phrase: 'REMOVE STAGING PACKAGE E' },
  { version: '20270127200000', name: 'pkgd_conversations', file: 'supabase/migrations/20270127200000_pkgd_conversations.sql', rollback: 'scripts/db/staging-rollback-pkgd-conversations.sql', phrase: 'REMOVE STAGING PACKAGE D' },
  { version: '20270127100000', name: 'pkgc_reactions', file: 'supabase/migrations/20270127100000_pkgc_reactions.sql', rollback: 'scripts/db/staging-rollback-pkgc-reactions.sql', phrase: 'REMOVE STAGING PACKAGE C' },
  { version: '20270127000000', name: 'pkgb_shadow_engine', file: 'supabase/migrations/20270127000000_pkgb_shadow_engine.sql', rollback: 'scripts/db/staging-rollback-pkgb-shadow-engine.sql', phrase: 'REMOVE STAGING PACKAGE B' },
  { version: '20270126900000', name: 'pkga_my_split_interest', file: 'supabase/migrations/20270126900000_pkga_my_split_interest.sql', rollback: 'scripts/db/staging-rollback-pkga-my-split.sql', phrase: 'REMOVE STAGING PACKAGE A' },
  { version: '20270126800000', name: 'pts2_video_attention', file: 'supabase/migrations/20270126800000_pts2_video_attention.sql', rollback: 'scripts/db/staging-rollback-pts2-video-attention.sql', phrase: 'REMOVE STAGING PTS-2 VIDEO ATTENTION' },
  { version: '20270126700000', name: 'ir1_registration_name_guard', file: 'supabase/migrations/20270126700000_ir1_registration_name_guard.sql', rollback: 'scripts/db/staging-rollback-ir1-registration-name-guard.sql', phrase: 'REMOVE STAGING IR-1 NAME GUARD' },
  { version: '20270126600000', name: 'ux13_home_recommendations', file: 'supabase/migrations/20270126600000_ux13_home_recommendations.sql', rollback: 'scripts/db/staging-rollback-ux13-home-recommendations.sql', phrase: 'REMOVE STAGING UX13 HOME RECOMMENDATIONS' },
  { version: '20270126500000', name: 'ux13_champions', file: 'supabase/migrations/20270126500000_ux13_champions.sql', rollback: 'scripts/db/staging-rollback-ux13-champions.sql', phrase: 'REMOVE STAGING UX13 CHAMPIONS' },
  { version: '20270126400000', name: 'ux13_feedback_recognition', file: 'supabase/migrations/20270126400000_ux13_feedback_recognition.sql', rollback: 'scripts/db/staging-rollback-ux13-feedback-recognition.sql', phrase: 'REMOVE STAGING UX13 FEEDBACK RECOGNITION' },
  { version: '20270126300000', name: 'ux13_topics_interests', file: 'supabase/migrations/20270126300000_ux13_topics_interests.sql', rollback: 'scripts/db/staging-rollback-ux13-topics-interests.sql', phrase: 'REMOVE STAGING UX13 TOPICS INTERESTS' },
  { version: '20270126100000', name: 'ux13_home_measurement', file: 'supabase/migrations/20270126100000_ux13_home_measurement.sql', rollback: 'scripts/db/staging-rollback-ux13-home-measurement.sql', phrase: 'REMOVE STAGING UX13 HOME MEASUREMENT' },
  { version: '20270126000000', name: 'ux13_groundwork', file: 'supabase/migrations/20270126000000_ux13_groundwork.sql', rollback: 'scripts/db/staging-rollback-ux13-groundwork.sql', phrase: 'REMOVE STAGING UX13 GROUNDWORK' },
  { version: '20270125000000', name: 'sample_media', file: 'supabase/migrations/20270125000000_sample_media.sql', rollback: 'scripts/db/staging-rollback-sample-media.sql', phrase: 'REMOVE STAGING SAMPLE MEDIA' },
  { version: '20270124300000', name: 'referral_auto_confirm', file: 'supabase/migrations/20270124300000_referral_auto_confirm.sql', rollback: 'scripts/db/staging-rollback-referral-auto-confirm.sql', phrase: 'REMOVE STAGING REFERRAL AUTO CONFIRM' },
  { version: '20270124200000', name: 'rehearsal_acceptance_order', file: 'supabase/migrations/20270124200000_rehearsal_acceptance_order.sql', rollback: 'scripts/db/staging-rollback-rehearsal-acceptance-order.sql', phrase: 'REMOVE STAGING REHEARSAL ACCEPTANCE ORDER' },
  { version: '20270124100000', name: 'creator_insights_thresholds', file: 'supabase/migrations/20270124100000_creator_insights_thresholds.sql', rollback: 'scripts/db/staging-rollback-creator-insights-thresholds.sql', phrase: 'REMOVE STAGING CREATOR INSIGHTS THRESHOLDS' },
  { version: '20270124000000', name: 'founder_reporting_identity', file: 'supabase/migrations/20270124000000_founder_reporting_identity.sql', rollback: 'scripts/db/staging-rollback-founder-reporting-identity.sql', phrase: 'REMOVE STAGING FOUNDER REPORTING IDENTITY' },
  { version: '20270123000000', name: 'referral_visibility', file: 'supabase/migrations/20270123000000_referral_visibility.sql', rollback: 'scripts/db/staging-rollback-referral-visibility.sql', phrase: 'REMOVE STAGING REFERRAL VISIBILITY' },
  { version: '20270122000000', name: 'sample_economics_isolation', file: 'supabase/migrations/20270122000000_sample_economics_isolation.sql', rollback: 'scripts/db/staging-rollback-sample-economics.sql', phrase: 'REMOVE STAGING SAMPLE ECONOMICS' },
  { version: '20270121000000', name: 'sample_creators', file: 'supabase/migrations/20270121000000_sample_creators.sql', rollback: 'scripts/db/staging-rollback-sample-creators.sql', phrase: 'REMOVE STAGING SAMPLE CREATORS' },
  { version: '20270120000000', name: 'required_policy_versions', file: 'supabase/migrations/20270120000000_required_policy_versions.sql', rollback: 'scripts/db/staging-rollback-required-policy-versions.sql', phrase: 'REMOVE STAGING REQUIRED POLICY VERSIONS' },
  { version: '20270119000000', name: 'registration_journey', file: 'supabase/migrations/20270119000000_registration_journey.sql', rollback: 'scripts/db/staging-rollback-registration-journey.sql', phrase: 'REMOVE STAGING REGISTRATION JOURNEY' },
  { version: '20270118100000', name: 'discover_eligibility', file: 'supabase/migrations/20270118100000_discover_eligibility.sql', rollback: 'scripts/db/staging-rollback-discover-eligibility.sql', phrase: 'REMOVE STAGING DISCOVER ELIGIBILITY' },
  { version: '20270118000000', name: 'reading_v3', file: 'supabase/migrations/20270118000000_reading_v3.sql', rollback: 'scripts/db/staging-rollback-reading-v3.sql', phrase: 'REMOVE STAGING READING V3' },
  { version: '20270117000000', name: 'creator_post_labels', file: 'supabase/migrations/20270117000000_creator_post_labels.sql', rollback: 'scripts/db/staging-rollback-creator-post-labels.sql', phrase: 'REMOVE STAGING CREATOR POST LABELS' },
  { version: '20270116000000', name: 'loyalty_legacy_handover', file: 'supabase/migrations/20270116000000_loyalty_legacy_handover.sql', rollback: 'scripts/db/staging-rollback-loyalty-legacy-handover.sql', phrase: 'REMOVE STAGING LOYALTY LEGACY HANDOVER' },
  { version: '20270115000000', name: 'audience_source_privacy', file: 'supabase/migrations/20270115000000_audience_source_privacy.sql', rollback: 'scripts/db/staging-rollback-audience-source-privacy.sql', phrase: 'REMOVE STAGING AUDIENCE SOURCE PRIVACY' },
  { version: '20270114000000', name: 'classification_fail_closed', file: 'supabase/migrations/20270114000000_classification_fail_closed.sql', rollback: 'scripts/db/staging-rollback-classification-fail-closed.sql', phrase: 'REMOVE STAGING CLASSIFICATION FAIL CLOSED' },
  { version: '20270113000000', name: 'loyalty_structure_integrity', file: 'supabase/migrations/20270113000000_loyalty_structure_integrity.sql', rollback: 'scripts/db/staging-rollback-loyalty-structure.sql', phrase: 'REMOVE STAGING LOYALTY STRUCTURE' },
  { version: '20270112000000', name: 'taxonomy_review_privacy', file: 'supabase/migrations/20270112000000_taxonomy_review_privacy.sql', rollback: 'scripts/db/staging-rollback-taxonomy-review.sql', phrase: 'REMOVE STAGING TAXONOMY REVIEW' },
  { version: '20270111000000', name: 'discover_ranking', file: 'supabase/migrations/20270111000000_discover_ranking.sql', rollback: 'scripts/db/staging-rollback-discover-ranking.sql', phrase: 'REMOVE STAGING DISCOVER RANKING' },
  { version: '20270110000000', name: 'clique_loyalty_engine', file: 'supabase/migrations/20270110000000_clique_loyalty_engine.sql', rollback: 'scripts/db/staging-rollback-clique-loyalty.sql', phrase: 'REMOVE STAGING CLIQUE LOYALTY' },
  { version: '20270109000000', name: 'classification_corrections', file: 'supabase/migrations/20270109000000_classification_corrections.sql', rollback: 'scripts/db/staging-rollback-classification-corrections.sql', phrase: 'REMOVE STAGING CLASSIFICATION CORRECTIONS' },
  { version: '20270108000000', name: 'member_preferences', file: 'supabase/migrations/20270108000000_member_preferences.sql', rollback: 'scripts/db/staging-rollback-member-preferences.sql', phrase: 'REMOVE STAGING MEMBER PREFERENCES' },
  { version: '20270106500000', name: 'intelligence_integration', file: 'supabase/migrations/20270106500000_intelligence_integration.sql', rollback: 'scripts/db/staging-rollback-intelligence-integration.sql', phrase: 'REMOVE STAGING INTELLIGENCE INTEGRATION' },
  { version: '20270106000000', name: 'reading_sessions', file: 'supabase/migrations/20270106000000_reading_sessions.sql', rollback: 'scripts/db/staging-rollback-reading-sessions.sql', phrase: 'REMOVE STAGING READING SESSIONS' },
  { version: '20270105000000', name: 'classification_queue', file: 'supabase/migrations/20270105000000_classification_queue.sql', rollback: 'scripts/db/staging-rollback-classification-queue.sql', phrase: 'REMOVE STAGING CLASSIFICATION QUEUE' },
  { version: '20270104200000', name: 'creator_profile_store', file: 'supabase/migrations/20270104200000_creator_profile_store.sql', rollback: 'scripts/db/staging-rollback-creator-profile-store.sql', phrase: 'REMOVE STAGING CREATOR PROFILE STORE' },
  { version: '20270104100000', name: 'member_focus_store', file: 'supabase/migrations/20270104100000_member_focus_store.sql', rollback: 'scripts/db/staging-rollback-member-focus-store.sql', phrase: 'REMOVE STAGING MEMBER FOCUS STORE' },
  { version: '20270104000000', name: 'taxonomy_foundation', file: 'supabase/migrations/20270104000000_taxonomy_foundation.sql', rollback: 'scripts/db/staging-rollback-taxonomy-foundation.sql', phrase: 'REMOVE STAGING TAXONOMY FOUNDATION' },
  { version: '20261231920000', name: 'ads_lifecycle', file: 'supabase/migrations/20261231920000_ads_lifecycle.sql', rollback: 'scripts/db/staging-rollback-ads-lifecycle.sql', phrase: 'REMOVE STAGING ADS LIFECYCLE' },
  { version: '20261231910000', name: 'post_connection_score', file: 'supabase/migrations/20261231910000_post_connection_score.sql', rollback: 'scripts/db/staging-rollback-post-connection-score.sql', phrase: 'REMOVE STAGING POST CONNECTION SCORE' },
  { version: '20261231900000', name: 'discover_affinity', file: 'supabase/migrations/20261231900000_discover_affinity.sql', rollback: 'scripts/db/staging-rollback-discover-affinity.sql', phrase: 'REMOVE STAGING DISCOVER AFFINITY' },
  { version: '20261231800000', name: 'pilot_caps_config', file: 'supabase/migrations/20261231800000_pilot_caps_config.sql', rollback: 'scripts/db/staging-rollback-pilot-caps-config.sql', phrase: 'REMOVE STAGING PILOT CAPS CONFIG' },
  { version: '20261231700000', name: 'home_feed_reposts', file: 'supabase/migrations/20261231700000_home_feed_reposts.sql', rollback: 'scripts/db/staging-rollback-home-feed-reposts.sql', phrase: 'REMOVE STAGING HOME FEED REPOSTS' },
  { version: '20261231600000', name: 'viewer_counts_switch', file: 'supabase/migrations/20261231600000_viewer_counts_switch.sql', rollback: 'scripts/db/staging-rollback-viewer-counts-switch.sql', phrase: 'REMOVE STAGING VIEWER COUNTS SWITCH' },
  { version: '20261231500000', name: 'ux_refinement', file: 'supabase/migrations/20261231500000_ux_refinement.sql', rollback: 'scripts/db/staging-rollback-ux-refinement.sql', phrase: 'REMOVE STAGING UX REFINEMENT' },
  { version: '20261231400000', name: 'ux_baseline', file: 'supabase/migrations/20261231400000_ux_baseline.sql', rollback: 'scripts/db/staging-rollback-ux-baseline.sql', phrase: 'REMOVE STAGING UX BASELINE' },
  { version: '20261231300000', name: 'policy_acceptance_enforcement', file: 'supabase/migrations/20261231300000_policy_acceptance_enforcement.sql', rollback: 'scripts/db/staging-rollback-policy-acceptance-enforcement.sql', phrase: 'REMOVE STAGING POLICY ENFORCEMENT' },
  { version: '20261231200000', name: 'policy_reacceptance', file: 'supabase/migrations/20261231200000_policy_reacceptance.sql', rollback: 'scripts/db/staging-rollback-policy-reacceptance.sql', phrase: 'REMOVE STAGING POLICY REACCEPTANCE' },
  { version: '20261231100000', name: 'qualification_basis_guard', file: 'supabase/migrations/20261231100000_qualification_basis_guard.sql', rollback: 'scripts/db/staging-rollback-qualification-basis-guard.sql', phrase: 'REMOVE STAGING QUALIFICATION GUARD' },
  { version: '20261231000000', name: 'discovery_corrections', file: 'supabase/migrations/20261231000000_discovery_corrections.sql', rollback: 'scripts/db/staging-rollback-discovery-corrections.sql', phrase: 'REMOVE STAGING DISCOVERY CORRECTIONS' },
  { version: '20261230000000', name: 'connection_progression', file: 'supabase/migrations/20261230000000_connection_progression.sql', rollback: 'scripts/db/staging-rollback-connection-progression.sql', phrase: 'REMOVE STAGING CONNECTION PROGRESSION' },
  { version: '20261229000000', name: 'policy_acceptance', file: 'supabase/migrations/20261229000000_policy_acceptance.sql', rollback: 'scripts/db/staging-rollback-policy-acceptance.sql', phrase: 'REMOVE STAGING POLICY ACCEPTANCE' },
  { version: '20261228000000', name: 'acquisition_cohort', file: 'supabase/migrations/20261228000000_acquisition_cohort.sql', rollback: 'scripts/db/staging-rollback-acquisition-cohort.sql', phrase: 'REMOVE STAGING ACQUISITION COHORT' },
  { version: '20261227000000', name: 'official_refinements', file: 'supabase/migrations/20261227000000_official_refinements.sql', rollback: 'scripts/db/staging-rollback-official-refinements.sql', phrase: 'REMOVE STAGING OFFICIAL REFINEMENTS' },
  { version: '20261226000000', name: 'ads_multi_category', file: 'supabase/migrations/20261226000000_ads_multi_category.sql', rollback: 'scripts/db/staging-rollback-ads-multi-category.sql', phrase: 'REMOVE STAGING ADS MULTI CATEGORY' },
  { version: '20261225000000', name: 'official_account', file: 'supabase/migrations/20261225000000_official_account.sql', rollback: 'scripts/db/staging-rollback-official-account.sql', phrase: 'REMOVE STAGING OFFICIAL ACCOUNT' },
  { version: '20261224000000', name: 'waitlist_invitations', file: 'supabase/migrations/20261224000000_waitlist_invitations.sql', rollback: 'scripts/db/staging-rollback-waitlist-invitations.sql', phrase: 'REMOVE STAGING WAITLIST INVITATIONS' },
  { version: '20261223000000', name: 'waitlist_handoff', file: 'supabase/migrations/20261223000000_waitlist_handoff.sql', rollback: 'scripts/db/staging-rollback-waitlist-handoff.sql', phrase: 'REMOVE STAGING WAITLIST HANDOFF' },
  { version: '20261222000000', name: 'preview_default', file: 'supabase/migrations/20261222000000_preview_default.sql', rollback: 'scripts/db/staging-rollback-preview-default.sql', phrase: 'REMOVE STAGING PREVIEW DEFAULT' },
  { version: '20261221000000', name: 'profile_link', file: 'supabase/migrations/20261221000000_profile_link.sql', rollback: 'scripts/db/staging-rollback-profile-link.sql', phrase: 'REMOVE STAGING PROFILE LINK' },
  { version: '20261220000000', name: 'video_release_decision', file: 'supabase/migrations/20261220000000_video_release_decision.sql', rollback: 'scripts/db/staging-rollback-video-release.sql', phrase: 'REMOVE STAGING VIDEO RELEASE DECISION' },
  { version: '20261219000000', name: 'pilot_closure_activation_triage', file: 'supabase/migrations/20261219000000_pilot_closure_activation_triage.sql', rollback: 'scripts/db/staging-rollback-pilot-closure.sql', phrase: 'REMOVE STAGING PILOT CLOSURE' },
  { version: '20261218000000', name: 'progression_rules', file: 'supabase/migrations/20261218000000_progression_rules.sql', rollback: 'scripts/db/staging-rollback-progression-rules.sql', phrase: 'REMOVE STAGING PROGRESSION RULES' },
  { version: '20261217000000', name: 'progression', file: 'supabase/migrations/20261217000000_progression.sql', rollback: 'scripts/db/staging-rollback-progression.sql', phrase: 'REMOVE STAGING PROGRESSION' },
  { version: '20261216000000', name: 'deletion_register', file: 'supabase/migrations/20261216000000_deletion_register.sql', rollback: 'scripts/db/staging-rollback-deletion-register.sql', phrase: 'REMOVE THE STAGING DELETION REGISTER' },
  { version: '20261215000000', name: 'founder_decisions', file: 'supabase/migrations/20261215000000_founder_decisions.sql', rollback: 'scripts/db/staging-rollback-founder-decisions.sql', phrase: 'REMOVE THE STAGING FOUNDER DECISIONS' },
  { version: '20261214000000', name: 'release_hardening', file: 'supabase/migrations/20261214000000_release_hardening.sql', rollback: 'scripts/db/staging-rollback-release-hardening.sql', phrase: 'REMOVE THE STAGING RELEASE HARDENING' },
  { version: '20261213000000', name: 'video_posts', file: 'supabase/migrations/20261213000000_video_posts.sql', rollback: 'scripts/db/staging-rollback-video-posts.sql', phrase: 'REMOVE THE STAGING VIDEO POSTS' },
  { version: '20261212000000', name: 'privacy_and_switches', file: 'supabase/migrations/20261212000000_privacy_and_switches.sql', rollback: 'scripts/db/staging-rollback-privacy-switches.sql', phrase: 'REMOVE THE STAGING PRIVACY AND SWITCHES' },
  { version: '20261211000000', name: 'unified_onboarding', file: 'supabase/migrations/20261211000000_unified_onboarding.sql', rollback: 'scripts/db/staging-rollback-unified-onboarding.sql', phrase: 'REMOVE THE STAGING UNIFIED ONBOARDING' },
  { version: '20261210000000', name: 'intelligence', file: 'supabase/migrations/20261210000000_intelligence.sql', rollback: 'scripts/db/staging-rollback-intelligence.sql', phrase: 'REMOVE THE STAGING INTELLIGENCE' },
  { version: '20261209000000', name: 'ad_creatives_and_caps', file: 'supabase/migrations/20261209000000_ad_creatives_and_caps.sql', rollback: 'scripts/db/staging-rollback-ad-creatives.sql', phrase: 'REMOVE THE STAGING AD CREATIVES' },
  { version: '20261208000000', name: 'advertising', file: 'supabase/migrations/20261208000000_advertising.sql', rollback: 'scripts/db/staging-rollback-advertising.sql', phrase: 'REMOVE THE STAGING ADVERTISING' },
  { version: '20261207000000', name: 'governance_refinements', file: 'supabase/migrations/20261207000000_governance_refinements.sql', rollback: 'scripts/db/staging-rollback-governance-refinements.sql', phrase: 'REMOVE THE STAGING GOVERNANCE REFINEMENTS' },
  { version: '20261206000000', name: 'governance', file: 'supabase/migrations/20261206000000_governance.sql', rollback: 'scripts/db/staging-rollback-governance.sql', phrase: 'REMOVE THE STAGING GOVERNANCE' },
  { version: '20261205000000', name: 'rewards', file: 'supabase/migrations/20261205000000_rewards.sql', rollback: 'scripts/db/staging-rollback-rewards.sql', phrase: 'REMOVE THE STAGING REWARDS' },
  { version: '20261204000000', name: 'previews_and_search', file: 'supabase/migrations/20261204000000_previews_and_search.sql', rollback: 'scripts/db/staging-rollback-previews.sql', phrase: 'REMOVE THE STAGING PREVIEWS' },
  { version: '20261203000000', name: 'discovery', file: 'supabase/migrations/20261203000000_discovery.sql', rollback: 'scripts/db/staging-rollback-discovery.sql', phrase: 'REMOVE THE STAGING DISCOVERY' },
  { version: '20261202000000', name: 'content', file: 'supabase/migrations/20261202000000_content.sql', rollback: 'scripts/db/staging-rollback-content.sql', phrase: 'REMOVE THE STAGING CONTENT' },
  { version: '20261201000000', name: 'relationships', file: 'supabase/migrations/20261201000000_relationships.sql', rollback: 'scripts/db/staging-rollback-relationships.sql', phrase: 'REMOVE THE STAGING RELATIONSHIPS' },
  { version: '20261130000000', name: 'foundation_v2', file: 'supabase/migrations/20261130000000_foundation_v2.sql', rollback: 'scripts/db/staging-rollback-foundation-v2.sql', phrase: 'REMOVE THE STAGING FOUNDATION V2' },
  { version: '20261129000000', name: 'member_launch_gate', file: 'supabase/migrations/20261129000000_member_launch_gate.sql', rollback: 'scripts/db/staging-rollback-member-launch-gate.sql', phrase: 'REMOVE THE STAGING MEMBER LAUNCH GATE' },
  { version: '20261128000000', name: 'photo_audience', file: 'supabase/migrations/20261128000000_photo_audience.sql', rollback: 'scripts/db/staging-rollback-photo-audience.sql', phrase: 'REMOVE THE STAGING PHOTO AUDIENCE' },
  { version: '20261127000000', name: 'post_photos', file: 'supabase/migrations/20261127000000_post_photos.sql', rollback: 'scripts/db/staging-rollback-post-photos.sql', phrase: 'REMOVE THE STAGING PHOTO POSTS' },
  { version: '20261126000000', name: 'feedback', file: 'supabase/migrations/20261126000000_feedback.sql', rollback: 'scripts/db/staging-rollback-feedback.sql', phrase: 'REMOVE THE STAGING FEEDBACK' },
  { version: '20261125000000', name: 'avatars', file: 'supabase/migrations/20261125000000_avatars.sql', rollback: 'scripts/db/staging-rollback-avatars.sql', phrase: 'REMOVE THE STAGING AVATARS' },
  { version: '20261124000000', name: 'moderation', file: 'supabase/migrations/20261124000000_moderation.sql', rollback: 'scripts/db/staging-rollback-moderation.sql', phrase: 'REMOVE THE STAGING MODERATION' },
  { version: '20261123000000', name: 'profile_details', file: 'supabase/migrations/20261123000000_profile_details.sql', rollback: 'scripts/db/staging-rollback-profile-details.sql', phrase: 'REMOVE THE STAGING PROFILE DETAILS' },
  { version: '20261122000000', name: 'member_access', file: 'supabase/migrations/20261122000000_member_access.sql', rollback: 'scripts/db/staging-rollback-member-access.sql', phrase: 'REMOVE THE STAGING MEMBER ACCESS' },
  { version: '20261121000000', name: 'viewed_state', file: 'supabase/migrations/20261121000000_viewed_state.sql', rollback: 'scripts/db/staging-rollback-viewed-state.sql', phrase: 'REMOVE THE STAGING VIEWED STATE' },
  { version: '20261120000000', name: 'inner_clique', file: 'supabase/migrations/20261120000000_inner_clique.sql', rollback: 'scripts/db/staging-rollback-inner-clique.sql', phrase: 'REMOVE THE STAGING INNER CLIQUE' },
]
const sql = (q: string) => execFileSync('psql', [DB!, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q]).toString().trim()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const recorded = (version: string) => sql(`select count(*) from supabase_migrations.schema_migrations where version = '${version}'`) === '1'
function removeLater() {
  // The register's rollback refuses while deletions are unreported (the drain would have logged them).
  if (recorded('20261216000000')) sql('select public.svc_deletion_register_reported(array(select id from ops.deletion_register where reported_at is null))')
  for (const m of LATER) {
    if (recorded(m.version)) execFileSync('psql', [DB!, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'mode=apply', '-v', `confirm=${m.phrase}`, '-f', m.rollback])
  }
}
function reapplyLater() {
  for (const m of [...LATER].reverse()) {
    if (recorded(m.version)) continue
    execFileSync('psql', [DB!, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', m.file])
    sql(`insert into supabase_migrations.schema_migrations (version, name) values ('${m.version}', '${m.name}')`)
  }
  // The launch gate (20261129000000) comes back closed: reopen it (recorded) for the test accounts.
  execFileSync('scripts/db/local-open-launch-gate.sh', { env: { ...process.env, DB_URL: DB! } })
}

// Each schema switch rolls migrations back or re-applies every later one
// (LATER), which grows with each migration: these tests get a budget for that
// work instead of vitest's 5-second default.
const SCHEMA_SWITCH_MS = 60_000

describe.skipIf(!enabled)('posting against the old and the new database schema (local Supabase)', () => {
  let admin: SupabaseClient
  let member: SupabaseClient
  let api: AppApi
  let userId = ''

  // Waits until PostgREST has reloaded and the request id version is (or isn't) there.
  async function waitForSchema(hasRequestIds: boolean) {
    for (let i = 0; i < 40; i++) {
      sql("notify pgrst, 'reload schema'")
      await sleep(250)
      const { error } = await member.rpc('app_create_post', { p_body: '', p_request_id: '00000000-0000-4000-8000-000000000000' })
      const missing = error?.code === 'PGRST202'
      if (missing !== hasRequestIds) return
    }
    throw new Error(`PostgREST did not reload: request id version ${hasRequestIds ? 'still missing' : 'still present'}`)
  }

  beforeAll(async () => {
    expect(sql("select count(*) from supabase_migrations.schema_migrations where version = '20261119000000'")).toBe('1')
    admin = createClient(API!, SERVICE!, { auth: { persistSession: false } })
    const email = `fallback-${Date.now()}@example.test`
    const password = `Fallback-${newRequestId()}`
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (created.error) throw created.error
    userId = created.data.user.id
    sql(`update public.profiles set username = 'fb_${userId.slice(0, 8)}', display_name = 'Fallback' where id = '${userId}'`)
    member = createClient(API!, ANON!, { auth: { persistSession: false } })
    const signedIn = await member.auth.signInWithPassword({ email, password })
    if (signedIn.error) throw signedIn.error
    api = createSupabaseApi(member, userId)
  })

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId)
    // Whatever happened, leave the migration applied.
    if (sql("select count(*) from supabase_migrations.schema_migrations where version = '20261119000000'") === '0') {
      execFileSync('psql', [DB!, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', MIGRATION])
      sql("insert into supabase_migrations.schema_migrations (version, name) values ('20261119000000', 'publishing_request_ids')")
    }
    reapplyLater()
    sql("notify pgrst, 'reload schema'")
  })

  it('on the old schema, a post and a comment sent with a request id are stored once each', async () => {
    removeLater()
    execFileSync('psql', [DB!, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'mode=apply', '-v', 'confirm=REMOVE THE STAGING PUBLISHING REQUEST IDS', '-f', ROLLBACK])
    await waitForSchema(false)
    // No membership gate in this schema: real PostgREST answers "function not
    // found" (PGRST202), so the app treats the account as pre-gate, exactly as
    // the database does, and saves the profile with the old own-row update.
    expect(await api.accessState()).toEqual({ status: 'active', expiresAt: null, preGate: true })
    await api.saveProfile({ username: `fb_${userId.slice(0, 8)}`, displayName: 'Fallback Old' })
    expect(sql(`select display_name from public.profiles where id = '${userId}'`)).toBe('Fallback Old')
    const postId = await api.createPost('Sent to the old schema', newRequestId())
    expect(sql(`select count(*) from social.posts where author_id = '${userId}' and body = 'Sent to the old schema'`)).toBe('1')
    expect(sql(`select id from social.posts where author_id = '${userId}' and body = 'Sent to the old schema'`)).toBe(postId)
    await api.addComment(postId, 'Commented on the old schema', newRequestId())
    expect(sql(`select count(*) from social.comments where author_id = '${userId}' and body = 'Commented on the old schema'`)).toBe('1')
  }, SCHEMA_SWITCH_MS)

  it('on the new schema, the same request id sent twice is one post', async () => {
    execFileSync('psql', [DB!, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', MIGRATION])
    sql("insert into supabase_migrations.schema_migrations (version, name) values ('20261119000000', 'publishing_request_ids')")
    reapplyLater()
    // With pilot membership back (20261122000000), posting needs an active
    // membership. Granted only now, after every rollback in this job has run:
    // membership history is audit data, and the rollbacks refuse once it exists.
    sql(`select ops.grant_member_access('${userId}', 'tester', 'integration-test')`)
    await waitForSchema(true)
    // With the gate: a real state (never pre-gate), and the profile saved through app_set_profile.
    expect(await api.accessState()).toEqual({ status: 'active', expiresAt: null })
    await api.saveProfile({ username: `fb_${userId.slice(0, 8)}`, displayName: 'Fallback New' })
    expect(sql(`select display_name from public.profiles where id = '${userId}'`)).toBe('Fallback New')
    const rid = newRequestId()
    const a = await api.createPost('Sent twice to the new schema', rid)
    const b = await api.createPost('Sent twice to the new schema', rid)
    expect(b).toBe(a)
    expect(sql(`select count(*) from social.posts where author_id = '${userId}' and body = 'Sent twice to the new schema'`)).toBe('1')
    expect(sql(`select client_request_id from social.posts where id = '${a}'`)).toBe(rid)
  }, SCHEMA_SWITCH_MS)

  it('the migration file in use is the one under review', () => {
    expect(readFileSync(MIGRATION, 'utf8')).toContain('create function public.app_create_post(p_body text, p_request_id uuid)')
  })
})
