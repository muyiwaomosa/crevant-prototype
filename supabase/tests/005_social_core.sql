-- Release 1 social core guarantees (staging-safe: read-only checks, no data).
-- Each block raises an exception on failure, so psql with ON_ERROR_STOP fails.
--
-- 1. The social schema is private: members and anonymous visitors cannot use
--    it or its tables; row level security is on, with no policies.
-- 2. Members reach it only through the public.app_* functions, which run as
--    their owner with an empty search path, and which only signed-in members
--    may call.
-- 3. Internal helpers and trigger functions are not callable by members.
-- 4. The Clique and history guards are in place.
-- 5. Release 1 stores no Connection Points, money, email or role.
-- 6. Nothing here reaches private admin, waitlist or acquisition data.

-- 1. Private schema and tables.
do $$
declare
  t text;
  r text;
begin
  if not exists (select 1 from pg_namespace where nspname = 'social') then
    raise exception 'FAIL: the social schema is missing';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_schema_privilege(r, 'social', 'USAGE') then
      raise exception 'FAIL: role % can use schema social', r;
    end if;
  end loop;
  foreach t in array array['social.posts', 'social.follows', 'social.follow_events', 'social.clique_members', 'social.likes', 'social.comments', 'social.post_views'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      raise exception 'FAIL: row level security is off on %', t;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception 'FAIL: role % has privileges on %', r, t;
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'social') then
    raise exception 'FAIL: a social table has a row level security policy (members must use the app functions)';
  end if;
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'social' and c.relkind in ('r', 'p')
      and c.relname not in ('posts', 'follows', 'follow_events', 'clique_members', 'likes', 'comments', 'post_views',
                            -- profile details (20261123000000), once applied
                            'topics', 'profile_details', 'member_topics', 'member_interest_nodes', 'member_interest_settings',
                            -- SP-UX-002 v1.3 S5 (20270126600000): the member's own "Show fewer posts like this" snoozes
                            'member_topic_snoozes',
                            -- SP-PRODUCT-003 v3.1 Package A (20270126900000): repost mutes and their history
                            'repost_mutes', 'repost_mute_events',
                            -- SP-PRODUCT-003 v3.1 Package C (20270127100000): reactions and the creator's setting
                            'reactions', 'reaction_settings',
                            -- SP-PRODUCT-003 v3.1 Package D (20270127200000): threads, follows, reads, pins, creator
                            -- moderation and shared comments
                            'comment_replies', 'conversation_prefs', 'conversation_reads', 'comment_pins', 'comment_moderation', 'comment_shares',
                            -- SP-PRODUCT-003 v3.1 Package E (20270127300000): when Notifications was last opened
                            'activity_seen',
                            -- SP-PRODUCT-004 v1.1 B1 (20270127900000): recorded @mentions
                            'mentions',
                            -- profile pictures (20261125000000), once applied
                            'avatars', 'avatar_uploads', 'avatar_events',
                            -- photo posts (20261127000000), once applied
                            'media_uploads', 'post_media',
                            -- relationships (20261201000000), once applied
                            'mutes', 'mute_events',
                            -- content (20261202000000), once applied
                            'post_edits', 'saves', 'reposts', 'content_actions',
                            -- discovery (20261203000000), once applied
                            'shares',
                            -- previews and search measurement (20261204000000), once applied
                            'search_metrics_daily', 'preview_consents', 'preview_visits', 'preview_rate',
                            -- governance (20261206000000), once applied
                            'blocks', 'block_events',
                            -- intelligence (20261210000000), once applied
                            'post_opens',
                            -- unified onboarding (20261211000000), once applied
                            'creator_topics',
                            -- public previews on by default (20261222000000), once applied
                            'preview_optouts',
                            -- the official account (20261225000000), once applied
                            'official_account', 'official_posts', 'official_deliveries', 'official_auto_follows',
                            -- the SP-UX-001 baseline (20261231400000), once applied
                            'member_milestones',
                            -- SP-UX-001 refinement (20261231500000), once applied
                            'profile_covers', 'cover_uploads', 'cover_events', 'repost_firsts',
                            -- SP-MVP-EXT-001 stream A, the creator profile store (20270104200000), once applied
                            'creator_purposes', 'creator_subjects', 'creator_outcomes', 'creator_background', 'creator_profile_settings',
                            -- SP-UX-002 v1.3 Community Champions (20270126500000), once applied: the opt-in, closed like the rest
                            'champion_preferences',
                            -- SP-PRODUCT-004 2.7 (20270128200000), once applied: creator styling of text posts
                            'post_styles',
                            -- SP-PRODUCT-004 D1 to D4 (20270128300000), once applied: the clips of a sequenced take
                            'take_segments',
                            -- SP-PRODUCT-005 (20270129000000), once applied: Activity read state
                            'activity_read', 'activity_item_reads',
                            -- SP-PRODUCT-005C (20270129580000), once applied: reaction permanence (the creator's opt-in, the
                            -- author's acceptance, retained originals and permanent reactions)
                            'reaction_persistence_settings', 'reaction_permanence_acceptances', 'retained_originals', 'reaction_permanence',
                            -- Splitpost v8.1 (20270131600000), once applied: a post's colour skin and story, and their history
                            'post_extras', 'post_extra_edits',
                            -- Splitpost v8.3 (20270131980000), once applied: the photo of a comment
                            'comment_media')
  ) then
    raise exception 'FAIL: the social schema has an unexpected table';
  end if;
  raise notice 'PASS: the social schema and its tables are private';
end $$;

