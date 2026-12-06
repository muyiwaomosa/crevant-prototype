-- Staging only: undoes 20270122000000 (SP-ACT-001 R3.1 to R3.4, sample
-- creator economics and isolation). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-sample-economics-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sample-economics.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SAMPLE ECONOMICS' -f scripts/db/staging-rollback-sample-economics.sql
--
-- Restores analytics.class_for (20261130000000), ops.connections,
-- public.app_founder_overview and public.app_founder_activation
-- (20261225000000, with their comments) and public.app_creator_insights
-- (20261214000000) exactly as those migrations wrote them; removes the three
-- founder functions, the analytics views and functions, the ops helpers, the
-- earnings refresh, the settlement rehearsal, the synthetic account table and
-- the run record; removes the migration record. Every member, post, follow,
-- Clique, point, revenue entry, qualification, settlement and switch is kept
-- (this migration writes none of them).
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, a run was recorded (an earnings refresh or a
-- rehearsal: the record is the evidence of what was run), a synthetic account
-- exists, or another function uses its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SAMPLE ECONOMICS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SAMPLE ECONOMICS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270122000000')
     or to_regclass('ops.synthetic_accounts') is null or to_regclass('ops.sample_economics_runs') is null
     or to_regclass('analytics.engagement_facts') is null or to_regclass('analytics.activation_members') is null
     or to_regprocedure('ops.is_managed(uuid)') is null or to_regprocedure('analytics.reporting_class(uuid, uuid)') is null
     or to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)') is null
     or to_regprocedure('public.app_founder_reporting_classes(integer)') is null
     or to_regprocedure('public.app_founder_sample_creators(integer)') is null
     or to_regprocedure('public.app_founder_activation_measures()') is null
     or to_regclass('ops.managed_accounts') is null then
    raise exception 'refused: expected objects are missing (20270122000000 sample economics), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270122000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.sample_economics_runs) then
    raise exception 'refused, nothing changed: an earnings refresh or a settlement rehearsal was recorded (ops.sample_economics_runs)';
  end if;
  if exists (select 1 from ops.synthetic_accounts) then
    raise exception 'refused, nothing changed: a synthetic account exists';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and not (n.nspname = 'ops' and p.proname in ('synthetic_never_committed', 'is_synthetic', 'is_managed', 'connections', 'creator_insights',
                                                   'sample_overview_figures', 'synthetic_isolation_figures', 'sample_activation_figures',
                                                   'reporting_classes_report', 'sample_creators_report', 'sample_creator_earnings_refresh',
                                                   'synthetic_settlement_rehearsal', 'activation_measures_report'))
      and not (n.nspname = 'analytics' and p.proname in ('class_for', 'reporting_class', 'class_name', 'connection_pairs', 'engagement_fact_rows',
                                                         'activation_member_rows', 'boost_rows', 'follow_class_rows'))
      and not (n.nspname = 'public' and p.proname in ('app_creator_insights', 'app_founder_overview', 'app_founder_activation',
                                                      'app_founder_reporting_classes', 'app_founder_sample_creators', 'app_founder_activation_measures'))
      and p.prosrc ~ '(\mops\.(is_synthetic|is_managed|synthetic_accounts|sample_economics_runs|synthetic_never_committed|creator_insights|sample_overview_figures|synthetic_isolation_figures|sample_activation_figures|reporting_classes_report|sample_creators_report|sample_creator_earnings_refresh|synthetic_settlement_rehearsal|activation_measures_report)\M|\manalytics\.(reporting_class|class_name|connection_pairs|engagement_fact_rows|engagement_facts|sample_creator_engagement|activation_member_rows|activation_members|activation_measures|activation_by_link|registration_conversion|registration_refusals|boost_rows|boost_reached|follow_class_rows|follow_share_by_week)\M|\mapp_founder_(reporting_classes|sample_creators|activation_measures)\M)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270122000000';
  end if;
end $$;

