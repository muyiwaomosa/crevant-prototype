-- SP-ACT-001 pilot operational monitoring (from the pilot start, December 11, 2026, 11:32 Toronto).
-- READ ONLY: one select, it changes nothing. Run it in the member Production SQL Editor once a day (and whenever
-- something looks wrong), then send the result to Claude. Expected values and alert levels: README.md in this folder.
with start as (select b.starts_at as at from ops.pilot_baseline b),
pilot as (  -- people who registered through a link since the pilot start
  select r.user_id, r.claimed_at, r.kind, r.referrer_id from ops.registrations r, start s where r.claimed_at >= s.at
),
samples as (select m.user_id from ops.managed_accounts m)
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'read_at_toronto', pg_catalog.to_char(pg_catalog.now() at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
  'pilot_day', (select (pg_catalog.now() at time zone 'America/Toronto')::date - (s.at at time zone 'America/Toronto')::date + 1 from start s),

  'registration', pg_catalog.jsonb_build_object(
    'registration_paused', (select s.paused from ops.registration_settings s),
    'external_access_approved', (select m.external_access_approved from ops.member_launch_settings m),
    'capacity_total_daily_referrer', (select pg_catalog.jsonb_build_array(s.total_cap, s.daily_cap, s.per_referrer_daily_cap) from ops.registration_settings s),
    'registered_all_time', (select count(*) from ops.registrations),
    'registered_since_start', (select count(*) from pilot),
    'registered_today', (select count(*) from pilot p where (p.claimed_at at time zone 'America/Toronto')::date = (pg_catalog.now() at time zone 'America/Toronto')::date),
    'by_link_kind', coalesce((select pg_catalog.jsonb_object_agg(x.kind, x.n) from (select p.kind, count(*) n from pilot p group by 1) x), '{}'::jsonb),
    'funnel_since_start', coalesce((select pg_catalog.jsonb_object_agg(x.event, x.n) from (
        select e.event, count(*) n from analytics.registration_funnel_events e, start s where e.occurred_at >= s.at group by 1) x), '{}'::jsonb),
    'refusals_since_start', coalesce((select pg_catalog.jsonb_object_agg(x.reason, x.n) from (
        select coalesce(e.reason, 'unknown') reason, count(*) n from analytics.registration_funnel_events e, start s
        where e.event = 'refused' and e.occurred_at >= s.at group by 1) x), '{}'::jsonb)),

  'activation', pg_catalog.jsonb_build_object(
    'with_member_access', (select count(*) from pilot p join ops.member_access a on a.user_id = p.user_id and a.revoked_at is null),
    'opened_home', (select count(distinct h.member_id) from analytics.home_loads h join pilot p on p.user_id = h.member_id),
    'joined_a_clique', (select count(distinct c.fan_id) from social.clique_members c join pilot p on p.user_id = c.fan_id where c.removed_at is null),
    'qualified_a_read', (select count(distinct q.member_id) from sim.reading_qualifications q join pilot p on p.user_id = q.member_id),
    'posted', (select count(distinct x.author_id) from social.posts x join pilot p on p.user_id = x.author_id where x.deleted_at is null),
    'commented', (select count(distinct x.author_id) from social.comments x join pilot p on p.user_id = x.author_id where x.deleted_at is null)),

  'retention', pg_catalog.jsonb_build_object(
    'active_today', (select count(distinct h.member_id) from analytics.home_loads h join pilot p on p.user_id = h.member_id
                     where h.day = (pg_catalog.now() at time zone 'America/Toronto')::date),
    'active_last_7_days', (select count(distinct h.member_id) from analytics.home_loads h join pilot p on p.user_id = h.member_id
                           where h.day > (pg_catalog.now() at time zone 'America/Toronto')::date - 7),
    'returned_after_signup_day', (select count(distinct h.member_id) from analytics.home_loads h join pilot p on p.user_id = h.member_id
                                  where h.day > (p.claimed_at at time zone 'America/Toronto')::date),
    'eligible_for_return', (select count(*) from pilot p where (p.claimed_at at time zone 'America/Toronto')::date < (pg_catalog.now() at time zone 'America/Toronto')::date)),

  'publishing', pg_catalog.jsonb_build_object(
    'queue_paused', (select p.paused from ops.sample_publishing p),
    'cron_sample_publishing_active', exists (select 1 from cron.job j where j.jobname = 'sample-publishing' and j.active),
    'published_since_start', (select count(*) from ops.sample_publish_log l, start s where l.occurred_at >= s.at and l.outcome = 'published'),
    'failed_since_start', (select count(*) from ops.sample_publish_log l, start s where l.occurred_at >= s.at and l.outcome = 'failed'),
    'queue_failed', (select count(*) from ops.sample_post_queue q where q.status = 'failed'),
    'overdue_15_min', (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now() - interval '15 minutes'),
    'member_posts_since_start', (select count(*) from social.posts x, start s where x.created_at >= s.at and x.deleted_at is null
                                 and x.author_id not in (select user_id from samples))),

  'connection_points', pg_catalog.jsonb_build_object(
    'earning_paused', (select (sim.loyalty_emergency_effective()).earning_paused),
    'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
    'awards_since_start', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
        select coalesce(a.reason, a.outcome) k, count(*) n from sim.loyalty_awards a, start s where a.qualified_at >= s.at group by 1) x), '{}'::jsonb),
    'points_since_start', (select coalesce(sum(l.points), 0) from sim.loyalty_ledger l, start s where l.created_at >= s.at),
    'pilot_members_earning', (select count(distinct l.member_id) from sim.loyalty_ledger l join pilot p on p.user_id = l.member_id where l.reverses is null),
    'pilot_member_points', (select coalesce(sum(l.points), 0) from sim.loyalty_ledger l join pilot p on p.user_id = l.member_id),
    'points_to_sample_accounts', (select count(*) from sim.loyalty_ledger l join samples m on m.user_id = l.member_id)
                               + (select count(*) from sim.points_ledger l join samples m on m.user_id = l.member_id),
    -- GX-2 evidence: a genuine pilot member (registered through a link since the start, not the founder, not a sample
    -- account) holds an issued Clique loyalty award with points in the ledger.
    'gx2_genuine_member_awards', (select count(*) from sim.loyalty_awards a join pilot p on p.user_id = a.member_id
                                  where a.outcome = 'issued' and a.member_id not in (select user_id from samples)),
    'gx2_first_award_toronto', (select pg_catalog.to_char(min(a.qualified_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')
                                from sim.loyalty_awards a join pilot p on p.user_id = a.member_id
                                where a.outcome = 'issued' and a.member_id not in (select user_id from samples)),
    'gx2_refusals_for_pilot_members', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
        select coalesce(a.reason, a.outcome) k, count(*) n from sim.loyalty_awards a join pilot p on p.user_id = a.member_id
        where a.outcome <> 'issued' group by 1) x), '{}'::jsonb)),

  'feedback', pg_catalog.jsonb_build_object(
    'since_start', coalesce((select pg_catalog.jsonb_object_agg(x.category, x.n) from (
        select f.category, count(*) n from ops.feedback f, start s where f.created_at >= s.at group by 1) x), '{}'::jsonb),
    'open', (select count(*) from ops.feedback f where f.status not in ('resolved', 'closed', 'verified', 'recognised', 'linked'))),

  'home_health', pg_catalog.jsonb_build_object(
    'alerts_since_start', coalesce((select pg_catalog.jsonb_object_agg(x.kind, x.n) from (
        select a.kind, count(*) n from ops.home_alerts a, start s where a.occurred_at >= s.at group by 1) x), '{}'::jsonb),
    'latest_daily_check', (select pg_catalog.jsonb_build_object('day', d.day, 'measure_healthy', d.measure_healthy,
                             'failsafe_acted', d.failsafe_acted, 'reach_state', d.reach_state)
                           from ops.home_daily_checks d order by d.checked_at desc limit 1)),

  -- Groups A and B: the seven switches, the active taxonomy and the two Home jobs the activation file sets
  -- (docs/sp-ux-002/v1.3/production/01-production-v13-activate-ab.sql). All seven on means activated.
  'groups_a_b', pg_catalog.jsonb_build_object(
    'switches_on', (select count(*) from unnest(array['ux13_navigation', 'ux13_post_layout', 'ux13_layout', 'ux13_three_topics',
                      'ux13_my_interests', 'ux13_discover', 'ux13_feedback']) f where ops.feature_on(f)),
    'switches_off', coalesce((select pg_catalog.jsonb_agg(f) from unnest(array['ux13_navigation', 'ux13_post_layout', 'ux13_layout',
                      'ux13_three_topics', 'ux13_my_interests', 'ux13_discover', 'ux13_feedback']) f where not ops.feature_on(f)), '[]'::jsonb),
    'active_taxonomy', (select v.release from taxonomy.versions v where v.id = taxonomy.active_version()),
    'home_jobs', (select count(*) from cron.job c where c.jobname in ('ux13-home-measure', 'ux13-home-daily-check') and c.active)),

  'held_groups', pg_catalog.jsonb_build_object(
    'group_c_ux13_home_suggestions_on', ops.feature_on('ux13_home_suggestions'),
    'group_d_feedback_recognition_on', ops.feature_on('feedback_recognition'),
    'group_d_community_champions_on', ops.feature_on('community_champions'))
)) as pilot_monitor;