-- 2. The member functions: exactly the approved set, owner-run, empty search
--    path, signed-in members only.
do $$
declare
  f record;
  expected text[] := array[
    -- app_add_comment and app_create_post have two versions each: the original,
    -- and the one with a request id (20261119000000_publishing_request_ids).
    -- app_access_state and app_set_profile: the pilot membership gate (20261122000000).
    -- app_topics, app_my_details, app_set_profile_details, app_member_details,
    -- app_discover_people and app_suggested_creators: profile details (20261123000000).
    -- The set depends on whether that migration is applied yet (staging before
    -- and after it); either way it must be exactly one of the two.
    'app_access_state', 'app_add_comment', 'app_add_comment', 'app_catch_up', 'app_clique_add', 'app_clique_remove', 'app_clique_replace', 'app_comments',
    'app_create_post', 'app_create_post', 'app_delete_comment', 'app_delete_post', 'app_discover', 'app_feed', 'app_follow', 'app_following',
    'app_like', 'app_mark_viewed', 'app_me', 'app_member', 'app_member_posts', 'app_post', 'app_set_profile', 'app_unfollow', 'app_unlike', 'app_unseen_creators'
  ];
  details text[] := array['app_discover_people', 'app_member_details', 'app_my_details', 'app_set_profile_details', 'app_suggested_creators', 'app_topics'];
  -- Moderation (20261124000000), once applied.
  moderation text[] := array['app_is_moderator', 'app_mod_dismiss', 'app_mod_hide', 'app_mod_queue', 'app_mod_report', 'app_mod_restore', 'app_report'];
  -- Profile pictures (20261125000000), once applied.
  avatars text[] := array['app_avatar_begin', 'app_avatar_remove', 'app_avatars', 'app_mod_storage_cleanup_finish', 'app_mod_storage_cleanup_start', 'app_mod_storage_preview'];
  -- Photo posts (20261127000000), once applied.
  -- (app_create_post gains a third version, with a photo.)
  photos text[] := array['app_create_post', 'app_mod_media_status', 'app_mod_report_media', 'app_photo_status', 'app_photo_upload_begin', 'app_post_photos'];
  -- Feedback (20261126000000), once applied.
  feedback text[] := array['app_feedback_submit', 'app_founder_feedback', 'app_founder_feedback_add_note', 'app_founder_feedback_list', 'app_founder_feedback_set_status', 'app_is_founder'];
  -- Foundation v2 (20261130000000), once applied: adult confirmation, link
  -- registration, referral links, founder registration settings, keyset paging.
  foundation text[] := array['app_attest_adult', 'app_claim_access', 'app_feed_page', 'app_founder_create_invitation_link', 'app_founder_registration', 'app_founder_set_registration', 'app_member_posts_page', 'app_my_referral_link'];
  -- Relationships (20261201000000), once applied: mute, Clique first Home,
  -- Support Intent, relationship lists and audience insight.
  relationships text[] := array['app_home_priority', 'app_mute', 'app_my_audience', 'app_my_relationships', 'app_record_support_intent', 'app_support_intent', 'app_unmute'];
  -- Content (20261202000000), once applied: topics, editing, saves, reposts, Home with reposts.
  content text[] := array['app_edit_post', 'app_feed_items_page', 'app_post_edits', 'app_post_meta', 'app_repost', 'app_save', 'app_saved_page', 'app_set_post_topic', 'app_unrepost', 'app_unsave'];
  -- Discovery (20261203000000), once applied: content discovery, post search, sharing.
  discovery text[] := array['app_discover_content', 'app_record_share', 'app_search_posts'];
  -- Previews and search measurement (20261204000000), once applied. app_public_post is
  -- the one function visitors may call (checked below and in 006).
  previews text[] := array['app_founder_search_metrics', 'app_note_search', 'app_note_search_selection', 'app_public_post', 'app_public_previews_allowed', 'app_set_public_previews'];
  -- Rewards (20261205000000), once applied: points, simulated earnings, founder review, revenue and month close.
  rewards text[] := array['app_founder_close_month', 'app_founder_record_sim_revenue', 'app_founder_referral_queue', 'app_founder_review_referral', 'app_founder_rewards_overview', 'app_founder_set_rewards', 'app_my_points', 'app_my_points_history', 'app_my_simulated_earnings'];
  -- Governance (20261206000000), once applied: blocking, enforcement, notices and appeals.
  governance text[] := array['app_appeal', 'app_block', 'app_mark_notices_read', 'app_mod_appeals', 'app_mod_decide_appeal', 'app_mod_enforce', 'app_mod_lift', 'app_mod_member_record', 'app_my_blocks', 'app_my_notices', 'app_my_standing', 'app_unblock'];
  -- Advertising (20261208000000), once applied: preferences, serving, measurement, founder management.
  advertising text[] := array['app_ad_categories', 'app_ad_event', 'app_ad_for', 'app_clear_ad_preferences', 'app_founder_ad_demand', 'app_founder_ads',
                              'app_founder_attribute_campaign_revenue', 'app_founder_campaign_report', 'app_founder_record_advertiser_feedback',
                              'app_founder_record_conversions', 'app_founder_review_advertiser', 'app_founder_save_advertiser', 'app_founder_save_campaign',
                              'app_founder_set_campaign_status', 'app_my_ad_exclusions', 'app_remove_ad_exclusion', 'app_set_ad_preference'];
  -- Intelligence (20261210000000), once applied.
  intelligence text[] := array['app_creator_insights', 'app_founder_overview', 'app_my_contribution_insights', 'app_note_open'];
  -- Unified onboarding (20261211000000), once applied: creator setup, invitations, advertising requests.
  onboarding text[] := array['app_founder_create_creator_invitation', 'app_founder_invitation_links', 'app_founder_revoke_invitation_link',
                             'app_member_creator_topics', 'app_my_advertising', 'app_my_campaign_report', 'app_my_creator_setup', 'app_my_inviter',
                             'app_request_advertising', 'app_set_creator_topics'];
  -- Privacy requests and switches (20261212000000), once applied.
  privacy text[] := array['app_features', 'app_founder_delete_member', 'app_founder_member_requests', 'app_founder_resolve_member_request',
                          'app_founder_set_switch', 'app_founder_switches', 'app_my_member_requests', 'app_submit_member_request', 'app_withdraw_member_request'];
  -- Video posts (20261213000000), once applied: status, uploads, playback, device tests and the cap.
  video text[] := array['app_founder_record_device_test', 'app_founder_set_video_cap', 'app_founder_video_emergency_stop', 'app_founder_video_status', 'app_post_videos',
                        'app_video_status', 'app_video_upload_begin', 'app_video_upload_paths'];
  -- Progression (20261217000000), once applied: goals, progress and simulated settlement.
  progression text[] := array['app_founder_goals', 'app_founder_set_goals', 'app_founder_settle_eligible', 'app_my_progress'];
  -- Progression rules (20261218000000): review, holds, corrections and the scorecard.
  progression_rules text[] := array['app_founder_correct_allocation', 'app_founder_correct_revenue', 'app_founder_decide_qualification', 'app_founder_place_hold', 'app_founder_progression_queue', 'app_founder_progression_report', 'app_founder_release_hold'];
  -- Pilot closure, activation and triage (20261219000000).
  closure text[] := array['app_founder_activation', 'app_my_deletion_consequences'];
  -- Link in bio (20261221000000).
  profile_link text[] := array['app_member_website', 'app_my_website', 'app_set_my_website'];
  -- Waitlist review and invitations (20261224000000): the founder only.
  waitlist_invitations text[] := array['app_founder_waitlist_decide', 'app_founder_waitlist_forget', 'app_founder_waitlist_overview'];
  -- The official account (20261225000000): the badge and slot for members, publishing for the founder.
  official text[] := array['app_founder_official_audience_count', 'app_founder_official_edit', 'app_founder_official_publish', 'app_founder_official_status',
                           'app_founder_official_withdraw', 'app_official_account', 'app_official_dismiss', 'app_official_feed'];
  -- Early access cohort and pilot baseline (20261228000000): the founder only.
  program text[] := array['app_founder_program'];
  -- Connection progression (20261230000000, SP-GAM-002): the member's own score, the schedule, their own
  -- awards, another member's score (switch off), their referral counts, and the founder's overview.
  connection text[] := array['app_connection_progress', 'app_founder_connection_overview', 'app_founder_decide_connection_qualification', 'app_founder_hold_award',
                             'app_founder_integrity_flags', 'app_founder_integrity_scan', 'app_founder_points_reconciliation',
                             'app_founder_release_award', 'app_latest_award', 'app_member_connection', 'app_my_referral_journey',
                             'app_open_shared', 'app_points_schedule', 'app_share_link', 'app_video_session_report', 'app_video_session_start'];
  -- Policy re-acceptance (20261231200000): the member's own document status and acceptance.
  reacceptance text[] := array['app_accept_current_policies', 'app_my_policy_status'];
  -- SP-UX-001 baseline (20261231400000): milestones, the Shared list, progressive Discovery, aggregate insights.
  ux_baseline text[] := array['app_discover_empty_reason', 'app_discover_feed', 'app_feed_resurfaced', 'app_mark_milestone', 'app_member_shares_page',
                              'app_my_audience_summary', 'app_my_milestones', 'app_post_insights'];
  -- SP-UX-001 refinement (20261231500000): profile covers, Boost your score, Post Insights detail, top posts, tour progress.
  ux_refinement text[] := array['app_boost_overview', 'app_cover_begin', 'app_cover_remove', 'app_cover_set_focus', 'app_cover_status', 'app_covers',
                                'app_mark_tour_step', 'app_mod_cover_remove', 'app_my_top_posts', 'app_my_tour_progress', 'app_post_insights_detail',
                                'app_post_viewer_counts'];
  -- SP-UX-002 M5 (20261231800000): the founder's pilot economy observation (read only).
  pilot_caps text[] := array['app_founder_cohort_trends', 'app_founder_creator_cap', 'app_founder_engagement_vs_issuance', 'app_founder_pilot_caps',
                             'app_founder_pilot_concentration', 'app_founder_pilot_operations', 'app_founder_pilot_patterns', 'app_founder_time_to_qualify'];
  -- SP-UX-002 M4 (20261231700000): Home, one card per original post.
  home_feed text[] := array['app_home_feed_page'];
  -- UX-44 (the same migration): Followers / Following lists.
  follow_list text[] := array['app_member_follow_list'];
  -- SP-UX-002 M6b (20261231910000): the Post Connection Score (cards and the author's Insights section).
  post_score text[] := array['app_post_connection_score_detail', 'app_post_connection_scores'];
  -- SP-UX-002 ads lifecycle (20261231920000): the founder's delivery and status history, and the
  -- three-argument status change (with a reason) beside the two-argument one.
  ads_lifecycle text[] := array['app_founder_ads_lifecycle', 'app_founder_set_campaign_status'];
  -- SP-UX-002 M6 (20261231900000): the member's own Discover controls.
  discover_controls text[] := array['app_discover_settings', 'app_reset_discover_learning', 'app_set_discover_personalised'];
  -- SP-MVP-EXT-001 stream A foundations: the taxonomy (20270104000000), the member focus store (20270104100000)
  -- and the creator profile store (20270104200000).
  taxonomy_fns text[] := array['app_founder_taxonomy_activate', 'app_founder_taxonomy_changes', 'app_founder_taxonomy_edit', 'app_founder_taxonomy_load',
                               'app_founder_taxonomy_version', 'app_founder_taxonomy_versions', 'app_taxonomy'];
  focus_fns text[] := array['app_clear_my_focus', 'app_grant_focus_consent', 'app_my_focus', 'app_remove_focus_area', 'app_set_focus_areas',
                            'app_set_focus_intents', 'app_set_focus_paused', 'app_withdraw_focus_consent'];
  creator_profile_fns text[] := array['app_clear_creator_profile', 'app_creator_profile', 'app_my_creator_profile', 'app_set_creator_profile'];
  -- SP-MVP-EXT-001 stream B (20270105000000): content classification (founder review, the creator's own labels).
  classification text[] := array['app_founder_classification_decide', 'app_founder_classification_retry', 'app_founder_classification_review',
    'app_founder_classification_status', 'app_founder_set_classification_settings', 'app_my_post_labels', 'app_remove_post_label'];
  -- SP-MVP-EXT-001 LR-03 (20270106000000): reading sessions (refused while reading_sessions is off) and the founder's telemetry.
  reading text[] := array['app_founder_reading_telemetry', 'app_reading_session_end', 'app_reading_session_report', 'app_reading_session_start'];
  -- SP-MVP-EXT-001 integration (20270106500000): the observed creator profile and the founder's backfill.
  integration text[] := array['app_founder_classification_backfill', 'app_observed_creator_profile'];
  -- SP-MVP-EXT-001 round 2 stream A2 (20270108000000): the mapping review, the optional introduction and the P18 opt-in.
  a2_fns text[] := array['app_founder_taxonomy_mappings', 'app_founder_taxonomy_review_mapping', 'app_my_observed_summary_consent',
                         'app_set_member_introduction', 'app_set_observed_summary_consent'];
  -- SP-MVP-EXT-001 B2 (20270109000000): creator correction proposals, the founder's comparison and rules.
  classification_b2 text[] := array['app_founder_label_proposal_decide', 'app_founder_label_proposals', 'app_founder_outcome_comparison',
    'app_founder_set_classifier_rules', 'app_my_label_proposals', 'app_propose_post_label', 'app_withdraw_label_proposal'];
  -- SP-MVP-EXT-001 C2 (20270110000000): the loyalty engine, the one balance and Points activity (refused or empty while
  -- clique_loyalty is off), and the founder's hold resolution, signals, overview and reconciliation.
  loyalty text[] := array['app_founder_loyalty_overview', 'app_founder_loyalty_reconciliation', 'app_founder_loyalty_resolve_hold',
    'app_founder_loyalty_resolve_signal', 'app_founder_loyalty_reverse', 'app_founder_loyalty_signal', 'app_loyalty_award', 'app_loyalty_summary',
    'app_points_activity', 'app_points_balance'];
  -- SP-MVP-EXT-001 stream D (20270111000000): the intentional Discover ranking (goal_discover), the member's settings and the founder's versions.
  discover_ranking text[] := array['app_clear_discover_ranking_settings', 'app_discover_for_you', 'app_discover_ranking_settings',
    'app_founder_discover_ranking_activate', 'app_founder_discover_ranking_config', 'app_founder_discover_ranking_propose',
    'app_set_discover_ranking_settings'];
  -- SP-MVP-EXT-001 round 3 stream T (20270112000000): delegated mapping review (taxonomy_delegated_review), the founder's
  -- delegates and review records, and the member's access copy of the personalisation stores.
  taxonomy_review text[] := array['app_founder_taxonomy_delegates', 'app_founder_taxonomy_review_records', 'app_founder_taxonomy_set_delegate',
    'app_my_personalisation_copy', 'app_taxonomy_delegate_review_mapping'];
  -- SP-MVP-EXT-001 Wave 2 (20270117000000): creator post labels (creator_profiles): the choices, the author's own labels, setting them.
  creator_post_labels text[] := array['app_post_creator_labels', 'app_post_label_options', 'app_set_post_labels'];
  -- SP-UX-003 D7 (20270118100000): Discover's topics, a topic's posts and the People cards (signed-in members, own view).
  discover_d7 text[] := array['app_discover_people_cards', 'app_discover_topic_posts', 'app_discover_topics'];
  -- SP-ACT-001 Release 1 (20270119000000): the link status and funnel recording (visitors too), finishing joining
  -- (signed-in accounts without membership) and the founder's funnel view (checked in 087).
  registration_journey text[] := array['app_finish_joining', 'app_founder_registration_funnel', 'app_joining_status',
                                       'app_record_funnel_event', 'app_registration_link_status'];
  -- SP-ACT-001 R1.9 (20270120000000): the required member document versions (visitors too; checked in 088).
  required_policy_versions text[] := array['app_required_policies'];
  -- SP-ACT-001 R2.2 (20270121000000): which authors are Splitpost-managed sample creators (members only, read only).
  sample_creators text[] := array['app_sample_creators'];
  -- SP-ACT-001 R3.3 and R3.4 (20270122000000): the founder's reporting classes, sample creators and activation measures
  -- (founder only, aggregates; checked in 090).
  sample_economics text[] := array['app_founder_activation_measures', 'app_founder_reporting_classes', 'app_founder_sample_creators'];
  -- SP-ACT-001 R2.9 (20270123000000): who joined through the member's own referral link and places left today (members only, read only).
  referral_visibility text[] := array['app_my_referral_visibility'];
  -- SP-UX-002 v1.3 groundwork (20270126000000, held from member Production): public post topics, the member's own
  -- feedback and the founder's duplicate link.
  ux13_groundwork text[] := array['app_founder_feedback_link', 'app_my_feedback', 'app_post_topics'];
  ux13_measurement text[] := array['app_founder_home_measurement', 'app_home_page'];
  -- SP-UX-002 v1.3 S4 (20270126300000, held from member Production): My Interests, the topic catalog, topic pages,
  -- Popular Posts and the one search (each refused while its switch is off; checked in 800).
  ux13_topics_interests text[] := array['app_discover_creators', 'app_my_interests', 'app_popular_posts', 'app_search_all', 'app_set_my_interests', 'app_topic_catalog', 'app_topic_posts'];
  -- SP-UX-002 v1.3 S6 (20270126400000, held from member Production): feedback recognition, founder award and reversal,
  -- and the member's own recognition total, all behind feedback_recognition (tested in 810).
  ux13_recognition text[] := array['app_founder_feedback_recognise', 'app_founder_feedback_recognition_reverse', 'app_my_feedback_recognition'];
  -- SP-UX-002 v1.3 Community Champions (20270126500000, held from member Production): the ranking (the only read path
  -- to the totals) and the member's own opt-in.
  ux13_champions text[] := array['app_champions', 'app_champions_set_show'];
  -- SP-UX-002 v1.3 S5 (20270126600000, held from member Production): "Show fewer posts like this" (refused while
  -- ux13_home_suggestions is off) and the founder's Home recommendations status (founder only; checked in 820).
  ux13_home_recommendations text[] := array['app_founder_home_recommendations', 'app_home_show_fewer'];
  -- SP-PRODUCT-003 v3.1 Package A (20270126900000, held from member Production): the earning rules in force (read-only),
  -- the membership interest dialog's funnel step and the founder's interest counts, and repost muting (checked in 103).
  pkga text[] := array['app_earning_rules', 'app_record_support_interest_step', 'app_founder_membership_interest',
                       'app_mute_reposts', 'app_unmute_reposts', 'app_reposts_muted'];
  -- SP-PRODUCT-003 v3.1 Package B (20270127000000, held from member Production): the founder's shadow engine (founder
  -- only; checked in 104).
  pkgb text[] := array['app_founder_shadow_run', 'app_founder_shadow_report', 'app_founder_shadow_redeem',
                       'app_founder_shadow_config_propose', 'app_founder_shadow_config_activate'];
  -- SP-PRODUCT-003 v3.1 Package C (20270127100000, held from member Production): reactions (adding a take, the cards'
  -- reads, the Takes list, the creator's setting; checked in 105 and 870).
  pkgc text[] := array['app_create_reaction', 'app_post_reactions', 'app_post_takes', 'app_reaction_setting', 'app_set_reaction_setting'];
  -- SP-PRODUCT-003 v3.1 Package D (20270127200000, held from member Production): conversations (checked in 106 and 880).
  pkgd text[] := array['app_conversation', 'app_add_conversation_comment', 'app_set_conversation_state', 'app_mark_conversation_read', 'app_pin_comment', 'app_hide_comment', 'app_my_conversations', 'app_create_comment_reaction', 'app_take_comments'];
  -- SP-PRODUCT-003 v3.1 Package E (20270127300000, held from member Production): the Activity Centre (checked in 107 and 890).
  pkge text[] := array['app_activity', 'app_activity_summary', 'app_mark_activity_seen', 'app_my_activity'];
  -- SP-PRODUCT-003 v3.1 Package F (20270127400000, held from member Production): the member's pilot view of My Split (checked in 108 and 900).
  pkgf text[] := array['app_my_pilot_split'];
  -- SP-PRODUCT-004 v1.1 B1 (20270127900000, held from member Production): who to offer while writing @ (checked in 113 and 940).
  sp004_mentions text[] := array['app_mention_suggestions'];
  -- SP-PRODUCT-004 2.7 (20270128200000, held from member Production): saving and reading text post styles (checked in 116 and 950).
  sp004_styling text[] := array['app_post_styles', 'app_set_post_style'];
  -- SP-PRODUCT-004 D1 to D4 (20270128300000, held from member Production): publishing and reading sequenced takes (checked in 117 and 960).
  sp004_sequence text[] := array['app_create_sequenced_reaction', 'app_take_segment_videos', 'app_take_segments'];
  -- SP-PRODUCT-004 (20270128400000, held from member Production): moderators read a reported take's pieces (checked in 118 and 970).
  sp004_evidence text[] := array['app_mod_report_segments'];
  -- SP-PRODUCT-004 (20270128700000, held from member Production): the My Clique limit, for "n of 25" (checked in 121 and 991).
  sp004_clique text[] := array['app_clique_limit'];
  -- SP-PRODUCT-005 (20270129000000, held from member Production): a profile's originals and reactions, and the unified
  -- Activity feed with its read state (checked in 124 and 994).
  sp005_interface text[] := array['app_activity_feed', 'app_mark_activity_read', 'app_mark_all_activity_read', 'app_member_post_counts', 'app_member_posts_kind_page'];
  -- SP-PRODUCT-005D (20270129400000, held from member Production): the Champions periods, and the member's own points by
  -- source and achievements on the split journey (checked in 128 and 999).
  sp005_split_journey text[] := array['app_champions_period', 'app_my_achievements', 'app_my_points_by_source'];
  -- SP-PRODUCT-005C (20270129580000, held from member Production): the creator's opt-in and the author's acceptance of
  -- reaction permanence (checked in 131 and 9992).
  sp005_permanence text[] := array['app_accept_reaction_permanence', 'app_reaction_persistence', 'app_set_reaction_persistence'];
  -- SP-PRODUCT-005H (20270129600000, held from member Production): the founder dashboard (founder only, aggregates; checked
  -- in 132 and 9993).
  sp005_founder_intelligence text[] := array['app_founder_intelligence'];
  -- SP-PRODUCT-005H dashboard glance (20270130300000, held from member Production): the founder dashboard's verdicts and
  -- overview figures (founder only, aggregates; checked in 138 and 99990).
  sp005_dashboard_glance text[] := array['app_founder_glance'];
  -- SP-PRODUCT-007 video poster backfill (20270130600000, held from member Production): the member's own video posts without a
  -- poster (owner only, read only; checked in 140 and 99991).
  sp007_poster_backfill text[] := array['app_my_videos_without_poster'];
  -- Premium redesign v8 (20270131200000, held from member Production): Home's Reactions rail and Top reactions (members
  -- only, read only; checked in 145 and 99995).
  v8_reactions text[] := array['app_reactions_feed', 'app_top_reactions'];
  -- Premium redesign v8 small reads (20270131300000, held from member Production): Member since, Insights totals,
  -- Activity's new posts and the first takes of several posts (members only, read only; checked in 146 and 99996).
  v8_small_reads text[] := array['app_activity_new_posts', 'app_insights_totals', 'app_member_since', 'app_posts_takes'];
  -- Premium redesign v8 Champions photos (20270131400000, held from member Production): the opt-in that records its
  -- wording (a second app_champions_set_show) and the member's own wording read (checked in 147 and 99997).
  v8_champions text[] := array['app_champions_opt_in', 'app_champions_set_show'];
  -- Splitpost v8.1 (20270131600000): a post's colour skin and story (the author's own live original post; members only;
  -- checked in 148 and 99998).
  v81_post_extras text[] := array['app_post_extras', 'app_set_post_extras'];
  -- Splitpost v8.3 photos in comments (20270131980000): add a comment or reply with a photo, the pre-upload check and
  -- the photo paths of visible comments (members only; checked in 157 and 99999).
  v83_comment_photos text[] := array['app_add_comment_photo', 'app_comment_photo_ready', 'app_comment_photos'];
  -- Phone notifications (20270131990000): the caller's own choices and browsers (members only; checked in 158 and
  -- 99999_push_notifications).
  -- Test ads in the feed (20270201000000): the caller's own test ad views and the founder's totals (checked in 159 and
  -- 999991_ad_test).
  ad_test text[] := array['app_ad_test', 'app_ad_test_mark', 'app_ad_test_shown', 'app_ad_test_visit', 'app_founder_ad_test', 'app_founder_ad_test_save'];
  -- Video measurement (20270202000000): the app's report of a play and the founder's totals (checked in 160 and
  -- 999992_video_measurement).
  video_measurement text[] := array['app_founder_video_lab', 'app_founder_video_lab_save', 'app_video_play'];
  -- Longer videos pilot (20270203000000): the founder's list (checked in 161 and 999993_long_video_pilot).
  long_videos text[] := array['app_founder_long_video_member', 'app_founder_long_videos'];
  -- Ad campaigns (20270204000000): checked in 162 and 999994_ad_campaigns.
  ad_campaigns text[] := array['app_ad_test_placed', 'app_founder_ad_advertiser_save', 'app_founder_ad_campaign_save', 'app_founder_ad_campaigns', 'app_founder_ad_discover'];
  -- Test ads in videos (20270205000000): checked in 163 and 999995_video_ads.
  video_ads text[] := array['app_ad_video', 'app_ad_video_mark', 'app_ad_video_shown', 'app_founder_ad_video', 'app_founder_ad_video_save'];
  -- The creator path and active points (20270207000000): checked in 165 and 999997_creator_path.
  creator_path text[] := array['app_active_points', 'app_my_creator_path'];
  push_notifications text[] := array['app_push_device_add', 'app_push_device_remove', 'app_push_save', 'app_push_state'];
  -- SP-PRODUCT-005A (20270129700000, held from member Production): the founder's invitation waves (checked in 133 and 9994).
  sp005_waves text[] := array['app_founder_waitlist_wave', 'app_founder_waitlist_waves'];
  -- SP-PRODUCT-005I revised (20270130000000, held from member Production): the member's own relationship multipliers and
  -- qualification progress on the split journey (checked in 135 and 9996).
  sp005_revised_engine text[] := array['app_my_connections', 'app_my_qualification'];
  -- SP-PRODUCT-005D leaderboard categories (20270130100000, held from member Production): Overall, Top Creators and Top
  -- Supporters (checked in 130 and 9991).
  sp005_leaderboard_categories text[] := array['app_champions_category'];
  found text[];
