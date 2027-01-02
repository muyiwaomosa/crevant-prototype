-- The checks of the member authorization surface audit (see
-- member-surface.sql, which runs them READ ONLY and rolls back). Kept
-- separate so CI can replay them inside its own rolled-back transaction after
-- a deliberate violation (scripts/db/test.sh, scripts/db/audit/violations/).
-- Catalog reads only: no table rows, no personal data, no changes.

-- 1. Member-callable functions in the owned schemas: exactly the allow-list.
do $$
declare
  expected text[] := array[
    'public.app_access_state()',
    'public.app_add_comment(uuid,text)',
    'public.app_add_comment(uuid,text,uuid)',
    'public.app_catch_up(uuid,timestamp with time zone,uuid)',
    'public.app_clique_add(uuid)',
    'public.app_clique_remove(uuid)',
    'public.app_clique_replace(uuid,uuid)',
    'public.app_comments(uuid)',
    'public.app_create_post(text)',
    'public.app_create_post(text,uuid)',
    'public.app_delete_comment(uuid)',
    'public.app_delete_post(uuid)',
    'public.app_discover(text,integer)',
    'public.app_feed(timestamp with time zone,integer)',
    'public.app_follow(uuid)',
    'public.app_following()',
    'public.app_like(uuid)',
    'public.app_mark_viewed(uuid[],text)',
    'public.app_me()',
    'public.app_member(text)',
    'public.app_member_posts(uuid,timestamp with time zone,integer)',
    'public.app_post(uuid)',
    'public.app_set_profile(text,text)',
    'public.app_unfollow(uuid)',
    'public.app_unlike(uuid)',
    'public.app_unseen_creators()'
  ];
  -- Profile details (20261123000000), once applied. Before it, exactly the
  -- list above; after it, exactly the list above plus these.
  details text[] := array[
    'public.app_discover_people(text,text,integer)',
    'public.app_member_details(uuid)',
    'public.app_my_details()',
    'public.app_set_profile_details(text,text,text,text[])',
    'public.app_suggested_creators(integer)',
    'public.app_topics()'
  ];
  -- Moderation (20261124000000), once applied.
  moderation text[] := array[
    'public.app_is_moderator()',
    'public.app_mod_dismiss(uuid,text)',
    'public.app_mod_hide(uuid,text)',
    'public.app_mod_queue(text)',
    'public.app_mod_report(uuid)',
    'public.app_mod_restore(uuid,text)',
    'public.app_report(text,uuid,text,text)'
  ];
  -- Profile pictures (20261125000000), once applied.
  avatars text[] := array[
    'public.app_avatar_begin()',
    'public.app_avatar_remove()',
    'public.app_avatars(uuid[])',
    'public.app_mod_storage_cleanup_finish(uuid)',
    'public.app_mod_storage_cleanup_start(uuid,text)',
    'public.app_mod_storage_preview()'
  ];
  -- Feedback (20261126000000), once applied.
  feedback text[] := array[
    'public.app_feedback_submit(text,text,text,uuid)',
    'public.app_founder_feedback(uuid)',
    'public.app_founder_feedback_add_note(uuid,text)',
    'public.app_founder_feedback_list(text,text,text,timestamp with time zone,uuid,integer)',
    'public.app_founder_feedback_set_status(uuid,text)',
    'public.app_is_founder()'
  ];
  -- Photo posts (20261127000000), once applied.
  photos text[] := array[
    'public.app_create_post(text,uuid,uuid,text)',
    'public.app_mod_media_status()',
    'public.app_mod_report_media(uuid)',
    'public.app_photo_status()',
    'public.app_photo_upload_begin()',
    'public.app_post_photos(uuid[])'
  ];
  -- Foundation v2 (20261130000000), once applied.
  foundation text[] := array[
    'public.app_attest_adult(text)',
    'public.app_claim_access(text,boolean,text)',
    'public.app_feed_page(timestamp with time zone,uuid,integer,text)',
    'public.app_founder_create_invitation_link(text,integer,integer)',
    'public.app_founder_registration()',
    'public.app_founder_set_registration(boolean,integer,integer,integer,text)',
    'public.app_member_posts_page(uuid,timestamp with time zone,uuid,integer)',
    'public.app_my_referral_link()'
  ];
  -- Relationships (20261201000000), once applied. app_follow gains an optional
  -- source, so its one-argument version is replaced.
  relationships text[] := array[
    'public.app_follow(uuid,text)',
    'public.app_home_priority(integer)',
    'public.app_mute(uuid)',
    'public.app_my_audience()',
    'public.app_my_relationships()',
    'public.app_record_support_intent(uuid,text)',
    'public.app_support_intent(uuid)',
    'public.app_unmute(uuid)'
  ];
  -- Content (20261202000000), once applied.
  content text[] := array[
    'public.app_edit_post(uuid,text,text)',
    'public.app_feed_items_page(timestamp with time zone,uuid,integer,text)',
    'public.app_post_edits(uuid)',
    'public.app_post_meta(uuid[])',
    'public.app_repost(uuid)',
    'public.app_save(uuid)',
    'public.app_saved_page(timestamp with time zone,uuid,integer)',
    'public.app_set_post_topic(uuid,text)',
    'public.app_unrepost(uuid)',
    'public.app_unsave(uuid)'
  ];
  -- Discovery (20261203000000), once applied.
  discovery text[] := array[
    'public.app_discover_content(text,integer)',
    'public.app_record_share(uuid,text)',
    'public.app_search_posts(text,integer)'
  ];
  -- Previews and search measurement (20261204000000), once applied.
  previews text[] := array[
    'public.app_founder_search_metrics(integer)',
    'public.app_note_search(text,boolean,text)',
    'public.app_note_search_selection(text,text)',
    'public.app_public_post(uuid,text)',
    'public.app_public_previews_allowed()',
    'public.app_set_public_previews(boolean,text)'
  ];
  -- Rewards (20261205000000), once applied.
  rewards text[] := array[
    'public.app_founder_close_month(date)',
    'public.app_founder_record_sim_revenue(date,text,uuid,uuid,bigint,text)',
    'public.app_founder_referral_queue()',
    'public.app_founder_review_referral(bigint,boolean)',
    'public.app_founder_rewards_overview()',
    'public.app_founder_set_rewards(boolean,integer)',
    'public.app_my_points()',
    'public.app_my_points_history(bigint,integer)',
    'public.app_my_simulated_earnings()'
  ];
  -- Governance (20261206000000), once applied.
  governance text[] := array[
    'public.app_appeal(bigint,text)',
    'public.app_block(uuid)',
    'public.app_mark_notices_read()',
    'public.app_mod_appeals(text)',
    'public.app_mod_decide_appeal(uuid,boolean,text)',
    'public.app_mod_enforce(uuid,text,text,uuid,integer,text)',
    'public.app_mod_lift(bigint,text)',
    'public.app_mod_member_record(uuid)',
    'public.app_my_blocks()',
    'public.app_my_notices()',
    'public.app_my_standing()',
    'public.app_unblock(uuid)'
  ];
  -- Advertising (20261208000000), once applied.
  advertising text[] := array[
    'public.app_ad_categories()',
    'public.app_ad_event(uuid,text)',
    'public.app_ad_for(text,uuid)',
    'public.app_clear_ad_preferences()',
    'public.app_founder_ad_demand()',
    'public.app_founder_ads()',
    'public.app_founder_attribute_campaign_revenue(uuid,date,bigint)',
    'public.app_founder_campaign_report(uuid)',
    'public.app_founder_record_advertiser_feedback(uuid,integer,text)',
    'public.app_founder_record_conversions(uuid,date,integer,text)',
    'public.app_founder_review_advertiser(uuid,boolean,text)',
    'public.app_founder_save_advertiser(jsonb)',
    'public.app_founder_save_campaign(jsonb)',
    'public.app_founder_set_campaign_status(uuid,text)',
    'public.app_my_ad_exclusions()',
    'public.app_remove_ad_exclusion(text,text)',
    'public.app_set_ad_preference(text,text)'
  ];
  -- Intelligence (20261210000000), once applied.
  intelligence text[] := array[
    'public.app_creator_insights(integer)',
    'public.app_founder_overview()',
    'public.app_my_contribution_insights()',
    'public.app_note_open(uuid)'
  ];
  -- Unified onboarding (20261211000000), once applied.
  onboarding text[] := array[
    'public.app_founder_create_creator_invitation(text,integer,integer)',
    'public.app_founder_invitation_links()',
    'public.app_founder_revoke_invitation_link(text)',
    'public.app_member_creator_topics(uuid)',
    'public.app_my_advertising()',
    'public.app_my_campaign_report(uuid)',
    'public.app_my_creator_setup()',
    'public.app_my_inviter()',
    'public.app_request_advertising(jsonb)',
    'public.app_set_creator_topics(text[])'
  ];
  -- Privacy requests and switches (20261212000000), once applied.
  privacy text[] := array[
    'public.app_features()',
    'public.app_founder_delete_member(bigint,text)',
    'public.app_founder_member_requests()',
    'public.app_founder_resolve_member_request(bigint,boolean,text)',
    'public.app_founder_set_switch(text,boolean,text)',
    'public.app_founder_switches()',
    'public.app_my_member_requests()',
    'public.app_submit_member_request(text,text)',
    'public.app_withdraw_member_request(bigint)'
  ];
  -- Video posts (20261213000000), once applied.
  video text[] := array[
    'public.app_founder_record_device_test(text,boolean,text)',
    'public.app_founder_set_video_cap(integer)',
    'public.app_founder_video_emergency_stop(text)',
    'public.app_founder_video_status()',
    'public.app_post_videos(uuid[])',
    'public.app_video_status()',
    'public.app_video_upload_begin(integer,integer,text)',
    'public.app_video_upload_paths(uuid)'
  ];
  -- Progression (20261217000000), once applied.
  progression text[] := array[
    'public.app_founder_goals()',
    'public.app_founder_set_goals(text,jsonb,text)',
    'public.app_founder_settle_eligible(text)',
    'public.app_my_progress()'
  ];
  -- Pilot closure, activation and triage (20261219000000), once applied.
  closure text[] := array[
    'public.app_founder_activation()',
    'public.app_my_deletion_consequences()'
  ];
  -- Link in bio (20261221000000), once applied.
  profile_link text[] := array[
    'public.app_member_website(uuid)',
    'public.app_my_website()',
    'public.app_set_my_website(text)'
  ];
  -- Waitlist review and invitations (20261224000000), once applied: the founder only.
  waitlist_invitations text[] := array[
    'public.app_founder_waitlist_decide(uuid[],text,text)',
    'public.app_founder_waitlist_forget(uuid)',
    'public.app_founder_waitlist_overview()'
  ];
  -- The official account (20261225000000), once applied: the badge and slot for members, publishing for the founder.
  official text[] := array[
    'public.app_founder_official_audience_count(jsonb)',
    'public.app_founder_official_edit(uuid,text)',
    'public.app_founder_official_publish(text,uuid,jsonb,uuid,text,boolean)',
    'public.app_founder_official_status()',
    'public.app_founder_official_withdraw(uuid,text)',
    'public.app_official_account()',
    'public.app_official_dismiss(uuid)',
    'public.app_official_feed()'
  ];
  -- Progression rules (20261218000000), once applied.
  progression_rules text[] := array[
    'public.app_founder_correct_allocation(bigint,uuid,bigint,text,text,text)',
    'public.app_founder_correct_revenue(bigint,bigint,text,text,text)',
    'public.app_founder_decide_qualification(uuid,text,text,text,text,text)',
    'public.app_founder_place_hold(uuid,text,bigint,bigint,text,text,text,text)',
    'public.app_founder_progression_queue()',
    'public.app_founder_progression_report()',
    'public.app_founder_release_hold(bigint,text)'
  ];
  -- The one function visitors may call, once previews exist.
  anon_allowed text[] := '{}';
  actual text[];
  extra text[];
  missing text[];
  anon_fns text[];
