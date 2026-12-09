-- SP-ACT-001 Gate 4, step G4-0: member Production state before anything changes. READ ONLY.
-- Founder, SQL Editor of member Production (brfdqkondnnzsguailcc). One select; it changes nothing and can be
-- run at any time, before and after each Gate 4 step. Send the row to Claude.
--
-- Works before and after 20270125000000 (sample media): it never names the new columns.
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'latest_migration', (select pg_catalog.max(m.version) from supabase_migrations.schema_migrations m),
  'sample_media_applied', pg_catalog.to_regclass('ops.sample_identity_media') is not null,
  'publishing_paused', (select p.paused from ops.sample_publishing p),
  'sample_creators', (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null),
  'queued_total', (select count(*) from ops.sample_post_queue q),
  'published', (select count(*) from ops.sample_post_queue q where q.status = 'published'),
  'published_keys', (select pg_catalog.string_agg(q.content_key, ',' order by q.content_key) from ops.sample_post_queue q where q.status = 'published'),
  'openers_waiting', (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved'),
  'later_posts_approved', (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.status = 'approved'),
  'overdue_now', (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now()),
  'next_due_toronto', (select pg_catalog.min(q.scheduled_at) at time zone 'America/Toronto' from ops.sample_post_queue q where q.status = 'approved'),
  'failed', (select count(*) from ops.sample_post_queue q where q.status = 'failed'),
  'later_posts_fingerprint_ok', (select pg_catalog.md5(pg_catalog.string_agg(q.content_key || '=' || pg_catalog.to_char(q.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' order by q.content_key collate "C"))
                                 from ops.sample_post_queue q where q.batch is distinct from 'seed-1') = '06b44050b9e2fec08631df6acce6b040',
  'registration_paused', (select s.paused from ops.registration_settings s),
  'registration_caps', (select pg_catalog.jsonb_build_array(s.total_cap, s.daily_cap, s.per_referrer_daily_cap) from ops.registration_settings s),
  'external_access_approved', (select l.external_access_approved from ops.member_launch_settings l),
  'pilot_starts_at', (select b.starts_at from ops.pilot_baseline b),
  'required_policies', ops.required_policies(),
  'registration_funnel', ops.feature_on('registration_funnel'),
  'referral_auto_confirm', ops.feature_on('referral_auto_confirm'),
  'official_account', exists (select 1 from social.official_account),
  'cron_jobs', (select pg_catalog.string_agg(j.jobname || ':' || j.active, ', ' order by j.jobname) from cron.job j)
)) as production_state;
-- Expected today (Dec 8, after the paused owner session): sample_media_applied false, publishing_paused true,
-- sample_creators 22, queued_total 2112, published 22 (the s01 introductions), openers_waiting 110,
-- later_posts_approved 1980, overdue_now up to 110 (the waiting openers keep their 07c times until 07e replans
-- them; nothing publishes while paused), failed 0, later_posts_fingerprint_ok true,
-- registration_paused true, caps [103, 50, 25], referral_auto_confirm false. Note pilot_starts_at and
-- external_access_approved as shown.