begin
  if to_regclass('social.profile_details') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || details) x);
  end if;
  if to_regclass('ops.content_reports') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || moderation) x);
  end if;
  if to_regclass('social.avatars') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || avatars) x);
  end if;
  if to_regclass('ops.feedback') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || feedback) x);
  end if;
  if to_regclass('social.post_media') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || photos) x);
  end if;
  if to_regclass('ops.registrations') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || foundation) x);
  end if;
  if to_regclass('social.mutes') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || relationships) x);
  end if;
  if to_regclass('social.saves') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || content) x);
  end if;
  if to_regclass('social.shares') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || discovery) x);
  end if;
  if to_regclass('social.preview_consents') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || previews) x);
  end if;
  if to_regclass('sim.points_ledger') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || rewards) x);
  end if;
  if to_regclass('social.blocks') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || governance) x);
  end if;
  if to_regclass('ads.campaigns') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || advertising) x);
  end if;
  if to_regclass('social.post_opens') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || intelligence) x);
  end if;
  if to_regclass('social.creator_topics') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || onboarding) x);
  end if;
  if to_regclass('ops.feature_switches') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || privacy) x);
  end if;
  if to_regclass('ops.video_device_tests') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || video) x);
  end if;
  if to_regclass('sim.goal_versions') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || progression) x);
  end if;
  if to_regclass('sim.qualification_decisions') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || progression_rules) x);
  end if;
  if to_regclass('sim.balance_closures') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || closure) x);
  end if;
  if to_regprocedure('public.app_set_my_website(text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || profile_link) x);
  end if;
  if to_regclass('ops.waitlist_review') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || waitlist_invitations) x);
  end if;
  if to_regclass('social.official_account') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || official) x);
  end if;
  if to_regclass('ops.pilot_baseline') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || program) x);
  end if;
  if to_regclass('sim.connection_rules') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || connection) x);
  end if;
  if to_regprocedure('public.app_my_policy_status()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || reacceptance) x);
  end if;
  if to_regclass('social.member_milestones') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux_baseline) x);
  end if;
  if to_regclass('social.profile_covers') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux_refinement) x);
  end if;
  if to_regprocedure('sim.pilot_shadow(timestamp with time zone, timestamp with time zone)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pilot_caps) x);
  end if;
  if to_regprocedure('public.app_home_feed_page(text, timestamp with time zone, uuid, integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || home_feed) x);
  end if;
  if to_regprocedure('public.app_member_follow_list(uuid, text, text, timestamp with time zone, integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || follow_list) x);
  end if;
  if to_regprocedure('public.app_post_connection_scores(uuid[])') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || post_score) x);
  end if;
  if to_regclass('ads.campaign_status_events') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ads_lifecycle) x);
  end if;
  if to_regprocedure('public.app_discover_settings()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || discover_controls) x);
  end if;
  if to_regprocedure('public.app_taxonomy()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || taxonomy_fns) x);
  end if;
  if to_regprocedure('public.app_my_focus()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || focus_fns) x);
  end if;
  if to_regprocedure('public.app_my_creator_profile()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || creator_profile_fns) x);
  end if;
  if to_regprocedure('public.app_my_post_labels(uuid)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || classification) x);
  end if;
  if to_regclass('sim.reading_sessions') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || reading) x);
  end if;
  if to_regprocedure('public.app_observed_creator_profile(uuid)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || integration) x);
  end if;
  if to_regprocedure('public.app_set_member_introduction(text[])') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || a2_fns) x);
  end if;
  if to_regprocedure('public.app_propose_post_label(uuid, text, text, bigint, text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || classification_b2) x);
  end if;
  if to_regclass('sim.loyalty_awards') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || loyalty) x);
  end if;
  if to_regprocedure('public.app_discover_for_you(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || discover_ranking) x);
  end if;
  if to_regprocedure('public.app_my_personalisation_copy()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || taxonomy_review) x);
  end if;
  if to_regprocedure('public.app_set_post_labels(uuid, text, text[], text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || creator_post_labels) x);
  end if;
  if to_regprocedure('public.app_discover_topics()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || discover_d7) x);
  end if;
  if to_regprocedure('public.app_sample_creators()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sample_creators) x);
  end if;
  if to_regprocedure('public.app_founder_reporting_classes(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sample_economics) x);
  end if;
  if to_regprocedure('public.app_post_topics(uuid[])') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux13_groundwork) x);
  end if;
  if to_regprocedure('public.app_home_page(text,timestamptz,uuid,integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux13_measurement) x);
  end if;
  if to_regprocedure('public.app_topic_posts(text, timestamptz, uuid, integer, text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux13_topics_interests) x);
  end if;
  if to_regprocedure('public.app_my_feedback_recognition()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux13_recognition) x);
  end if;
  if to_regprocedure('public.app_champions(text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux13_champions) x);
  end if;
  if to_regprocedure('public.app_home_show_fewer(text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ux13_home_recommendations) x);
  end if;
  if to_regprocedure('public.app_earning_rules()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pkga) x);
  end if;
  if to_regprocedure('public.app_founder_shadow_run()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pkgb) x);
  end if;
  if to_regprocedure('public.app_create_reaction(uuid, text, uuid, uuid, text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pkgc) x);
  end if;
  if to_regprocedure('public.app_conversation(uuid)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pkgd) x);
  end if;
  if to_regprocedure('public.app_activity(timestamptz, integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pkge) x);
  end if;
  if to_regprocedure('public.app_my_pilot_split()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || pkgf) x);
  end if;
  if to_regprocedure('public.app_mention_suggestions(text, integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp004_mentions) x);
  end if;
  if to_regprocedure('public.app_set_post_style(uuid, jsonb)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp004_styling) x);
  end if;
  if to_regprocedure('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp004_sequence) x);
  end if;
  if to_regprocedure('public.app_mod_report_segments(uuid)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp004_evidence) x);
  end if;
  if to_regprocedure('public.app_clique_limit()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp004_clique) x);
  end if;
  if to_regclass('social.activity_read') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_interface) x);
  end if;
  if to_regprocedure('public.app_champions_period(text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_split_journey) x);
  end if;
  if to_regclass('social.retained_originals') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_permanence) x);
  end if;
  if to_regprocedure('public.app_founder_intelligence(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_founder_intelligence) x);
  end if;
  if to_regprocedure('public.app_founder_glance(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_dashboard_glance) x);
  end if;
  if to_regprocedure('public.app_my_videos_without_poster(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp007_poster_backfill) x);
  end if;
  if to_regprocedure('public.app_top_reactions(text, integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || v8_reactions) x);
  end if;
  if to_regprocedure('public.app_posts_takes(uuid[], integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || v8_small_reads) x);
  end if;
  if to_regprocedure('public.app_champions_opt_in()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || v8_champions) x);
  end if;
  if to_regprocedure('public.app_post_extras(uuid[])') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || v81_post_extras) x);
  end if;
  if to_regprocedure('public.app_comment_photos(uuid[])') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || v83_comment_photos) x);
  end if;
  if to_regprocedure('public.app_push_state(text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || push_notifications) x);
  end if;
  if to_regprocedure('public.app_ad_test()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ad_test) x);
  end if;
  if to_regprocedure('public.app_founder_video_lab(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || video_measurement) x);
  end if;
  if to_regprocedure('public.app_founder_long_videos()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || long_videos) x);
  end if;
  if to_regprocedure('public.app_founder_ad_campaigns(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || ad_campaigns) x);
  end if;
  if to_regprocedure('public.app_founder_ad_video(integer)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || video_ads) x);
  end if;
  if to_regclass('sim.active_points') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || creator_path) x);
  end if;
  if to_regclass('ops.waitlist_waves') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_waves) x);
  end if;
  if to_regprocedure('public.app_my_qualification()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_revised_engine) x);
  end if;
  if to_regprocedure('public.app_champions_category(text, text)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || sp005_leaderboard_categories) x);
  end if;
  if to_regprocedure('public.app_my_referral_visibility()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || referral_visibility) x);
  end if;
  -- Wave 2 rewards consolidation (20270117000000): the founder's settlement view (founder only, checked in 083).
  if to_regprocedure('public.app_founder_settlements()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || array['app_founder_settlements']) x);
  end if;
  if to_regprocedure('public.app_finish_joining(text, boolean, text, text, jsonb)') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || registration_journey) x);
  end if;
  if to_regprocedure('public.app_required_policies()') is not null then
    expected := (select array_agg(x order by x collate "C") from unnest(expected || required_policy_versions) x);
  end if;
  select coalesce(array_agg(p.proname::text order by p.proname), '{}') into found
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'app\_%';
  if found <> expected then
    raise exception 'FAIL: the public.app_* functions are not the approved set: %', found;
  end if;
  for f in
    select p.oid, p.proname, p.prosecdef, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'app\_%'
  loop
    if not f.prosecdef then
      raise exception 'FAIL: public.% must run as its owner (security definer)', f.proname;
    end if;
    if not ('search_path=""' = any (coalesce(f.proconfig, '{}')) or 'search_path=' = any (coalesce(f.proconfig, '{}'))) then
      raise exception 'FAIL: public.% does not pin an empty search_path (%)', f.proname, f.proconfig;
    end if;
    -- The exceptions: the read-only public preview (20261204000000), (20270119000000) the coarse
    -- registration link status and the funnel step recorder, both checked in 087, and (20270120000000)
    -- the required member document versions, checked in 088.
    if has_function_privilege('anon', f.oid, 'EXECUTE')
       and f.oid not in (coalesce(to_regprocedure('public.app_public_post(uuid, text)'), 0::oid),
                         coalesce(to_regprocedure('public.app_registration_link_status(text)'), 0::oid),
                         coalesce(to_regprocedure('public.app_record_funnel_event(text, text, text)'), 0::oid),
                         coalesce(to_regprocedure('public.app_required_policies()'), 0::oid)) then
      raise exception 'FAIL: anonymous visitors can call public.%', f.proname;
    end if;
    if not has_function_privilege('authenticated', f.oid, 'EXECUTE') then
      raise exception 'FAIL: signed-in members cannot call public.%', f.proname;
    end if;
  end loop;
  raise notice 'PASS: the member functions are the approved set, owner-run, with a fixed search path, for signed-in members only';
end $$;

-- 3. Internal helpers and trigger functions.
do $$
declare
  f record;
  n int := 0;
begin
  for f in
    select p.oid, p.proname, p.prosecdef, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'social'
  loop
    n := n + 1;
    if f.prosecdef then
      raise exception 'FAIL: social.% must run with the caller''s privileges', f.proname;
    end if;
    if not ('search_path=""' = any (coalesce(f.proconfig, '{}')) or 'search_path=' = any (coalesce(f.proconfig, '{}'))) then
      raise exception 'FAIL: social.% does not pin an empty search_path (%)', f.proname, f.proconfig;
    end if;
    if has_function_privilege('anon', f.oid, 'EXECUTE') or has_function_privilege('authenticated', f.oid, 'EXECUTE') then
      raise exception 'FAIL: members can call social.%', f.proname;
    end if;
  end loop;
  -- Acceptance enforcement (20261231300000) adds social.current_member_policy_exempt()
  -- (caller's privileges, like the rest), whichever held migrations are applied.
  if (to_regprocedure('social.current_member_policy_exempt()') is null) <> (to_regprocedure('ops.policies_outstanding(uuid)') is null) then
    raise exception 'FAIL: social.current_member_policy_exempt() must exist exactly when 20261231300000 is applied';
  end if;
  -- The SP-UX-001 baseline (20261231400000) adds social.audience_figures() (caller's privileges, like the rest),
  -- whichever held migrations are applied.
  if (to_regprocedure('social.audience_figures(uuid, uuid[])') is null) <> (to_regclass('social.member_milestones') is null) then
    raise exception 'FAIL: social.audience_figures() must exist exactly when 20261231400000 is applied';
  end if;
  -- SP-UX-001 refinement (20261231500000) adds the cover lock and limits, the post insights detail and the
  -- repost first-time trigger, the post viewer counts and the Discovery repost lift (caller's privileges, like
  -- the rest), whichever held migrations are applied.
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social'
      and p.proname in ('cover_lock', 'cover_rate_check', 'post_insights_detail', 'record_repost_first', 'post_viewer_counts', 'discover_repost_lift'))
     <> (case when to_regclass('social.profile_covers') is null then 0 else 6 end) then
    raise exception 'FAIL: the 20261231500000 social helpers must exist exactly when that migration is applied';
  end if;
  -- SP-UX-002 M6 (20261231900000) adds the inferable topic allowlist and the learned topics (caller's privileges,
  -- like the rest), whichever held migrations are applied.
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social'
      and p.proname in ('discover_inferable_topics', 'discover_learned_topics'))
     <> (case when to_regprocedure('public.app_discover_settings()') is null then 0 else 2 end) then
    raise exception 'FAIL: the 20261231900000 social helpers must exist exactly when that migration is applied';
  end if;
  -- SP-ACT-001 (20270121000000) adds the sample creator's profile description (caller's privileges, like the rest),
  -- whichever held migrations are applied.
  if (to_regprocedure('social.sample_creator_details(uuid, text)') is null) <> (to_regclass('ops.managed_accounts') is null) then
    raise exception 'FAIL: social.sample_creator_details() must exist exactly when 20270121000000 is applied';
  end if;
  -- SP-UX-002 v1.3 S4 (20270126300000) adds social.is_new_creator() (caller's privileges, like the rest), whichever
  -- held migrations are applied.
  if (to_regprocedure('social.is_new_creator(uuid)') is null) <> (to_regprocedure('public.app_topic_posts(text, timestamptz, uuid, integer, text)') is null) then
    raise exception 'FAIL: social.is_new_creator() must exist exactly when 20270126300000 is applied';
  end if;
  -- SP-PRODUCT-003 v3.1 Package C (20270127100000) adds the reaction helpers and the persistent attribution guard
  -- (caller's privileges, like the rest), whichever held migrations are applied.
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social'
      and p.proname in ('reaction_allowed', 'reaction_refusal', 'reactions_persistent'))
     <> (case when to_regclass('social.reactions') is null then 0 else 3 end) then
    raise exception 'FAIL: the 20270127100000 social helpers must exist exactly when that migration is applied';
  end if;
  -- SP-PRODUCT-003 v3.1 Package D (20270127200000) adds the conversation helpers (caller's privileges, like the rest).
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social'
      and p.proname in ('comment_hidden', 'conversation_state', 'conversation_unread'))
     <> (case when to_regclass('social.comment_replies') is null then 0 else 3 end) then
    raise exception 'FAIL: the 20270127200000 social helpers must exist exactly when that migration is applied';
  end if;
  -- SP-PRODUCT-003 v3.1 Package E (20270127300000) adds the activity helper (caller's privileges, like the rest).
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social' and p.proname = 'activity_items')
     <> (case when to_regclass('social.activity_seen') is null then 0 else 1 end) then
    raise exception 'FAIL: the 20270127300000 social helper must exist exactly when that migration is applied';
  end if;
  -- The Package E bell correction (20270127500000) adds the bell's unread count (caller's privileges, like the rest).
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social' and p.proname = 'bell_unread_after')
     <> (case when exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                           where s.nspname = 'public' and p.proname = 'app_activity_summary' and p.prosrc ~ 'bell_unread_after') then 1 else 0 end) then
    raise exception 'FAIL: the 20270127500000 social helper must exist exactly when that migration is applied';
  end if;
  -- SP-UX-002 v1.3 (20270126000000) adds the additive copy of legacy topics into member interests (caller's
  -- privileges, like the rest). Released to member Production ahead of the held official account migrations, so it is
  -- checked here on its own, whichever held migrations are applied.
  if (to_regprocedure('social.member_interests_copy_legacy(bigint)') is null) <> (to_regclass('sim.recognition_awards') is null) then
    raise exception 'FAIL: social.member_interests_copy_legacy() must exist exactly when 20270126000000 is applied';
  end if;
  -- SP-PRODUCT-004 (20270128700000) adds the My Clique limit (pure, not callable by members), with app_clique_limit.
  if (to_regprocedure('social.clique_limit()') is null) <> (to_regprocedure('public.app_clique_limit()') is null) then
    raise exception 'FAIL: social.clique_limit() must exist exactly when 20270128700000 is applied';
  end if;
  -- SP-PRODUCT-005 (20270129000000) adds the Activity item key (pure, not callable by members).
  if (to_regprocedure('social.activity_item_key(text, timestamptz, uuid, uuid, uuid)') is null) <> (to_regclass('social.activity_read') is null) then
    raise exception 'FAIL: social.activity_item_key() must exist exactly when 20270129000000 is applied';
  end if;
  -- SP-PRODUCT-005C (20270129580000) adds the reaction permanence helpers and triggers (not callable by members).
  if (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social'
      and p.proname in ('reaction_original_state', 'reaction_permanence_offered', 'reaction_retention_sweep', 'retained_original_visible',
                        'reaction_permanence_on_create', 'reactions_creator_removed', 'reaction_permanence_post_changed', 'reaction_permanence_removed'))
     <> (case when to_regclass('social.retained_originals') is null then 0 else 8 end) then
    raise exception 'FAIL: the 20270129580000 social helpers must exist exactly when that migration is applied';
  end if;
  -- SP-PRODUCT-004 2.7 (20270128200000) adds the text post style validator (pure, not callable by members).
  -- SP-UX-002 M6b (20261231910000) adds the Post Connection Score calculation (caller's privileges, like the rest).
  -- SP-PRODUCT-007H (20270130400000) adds the unread conversation comments as rows (caller's privileges, like the rest).
  if (to_regprocedure('social.conversation_unread_comments(uuid, uuid)') is null)
     <> (not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                     where s.nspname = 'public' and p.proname = 'app_activity_summary' and p.prosrc ~ 'conversations_beyond')) then
    raise exception 'FAIL: the 20270130400000 social helper must exist exactly when that migration is applied';
  end if;
  -- SP-PRODUCT-007 (20270130500000) adds which posts member surfaces list (caller's privileges, like the rest).
  if (to_regprocedure('social.post_listable(uuid)') is null)
     <> (to_regclass('ops.feature_switches') is null
         or not exists (select 1 from pg_catalog.pg_constraint c where c.conrelid = to_regclass('ops.feature_switches')
                        and pg_catalog.pg_get_constraintdef(c.oid) ~ '''visual_first''')) then
    raise exception 'FAIL: the 20270130500000 social helper must exist exactly when that migration is applied';
  end if;
  -- SP-PRODUCT-007 (20270130900000) adds the stored visual first rule and the triggers that keep it (caller's privileges).
  if exists (select 1 from unnest(array['social.post_listable_rule(uuid)', 'social.posts_listable_set()', 'social.reactions_listable_set()',
                                        'social.official_listable_set()']) fn(name) where (to_regprocedure(fn.name) is null) <> (to_regclass('social.posts') is null
             or not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('social.posts') and a.attname = 'listable' and not a.attisdropped))) then
    raise exception 'FAIL: the 20270130900000 social helper and triggers must exist exactly when that migration is applied';
  end if;
  -- Premium redesign v8 (20270131200000) adds the reactions eligibility, ranking and media helpers (caller's privileges).
  if exists (select 1 from unnest(array['social.reaction_visible_to(uuid, uuid)', 'social.reaction_rank_counted(uuid)', 'social.reaction_media_json(uuid)']) fn(name)
             where (to_regprocedure(fn.name) is null) <> (to_regprocedure('public.app_top_reactions(text, integer)') is null)) then
    raise exception 'FAIL: the 20270131200000 social helpers must exist exactly when that migration is applied';
  end if;
  -- Splitpost v8.3 photos in comments (20270131980000) adds the comment photo helpers (caller's privileges).
  if exists (select 1 from unnest(array['social.comment_media_json(uuid)', 'social.comment_photos_today(uuid)', 'social.comment_photo_gate(uuid)']) fn(name)
             where (to_regprocedure(fn.name) is null) <> (to_regprocedure('public.app_comment_photos(uuid[])') is null)) then
    raise exception 'FAIL: the 20270131980000 social helpers must exist exactly when that migration is applied';
  end if;
  if ((select array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_agg(p.proname::text order by p.proname),
             'current_member_policy_exempt'), 'audience_figures'), 'cover_lock'), 'cover_rate_check'), 'post_insights_detail'), 'record_repost_first'),
             'post_viewer_counts'), 'discover_repost_lift'), 'discover_inferable_topics'), 'discover_learned_topics'), 'post_connection_scores'),
             'sample_creator_details'), 'is_new_creator'), 'member_interests_copy_legacy'), 'reaction_allowed'), 'reaction_refusal'), 'reactions_persistent'), 'comment_hidden'), 'conversation_state'), 'conversation_unread'), 'activity_items'), 'bell_unread_after'), 'valid_post_style'), 'clique_limit'), 'activity_item_key'),
             'reaction_original_state'), 'reaction_permanence_offered'), 'reaction_retention_sweep'), 'retained_original_visible'),
             'reaction_permanence_on_create'), 'reactions_creator_removed'), 'reaction_permanence_post_changed'), 'reaction_permanence_removed'),
             'conversation_unread_comments'), 'post_listable'), 'post_listable_rule'), 'posts_listable_set'), 'reactions_listable_set'), 'official_listable_set'), 'reaction_visible_to'), 'reaction_rank_counted'), 'reaction_media_json'),
             'comment_media_json'), 'comment_photos_today'), 'comment_photo_gate')
       from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'social')
     <> case when to_regclass('ops.content_reports') is null
          then array['clique_members_guard', 'current_access', 'current_member', 'history_is_append_only', 'is_member', 'post_views_are_permanent', 'rate_check']
          -- Moderation (20261124000000) adds social.current_moderator().
          when to_regclass('social.avatars') is null
          then array['clique_members_guard', 'current_access', 'current_member', 'current_moderator', 'history_is_append_only', 'is_member', 'post_views_are_permanent', 'rate_check']
          -- Profile pictures (20261125000000) add the avatar lock and rate check.
          when to_regclass('ops.feedback') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'current_access', 'current_member', 'current_moderator', 'history_is_append_only', 'is_member', 'post_views_are_permanent', 'rate_check']
          -- Feedback (20261126000000) adds social.current_founder().
          when to_regclass('social.post_media') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'is_member', 'post_views_are_permanent', 'rate_check']
          -- Photo posts (20261127000000) add the media helper.
          when to_regclass('social.mutes') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'is_member', 'post_media_json', 'post_views_are_permanent', 'rate_check']
          -- Relationships (20261201000000) add Active Supporter, meaningful activity and the mute history guard.
          when to_regclass('social.saves') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'is_active_supporter', 'is_member', 'meaningful_comment', 'mute_history_is_append_only', 'post_media_json', 'post_views_are_permanent', 'rate_check']
          -- Content (20261202000000) adds its rate limit and history guard.
          when to_regclass('social.shares') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'content_history_is_append_only', 'content_rate_check', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'is_active_supporter', 'is_member', 'meaningful_comment', 'mute_history_is_append_only', 'post_media_json', 'post_views_are_permanent', 'rate_check']
          -- Discovery (20261203000000) adds the shares history guard.
          when to_regclass('social.official_account') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'content_history_is_append_only', 'content_rate_check', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'is_active_supporter', 'is_member', 'meaningful_comment', 'mute_history_is_append_only', 'post_media_json', 'post_views_are_permanent', 'rate_check', 'shares_are_append_only']
          -- The official account (20261225000000) adds its helpers (caller's privileges, like the rest).
          when to_regprocedure('social.set_official_bio_and_link(uuid)') is null
          then array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'content_history_is_append_only', 'content_rate_check', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'impersonates_official', 'is_active_supporter', 'is_member', 'is_official', 'meaningful_comment', 'mute_history_is_append_only', 'official_audience', 'official_audience_valid', 'official_id', 'official_onboarding_follow', 'post_media_json', 'post_views_are_permanent', 'rate_check', 'shares_are_append_only']
          -- The official account's acceptance refinements (20261227000000) add the official bio and link.
          else array['avatar_lock', 'avatar_rate_check', 'clique_members_guard', 'content_history_is_append_only', 'content_rate_check', 'current_access', 'current_founder', 'current_member', 'current_moderator', 'history_is_append_only', 'impersonates_official', 'is_active_supporter', 'is_member', 'is_official', 'meaningful_comment', 'mute_history_is_append_only', 'official_audience', 'official_audience_valid', 'official_id', 'official_onboarding_follow', 'post_media_json', 'post_views_are_permanent', 'rate_check', 'set_official_bio_and_link', 'shares_are_append_only']
        end) then
    raise exception 'FAIL: the social helper and trigger functions are not the approved set (found %)', n;
  end if;
  raise notice 'PASS: social helpers and triggers are not callable by members';