begin
  if to_regclass('social.profile_details') is not null then
    expected := expected || details;
  end if;
  if to_regclass('ops.content_reports') is not null then
    expected := expected || moderation;
  end if;
  if to_regclass('social.avatars') is not null then
    expected := expected || avatars;
  end if;
  if to_regclass('ops.feedback') is not null then
    expected := expected || feedback;
  end if;
  if to_regclass('social.post_media') is not null then
    expected := expected || photos;
  end if;
  if to_regclass('ops.registrations') is not null then
    expected := expected || foundation;
  end if;
  if to_regclass('social.mutes') is not null then
    expected := array_remove(expected, 'public.app_follow(uuid)') || relationships;
  end if;
  if to_regclass('social.saves') is not null then
    expected := expected || content;
  end if;
  if to_regclass('sim.goal_versions') is not null then
    expected := expected || progression;
  end if;
  if to_regclass('sim.qualification_decisions') is not null then
    expected := expected || progression_rules;
  end if;
  if to_regclass('sim.balance_closures') is not null then
    expected := expected || closure;
  end if;
  if to_regprocedure('public.app_set_my_website(text)') is not null then
    expected := expected || profile_link;
  end if;
  if to_regclass('ops.waitlist_review') is not null then
    expected := expected || waitlist_invitations;
  end if;
  if to_regclass('social.official_account') is not null then
    expected := expected || official;
  end if;
  -- Early access cohort and pilot baseline (20261228000000): the founder's split.
  if to_regclass('ops.pilot_baseline') is not null then
    expected := expected || array['public.app_founder_program()'];
  end if;
  -- Connection progression (20261230000000, SP-GAM-002): the member's score, schedule, awards, another
  -- member's score (behind profile_scores), referral counts, and the founder's overview.
  if to_regclass('sim.connection_rules') is not null then
    expected := expected || array['public.app_connection_progress()', 'public.app_points_schedule()', 'public.app_latest_award(uuid,text)',
                                  'public.app_member_connection(uuid)', 'public.app_my_referral_journey()', 'public.app_founder_connection_overview()',
                                  'public.app_video_session_start(uuid)', 'public.app_video_session_report(uuid,jsonb,boolean)',
                                  'public.app_share_link(uuid,text)', 'public.app_open_shared(uuid)',
                                  'public.app_founder_points_reconciliation()', 'public.app_founder_integrity_scan()',
                                  'public.app_founder_integrity_flags(integer)', 'public.app_founder_hold_award(bigint,text)',
                                  'public.app_founder_release_award(bigint,text)',
                                  'public.app_founder_decide_connection_qualification(uuid,boolean,text,text,text)'];
  end if;
  -- Policy re-acceptance (20261231200000): the member's own document status and acceptance.
  if to_regprocedure('public.app_my_policy_status()') is not null then
    expected := expected || array['public.app_my_policy_status()', 'public.app_accept_current_policies(text,jsonb)'];
  end if;
  -- SP-UX-001 baseline (20261231400000): milestones, the member's own Shared list, progressive Discovery, aggregate insights.
  if to_regclass('social.member_milestones') is not null then
    expected := expected || array['public.app_my_milestones()', 'public.app_mark_milestone(text)',
                                  'public.app_member_shares_page(uuid,timestamp with time zone,integer)', 'public.app_feed_resurfaced(integer)',
                                  'public.app_discover_feed(text,integer)', 'public.app_discover_empty_reason()',
                                  'public.app_post_insights(uuid)', 'public.app_my_audience_summary(integer)'];
  end if;
  -- SP-UX-001 refinement (20261231500000): profile covers, Boost your score, Post Insights detail, top posts, tour progress.
  if to_regclass('social.profile_covers') is not null then
    expected := expected || array['public.app_cover_status()', 'public.app_cover_begin()', 'public.app_cover_set_focus(numeric,numeric)',
                                  'public.app_cover_remove()', 'public.app_covers(uuid[])', 'public.app_mod_cover_remove(uuid,text)',
                                  'public.app_boost_overview()', 'public.app_post_insights_detail(uuid)', 'public.app_my_top_posts(integer)',
                                  'public.app_my_tour_progress()', 'public.app_mark_tour_step(text,text)', 'public.app_post_viewer_counts(uuid[])'];
  end if;
  -- SP-UX-002 M5 (20261231800000): the founder's pilot economy observation, read only (founder check inside).
  if to_regprocedure('sim.pilot_shadow(timestamp with time zone, timestamp with time zone)') is not null then
    expected := expected || array['public.app_founder_pilot_caps(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_creator_cap(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_pilot_concentration(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_time_to_qualify(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_engagement_vs_issuance(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_cohort_trends(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_pilot_patterns(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_pilot_operations(timestamp with time zone,timestamp with time zone)'];
  end if;
  -- SP-UX-002 M4 (20261231700000): Home, one card per original post.
  if to_regprocedure('public.app_home_feed_page(text, timestamp with time zone, uuid, integer)') is not null then
    expected := expected || array['public.app_home_feed_page(text,timestamp with time zone,uuid,integer)'];
  end if;
  -- UX-44 (the same migration): Followers / Following lists.
  if to_regprocedure('public.app_member_follow_list(uuid, text, text, timestamp with time zone, integer)') is not null then
    expected := expected || array['public.app_member_follow_list(uuid,text,text,timestamp with time zone,integer)'];
  end if;
  -- SP-UX-002 M6b (20261231910000): the Post Connection Score (cards and the author's Insights section).
  if to_regprocedure('public.app_post_connection_scores(uuid[])') is not null then
    expected := expected || array['public.app_post_connection_scores(uuid[])', 'public.app_post_connection_score_detail(uuid)'];
  end if;
  -- SP-UX-002 ads lifecycle (20261231920000): the founder's status change with a reason, and delivery and status history.
  if to_regclass('ads.campaign_status_events') is not null then
    expected := expected || array['public.app_founder_set_campaign_status(uuid,text,text)', 'public.app_founder_ads_lifecycle()'];
  end if;
  -- SP-UX-002 M6 (20261231900000): the member's own Discover controls.
  if to_regprocedure('public.app_discover_settings()') is not null then
    expected := expected || array['public.app_discover_settings()', 'public.app_set_discover_personalised(boolean)', 'public.app_reset_discover_learning()'];
  end if;
  -- SP-MVP-EXT-001 stream A foundations (20270104000000 to 20270104200000): the taxonomy (member read and founder
  -- functions), the private member focus store and the creator profile store, all behind switches created off.
  if to_regprocedure('public.app_taxonomy()') is not null then
    expected := expected || array['public.app_taxonomy()', 'public.app_founder_taxonomy_versions()', 'public.app_founder_taxonomy_version(bigint)',
                                  'public.app_founder_taxonomy_changes(bigint)', 'public.app_founder_taxonomy_load(jsonb,text)',
                                  'public.app_founder_taxonomy_activate(bigint,text)', 'public.app_founder_taxonomy_edit(bigint,text,jsonb,text)'];
  end if;
  if to_regprocedure('public.app_my_focus()') is not null then
    expected := expected || array['public.app_my_focus()', 'public.app_set_focus_intents(text[])', 'public.app_set_focus_areas(jsonb)',
                                  'public.app_remove_focus_area(text)', 'public.app_grant_focus_consent(text,text)', 'public.app_withdraw_focus_consent(text)',
                                  'public.app_clear_my_focus()', 'public.app_set_focus_paused(boolean)'];
  end if;
  if to_regprocedure('public.app_my_creator_profile()') is not null then
    expected := expected || array['public.app_my_creator_profile()', 'public.app_set_creator_profile(jsonb)', 'public.app_clear_creator_profile()',
                                  'public.app_creator_profile(uuid)'];
  end if;
  -- SP-MVP-EXT-001 stream B (20270105000000): content classification, switched off. The author's own
  -- labels and their removal; the founder's status, review, decision, retry and settings.
  if to_regprocedure('public.app_my_post_labels(uuid)') is not null then
    expected := expected || array['public.app_my_post_labels(uuid)', 'public.app_remove_post_label(bigint)',
                                  'public.app_founder_classification_status()', 'public.app_founder_classification_review(integer)',
                                  'public.app_founder_classification_decide(bigint,text,text)', 'public.app_founder_classification_retry(bigint,text)',
                                  'public.app_founder_set_classification_settings(numeric,numeric,numeric,numeric,boolean,text,text,text,text,text)'];
  end if;
  -- SP-MVP-EXT-001 LR-03 (20270106000000): reading sessions (refused while reading_sessions is off) and the founder's telemetry.
  if to_regclass('sim.reading_sessions') is not null then
    expected := expected || array['public.app_reading_session_start(uuid,uuid)', 'public.app_reading_session_report(uuid,uuid,jsonb)',
                                  'public.app_reading_session_end(uuid,uuid,jsonb)',
                                  'public.app_founder_reading_telemetry(timestamp with time zone,timestamp with time zone)'];
  end if;
  -- SP-MVP-EXT-001 integration (20270106500000): the observed creator profile (self and founder only) and the founder's backfill.
  if to_regprocedure('public.app_observed_creator_profile(uuid)') is not null then
    expected := expected || array['public.app_observed_creator_profile(uuid)', 'public.app_founder_classification_backfill(integer,text)'];
  end if;
  -- SP-MVP-EXT-001 round 2, stream A2 (20270108000000): the optional introduction, the P18 opt-in (own only), and the
  -- founder's mapping review (founder only).
  if to_regprocedure('public.app_set_member_introduction(text[])') is not null then
    expected := expected || array['public.app_set_member_introduction(text[])', 'public.app_my_observed_summary_consent()',
                                  'public.app_set_observed_summary_consent(text,boolean,text)', 'public.app_founder_taxonomy_mappings(bigint,text)',
                                  'public.app_founder_taxonomy_review_mapping(bigint,text,text,text,text,text,text)'];
  end if;
  -- SP-MVP-EXT-001 B2 (20270109000000): creator correction proposals (author and founder only), the founder's
  -- direct versus derived comparison and the classifier rules.
  if to_regprocedure('public.app_propose_post_label(uuid,text,text,bigint,text)') is not null then
    expected := expected || array['public.app_propose_post_label(uuid,text,text,bigint,text)', 'public.app_withdraw_label_proposal(bigint)',
                                  'public.app_my_label_proposals(uuid)', 'public.app_founder_label_proposals(integer)',
                                  'public.app_founder_label_proposal_decide(bigint,text,text,boolean)', 'public.app_founder_outcome_comparison(integer)',
                                  'public.app_founder_set_classifier_rules(jsonb,jsonb,text)'];
  end if;
  -- SP-MVP-EXT-001 C2 (20270110000000): the Clique loyalty engine (refused or empty while clique_loyalty is off)
  -- with the one balance and Points activity, and the founder's hold resolution, reversal, signal, overview and reconciliation.
  if to_regclass('sim.loyalty_awards') is not null then
    expected := expected || array['public.app_loyalty_award(uuid)', 'public.app_loyalty_summary()',
                                  'public.app_points_balance()', 'public.app_points_activity(timestamp with time zone,integer)',
                                  'public.app_founder_loyalty_resolve_hold(bigint,text,text)', 'public.app_founder_loyalty_reverse(bigint,text)',
                                  'public.app_founder_loyalty_signal(text,uuid,uuid,uuid,text)', 'public.app_founder_loyalty_resolve_signal(bigint,text,text)',
                                  'public.app_founder_loyalty_overview(timestamp with time zone,timestamp with time zone)',
                                  'public.app_founder_loyalty_reconciliation()'];
  end if;
  -- SP-MVP-EXT-001 stream D (20270111000000): the intentional Discover ranking (empty while goal_discover is off),
  -- the member's own settings and the founder's parameter versions.
  if to_regprocedure('public.app_discover_for_you(integer)') is not null then
    expected := expected || array['public.app_discover_for_you(integer)', 'public.app_discover_ranking_settings()',
                                  'public.app_set_discover_ranking_settings(boolean,text[])', 'public.app_clear_discover_ranking_settings()',
                                  'public.app_founder_discover_ranking_config()', 'public.app_founder_discover_ranking_propose(text,jsonb,text)',
                                  'public.app_founder_discover_ranking_activate(text,boolean,text)'];
  end if;
  -- SP-MVP-EXT-001 round 3 stream T (20270112000000): delegated mapping review (refused while taxonomy_delegated_review
  -- is off, appointed delegates only, standard mappings only), the founder's delegates and review records, and the
  -- member's own access copy of the personalisation stores.
  if to_regprocedure('public.app_my_personalisation_copy()') is not null then
    expected := expected || array['public.app_taxonomy_delegate_review_mapping(bigint,text,text,text,text,text,text)',
                                  'public.app_founder_taxonomy_set_delegate(uuid,boolean,text)', 'public.app_founder_taxonomy_delegates()',
                                  'public.app_founder_taxonomy_review_records(bigint)', 'public.app_my_personalisation_copy()'];
  end if;
  if to_regclass('social.shares') is not null then
    expected := expected || discovery;
  end if;
  if to_regclass('social.preview_consents') is not null then
    expected := expected || previews;
    anon_allowed := array['public.app_public_post(uuid, text)'];
  end if;
  if to_regclass('sim.points_ledger') is not null then
    expected := expected || rewards;
  end if;
  if to_regclass('social.blocks') is not null then
    expected := expected || governance;
  end if;
  if to_regclass('ads.campaigns') is not null then
    expected := expected || advertising;
  end if;
  if to_regclass('social.post_opens') is not null then
    expected := array_replace(expected, 'public.app_founder_record_conversions(uuid,date,integer,text)', 'public.app_founder_record_conversions(uuid,date,integer,text,integer)')
                || intelligence;
  end if;
  if to_regclass('social.creator_topics') is not null then
    expected := expected || onboarding;
  end if;
  if to_regclass('ops.feature_switches') is not null then
    expected := expected || privacy;
  end if;
  if to_regclass('ops.video_device_tests') is not null then
    expected := expected || video;
  end if;
  -- SP-MVP-EXT-001 Wave 2 (20270117000000): creator post labels, the author's own post only (refused while creator_profiles is off).
  if to_regclass('intel.creator_label_events') is not null then
    expected := expected || array['public.app_post_label_options()', 'public.app_post_creator_labels(uuid)',
                                  'public.app_set_post_labels(uuid,text,text[],text)'];
  end if;
  -- SP-UX-003 D7 (20270118100000): the Discover Topics list, a topic's posts and the People cards (members only, read only).
  if to_regprocedure('public.app_discover_topics()') is not null then
    expected := expected || array['public.app_discover_topics()', 'public.app_discover_topic_posts(text,integer)',
                                  'public.app_discover_people_cards(text,text,integer)'];
  end if;
  -- SP-ACT-001 R2.2 (20270121000000): which authors are Splitpost-managed sample creators (members only, read only).
  if to_regprocedure('public.app_sample_creators()') is not null then
    expected := expected || array['public.app_sample_creators()'];
  end if;
  -- SP-ACT-001 R3.3 and R3.4 (20270122000000): the founder's reporting classes, sample creators and activation
  -- measures (founder only inside; aggregates).
  if to_regprocedure('public.app_founder_reporting_classes(integer)') is not null then
    expected := expected || array['public.app_founder_reporting_classes(integer)', 'public.app_founder_sample_creators(integer)',
                                  'public.app_founder_activation_measures()'];
  end if;
  -- SP-ACT-001 R2.9 (20270123000000): who joined through the member's own referral link and places left on it today (members only, read only).
  if to_regprocedure('public.app_my_referral_visibility()') is not null then
    expected := expected || array['public.app_my_referral_visibility()'];
  end if;
  -- SP-UX-002 v1.3 (20270126000000): public post topics (visible posts only, switch on), the member's own feedback
  -- (switch on) and the founder's duplicate link (founder only, switch on); tested in 790.
  if to_regprocedure('public.app_post_topics(uuid[])') is not null then
    expected := expected || array['public.app_post_topics(uuid[])', 'public.app_my_feedback(integer)', 'public.app_founder_feedback_link(uuid,uuid)'];
  end if;
  if to_regprocedure('public.app_home_page(text,timestamptz,uuid,integer)') is not null then
    expected := expected || array['public.app_home_page(text,timestamp with time zone,uuid,integer)', 'public.app_founder_home_measurement(integer)'];
  end if;
  -- SP-UX-002 v1.3 S4 (20270126300000): My Interests (the caller's own rows only), the topic catalog, topic pages,
  -- Popular Posts, the one search and Creators to Discover (visible posts and people only); each refused while its
  -- switch is off; tested in 800.
  if to_regprocedure('public.app_topic_posts(text,timestamptz,uuid,integer,text)') is not null then
    expected := expected || array['public.app_my_interests()', 'public.app_set_my_interests(text[],boolean,boolean)',
                                  'public.app_topic_catalog()', 'public.app_topic_posts(text,timestamp with time zone,uuid,integer,text)',
                                  'public.app_popular_posts(text,integer)', 'public.app_search_all(text)',
                                  'public.app_discover_creators(text,integer)'];
  end if;
  -- SP-UX-002 v1.3 S6 (20270126400000): the founder's feedback recognition award and reversal (founder only, switch on)
  -- and the member's own recognition total (switch on); tested in 810.
  if to_regprocedure('public.app_my_feedback_recognition()') is not null then
    expected := expected || array['public.app_founder_feedback_recognise(uuid,text)', 'public.app_founder_feedback_recognition_reverse(uuid,text)',
                                  'public.app_my_feedback_recognition()'];
  end if;
  -- SP-UX-002 v1.3 Community Champions (20270126500000): the ranking (the only read path to the totals, P1) and the
  -- member's own opt-in, both refused while community_champions is off; tested in 830.
  if to_regprocedure('public.app_champions(text)') is not null then
    expected := expected || array['public.app_champions(text)', 'public.app_champions_set_show(boolean)'];
  end if;
  -- SP-UX-002 v1.3 S5 (20270126600000): "Show fewer posts like this" (the caller's own snoozes, switch on) and the
  -- founder's Home recommendations status (founder only); tested in 820.
  if to_regprocedure('public.app_home_show_fewer(text)') is not null then
    expected := expected || array['public.app_home_show_fewer(text)', 'public.app_founder_home_recommendations()'];
  end if;
  -- SP-PRODUCT-003 Package A (20270126900000): the earning rules read (members only), the membership interest funnel
  -- step (switch on), the founder's membership interest report (founder only inside) and repost muting (the
  -- caller's own mutes; muting needs the switch, unmuting never does); tested in 850.
  if to_regprocedure('public.app_earning_rules()') is not null then
    expected := expected || array['public.app_earning_rules()', 'public.app_record_support_interest_step(uuid,text)',
                                  'public.app_founder_membership_interest()', 'public.app_mute_reposts(uuid)',
                                  'public.app_unmute_reposts(uuid)', 'public.app_reposts_muted(uuid)'];
  end if;
  -- SP-PRODUCT-003 Package B (20270127000000): the founder's shadow engine (run, report, simulated redemption,
  -- configuration proposal and activation; founder only inside, run and redemption need the switch); tested in 860.
  if to_regprocedure('public.app_founder_shadow_run()') is not null then
    expected := expected || array['public.app_founder_shadow_run()', 'public.app_founder_shadow_report(integer)',
                                  'public.app_founder_shadow_redeem(uuid,integer,text)', 'public.app_founder_shadow_config_propose(jsonb)',
                                  'public.app_founder_shadow_config_activate(text)'];
  end if;
  -- SP-PRODUCT-003 Package C (20270127100000): reactions (adding a take needs the switch; the cards, the Takes list and
  -- the creator's setting are the member's own or visible posts only); tested in 870.
  if to_regprocedure('public.app_create_reaction(uuid,text,uuid,uuid,text)') is not null then
    expected := expected || array['public.app_create_reaction(uuid,text,uuid,uuid,text)', 'public.app_post_reactions(uuid[])',
                                  'public.app_post_takes(uuid,timestamp with time zone,uuid)', 'public.app_reaction_setting()',
                                  'public.app_set_reaction_setting(text)'];
  end if;
  -- SP-PRODUCT-003 Package D (20270127200000): conversations (every write needs the switch; reads are the member's own
  -- or visible posts and comments only); tested in 880.
  if to_regprocedure('public.app_conversation(uuid)') is not null then
    expected := expected || array['public.app_conversation(uuid)', 'public.app_add_conversation_comment(uuid,text,uuid,uuid)', 'public.app_set_conversation_state(uuid,text)', 'public.app_mark_conversation_read(uuid)', 'public.app_pin_comment(uuid,boolean)', 'public.app_hide_comment(uuid,boolean)', 'public.app_my_conversations(integer)', 'public.app_create_comment_reaction(uuid,text,uuid,uuid,text)', 'public.app_take_comments(uuid[])'];
  end if;
  -- SP-PRODUCT-003 Package E (20270127300000): the Activity Centre (every function needs the switch; reads are what
  -- concerns the member and their own history only); tested in 890.
  if to_regprocedure('public.app_activity(timestamptz,integer)') is not null then
    expected := expected || array['public.app_activity(timestamp with time zone,integer)', 'public.app_activity_summary()', 'public.app_mark_activity_seen()', 'public.app_my_activity(timestamp with time zone,integer)'];
  end if;
  -- SP-PRODUCT-003 Package F (20270127400000): the member's own pilot view of My Split, points only (needs the switch);
  -- tested in 900.
  if to_regprocedure('public.app_my_pilot_split()') is not null then
    expected := expected || array['public.app_my_pilot_split()'];
  end if;
  -- SP-PRODUCT-004 v1.1 B1 (20270127900000): who to offer while writing @ (reads only, empty while mentions is off);
  -- tested in 940 and checked in 113.
  if to_regprocedure('public.app_mention_suggestions(text, integer)') is not null then
    expected := expected || array['public.app_mention_suggestions(text,integer)'];
  end if;
  -- SP-PRODUCT-004 2.7 (20270128200000): a creator saves their own text post's style (owner, text posts and valid
  -- styles only, while creator_styling is on) and members read the styles of posts they can see; tested in 950 and
  -- checked in 116.
  if to_regprocedure('public.app_set_post_style(uuid, jsonb)') is not null then
    expected := expected || array['public.app_post_styles(uuid[])', 'public.app_set_post_style(uuid,jsonb)'];
  end if;
  -- SP-PRODUCT-004 D1 to D4 (20270128300000): a member publishes a sequenced take of up to ten clips (while take_sequencing
  -- is on) and members read the clips of takes they can see; tested in 960 and checked in 117.
  if to_regprocedure('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)') is not null then
    expected := expected || array['public.app_create_sequenced_reaction(uuid,text,uuid,jsonb)',
                                  'public.app_take_segment_videos(uuid[])', 'public.app_take_segments(uuid[])'];
  end if;
  -- SP-PRODUCT-004 (20270128400000): moderators read the pieces of a reported sequenced take, from the report's
  -- snapshot (moderators only); tested in 970 and checked in 118.
  if to_regprocedure('public.app_mod_report_segments(uuid)') is not null then
    expected := expected || array['public.app_mod_report_segments(uuid)'];
  end if;
  -- SP-PRODUCT-004 (20270128700000): the My Clique limit (25), for members to show "n of 25"; tested in 991 and
  -- checked in 121.
  if to_regprocedure('public.app_clique_limit()') is not null then
    expected := expected || array['public.app_clique_limit()'];
  end if;
  -- SP-PRODUCT-005 (20270129000000): a profile's originals and reactions with their counts (visible members and posts
  -- only, while profile_reactions is on), and the unified Activity feed with its read marks (the member's own, while
  -- activity_centre and activity_feed are on); tested in 994 and checked in 124.
  if to_regprocedure('public.app_activity_feed(timestamptz, integer)') is not null then
    expected := expected || array['public.app_member_posts_kind_page(uuid,text,timestamp with time zone,uuid,integer)',
                                  'public.app_member_post_counts(uuid)', 'public.app_activity_feed(timestamp with time zone,integer)',
                                  'public.app_mark_activity_read(text[])', 'public.app_mark_all_activity_read()'];
  end if;
  -- SP-PRODUCT-005D (20270129400000): the Champions periods (every privacy check live on every read, while
  -- community_champions and champions_periods are on) and the member's own points by source and achievements (while
  -- split_journey is on); tested in 999 and checked in 128.
  if to_regprocedure('public.app_champions_period(text)') is not null then
    expected := expected || array['public.app_champions_period(text)', 'public.app_my_points_by_source()', 'public.app_my_achievements()'];
  end if;
  -- SP-PRODUCT-005C (20270129580000): reaction permanence, the creator's opt-in (read and set, turning on only while
  -- reaction_permanence is on) and the author's acceptance for one publication; tested in 9992 and checked in 131.
  if to_regprocedure('public.app_accept_reaction_permanence(uuid, uuid)') is not null then
    expected := expected || array['public.app_reaction_persistence()', 'public.app_set_reaction_persistence(boolean)',
                                  'public.app_accept_reaction_permanence(uuid,uuid)'];
  end if;
  -- SP-PRODUCT-005H (20270129600000): the founder dashboard (founder only inside, while founder_intelligence is on;
  -- aggregates only); tested in 9993 and checked in 132.
  if to_regprocedure('public.app_founder_intelligence(integer)') is not null then
    expected := expected || array['public.app_founder_intelligence(integer)'];
  end if;
  -- SP-PRODUCT-005H dashboard glance (20270130300000): the founder dashboard's verdicts and overview figures (founder only
  -- inside, while founder_intelligence is on; aggregates only); tested in 99990 and checked in 138.
  if to_regprocedure('public.app_founder_glance(integer)') is not null then
    expected := expected || array['public.app_founder_glance(integer)'];
  end if;
  -- SP-PRODUCT-005A (20270129700000): the founder's invitation waves (the founder only inside); tested in 9994 and
  -- checked in 133.
  if to_regclass('ops.waitlist_waves') is not null then
    expected := expected || array['public.app_founder_waitlist_waves()', 'public.app_founder_waitlist_wave(text,uuid,uuid[],integer)'];
  end if;
  -- SP-PRODUCT-005I revised (20270130000000): the member's own relationships (multipliers by active months) and
  -- qualification progress (while split_journey is on); tested in 9996 and checked in 135.
  if to_regprocedure('public.app_my_qualification()') is not null then
    expected := expected || array['public.app_my_connections()', 'public.app_my_qualification()'];
  end if;
  -- SP-PRODUCT-005D leaderboard categories (20270130100000): Overall, Top Creators and Top Supporters (every privacy
  -- check live on every read, while community_champions and champions_periods are on); tested in 9991 and checked in 130.
  if to_regprocedure('public.app_champions_category(text, text)') is not null then
    expected := expected || array['public.app_champions_category(text,text)'];
  end if;
  -- SP-PRODUCT-007 poster backfill (20270130600000): the member's own live video posts without a poster (owner only,
  -- read only, while video_playback is on); tested in 99991 and checked in 140.
  if to_regprocedure('public.app_my_videos_without_poster(integer)') is not null then
    expected := expected || array['public.app_my_videos_without_poster(integer)'];
  end if;
  -- Premium redesign v8 (20270131200000): Home's Reactions rail and Top reactions (read only, members only; nothing
  -- unless design_v3 and reactions are on); tested in 99995 and checked in 145.
  if to_regprocedure('public.app_top_reactions(text,integer)') is not null then
    expected := expected || array['public.app_reactions_feed(timestamp with time zone,uuid,integer)', 'public.app_top_reactions(text,integer)'];
  end if;
  -- Premium redesign v8 small reads (20270131300000): Member since, Insights totals (own), Activity's new posts and the
  -- first takes of several posts (read only, members only; nothing unless design_v3 is on); tested in 99996, checked in 146.
  if to_regprocedure('public.app_posts_takes(uuid[],integer)') is not null then
    expected := expected || array['public.app_member_since(uuid)', 'public.app_insights_totals(integer)',
                                  'public.app_activity_new_posts(timestamp with time zone,integer)', 'public.app_posts_takes(uuid[],integer)'];
  end if;
  -- Premium redesign v8 Champions photos (20270131400000): the member's own opt-in, recording the wording they accepted,
  -- and their own wording read (both need community_champions); tested in 99997, checked in 147.
  if to_regprocedure('public.app_champions_set_show(boolean,text)') is not null then
    expected := expected || array['public.app_champions_set_show(boolean,text)', 'public.app_champions_opt_in()'];
  end if;
  -- Splitpost v8.1 (20270131600000): a post's colour skin and story, saved by its author on their own live original post
  -- and read for live posts of visible members; tested in 99998, checked in 148.
  if to_regprocedure('public.app_post_extras(uuid[])') is not null then
    expected := expected || array['public.app_post_extras(uuid[])', 'public.app_set_post_extras(uuid,text,text)'];
  end if;
  -- Splitpost v8.3 (20270131980000): a comment or reply with a photo, the check before its upload, and the photo paths of
  -- visible comments (members only; adding needs comment_photos); tested in 99999, checked in 157.
  if to_regprocedure('public.app_comment_photos(uuid[])') is not null then
    expected := expected || array['public.app_add_comment_photo(uuid,text,uuid,uuid,uuid,text)', 'public.app_comment_photo_ready()',
                                  'public.app_comment_photos(uuid[])'];
  end if;
  -- Phone notifications (20270131990000): the caller's own choices and browsers (members only; everything but removing a browser
  -- needs push_notifications); tested in 99999_push_notifications, checked in 158.
  if to_regprocedure('public.app_push_state(text)') is not null then
    expected := expected || array['public.app_push_state(text)', 'public.app_push_save(boolean,boolean,boolean,boolean,boolean,boolean,boolean,boolean)',
                                  'public.app_push_device_add(text,text,text,text)', 'public.app_push_device_remove(text)'];
  end if;
  -- Test ads in the feed (20270201000000): the caller's own (members only, needs ad_test and the notice) and the founder's
  -- totals and settings (founder only inside); tested in 999991_ad_test, checked in 159.
  if to_regprocedure('public.app_ad_test()') is not null then
    expected := expected || array['public.app_ad_test()', 'public.app_ad_test_shown(uuid,text,integer)', 'public.app_ad_test_mark(uuid,text)',
                                  'public.app_ad_test_visit(uuid,integer)', 'public.app_founder_ad_test(integer)',
                                  'public.app_founder_ad_test_save(integer,integer,integer,integer,integer,integer)'];
  end if;
  -- Video measurement (20270202000000): the app's report of a play (members only, needs video_measurement; keeps no member) and the
  -- founder's totals and assumptions (founder only inside); tested in 999992_video_measurement, checked in 160.
  if to_regprocedure('public.app_founder_video_lab(integer)') is not null then
    expected := expected || array['public.app_video_play(uuid,uuid,boolean,bigint,bigint,integer,integer)', 'public.app_founder_video_lab(integer)',
                                  'public.app_founder_video_lab_save(integer,integer,integer,integer,numeric,numeric,date)'];
  end if;
  -- Longer videos pilot (20270203000000): the founder's list (founder only inside); tested in 999993_long_video_pilot, checked in 161.
  if to_regprocedure('public.app_founder_long_videos()') is not null then
    expected := expected || array['public.app_founder_long_videos()', 'public.app_founder_long_video_member(text,boolean)'];
  end if;
  -- Ad campaigns (20270204000000): one member function (counts a shown test ad) and the founder's side; tested in 999994_ad_campaigns, checked in 162.
  if to_regprocedure('public.app_founder_ad_campaigns(integer)') is not null then
    expected := expected || array['public.app_ad_test_placed(uuid,text,integer,text)', 'public.app_founder_ad_campaigns(integer)', 'public.app_founder_ad_advertiser_save(uuid,text,boolean,text)', 'public.app_founder_ad_campaign_save(jsonb)', 'public.app_founder_ad_discover(boolean)'];
  end if;
  -- Video ads (20270205000000): where they go for the caller, what happened to one, and the founder's side; tested in 999995_video_ads, checked in 163.
  if to_regprocedure('public.app_founder_ad_video(integer)') is not null then
    expected := expected || array['public.app_ad_video(uuid,boolean)', 'public.app_ad_video_shown(uuid,uuid,text,integer)', 'public.app_ad_video_mark(uuid,text,integer)', 'public.app_founder_ad_video(integer)', 'public.app_founder_ad_video_save(integer,integer)'];
  end if;
  -- The creator path and active points (20270207000000): the caller's own totals; tested in 999997_creator_path, checked in 165.
  if to_regclass('sim.active_points') is not null then
    expected := expected || array['public.app_active_points()', 'public.app_my_creator_path()'];
  end if;
  -- Wave 2 rewards consolidation (20270117000000): the founder's settlement view (founder only inside).
  if to_regclass('sim.settlement_entries') is not null then
    expected := expected || array['public.app_founder_settlements()'];
  end if;
  -- SP-ACT-001 Release 1 (20270119000000): finishing joining and its status (signed-in accounts without membership),
  -- the founder's funnel counts, and two functions visitors may call too: the coarse link status and the funnel step.
  if to_regprocedure('public.app_finish_joining(text, boolean, text, text, jsonb)') is not null then
    expected := expected || array['public.app_finish_joining(text,boolean,text,text,jsonb)', 'public.app_joining_status()',
                                  'public.app_founder_registration_funnel(integer)', 'public.app_registration_link_status(text)',
                                  'public.app_record_funnel_event(text,text,text)'];
    anon_allowed := anon_allowed || array['public.app_registration_link_status(text)', 'public.app_record_funnel_event(text, text, text)'];
  end if;
  -- SP-ACT-001 R1.9 (20270120000000): the required member document versions, for visitors too (the register page).
  if to_regprocedure('public.app_required_policies()') is not null then
    expected := expected || array['public.app_required_policies()'];
    anon_allowed := anon_allowed || array['public.app_required_policies()'];
  end if;
  -- Governance refinements (20261207000000): app_mod_enforce gains p_immediate.
  if to_regprocedure('ops.other_moderator_available(uuid, uuid)') is not null then
    expected := array_replace(expected, 'public.app_mod_enforce(uuid,text,text,uuid,integer,text)', 'public.app_mod_enforce(uuid,text,text,uuid,integer,text,boolean)');
  end if;
  select coalesce(array_agg(n.nspname || '.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' order by 1), '{}')
    into actual
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'ops', 'social', 'waitlist_api', 'intent', 'sim', 'ads', 'intel')
    and pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE');
  -- Normalise argument lists to the same spelling as the allow-list (no spaces after commas).
  actual := (select coalesce(array_agg(replace(a, ', ', ',') order by 1), '{}') from unnest(actual) a);
  extra := (select coalesce(array_agg(a), '{}') from unnest(actual) a where a <> all (expected));
  missing := (select coalesce(array_agg(e), '{}') from unnest(expected) e where e <> all (actual));
  if cardinality(extra) > 0 then
    raise exception 'FAIL: signed-in accounts can run functions outside the allow-list: %', extra;
  end if;
  if cardinality(missing) > 0 then
    raise exception 'FAIL: expected member functions are missing or not callable: % (update the allow-list in the same pull request as the migration)', missing;
  end if;

  select coalesce(array_agg(n.nspname || '.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')'), '{}')
    into anon_fns
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'ops', 'social', 'waitlist_api', 'intent', 'sim', 'ads', 'intel')
    and pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE');
  anon_fns := (select coalesce(array_agg(a), '{}') from unnest(anon_fns) a where a <> all (anon_allowed));
  if cardinality(anon_fns) > 0 then
    raise exception 'FAIL: anonymous visitors can run functions: %', anon_fns;
  end if;
  raise notice 'PASS: exactly % member functions are callable by signed-in accounts, none by anonymous visitors', cardinality(expected);
