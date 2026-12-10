-- SP-ACT-001 Gate 4, G4-11: the consolidated Production diagnostic. READ ONLY: one select, it changes nothing.
-- Run it in the member Production SQL Editor as many times as you like (today, during the openers, before registration).
--
-- Optional: put your alternate member account's username in place of none on the first line below
-- (no @, keep the quotes), and the "account" section explains its Connection Points. With none it reads null.
--
-- Expected values are in docs/sp-act-001/media/GATE-4-ACCEPTANCE-CHECKLIST.md, section 3.
with input as (select 'none'::text as username),
acct as (
  select p.id from public.profiles p, input i where p.username = i.username
),
seed as (
  select q.status, q.format, q.scheduled_at, q.post_id, q.media_approved_at from ops.sample_post_queue q where q.batch = 'seed-1'
),
cfg as (select sim.loyalty_config_current() as c),
handover as (select timestamptz '2026-12-05 00:00 America/Toronto' as at)
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'read_at_toronto', pg_catalog.to_char(pg_catalog.now() at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),

  'publishing', pg_catalog.jsonb_build_object(
    'queue_paused', (select p.paused from ops.sample_publishing p),
    'cron_sample_publishing_active', exists (select 1 from cron.job j where j.jobname = 'sample-publishing' and j.active),
    'opening_published', (select count(*) from seed where status = 'published'),
    'opening_waiting', (select count(*) from seed where status = 'approved'),
    'overdue', (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now() - interval '15 minutes'),
    'next_opening_toronto', (select pg_catalog.to_char(min(scheduled_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') from seed where status = 'approved'),
    'last_opening_toronto', (select pg_catalog.to_char(max(scheduled_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') from seed),
    'failures', (select count(*) from ops.sample_post_queue q where q.status = 'failed')
              + (select count(*) from ops.sample_publish_log l where l.outcome = 'failed'),
    'later_1980_approved', (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.status = 'approved'),
    'later_first_toronto', (select pg_catalog.to_char(min(q.scheduled_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')
                            from ops.sample_post_queue q where q.batch is distinct from 'seed-1'),
    'later_dates_unchanged', (select pg_catalog.md5(pg_catalog.string_agg(q.content_key || '=' || pg_catalog.to_char(q.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' order by q.content_key collate "C"))
                              from ops.sample_post_queue q where q.batch is distinct from 'seed-1') = '06b44050b9e2fec08631df6acce6b040'),

  'media', pg_catalog.jsonb_build_object(
    'pictures', (select count(*) from ops.sample_media_status() s where s.has_picture),
    'covers', (select count(*) from ops.sample_media_status() s where s.has_cover),
    'opening_photos_ready', (select count(*) from seed where format = 'photo' and media_approved_at is not null),
    'opening_photo_missing', (select count(*) from seed where format = 'photo' and media_approved_at is null),
    'opening_text', (select count(*) from seed where format = 'text'),
    'published_photo_posts_with_photo', (select count(*) from seed s join social.posts p on p.id = s.post_id
                                         where s.format = 'photo' and s.status = 'published' and p.media_kind = 'photo'),
    'published_photo_posts_without_photo', (select count(*) from seed s join social.posts p on p.id = s.post_id
                                            where s.format = 'photo' and s.status = 'published' and p.media_kind is distinct from 'photo'),
    'published_awaiting_image', (select pg_catalog.sum(s.published_awaiting_image) from ops.sample_media_status() s),
    'later_photo_posts', (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.format = 'photo'),
    'video_posts_by_sample', (select count(*) from social.posts p join ops.managed_accounts m on m.user_id = p.author_id
                              where p.media_kind = 'video')),

  'registration', pg_catalog.jsonb_build_object(
    'registration_paused', (select s.paused from ops.registration_settings s),
    'capacity', (select pg_catalog.jsonb_build_array(s.total_cap, s.daily_cap, s.per_referrer_daily_cap) from ops.registration_settings s),
    'registered', (select count(*) from ops.registrations),
    'external_access_approved', (select m.external_access_approved from ops.member_launch_settings m),
    'pilot_starts_at_toronto', (select pg_catalog.to_char(b.starts_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') from ops.pilot_baseline b),
    'policies_required_current', ops.required_policies()
        = '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb,
    'registration_funnel_on', ops.feature_on('registration_funnel'),
    'referral_auto_confirm_off', not ops.feature_on('referral_auto_confirm'),
    'official_account_set_up', exists (select 1 from social.official_account),
    'sample_creators_visible', (select count(*) from social.visible_members v join ops.managed_accounts m on m.user_id = v.id
                                where m.kind = 'sample_creator' and m.retired_at is null),
    'sample_sign_in_disabled', (select count(*) from ops.managed_accounts m join auth.users u on u.id = m.user_id
                                where m.kind = 'sample_creator' and u.banned_until > pg_catalog.now()),
    'sample_not_members', not exists (select 1 from ops.member_access a join ops.managed_accounts m on m.user_id = a.user_id),
    'cron_retention_active', exists (select 1 from cron.job j where j.jobname = 'registration-funnel-retention' and j.active)),

  'connection_points', pg_catalog.jsonb_build_object(
    'clique_loyalty_on', ops.feature_on('clique_loyalty'),
    'reading_sessions_on', ops.feature_on('reading_sessions'),
    'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
    'emergency_earning_paused', (select (sim.loyalty_emergency_effective()).earning_paused),
    'emergency_bonus_paused', (select (sim.loyalty_emergency_effective()).bonus_paused),
    'config_in_force', (select (c).version from cfg),
    'config_approved', (select (c).approved from cfg),
    'base_points', (select (c).base_points from cfg),
    'earning_creators_max', (select (c).max_earning_creators from cfg),
    'new_content_window_hours', (select (c).new_content_window_hours from cfg),
    'post_must_follow_clique_join', (select (c).require_post_after_clique_join from cfg),
    'reading_rule_in_force', (select s.rule_version from sim.reading_settings s),
    'legacy_like_comment_earning_stopped', sim.legacy_content_stopped('like') and sim.legacy_content_stopped('comment'),
    'sample_award_guard_on', exists (select 1 from pg_catalog.pg_trigger t where t.tgrelid = 'sim.points_ledger'::regclass
                                     and t.tgname = 'points_ledger_not_sample' and t.tgenabled = 'O'),
    'awards_since_handover', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
        select coalesce(a.reason, a.outcome) as k, count(*) as n from sim.loyalty_awards a, handover h
        where a.qualified_at >= h.at group by 1) x), '{}'::jsonb),
    'points_issued_since_handover', (select coalesce(sum(l.points), 0) from sim.loyalty_ledger l, handover h where l.created_at >= h.at),
    'members_earning_since_handover', (select count(distinct l.member_id) from sim.loyalty_ledger l, handover h where l.created_at >= h.at and l.reverses is null),
    'points_to_sample_accounts', (select count(*) from sim.loyalty_ledger l join ops.managed_accounts m on m.user_id = l.member_id)
                               + (select count(*) from sim.points_ledger l join ops.managed_accounts m on m.user_id = l.member_id)),

  'account', (select pg_catalog.jsonb_build_object(
    'username', (select i.username from input i),
    'policies_outstanding', ops.policies_outstanding(a.id),
    'clique_sample_creators', (select count(*) from social.clique_members c join ops.managed_accounts m on m.user_id = c.creator_id
                               where c.fan_id = a.id and c.removed_at is null),
    'clique_total_open', (select count(*) from social.clique_members c where c.fan_id = a.id and c.removed_at is null),
    'first_sample_clique_join_toronto', (select pg_catalog.to_char(min(c.added_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')
                                         from social.clique_members c join ops.managed_accounts m on m.user_id = c.creator_id
                                         where c.fan_id = a.id and c.removed_at is null),
    'clique_creators_next_opening', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('creator', x.username, 'next_opening_toronto', x.nxt) order by x.nxt)
        from (select p.username, pg_catalog.to_char(min(q.scheduled_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') as nxt
              from social.clique_members c join ops.sample_post_queue q on q.user_id = c.creator_id and q.batch = 'seed-1' and q.status = 'approved'
              join public.profiles p on p.id = c.creator_id
              where c.fan_id = a.id and c.removed_at is null group by p.username) x), '[]'::jsonb),
    'new_sample_posts_since_joining', (select count(*) from social.clique_members c join ops.managed_accounts m on m.user_id = c.creator_id
                                       join social.posts p on p.author_id = c.creator_id and p.deleted_at is null
                                       where c.fan_id = a.id and c.removed_at is null and p.created_at > c.added_at),
    'reading_sessions', (select count(*) from sim.reading_sessions s where s.member_id = a.id),
    'reading_session_outcomes', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
        select coalesce(s.outcome, 'open') as k, count(*) as n from sim.reading_sessions s where s.member_id = a.id group by 1) x), '{}'::jsonb),
    'reading_rejections', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
        select r.reason as k, count(*) as n from sim.reading_rejections r where r.member_id = a.id group by 1) x), '{}'::jsonb),
    'qualified_views', (select count(*) from sim.reading_qualifications q where q.member_id = a.id),
    'qualified_views_of_sample_posts', (select count(*) from sim.reading_qualifications q join ops.managed_accounts m on m.user_id = q.author_id
                                        where q.member_id = a.id),
    'awards', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
        select coalesce(w.reason, w.outcome) as k, count(*) as n from sim.loyalty_awards w where w.member_id = a.id group by 1) x), '{}'::jsonb),
    'loyalty_points', (select coalesce(sum(l.points), 0) from sim.loyalty_ledger l where l.member_id = a.id),
    'legacy_points_since_handover', (select coalesce(sum(l.points), 0) from sim.points_ledger l, handover h
                                     where l.member_id = a.id and l.created_at >= h.at))
    from acct a)
)) as production_diagnostic;