end $$;

-- 4. Clique and history guards.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'clique_members_guard'
                 and tgrelid = 'social.clique_members'::regclass and tgenabled <> 'D') then
    raise exception 'FAIL: the Inner Clique guard (follow required, at most 25) is missing or disabled';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'clique_members_append_only'
                 and tgrelid = 'social.clique_members'::regclass and tgenabled <> 'D') then
    raise exception 'FAIL: Clique history is not protected from being rewritten';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'follow_events_append_only'
                 and tgrelid = 'social.follow_events'::regclass and tgenabled <> 'D') then
    raise exception 'FAIL: follow history is not append-only';
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'social' and indexname = 'clique_one_open_per_pair') then
    raise exception 'FAIL: a fan could hold the same creator in their Clique twice';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'follows_not_self' and conrelid = 'social.follows'::regclass) then
    raise exception 'FAIL: members could follow themselves';
  end if;
  -- The Clique holds at most 25 until relationships (20261201000000), which
  -- removes the limit (CON-02); a follow stays required either way.
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'social' and p.proname = 'clique_members_guard'
                   and p.prosrc ~ 'not_following'
                   and (p.prosrc ~ '>= 25') = (to_regclass('social.mutes') is null)) then
    raise exception 'FAIL: the Clique guard is not as approved (follow required; at most 25 before 20261201000000, no limit after)';
  end if;
  if to_regclass('social.mutes') is not null and not exists (select 1 from pg_trigger where tgname = 'mute_events_append_only'
                 and tgrelid = to_regclass('social.mute_events') and tgenabled <> 'D') then
    raise exception 'FAIL: mute history is not append-only';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('app_clique_add', 'app_clique_remove')
        and p.prosrc ~ 'rate_check\(''clique''') <> 2
     or not exists (select 1 from pg_proc where oid = 'public.app_clique_replace(uuid, uuid)'::regprocedure and prosrc ~ 'rate_check\(''clique_replace''')
     or not exists (select 1 from pg_proc where oid = 'social.rate_check(text, uuid)'::regprocedure
                    and prosrc ~ '''clique_replace''' and prosrc ~ 'v_cost := 2' and prosrc ~ 'n \+ v_cost > v_limit') then
    raise exception 'FAIL: Inner Clique add, remove and replace are not all rate limited';
  end if;
  raise notice 'PASS: the Clique and history guards are in place, and Inner Clique changes are rate limited';