-- analytics.class_for exactly as 20261130000000 wrote it.
create or replace function analytics.class_for(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case (select a.cohort from ops.member_access a where a.user_id = p_user)
           when 'tester' then 'test'
           when 'founder' then 'founder'
           else 'actual'
         end;
$$;

-- ops.connections exactly as 20261225000000 wrote it.
create or replace function ops.connections(p_from timestamptz, p_to timestamptz)
returns table (consumer uuid, creator uuid, test boolean, founder_dependent boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with acts as (
    select c.author_id as consumer, s.author_id as creator, c.created_at as at
    from social.comments c join social.posts s on s.id = c.post_id
    where c.created_at >= p_from and c.created_at < p_to and c.deleted_at is null and social.meaningful_comment(c.body)
    union all
    select v.member_id, s.author_id, v.saved_at from social.saves v join social.posts s on s.id = v.post_id
    where v.saved_at >= p_from and v.saved_at < p_to
    union all
    select r.reposter_id, s.author_id, r.created_at from social.reposts r join social.posts s on s.id = r.post_id
    where r.created_at >= p_from and r.created_at < p_to
    union all
    select h.member_id, s.author_id, h.created_at from social.shares h join social.posts s on s.id = h.post_id
    where h.created_at >= p_from and h.created_at < p_to
    union all
    select o.viewer_id, s.author_id, o.opened_at from social.post_opens o join social.posts s on s.id = o.post_id
    where o.opened_at >= p_from and o.opened_at < p_to
  ),
  pairs as (
    select distinct a.consumer, a.creator
    from acts a
    where a.consumer <> a.creator
      -- The official account (20261225000000) is never a consumer or a creator here.
      and not social.is_official(a.consumer) and not social.is_official(a.creator)
      and exists (select 1 from social.follows f where f.follower_id = a.consumer and f.creator_id = a.creator and f.followed_at <= a.at)
      and not exists (select 1 from social.blocks b where (b.blocker_id = a.consumer and b.blocked_id = a.creator)
                                                      or (b.blocker_id = a.creator and b.blocked_id = a.consumer))
  )
  select p.consumer, p.creator,
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester'),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder')
  from pairs p;
$$;

-- public.app_creator_insights exactly as 20261214000000 wrote it.
create or replace function public.app_creator_insights(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_days integer := least(greatest(coalesce(p_days, 7), 7), 90);
  v_from timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => v_days);
  v_prev timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => 2 * v_days);
  v_week timestamptz := ops.week_start(pg_catalog.now());
begin
  return pg_catalog.jsonb_build_object(
    'days', v_days,
    'attention', pg_catalog.jsonb_build_object(
      'followers', (select count(*) from social.follows f where f.creator_id = v_uid),
      'new_followers', (select count(*) from social.follow_events e where e.creator_id = v_uid and e.action = 'followed' and e.occurred_at >= v_from),
      'new_followers_before', (select count(*) from social.follow_events e where e.creator_id = v_uid and e.action = 'followed'
                               and e.occurred_at >= v_prev and e.occurred_at < v_from),
      'sources', coalesce((select pg_catalog.jsonb_object_agg(x.src, x.n) from (
                    select coalesce(e.source, 'other') as src, count(*) as n from social.follow_events e
                    where e.creator_id = v_uid and e.action = 'followed' and e.occurred_at >= v_from group by 1) x), '{}'::jsonb),
      -- Available: every post is in every follower's Home (coverage 100%). Reached: followers who viewed at least one post in the period.
      'reached', (select count(distinct x.viewer_id) from (
                    select v.viewer_id from social.post_views v join social.posts s on s.id = v.post_id
                    where s.author_id = v_uid and v.viewed_at >= v_from
                    union
                    select o.viewer_id from social.post_opens o join social.posts s on s.id = o.post_id
                    where s.author_id = v_uid and o.opened_at >= v_from) x
                  where exists (select 1 from social.follows f where f.follower_id = x.viewer_id and f.creator_id = v_uid)),
      'posts', (select count(*) from social.posts s where s.author_id = v_uid and s.deleted_at is null and s.created_at >= v_from),
      'top_posts', coalesce((select pg_catalog.jsonb_agg(t order by t.views desc, t.created_at desc) from (
                      select s.id, pg_catalog.left(s.body, 80) as excerpt, s.topic, s.created_at,
                             (select count(*) from social.post_views v where v.post_id = s.id) as views,
                             (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null) as comments,
                             (select count(*) from social.saves v where v.post_id = s.id) as saves,
                             (select count(*) from social.reposts r where r.post_id = s.id) as reposts,
                             (select count(*) from social.shares h where h.post_id = s.id) as shares
                      from social.posts s where s.author_id = v_uid and s.deleted_at is null and s.created_at >= v_from - interval '21 days'
                      order by 5 desc, s.created_at desc limit 3) t), '[]'::jsonb)),
    'retention', pg_catalog.jsonb_build_object(
      'followers', (select count(*) from social.follows f where f.creator_id = v_uid),
      'active_supporters', (select count(*) from social.follows f where f.creator_id = v_uid and social.is_active_supporter(f.follower_id, v_uid)),
      'clique', (select count(*) from social.clique_members m where m.creator_id = v_uid and m.removed_at is null),
      'returning', (select count(*) from (
                     select v.viewer_id from social.post_views v join social.posts s on s.id = v.post_id
                     where s.author_id = v_uid and v.viewed_at >= v_from
                     group by v.viewer_id having count(distinct (v.viewed_at at time zone 'America/Toronto')::date) >= 2) r),
      'connections_this_week', (select count(*) from ops.connections(v_week, pg_catalog.now()) c where c.creator = v_uid),
      'connections_last_week', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -1), v_week) c where c.creator = v_uid)),
    'money', pg_catalog.jsonb_build_object(
      'actual_income_cents', 0,
      'simulated_by_month', coalesce((select pg_catalog.jsonb_agg(m order by m.month desc) from (
                               -- Only the creator's own simulated share: with the revenue beside it the
                               -- allocation percentages could be worked out (legal safeguard).
                               select r.month, sum((sim.split(r.kind, r.net_cents)).creator_cents)::bigint as creator_cents
                               from sim.revenue_entries r where r.creator_id = v_uid and r.kind = 'content_ad'
                               group by r.month order by r.month desc limit 6) m), '[]'::jsonb),
      'ads_with_your_posts', coalesce((select pg_catalog.jsonb_agg(a order by a.impressions desc) from (
                               select ad.name as advertiser, c.name as campaign,
                                      count(*) filter (where i.viewed_at is not null) as impressions,
                                      count(*) filter (where i.clicked_at is not null) as clicks,
                                      count(distinct i.post_id) as posts
                               from ads.impressions i join ads.campaigns c on c.id = i.campaign_id join ads.advertisers ad on ad.id = c.advertiser_id
                               where i.creator_id = v_uid and i.surface = 'content' and i.served_at >= pg_catalog.date_trunc('month', pg_catalog.now()) - interval '1 month'
                               group by ad.name, c.name) a), '[]'::jsonb)));