end;
$$;

-- 2. Every member function runs as its owner with an empty search path and
--    checks the caller, including pilot membership:
--      * app_me and app_set_profile: social.current_access() (signed in AND an
--        active pilot membership; the profile may still be incomplete);
--      * app_access_state: auth.uid() only, returning the caller's own state;
--      * every other function: social.current_member() (signed in, active
--        membership, complete profile).
--    And the chain itself: current_member() goes through current_access(),
--    which requires ops.member_access_active(), which reads an active,
--    unexpired ops.member_access row.
do $$
declare
  r record;
  bad text[] := '{}';
begin
  for r in
    select p.oid, p.proname, p.prosecdef, p.proconfig, p.prosrc
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  loop
    if not r.prosecdef then bad := bad || (r.proname || ': not security definer'); end if;
    if r.proconfig is null or not ('search_path=""' = any (r.proconfig) or 'search_path=' = any (r.proconfig)) then
      bad := bad || (r.proname || ': search path not empty');
    end if;
    if r.proname in ('app_me', 'app_set_profile') then
      if position('social.current_access()' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not check social.current_access()');
      end if;
    elsif r.proname = 'app_attest_adult' then
      -- Foundation v2 (20261130000000): the caller's own adult confirmation, active membership required.
      if position('auth.uid()' in r.prosrc) = 0 or position('ops.member_access_active(v_uid)' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not require the caller''s active membership');
      end if;
    elsif r.proname = 'app_claim_access' then
      -- Foundation v2: membership only through a verified email, the adult confirmation and the registration check.
      if position('auth.uid()' in r.prosrc) = 0 or position('ops.registration_check(v_code)' in r.prosrc) = 0
         or position('email_confirmed_at is null' in r.prosrc) = 0 or position('p_adult_attested is not true' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not claim only through the registration check');
      end if;
    elsif r.proname = 'app_finish_joining' then
      -- SP-ACT-001 R1.6 (20270119000000): membership only through the claim itself (its checks, lock and launch gate).
      if position('auth.uid()' in r.prosrc) = 0 or position('public.app_claim_access(p_code' in r.prosrc) = 0
         or position('email_confirmed_at' in r.prosrc) = 0 or position('p_adult_attested is not true' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not join only through the claim');
      end if;
    elsif r.proname = 'app_push_device_remove' then
      -- 20270131990000: turning notifications off works for any signed-in account, on its own browsers only.
      if position('where d.member_id = v_uid and (p_endpoint is null or d.endpoint = p_endpoint)' in r.prosrc) = 0 or position('v_uid uuid := auth.uid()' in r.prosrc) = 0
         or position('not_signed_in' in r.prosrc) = 0 or r.prosrc ~* '\m(insert|update)\M' then
        bad := bad || (r.proname || ': does not remove only the caller''s own browser');
      end if;
    elsif r.proname = 'app_joining_status' then
      -- R1.6: the caller's own state only, read only.
      if position('auth.uid()' in r.prosrc) = 0 or r.prosrc ~* '\m(insert|update|delete)\M' then
        bad := bad || (r.proname || ': does not read only the caller''s own state');
      end if;
    elsif r.proname = 'app_registration_link_status' then
      -- R1.7: visitors, one coarse word from the registration check; no counts, reads nothing else.
      if position('ops.registration_check(v_code)' in r.prosrc) = 0 or r.prosrc ~* '\mcount\(|\mfrom\M' then
        bad := bad || (r.proname || ': answers more than the registration check''s coarse status');
      end if;
    elsif r.proname = 'app_required_policies' then
      -- R1.9: visitors and members, exactly ops.required_policies() (the versions the hook and the claim check), nothing else.
      if pg_catalog.btrim(regexp_replace(r.prosrc, '\s+', ' ', 'g')) <> 'select ops.required_policies();' then
        bad := bad || (r.proname || ': answers more than the required versions');
      end if;
    elsif r.proname = 'app_record_funnel_event' then
      -- R1.8: visitors and members, one allow-listed step through the switch and limits of ops.registration_funnel_record.
      if position('ops.registration_funnel_record(p_session, p_event, p_reason)' in r.prosrc) = 0
         or position('ops.feature_on(''registration_funnel'')' in coalesce((select prosrc from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('ops.registration_funnel_record(text, text, text)')), '')) = 0 then
        bad := bad || (r.proname || ': records without the switch');
      end if;
    elsif r.proname like 'app\_mod\_%' then
      -- Moderators only: membership AND an active moderator row.
      if position('social.current_moderator()' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not check social.current_moderator()');
      end if;
    elsif r.proname = 'app_public_post' then
      -- Public previews (20261204000000; on by default with a switch-off since 20261222000000): visitors, but only eligible posts, only while on, rate limited.
      if position('ops.public_preview_settings' in r.prosrc) = 0 or position('social.visible_members' in r.prosrc) = 0 or position('s.deleted_at is null' in r.prosrc) = 0 or (position('social.preview_consents' in r.prosrc) = 0 and position('social.preview_optouts' in r.prosrc) = 0) or position('ops.content_reports' in r.prosrc) = 0 or position('rate_limited' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': public preview without its eligibility, switch or limits');
      end if;
    elsif r.proname like 'app\_founder\_%' then
      -- The founder only (20261126000000): membership AND the founder cohort.
      if position('social.current_founder()' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not check social.current_founder()');
      end if;
    elsif r.proname = 'app_access_state' then
      if position('auth.uid()' in r.prosrc) = 0 or position('ops.member_access a on a.user_id = v_uid' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not read only the caller''s own membership');
      end if;
    elsif r.proname in ('app_my_policy_status', 'app_accept_current_policies', 'app_submit_member_request', 'app_my_member_requests',
                        'app_withdraw_member_request', 'app_my_deletion_consequences')
          and pg_catalog.to_regprocedure('social.current_member_policy_exempt()') is not null then
      -- Acceptance enforcement (20261231300000): accepting the documents and privacy
      -- requests need membership, but not the acceptance itself.
      if position('social.current_member_policy_exempt()' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not check social.current_member_policy_exempt()');
      end if;
    elsif r.proname in ('app_my_milestones', 'app_mark_milestone') then
      -- SP-UX-001 baseline (20261231400000): before setup (profile may be incomplete), but never before
      -- the required documents are accepted.
      if position('social.current_access()' in r.prosrc) = 0 or position('ops.policies_outstanding(v_uid)' in r.prosrc) = 0 then
        bad := bad || (r.proname || ': does not check social.current_access() and document acceptance');
      end if;
    elsif position('social.current_member()' in r.prosrc) = 0 then
      bad := bad || (r.proname || ': does not check social.current_member()');
    end if;
  end loop;
  -- The moderator check goes through the membership check.
  if pg_catalog.to_regprocedure('social.current_moderator()') is not null
     and (position('social.current_member()' in (select prosrc from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('social.current_moderator()'))) = 0
          or position('ops.moderator_active(v_uid)' in (select prosrc from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('social.current_moderator()'))) = 0) then
    bad := bad || 'social.current_moderator: does not require membership and an active moderator row'::text;
  end if;
  -- The founder check goes through the membership check.
  if pg_catalog.to_regprocedure('social.current_founder()') is not null
     and (position('social.current_member()' in (select prosrc from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('social.current_founder()'))) = 0
          or position('a.cohort = ''founder''' in (select prosrc from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('social.current_founder()'))) = 0) then
    bad := bad || 'social.current_founder: does not require membership and the founder cohort'::text;
  end if;
  -- The membership chain.
  -- (From 20261231300000 the identity checks are in social.current_member_policy_exempt(), which current_member calls.)
  if position('social.current_access()' in coalesce((select prosrc from pg_catalog.pg_proc
        where oid = coalesce(pg_catalog.to_regprocedure('social.current_member_policy_exempt()'), pg_catalog.to_regprocedure('social.current_member()'))), '')) = 0
     or (pg_catalog.to_regprocedure('social.current_member_policy_exempt()') is not null
         and position('social.current_member_policy_exempt()' in coalesce((select prosrc from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure('social.current_member()')), '')) = 0) then
    bad := bad || 'social.current_member: does not go through social.current_access()'::text;
  end if;
  if position('ops.member_access_active(v_uid)' in coalesce((select prosrc from pg_catalog.pg_proc where oid = to_regprocedure('social.current_access()')), '')) = 0 then
    bad := bad || 'social.current_access: does not require ops.member_access_active()'::text;
  end if;
  if coalesce((select prosrc from pg_catalog.pg_proc where oid = to_regprocedure('ops.member_access_active(uuid)')), '')
       !~ 'ops\.member_access a\s+where a\.user_id = p_user and a\.status = ''active'' and \(a\.expires_at is null or a\.expires_at > pg_catalog\.now\(\)\)' then
    bad := bad || 'ops.member_access_active: does not require an active, unexpired membership'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: member functions without the expected safeguards: %', bad;
  end if;
  raise notice 'PASS: every member function runs as its owner with an empty search path and checks the caller and their pilot membership';
end;
$$;

-- 3. Tables, views and sequences in the owned schemas: anonymous visitors
--    reach none; signed-in accounts reach only public.profiles (read their own
--    row), and only through row level security. Profile changes go through
--    public.app_set_profile, which checks pilot membership.
do $$
declare
  rel_anon text[];
  rel_auth text[];
  cols_update text[];
  cols_insert text[];
begin
  select coalesce(array_agg(c.oid::regclass::text), '{}') into rel_anon
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'ops', 'social', 'waitlist_api') and c.relkind in ('r', 'v', 'm', 'f', 'p', 'S')
    and (pg_catalog.has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                 and pg_catalog.has_column_privilege('anon', c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES')));
  if cardinality(rel_anon) > 0 then
    raise exception 'FAIL: anonymous visitors have privileges on: %', rel_anon;
  end if;

  select coalesce(array_agg(c.oid::regclass::text), '{}') into rel_auth
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'ops', 'social', 'waitlist_api') and c.relkind in ('r', 'v', 'm', 'f', 'p', 'S')
    and c.oid <> 'public.profiles'::regclass
    and (pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                 and pg_catalog.has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES')));
  if cardinality(rel_auth) > 0 then
    raise exception 'FAIL: signed-in accounts have privileges beyond public.profiles: %', rel_auth;
  end if;

  if pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'INSERT,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
    raise exception 'FAIL: signed-in accounts can insert, delete or otherwise change public.profiles';
  end if;
  if not pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'SELECT') then
    raise exception 'FAIL: signed-in accounts can no longer read their own profile (expected SELECT on public.profiles)';
  end if;
  select coalesce(array_agg(a.attname::text order by a.attname), '{}') into cols_update
  from pg_catalog.pg_attribute a
  where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
    and pg_catalog.has_column_privilege('authenticated', 'public.profiles'::regclass, a.attnum, 'UPDATE');
  if cardinality(cols_update) > 0 or pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'UPDATE') then
    raise exception 'FAIL: signed-in accounts can update profile columns directly: % (profile changes must go through public.app_set_profile)', cols_update;
  end if;
  select coalesce(array_agg(a.attname::text), '{}') into cols_insert
  from pg_catalog.pg_attribute a
  where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
    and pg_catalog.has_column_privilege('authenticated', 'public.profiles'::regclass, a.attnum, 'INSERT,REFERENCES');
  if cardinality(cols_insert) > 0 then
    raise exception 'FAIL: signed-in accounts can insert or reference profile columns: %', cols_insert;
  end if;
  raise notice 'PASS: anonymous visitors reach no tables; signed-in accounts reach only public.profiles (read own row)';
end;
$$;

-- 4. Profiles row level security: on, and limited to the account's own row.
do $$
declare
  pol record;
  n int := 0;
begin
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.profiles'::regclass) then
    raise exception 'FAIL: row level security is off on public.profiles';
  end if;
  for pol in select policyname, cmd, roles, qual, with_check, permissive from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'profiles' loop
    n := n + 1;
    if pol.cmd <> 'SELECT' then
      raise exception 'FAIL: unexpected % policy "%" on public.profiles', pol.cmd, pol.policyname;
    end if;
    if pol.roles <> array['authenticated']::name[] then
      raise exception 'FAIL: policy "%" on public.profiles applies to %, expected only authenticated', pol.policyname, pol.roles;
    end if;
    if coalesce(pol.qual, '') !~ 'auth\.uid\(\)' then
      raise exception 'FAIL: policy "%" on public.profiles is not limited to the caller''s own row', pol.policyname;
    end if;
  end loop;
  if n <> 1 then
    raise exception 'FAIL: expected exactly 1 policy on public.profiles (read own), found %', n;
  end if;
  raise notice 'PASS: public.profiles has row level security on, with only the read-own policy';
end;
$$;

-- 5. The private schemas stay private, with row level security on every table.
do $$
declare
  s text;
  r text;
  off text[];
begin
  foreach s in array array['ops', 'social', 'waitlist_api', 'ads', 'intel'] loop
    if exists (select 1 from pg_catalog.pg_namespace where nspname = s) then
      foreach r in array array['anon', 'authenticated'] loop
        if pg_catalog.has_schema_privilege(r, s, 'USAGE') then
          raise exception 'FAIL: role % can use schema %', r, s;
        end if;
      end loop;
    end if;
  end loop;
  select coalesce(array_agg(c.oid::regclass::text), '{}') into off
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'ops', 'social', 'ads', 'intel') and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if cardinality(off) > 0 then
    raise exception 'FAIL: row level security is off on: %', off;
  end if;
  raise notice 'PASS: ops, social, waitlist_api and ads are closed to members and visitors; row level security is on everywhere';
end;
$$;

-- 6. Storage: no storage policies for members or visitors, ever (every
--    upload, removal and link goes through the avatar Edge Function). No
--    buckets before profile pictures (20261125000000); after, exactly the
--    private avatars bucket with its approved limits.
do $$
declare
  buckets int;
  pols text[];
begin
  if not exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage') then
    raise notice 'PASS: Supabase Storage is not installed in this database (nothing to check)';
    return;
  end if;
  if pg_catalog.to_regclass('storage.buckets') is not null then
    if pg_catalog.to_regclass('social.avatars') is null then
      execute 'select count(*) from storage.buckets' into buckets;
      if buckets > 0 then
        raise exception 'FAIL: % storage bucket(s) exist; none are expected before profile pictures (20261125000000)', buckets;
      end if;
    else
      -- Profile pictures: the private avatars bucket, JPEG only, at most 200 KB; with photo
      -- posts (20261127000000) also the private post-photos bucket, JPEG only, at most 600 KB.
      execute $q$select count(*) from storage.buckets where not (
                   (id = 'avatars' and name = 'avatars' and public is false and file_size_limit = 204800 and allowed_mime_types = array['image/jpeg'])
                   or (id = 'post-photos' and name = 'post-photos' and public is false and file_size_limit = 614400
                       and allowed_mime_types = array['image/jpeg'] and pg_catalog.to_regclass('social.post_media') is not null)
                   -- Advertising creatives (20261209000000): public by design (advertising creative only, no member data, no member writes).
                   or (id = 'ad-creatives' and name = 'ad-creatives' and public is true and file_size_limit = 8388608
                       and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
                       and pg_catalog.to_regprocedure('ads.creative_ready(uuid)') is not null)
                   -- Video posts (20261213000000): the private post-videos bucket, MP4 videos and JPEG posters, at most 110 MB
                   -- (250 MiB with the pilot of longer videos, 20270203000000).
                   or (id = 'post-videos' and name = 'post-videos' and public is false and file_size_limit = case when pg_catalog.to_regprocedure('public.app_founder_long_videos()') is null then 115343360 else 262144000 end
                       and allowed_mime_types = array['video/mp4', 'image/jpeg'] and pg_catalog.to_regclass('ops.video_device_tests') is not null)
                   -- Profile covers (20261231500000): the private profile-covers bucket, JPEG only, at most 300 KB.
                   or (id = 'profile-covers' and name = 'profile-covers' and public is false and file_size_limit = 307200
                       and allowed_mime_types = array['image/jpeg'] and pg_catalog.to_regclass('social.profile_covers') is not null))$q$ into buckets;
      if buckets > 0 then
        raise exception 'FAIL: a storage bucket other than the private avatars, post-photos, post-videos and profile-covers buckets (and the public ad-creatives bucket) exists, or its settings changed';
      end if;
      if pg_catalog.to_regclass('social.profile_covers') is not null then
        execute $q$select count(*) from storage.buckets where id = 'profile-covers'$q$ into buckets;
        if buckets <> 1 then
          raise exception 'FAIL: the private profile-covers bucket is missing';
        end if;
      end if;
      if pg_catalog.to_regclass('ops.video_device_tests') is not null then
        execute $q$select count(*) from storage.buckets where id = 'post-videos'$q$ into buckets;
        if buckets <> 1 then
          raise exception 'FAIL: the private post-videos bucket is missing';
        end if;
      end if;
      if pg_catalog.to_regclass('social.post_media') is not null then
        execute $q$select count(*) from storage.buckets where id = 'post-photos'$q$ into buckets;
        if buckets <> 1 then
          raise exception 'FAIL: the private post-photos bucket is missing';
        end if;
      end if;
      execute $q$select count(*) from storage.buckets where id = 'avatars'$q$ into buckets;
      if buckets <> 1 then
        raise exception 'FAIL: the private avatars bucket is missing';
      end if;
    end if;
  end if;
  select coalesce(array_agg(tablename || ': ' || policyname), '{}') into pols
  from pg_catalog.pg_policies
  where schemaname = 'storage' and (roles && array['anon', 'authenticated', 'public']::name[]);
  if cardinality(pols) > 0 then
    raise exception 'FAIL: storage policies open to members or visitors: %', pols;
  end if;
  raise notice 'PASS: storage has only the approved private bucket (if any) and no storage policies for members or visitors';
end;
$$;

-- 7. Pilot membership (20261122000000_member_access): the tables are private
--    with row level security; only server code can grant or revoke; every
--    change is recorded by a trigger; the history can't be edited or erased.
do $$
declare
  bad text[] := '{}';
  f text;
begin
  if pg_catalog.to_regclass('ops.member_access') is null or pg_catalog.to_regclass('ops.member_access_events') is null then
    raise exception 'FAIL: the pilot membership tables are missing';
  end if;
  foreach f in array array['ops.grant_member_access(uuid,text,text,timestamp with time zone,text)', 'ops.revoke_member_access(uuid,text,text)', 'ops.member_access_active(uuid)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ': missing');
    elsif pg_catalog.has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE')
       or pg_catalog.has_function_privilege('anon', to_regprocedure(f), 'EXECUTE') then
      bad := bad || (f || ': callable by members or visitors');
    end if;
  end loop;
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'ops.member_access'::regclass and tgname = 'member_access_record' and tgenabled <> 'D') then
    bad := bad || 'ops.member_access: changes are not recorded (trigger member_access_record missing or disabled)'::text;
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'ops.member_access_events'::regclass and tgname = 'member_access_events_no_update' and tgenabled <> 'D') then
    bad := bad || 'ops.member_access_events: the history can be edited or deleted'::text;
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'ops.member_access_events'::regclass and tgname = 'member_access_events_no_truncate' and tgenabled <> 'D') then
    bad := bad || 'ops.member_access_events: the history can be truncated'::text;
  end if;
  if position('ops.member_access a on a.user_id = p.id' in coalesce(pg_catalog.pg_get_viewdef('social.visible_members'::regclass), '')) = 0
     and position('JOIN ops.member_access a ON' in coalesce(pg_catalog.pg_get_viewdef('social.visible_members'::regclass), '')) = 0 then
    bad := bad || 'social.visible_members: not limited to active pilot members'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: pilot membership safeguards missing: %', bad;
  end if;
  raise notice 'PASS: pilot membership is private, server-granted only, fully recorded, and its history is append-only';
end;
$$;