end $$;

-- 4b. Viewed state: one row per member and post, permanent, bounded, never a reward signal.
do $$
declare
  src text := (select prosrc from pg_proc where oid = 'public.app_mark_viewed(uuid[], text)'::regprocedure);
begin
  if not exists (select 1 from pg_constraint where conrelid = 'social.post_views'::regclass and contype = 'p'
                 and pg_get_constraintdef(oid) = 'PRIMARY KEY (viewer_id, post_id)') then
    raise exception 'FAIL: viewed state could record the same post twice for a member';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'post_views_permanent'
                 and tgrelid = 'social.post_views'::regclass and tgenabled <> 'D') then
    raise exception 'FAIL: viewed state is not protected from being rewritten';
  end if;
  if pg_catalog.strpos(src, 'cardinality(coalesce(p_posts, ''{}'')) > 50') = 0 or pg_catalog.strpos(src, 'v_recent + v_new > 3000') = 0
     or pg_catalog.strpos(src, 'pg_advisory_xact_lock') = 0 or pg_catalog.strpos(src, 'on conflict (viewer_id, post_id) do nothing') = 0 then
    raise exception 'FAIL: app_mark_viewed lost its batch cap, hourly cap, lock or duplicate guard';
  end if;
  if pg_catalog.strpos((select prosrc from pg_proc where oid = 'public.app_catch_up(uuid, timestamptz, uuid)'::regprocedure), '(s.created_at, s.id) < (p_before_at, p_before_id)') = 0 then
    raise exception 'FAIL: catch-up does not page on (created_at, id)';
  end if;
  if pg_catalog.strpos((select prosrc from pg_proc where oid = 'public.app_unseen_creators()'::regprocedure), 's.created_at >= f.followed_at') = 0 then
    raise exception 'FAIL: unseen counts include posts from before the follow';
  end if;
  raise notice 'PASS: viewed state is private, one row per member and post, permanent, and bounded';