end;
$$;

-- public.app_founder_overview exactly as 20261225000000 wrote it.
create or replace function public.app_founder_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_week timestamptz := ops.week_start(pg_catalog.now());
begin
  return pg_catalog.jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'week_start', v_week,
    'north_star', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'definition', 'Unique (consumer, creator) pairs; the consumer follows the creator and makes a meaningful comment, save, repost, share or post open on their content in the Monday to Sunday week (Toronto). Test accounts and the official Splitpost account excluded; 8-second in-feed dwell not yet measured (undercounts).',
      'weeks', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'week_start', ops.week_start(pg_catalog.now(), -w),
                  'connections', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where not c.test),
                  'founder_dependent', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where not c.test and c.founder_dependent),
                  'test', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where c.test))
                order by w desc) from pg_catalog.generate_series(0, 7) w)),
    'members', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'active_members', (select count(*) from ops.member_access a where a.status = 'active' and a.cohort <> 'tester'),
      'test_members', (select count(*) from ops.member_access a where a.status = 'active' and a.cohort = 'tester'),
      'registrations_this_week', (select count(*) from ops.registrations r where r.claimed_at >= v_week),
      'registration_cap', (select s.total_cap from ops.registration_settings s where s.id),
      'registration_paused', (select s.paused from ops.registration_settings s where s.id),
      'by_referral', (select count(*) from ops.registrations r where r.kind = 'referral'),
      -- Consumer activation (6.2): within 7 days of registering, a follow and a qualifying meaningful activity.
      'activation_eligible', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days'
                                  and not social.is_official(f.creator_id))
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id)),
      'retained', (select count(distinct c.consumer) from ops.connections(v_week, pg_catalog.now()) c
                   where not c.test and c.consumer in (select c2.consumer from ops.connections(ops.week_start(pg_catalog.now(), -1), v_week) c2))),
    'discovery', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'searches_7d', coalesce((select sum(m.searches) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'searches_with_results_7d', coalesce((select sum(m.with_results) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'follows_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_search_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and e.source = 'search' and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_discover_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and e.source = 'discover' and e.occurred_at > pg_catalog.now() - interval '7 days')),
    'content', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'posts_7d', (select count(*) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and not social.is_official(s.author_id)),
      'creators_posting_7d', (select count(distinct s.author_id) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and not social.is_official(s.author_id)),
      'meaningful_comments_7d', (select count(*) from social.comments c join social.posts s on s.id = c.post_id where c.deleted_at is null and not social.is_official(s.author_id) and c.created_at > pg_catalog.now() - interval '7 days' and social.meaningful_comment(c.body))),
    'rewards', pg_catalog.jsonb_build_object(
      'kind', 'simulated',
      'recognized_points', coalesce((select sum(l.points) from sim.points_ledger l where not l.redeemable), 0),
      'referrals_waiting', (select count(*) from sim.points_ledger l where l.action = 'qualified_referral' and l.reverses is null and sim.award_state(l.id) = 'pending_review'),
      'open_pool_cents', sim.open_pool_cents(),
      'revenue_cents', coalesce((select sum(r.net_cents) from sim.revenue_entries r), 0)),
    'advertising', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'active_campaigns', (select count(*) from ads.campaigns c where c.status = 'active'),
      'impressions_7d', (select count(*) from ads.impressions i where i.viewed_at > pg_catalog.now() - interval '7 days'),
      'clicks_7d', (select count(*) from ads.impressions i where i.clicked_at > pg_catalog.now() - interval '7 days'),
      'hidden_or_reported_7d', (select count(*) from ads.impressions i where i.feedback in ('hidden', 'reported') and i.feedback_at > pg_catalog.now() - interval '7 days'),
      'members_with_preferences', (select count(distinct p.member_id) from ads.preferences p)),
    'governance', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'open_reports', (select count(*) from ops.content_reports r where r.status = 'open'),
      'oldest_open_report_hours', (select floor(extract(epoch from pg_catalog.now() - min(r.created_at)) / 3600) from ops.content_reports r where r.status = 'open'),
      'open_appeals', (select count(*) from ops.appeals a where a.status = 'open'),
      'blocks_7d', (select count(*) from social.block_events b where b.action = 'blocked' and b.occurred_at > pg_catalog.now() - interval '7 days'),
      'active_limits', (select count(*) from ops.enforcements e where e.level <> 'warning' and (e.ends_at is null or e.ends_at > pg_catalog.now())
                        and not exists (select 1 from ops.enforcement_lifts l where l.enforcement_id = e.id))),
    -- The official account (20261225000000), apart from every organic figure above.
    'official', pg_catalog.jsonb_build_object(
      'kind', 'official',
      'set_up', social.official_id() is not null,
      'followers', (select count(*) from social.follows f where social.is_official(f.creator_id)),
      'automatic_follows', (select count(*) from social.official_auto_follows),
      'posts_7d', (select count(*) from social.official_posts o where o.published_at > pg_catalog.now() - interval '7 days' and o.withdrawn_at is null),
      'deliveries_7d', (select count(*) from social.official_deliveries d where d.delivered_at > pg_catalog.now() - interval '7 days')),
    'operations', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'external_access_approved', coalesce((select s.external_access_approved from ops.member_launch_settings s where s.id), false)));
