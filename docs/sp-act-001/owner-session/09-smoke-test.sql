-- SP-ACT-001 owner session, step 9: read-only smoke test before registration opens. One select; it only reads.
-- Expected: every value true, and cron_jobs lists sample-publishing and registration-funnel-retention.
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'policies_required_new', ops.required_policies()
      = '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb,
  'registration_funnel_on', ops.feature_on('registration_funnel'),
  'official_account_ok', exists (select 1 from social.official_account o join public.profiles p on p.id = o.user_id
                                 join auth.users u on u.id = o.user_id
                                 where p.username = 'splitpost' and u.banned_until > pg_catalog.now()),
  'official_welcome_post', exists (select 1 from social.official_posts w where w.kind = 'welcome' and w.withdrawn_at is null),
  'official_visible_to_members', exists (select 1 from social.visible_members v join social.official_account o on o.user_id = v.id),
  'sample_creators_22_visible', (select count(*) from social.visible_members v join ops.managed_accounts m on m.user_id = v.id
                                 where m.kind = 'sample_creator' and m.retired_at is null) = 22,
  'sample_sign_in_disabled', (select count(*) from ops.managed_accounts m join auth.users u on u.id = m.user_id
                              where u.banned_until > pg_catalog.now()) = 22,
  'sample_not_members', not exists (select 1 from ops.member_access a join ops.managed_accounts m on m.user_id = a.user_id),
  'queue_2112_approved', (select count(*) from ops.sample_post_queue q where q.status in ('approved', 'published')) = 2112,
  'queue_running_no_failures', not (select p.paused from ops.sample_publishing p)
                               and not exists (select 1 from ops.sample_post_queue q where q.status = 'failed'),
  'capacity_d2', (select (s.total_cap, s.daily_cap, s.per_referrer_daily_cap) = (103, 50, 25) from ops.registration_settings s),
  'cron_jobs', (select pg_catalog.jsonb_agg(j.jobname order by j.jobname) from cron.job j
                where j.jobname in ('sample-publishing', 'registration-funnel-retention') and j.active)
)) as smoke_test;
