-- STAGING ONLY, READ ONLY. SP-UX-002 v1.3 close-out (Dec 10, 2026): are the temporary acceptance settings back to
-- their baseline, and is the review content gone? Run it after 03-staging-v13-review-seed-remove.sql.
-- Paste the whole file into the Supabase SQL editor of the Staging project (kpudeppgokpjhvaqrprn) and press Run.
-- One select. It changes nothing, and it reads only settings, switch states and counts of test data.
--
-- Expected after acceptance:
--   video_posts_on false        (04 turned it on for the composer check; 05 turned it off)
--   photos_enabled false        (turned on for the founder's photo check, README step 6; then off)
--   v13_switches_on 10          (Staging keeps v1.3 on, as accepted; turning them off is not part of the close-out)
--   scheduled_jobs_active 5     (post-media-drain, loyalty-hold-expiry and the three v1.3 nightly jobs)
--   review_posts_left 0, new_review_member_left false, live_recognition_points_on_test_accounts 0,
--   champions_opt_ins_of_test_accounts 0   (03 done)
--   acceptance_accounts_left 0  (the hosted runs remove their own accounts)
--   is_staging true             (false means this is not the Staging database: stop)
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'is_staging', to_regclass('env_identity.marker') is null,
  'video_posts_on', ops.feature_on('video_posts'),
  'video_cap_gb', (select m.video_storage_cap_bytes / 1073741824 from ops.media_settings m limit 1),
  'photos_enabled', (select m.photos_enabled from ops.media_settings m limit 1),
  'v13_switches_on', (select count(*) from unnest(array['ux13_navigation', 'ux13_post_layout', 'ux13_layout', 'ux13_three_topics',
                        'ux13_my_interests', 'ux13_discover', 'ux13_feedback', 'ux13_home_suggestions', 'feedback_recognition',
                        'community_champions']) f where ops.feature_on(f)),
  'scheduled_jobs_active', (select count(*) from cron.job j where j.active and j.jobname in
                              ('post-media-drain', 'loyalty-hold-expiry', 'ux13-home-measure', 'ux13-home-daily-check',
                               'ux13-champions-refresh')),
  'review_posts_left', (select count(*) from social.posts s where s.deleted_at is null
                          and s.body like '%(Staging review content, test data.)'),
  'new_review_member_left', exists (select 1 from auth.users u where u.raw_user_meta_data ->> 'staging_v13_review' = 'true'),
  'live_recognition_points_on_test_accounts', (select coalesce(sum(l.points), 0) from sim.points_ledger l
                                                 join auth.users u on u.id = l.member_id
                                                  and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'
                                                 where l.action = 'feedback_recognition'),
  'champions_opt_ins_of_test_accounts', (select count(*) from social.champion_preferences x
                                           join auth.users u on u.id = x.member_id
                                            and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'),
  'acceptance_accounts_left', (select count(*) from auth.users u where u.email like '%@staging-acceptance.invalid'
                                  or u.raw_user_meta_data ->> 'staging_acceptance' = 'true')
)) as staging_v13_baseline;