end;
$$;
comment on function public.app_founder_overview() is 'Founder: ecosystem intelligence. The North Star by week with its founder-dependent share and test data apart, and acquisition, activation, retention, discovery, content, rewards (simulated), advertising, governance and operations indicators, each labelled, and the official account apart (excluded from every organic figure). Aggregates only.';

-- public.app_founder_activation exactly as 20261225000000 wrote it.
create or replace function public.app_founder_activation()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_out jsonb;
begin
  perform v_uid;
  with mem as (
    select a.user_id as id from ops.member_access a
    where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder')),
  meaningful as (
    -- Meaningful engagement: recognition awards for thoughtful comments, saves and reposts that still stand.
    select l.member_id, l.creator_id from sim.points_ledger l
    where l.reverses is null and l.action in ('meaningful_comment', 'save', 'repost') and l.creator_id is not null
      and l.creator_id <> l.member_id and sim.award_state(l.id) in ('recognized', 'approved', 'settled'))
  select pg_catalog.jsonb_build_object(
    'kind', 'actual',
    'effective_from', '2026-11-26',
    'transition_until', '2026-12-26',
    'creator', pg_catalog.jsonb_build_object(
      'definition', 'Published at least one eligible original post and has at least one meaningful audience connection (an eligible follower, or meaningful engagement from another member)',
      'denominator_definition', 'Active pilot members, testers and the founder excluded',
      'denominator', (select count(*) from mem),
      'activated', (select count(*) from mem m
                    where exists (select 1 from social.posts s where s.author_id = m.id and s.deleted_at is null and s.hidden_at is null)
                      and (exists (select 1 from social.follows f where f.creator_id = m.id and f.follower_id <> m.id and sim.eligible_member(f.follower_id))
                           or exists (select 1 from meaningful g where g.creator_id = m.id)))),
    'consumer', pg_catalog.jsonb_build_object(
      'definition', 'Intentionally follows at least three creators, has at least one creator in their Clique and has completed at least one meaningful engagement',
      'denominator_definition', 'Active pilot members, testers and the founder excluded',
      'denominator', (select count(*) from mem),
      'activated', (select count(*) from mem m
                    where (select count(*) from social.follows f where f.follower_id = m.id and not social.is_official(f.creator_id)) >= 3
                      and exists (select 1 from social.clique_members c where c.fan_id = m.id and c.removed_at is null)
                      and exists (select 1 from meaningful g where g.member_id = m.id))),
    'consumer_previous', pg_catalog.jsonb_build_object(
      'definition', 'Previous metric (until 2026-12-26): within 7 days of registering, a follow and a qualifying connection',
      'denominator_definition', 'Registrations at least 7 days old',
      'denominator', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days'
                                  and not social.is_official(f.creator_id))
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id))),
    'advertiser', pg_catalog.jsonb_build_object(
      'definition', 'Completed managed onboarding (approved) and launched an approved test campaign with measurable delivery (at least one viewed impression)',
      'denominator_definition', 'Advertisers who started onboarding',
      'denominator', (select count(*) from ads.advertisers),
      'activated', (select count(*) from ads.advertisers v
                    where v.status = 'approved'
                      and exists (select 1 from ads.campaigns c join ads.impressions i on i.campaign_id = c.id
                                  where c.advertiser_id = v.id and c.status <> 'draft' and i.viewed_at is not null))),
    'comparability', 'The creator and advertiser metrics are new. The new consumer metric has no time window and a different denominator, so it is not comparable with the previous one; both are reported until 2026-12-26.')
  into v_out;
  return v_out;