end $$;

-- 5. No Connection Points, money, email or role in Release 1.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'social'
               and column_name ~* '(email|role|point|^cp_|_cp$|amount|cash|money|reward|balance|payout)') then
    raise exception 'FAIL: a social table has a points, money, email or role column';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'social') and (p.proname like 'app\_%' or n.nspname = 'social')
               and p.prosrc ~* '\memail\M') then
    raise exception 'FAIL: a social or member function mentions email';
  end if;
  raise notice 'PASS: Release 1 stores no points, money, email or role';
end $$;

-- 6. Separation from private data. The one exception is pilot membership
--    (20261122000000_member_access): the access check may read
--    ops.member_access (no personal data: account id, cohort, status, dates)
--    through ops.member_access_active(). Any other reference into ops (the
--    waitlist, invitations, admins, acquisition) still fails.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname = 'social' or (n.nspname = 'public' and p.proname like 'app\_%'))
               -- Also allowed: the moderation objects of 20261124000000 (reports, the
               -- audit trail, moderators, the retention purge, the note check).
               -- And foundation v2 (20261130000000): adult confirmations, controlled
               -- registration (settings, links, records, the shared check) and the
               -- launch settings it reads. No waitlist, invitation or admin data,
               -- except (20261224000000) the founder's waitlist review, through
               -- four ops functions that only app_founder_waitlist_* may call (check 040).
               -- And (20261225000000) the record of official actions, written by the
               -- founder's official publishing functions (check 041).
               -- And (20261228000000) the pilot start, acquisition cohorts and period figures,
               -- read only by the founder's program report (check 044).
               -- And (20261231200000) the required document versions and the member's own
               -- acceptances, read and written only for the signed-in member (check 049),
               -- and (20261231300000) whether the signed-in member has one outstanding (check 050).
               -- And (20270115000000) the provisional minimum of follow sources a creator may see,
               -- a non-member configuration value, read only through ops.follow_source_minimum (check 081).
               -- And (20270119000000) the registration funnel, only through ops.registration_funnel_record (write
               -- one allow-listed step, nothing personal) and ops.registration_funnel_report (counts, founder only) (check 087).
               -- And (20270121000000) which accounts are active sample creators (account id and topic only),
               -- read by app_sample_creators for the badge (check 089).
               -- And (20270122000000) whether an account is Splitpost-managed (ops.is_managed: a sample creator or a
               -- synthetic fan), and the founder's class 2 and 3 figures, reporting classes, sample creators and
               -- activation measures, and creator insights, each through one ops function (check 090), the member's
               -- with the app's minimums applied by ops.creator_insights_thresholded (check 093).
               -- And (20270126100000, SP-UX-002 v1.3) Home's served and load records, written only through ops.home_record
               -- (ids and a count, for the coverage measurement), and the founder's figures through ops.home_measurement_report (check 795).
               -- And (20270126300000, SP-UX-002 v1.3 S4) topic page views, written only through ops.topic_page_record
               -- (one event, the topic id only for standard topics) by app_topic_posts (check 800).
               -- And (20270126500000, SP-UX-002 v1.3 Community Champions, pinned to app_champions alone): the period
               -- totals, the launch day and the Toronto period helpers, and ops.champions_excluded (sample, synthetic,
               -- official, team, restricted or held accounts), read live on every call (check 830).
               -- And (20270126600000, SP-UX-002 v1.3 S5) Home suggestions through ops.home_suggest, the coverage check of every
               -- page through ops.home_coverage_check (which alone may suspend suggestions), the founder's status through
               -- ops.home_recommendations_report, and the suggestion share counts through ops.home_mix_record (counts only,
               -- genuine members only) (check 820).
               -- And (20270126700000, IR-1) ops.name_looks_like_password, a pure check of the name passed in (it reads
               -- no table), called by app_set_profile to refuse a new password-like display name (check 101).
               -- And (20270126900000, SP-PRODUCT-003 v3.1 Package A) the membership interest dialog steps, written only
               -- through ops.support_interest_record (one allow-listed step, no amount), the founder's interest counts
               -- through ops.membership_interest_report (counts only, genuine activity only), and repost mute events
               -- through ops.repost_mute_record (check 103).
               -- And (20270127000000, SP-PRODUCT-003 v3.1 Package B) the founder's shadow engine integrity and genuine
               -- points figures, through ops.shadow_integrity_report (aggregates, founder only; checks 092 and 104).
               -- And (20270128400000, SP-PRODUCT-004) ops.snapshot_holds_path, a pure check of whether the report snapshot
               -- passed in names a file (it reads no table), used by the drain and the moderators' storage panel (check 118).
               -- And (20270129700000, SP-PRODUCT-005A) the founder's invitation waves, only through ops.waitlist_waves_report and
               -- ops.waitlist_wave_act, which only app_founder_waitlist_waves and app_founder_waitlist_wave may call (check 133).
               -- And (20270131200000, premium redesign v8, each pinned to one helper): Top reactions' ranking exclusion is
               -- exactly the Champions exclusion, ops.champions_excluded, read only by social.reaction_rank_counted; and
               -- the reactions eligibility reads creator topic labels only through Home suggestions' own reader,
               -- ops.home_topic_labels (gated by ux13_home_suggestions), read only by social.reaction_visible_to (check 145).
               and regexp_replace(case when n.nspname = 'public' and p.proname = 'app_champions'
                                       then regexp_replace(p.prosrc, '\m(ops\.champions_excluded|sim\.champions_(totals|settings|week_of|month_of))\M', '', 'g')
                                       when n.nspname = 'social' and p.proname = 'reaction_rank_counted'
                                       then regexp_replace(p.prosrc, '\mops\.champions_excluded\M', '', 'g')
                                       -- The creator path and active points (20270207000000, check 165): whether each is open, and for the member's own path
                                       -- the week, the smallest number shown and the creator's hidden comments.
                                       when n.nspname = 'public' and p.proname in ('app_features', 'app_active_points', 'app_my_creator_path')
                                       then regexp_replace(p.prosrc, '\mops\.(creator_path_open|active_points_on|feature_on|week_start|follow_source_minimum)\M', '', 'g')
                                       -- Shared posts (20270206000000): whether the creator accepted the documents that cover them (check 164).
                                       when n.nspname = 'public' and p.proname = 'app_public_post'
                                       then regexp_replace(p.prosrc, '\mops\.preview_notice_accepted\M', '', 'g')
                                       -- Phone notifications (20270131990000): the caller's own choices and browsers, each
                                       -- function pinned to ops.push_* alone (check 158).
                                       when n.nspname = 'public' and p.proname in ('app_push_state', 'app_push_save', 'app_push_device_add', 'app_push_device_remove')
                                       then regexp_replace(p.prosrc, '\mops\.push_(settings|members|devices|notice_accepted|endpoint_ok)\M', '', 'g')
                                       -- Test ads (20270201000000, 20270204000000): each function pinned to its own ops.ad_test_* objects (checks 159 and 162).
                                       when n.nspname = 'public' and p.proname in ('app_ad_test', 'app_ad_test_shown', 'app_ad_test_mark', 'app_ad_test_visit', 'app_founder_ad_test', 'app_founder_ad_test_save',
                                                                                          'app_ad_test_placed', 'app_founder_ad_campaigns', 'app_founder_ad_advertiser_save', 'app_founder_ad_campaign_save', 'app_founder_ad_discover',
                                                                                          -- 20270205000000 (check 163).
                                                                                          'app_ad_video', 'app_ad_video_mark', 'app_ad_video_shown', 'app_founder_ad_video', 'app_founder_ad_video_save')
                                       then regexp_replace(p.prosrc, '\mops\.(ad_video_(views|settings?|spots|minutes)|ad_hidden|ad_file_bytes)\M|\mops\.ad_test_(views|visits|settings?|group|notice_accepted|report|advertisers|campaigns|real_notice_accepted|file_ready|ads_for|card|counted)\M', '', 'g')
                                       -- Longer videos pilot (20270203000000): the founder's list, and the two member functions that ask whether the caller is on it (check 161).
                                       when n.nspname = 'public' and p.proname in ('app_founder_long_videos', 'app_founder_long_video_member') then regexp_replace(p.prosrc, '\mops\.(long_video_members|video_member_bytes)\M', '', 'g')
                                       when n.nspname = 'public' and p.proname in ('app_video_status', 'app_video_upload_begin') then regexp_replace(p.prosrc, '\mops\.long_videos_for\M', '', 'g')
                                       -- Video measurement (20270202000000): each function pinned to its own ops.video_* objects (check 160).
                                       when n.nspname = 'public' and p.proname in ('app_video_play', 'app_founder_video_lab', 'app_founder_video_lab_save')
                                       then regexp_replace(p.prosrc, '\m(ops\.video_(plays|lab_settings?|lab_report)|analytics\.reporting_class)\M', '', 'g')
                                       when n.nspname = 'social' and p.proname = 'reaction_visible_to'
                                       then regexp_replace(p.prosrc, '\mops\.home_topic_labels\M', '', 'g')
                                       else p.prosrc end,
                                  'ops\.(is_managed|sample_overview_figures|synthetic_isolation_figures|sample_activation_figures|reporting_classes_report|sample_creators_report|activation_measures_report|creator_insights(_thresholded)?|registration_funnel_record|registration_funnel_report|managed_accounts|follow_source_minimum|pilot_starts_at|acquisition_cohort_at|program_period|age_attestations|adult_attested|registration_settings|registration_links|registrations|registration_check|set_registration_settings|create_invitation_link|new_link_code|member_launch_settings|member_access(_active)?|content_reports|moderation_actions|moderator_active|purge_expired_report_data|clean_note|storage_cleanup_plans|storage_cleanup_candidates|storage_orphans|history_append_only|feedback|feedback_notes|feedback_actions|media_settings|media_deletions|media_drain_runs|media_admin_events|photos_open|photo_storage_used|queue_media_deletion|public_preview_settings|enforcements|enforcement_lifts|member_standing|member_notices|notify_member|appeals|moderators|other_moderator_available|connections|week_start|feature_switches|feature_switch_events|feature_on|member_requests|member_request_events|video_device_tests|video_device_passed|video_ready|videos_open|video_tester|video_storage_used|video_member_bytes|video_delivery_daily|forget_member_invitations|waitlist_founder_overview|waitlist_decide|waitlist_forget_applicant|waitlist_accepted_members|official_actions|required_policies|policy_requirements|policy_acceptances|policies_outstanding|home_record|home_measurement_report|topic_page_record|home_suggest|home_coverage_check|home_recommendations_report|home_mix_record|name_looks_like_password|support_interest_record|membership_interest_report|repost_mute_record|shadow_integrity_report|snapshot_holds_path|waitlist_waves_report|waitlist_wave_act)\M', '', 'g')
                  -- Relationships (20261201000000): the member's own non-binding Support Intent.
                  -- Progression (20261217000000): the sim goal, qualification and earnings-state objects.
                  -- Connection progression (20261230000000): the rules, levels, score and day (check 046).
                  -- SP-UX-002 M5 (20261231800000): the founder's pilot observation helpers, read only (check 055);
                  -- the event stream only through sim.pilot_events.
                  -- SP-MVP-EXT-001 LR-03 (20270106000000): reading sessions, their rules, qualifications and refusals (check 064).
                  -- SP-MVP-EXT-001 C2 (20270110000000): the loyalty engine's own objects, sim.loyalty_* (checks 071 and 072).
                  -- The legacy handover (20270116000000): whether legacy content awards are stopped or retired, read only (check 082).
                  -- Wave 2 rewards consolidation (20270117000000): the settlement rules, the member's consolidated keys and the
                  -- founder's points mix and settlement view, server only helpers (checks 083 and 670).
                  -- Referral auto confirm (20270124300000): the founder's review through the one decision,
                  -- sim.review_referral, and the queue's reasons from sim.referral_escalations; whether a referral involves the
                  -- founder (sim.referral_founder_related) and its concerns (sim.referral_auto_confirm_concerns) (check 095).
                  -- PTS-2 (20270126800000): the video attention rule's constants, sim.video_attention_policy (check 102).
                  -- Package A (20270126900000): the referral points constant, sim.referral_points, and the whole-dollar amount of a
                  -- Support Intent choice, intent.support_amount (pure functions; check 103).
                  -- Package B (20270127000000): the founder's shadow engine through its own objects, sim.shadow_* (founder
                  -- only; no live table written; checks 104 and 860).
                  ~* ('\m(ops|waitlist_api|analytics)\.|\mintent\.(?!(support_intents|support_amount)\M)|\msim\.(?!(points_ledger|award_state|outstanding|open_pool_cents|split|revenue_entries|settlements|settlement_lines|reward_settings|reverse|restore_hidden|goal_metrics|goal_versions|goal_values|goal_steps|qualifications|in_good_standing|check_qualification|creator_share_states|allocation_states|release_qualified|earnings_summary|eligible_member|utc_week|meaningful_engagements|goals_met|qualification_decisions|financial_holds|financial_hold_releases|allocation_corrections|allocation_correction_states|account_held|entry_held|allocation_held|qualification_status|released|member_notices|balance_closures|review_concerns|point_rules|connection_rules|connection_levels|connection_settings|connection_score|connection_level|day_start|member_accounting|award_held|award_holds|award_hold_releases|in_pool|unrewarded|integrity_flags|integrity_scan|video_sessions|video_attention_policy|merge_intervals|share_links|share_opens|connection_qualification|award|share_verification|qualifying_score|check_connection_qualification|reverse_repost|pilot_window|pilot_meta|pilot_shadow|pilot_counted|pilot_events|concentration|counts_toward_qualification|derived_award_points|normalized_text|reading_rules|reading_rules_current|reading_required_ms|reading_sessions|reading_session_json|reading_session_apply|reading_qualifications|reading_rejections|loyalty_[a-z_]+|legacy_content_stopped|legacy_content_retired|consolidated_points|founder_points_mix|close_month_consolidated|settlement_candidates|settlement_cutoff|settlement_entries|settlement_periods|settlement_reversals|review_referral|referral_escalations|referral_founder_related|referral_auto_confirm_concerns|referral_points|shadow_[a-z_]+'
                     -- SP-UX-002 v1.3 S6 (20270126400000): feedback recognition through its own sim functions only (check 810).
                     || case when to_regprocedure('sim.feedback_recognition_points(uuid)') is not null then '|feedback_recognition_(award|reverse|points)' else '' end
                     -- SP-PRODUCT-005D (20270129400000, check 128): the Champions period board and the member's own points by
                     -- source and achievements, each through its own owner-only sim function.
                     || case when to_regprocedure('sim.champions_period_board(uuid, text)') is not null then '|champions_period_board|split_journey_(sources|achievements)' else '' end
                     -- SP-PRODUCT-005D leaderboard decisions (20270129550000, check 129): app_champions reads its board through
                     -- its own owner-only sim function, which applies the approved privacy version and the rounding.
                     || case when to_regprocedure('sim.champions_board(uuid, text)') is not null then '|champions_board' else '' end
                     -- SP-PRODUCT-005D leaderboard categories (20270130100000, check 130): app_champions_category reads its board
                     -- through its own owner-only sim function, with every safeguard of the Overall board.
                     || case when to_regprocedure('sim.champions_category_board(uuid, text, text)') is not null then '|champions_category_board' else '' end
                     -- Active points (20270207000000, check 165): the caller's own simulated totals, through their own objects.
                     || case when to_regclass('sim.active_points') is not null then '|active_points(_rules|_today)?' else '' end
                     -- Premium redesign v8 Champions photos (20270131400000, check 147): the opt-in calls read the current
                     -- wording version through its own constant function (no table, no member data).
                     || case when to_regprocedure('sim.champions_opt_in_wording()') is not null then '|champions_opt_in_wording' else '' end
                     || ')\M)')) then
    raise exception 'FAIL: a social or member function reaches private admin, waitlist or analytics data';
  end if;
  if exists (
    select 1
    from pg_depend d
    join pg_rewrite rw on rw.oid = d.objid
    join pg_class v on v.oid = rw.ev_class
    join pg_namespace vn on vn.oid = v.relnamespace
    join pg_class t on t.oid = d.refobjid
    join pg_namespace tn on tn.oid = t.relnamespace
    where tn.nspname = 'social' and vn.nspname <> 'social'
  ) then
    raise exception 'FAIL: a view outside social reads a social table';
  end if;
  raise notice 'PASS: the social core is separate from private admin, waitlist and analytics data';
end $$;