end;
$$;
comment on function public.app_founder_activation() is 'Founder: activation by the SP-PRG-001 definitions (effective 2026-11-26), with each definition, denominator and classification, and the previous consumer metric alongside until 2026-12-26. Follows of the official account never count. Aggregates only.';


-- The founder functions, the views and functions, the rehearsal, the refresh, the helpers, the tables.
drop function public.app_founder_activation_measures();
drop function ops.activation_measures_report();
drop view analytics.follow_share_by_week;
drop function analytics.follow_class_rows();
drop view analytics.boost_reached;
drop function analytics.boost_rows();
drop view analytics.registration_refusals;
drop view analytics.registration_conversion;
drop view analytics.activation_by_link;
drop view analytics.activation_measures;
drop view analytics.activation_members;
drop function analytics.activation_member_rows();
drop function ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint);
drop function ops.sample_creator_earnings_refresh(text, uuid, text);
drop function public.app_founder_sample_creators(integer);
drop function ops.sample_creators_report(integer);
drop function public.app_founder_reporting_classes(integer);
drop function ops.reporting_classes_report(integer);
drop function ops.sample_activation_figures();
drop function ops.synthetic_isolation_figures();
drop function ops.sample_overview_figures(timestamptz);
drop function ops.creator_insights(uuid, integer);
drop view analytics.sample_creator_engagement;
drop view analytics.engagement_facts;
drop function analytics.engagement_fact_rows();
drop function analytics.connection_pairs(timestamptz, timestamptz);
drop function analytics.class_name(smallint);
drop function analytics.reporting_class(uuid, uuid);
drop table ops.sample_economics_runs;
drop function ops.is_managed(uuid);
drop function ops.is_synthetic(uuid);
drop table ops.synthetic_accounts;
drop function ops.synthetic_never_committed();

delete from supabase_migrations.schema_migrations where version = '20270122000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply_it \gset
\if :apply_it
  commit;
  \echo 'Applied: 20270122000000 (sample economics) removed; the North Star, class_for, the founder overview and activation and creator insights are as before it.'
\else
  rollback;
  \echo 'Check only: the rollback succeeded inside the transaction and was rolled back. Nothing changed.'
\endif
