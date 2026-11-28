-- Staging only: undoes 20261225000000 (the official Splitpost account and
-- official distribution). Never run it against a Production project (the
-- migration is held from member Production).
-- Tested locally by scripts/db/rollback-official-account-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-account.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING OFFICIAL ACCOUNT' -f ...
--
-- Puts back Home, the North Star, the founder overview, activation, first-time
-- setup and the member views exactly as they were before 20261225000000, then
-- removes the official records, deliveries, automatic-follow records and the
-- record of official actions, the guards and functions, and the migration
-- record. The official account's own auth user, profile, posts and follows are
-- left in place: without the official record it is not a pilot member, so
-- nobody sees it (delete the auth user in the dashboard if it is no longer
-- wanted). Refuses, changing nothing, if the record is missing or a later
-- migration exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING OFFICIAL ACCOUNT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING OFFICIAL ACCOUNT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261225000000')
     or to_regclass('social.official_account') is null then
    raise exception 'refused: expected objects are missing (20261225000000 official account), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261225000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- The definitions from before 20261225000000, unchanged.

create or replace view social.listed_members as
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.member_access a on a.user_id = p.id
  where p.username is not null and p.display_name is not null
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now());
comment on view social.listed_members is 'Members with a complete profile and active, unexpired pilot membership, before blocks and suspensions. Only for reporting and moderation.';

create or replace view social.visible_members as
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.member_access a on a.user_id = p.id
  where p.username is not null and p.display_name is not null
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                       or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
    and (p.id = auth.uid()
         or not exists (select 1 from ops.enforcements e
                        where e.member_id = p.id and e.level = 'suspension'
                          and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                          and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id)));
comment on view social.visible_members is 'Members others may see or interact with: a complete profile, active pilot membership, no block either way with the signed-in member, and not suspended.';


-- Saves all of the member's own details at once (each may be empty) and
-- marks first-time setup as done.
create or replace function public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_identity text := nullif(lower(pg_catalog.btrim(coalesce(p_identity, ''))), '');
  v_bio text := nullif(pg_catalog.regexp_replace(coalesce(p_bio, ''), '^\s+|\s+$', '', 'g'), '');
  v_reason text := nullif(pg_catalog.regexp_replace(coalesce(p_follow_reason, ''), '^\s+|\s+$', '', 'g'), '');
  v_topics text[];
begin
  if v_identity is not null and v_identity not in ('creator', 'fan', 'both') then
    raise exception 'invalid_identity' using errcode = 'P0001', detail = 'Choose creator, fan or both.';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'bio_too_long' using errcode = 'P0001', detail = 'Keep your bio to 160 characters.';
  end if;
  if v_reason is not null and char_length(v_reason) > 140 then
    raise exception 'follow_reason_too_long' using errcode = 'P0001', detail = 'Keep this to 140 characters.';
  end if;
  if (v_bio is not null and v_bio ~ '[\u0001-\u001F\u007F-\u009F]')
     or (v_reason is not null and v_reason ~ '[\u0001-\u001F\u007F-\u009F]') then
    raise exception 'invalid_text' using errcode = 'P0001', detail = 'Use a single paragraph without special characters.';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_topics
  from unnest(coalesce(p_topics, '{}')) x where x is not null;
  if cardinality(v_topics) > 5 then
    raise exception 'too_many_topics' using errcode = 'P0001', detail = 'Choose up to 5 interests.';
  end if;
  if exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.topics t where t.slug = x and t.active)) then
    raise exception 'unknown_topic' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;

  -- The details row first: its row lock serialises concurrent saves by the
  -- same member, so the interests can never exceed 5.
  insert into social.profile_details as d (user_id, identity, bio, follow_reason, onboarded_at)
  values (v_uid, v_identity, v_bio, v_reason, pg_catalog.now())
  on conflict (user_id) do update
    set identity = excluded.identity, bio = excluded.bio, follow_reason = excluded.follow_reason,
        onboarded_at = coalesce(d.onboarded_at, excluded.onboarded_at), updated_at = pg_catalog.now();

  delete from social.member_topics m where m.user_id = v_uid and m.topic <> all (v_topics);
  insert into social.member_topics (user_id, topic)
  select v_uid, x from unnest(v_topics) x
  on conflict do nothing;
end;
$$;
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5) and marks setup done. The identity preference is descriptive only and grants nothing.';

create or replace function public.app_feed_items_page(
  p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20, p_filter text default 'all'
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  activity_at timestamptz, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if coalesce(p_filter, 'all') not in ('all', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  return query
  with own_and_followed as (
    select s.id as post_id, s.created_at as at, null::uuid as by_id
    from social.posts s
    where s.deleted_at is null
      and case when coalesce(p_filter, 'all') = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else (s.author_id = v_uid or exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id))
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  reposted as (
    select distinct on (r.post_id) r.post_id, r.created_at as at, r.reposter_id as by_id
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
    join social.posts s on s.id = r.post_id
    where coalesce(p_filter, 'all') = 'all'
      and s.deleted_at is null and s.author_id <> v_uid
      and not exists (select 1 from social.follows f2 where f2.follower_id = v_uid and f2.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, r.reposter_id))
    order by r.post_id, r.created_at, r.reposter_id
  ),
  items as (
    select * from own_and_followed
    union all
    select * from reposted
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         i.at, i.by_id, rp.username, rp.display_name
  from items i
  join social.posts s on s.id = i.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.visible_members rp on rp.id = i.by_id
  where (i.by_id is null or rp.id is not null)
    and (p_before_at is null or (i.at, s.id) < (p_before_at, p_before_id))
  order by i.at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_feed_items_page(timestamptz, uuid, integer, text) is 'Home with reposts: every followed and own post, plus posts reposted by people the member follows (creator not followed), each once, newest activity first, paged on (activity time, post id).';
revoke all on function public.app_feed_items_page(timestamptz, uuid, integer, text) from public, anon;
grant execute on function public.app_feed_items_page(timestamptz, uuid, integer, text) to authenticated;

-- Qualifying meaningful activity pairs in [p_from, p_to).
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
      and exists (select 1 from social.follows f where f.follower_id = a.consumer and f.creator_id = a.creator and f.followed_at <= a.at)
      and not exists (select 1 from social.blocks b where (b.blocker_id = a.consumer and b.blocked_id = a.creator)
                                                      or (b.blocker_id = a.creator and b.blocked_id = a.consumer))
  )
  select p.consumer, p.creator,
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester'),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder')
  from pairs p;
$$;
revoke all on function ops.connections(timestamptz, timestamptz) from public, anon, authenticated;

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
      'definition', 'Unique (consumer, creator) pairs; the consumer follows the creator and makes a meaningful comment, save, repost, share or post open on their content in the Monday to Sunday week (Toronto). Test accounts excluded; 8-second in-feed dwell not yet measured (undercounts).',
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
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days')
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id)),
      'retained', (select count(distinct c.consumer) from ops.connections(v_week, pg_catalog.now()) c
                   where not c.test and c.consumer in (select c2.consumer from ops.connections(ops.week_start(pg_catalog.now(), -1), v_week) c2))),
    'discovery', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'searches_7d', coalesce((select sum(m.searches) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'searches_with_results_7d', coalesce((select sum(m.with_results) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'follows_7d', (select count(*) from social.follow_events e where e.action = 'followed' and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_search_7d', (select count(*) from social.follow_events e where e.action = 'followed' and e.source = 'search' and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_discover_7d', (select count(*) from social.follow_events e where e.action = 'followed' and e.source = 'discover' and e.occurred_at > pg_catalog.now() - interval '7 days')),
    'content', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'posts_7d', (select count(*) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days'),
      'creators_posting_7d', (select count(distinct s.author_id) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days'),
      'meaningful_comments_7d', (select count(*) from social.comments c where c.deleted_at is null and c.created_at > pg_catalog.now() - interval '7 days' and social.meaningful_comment(c.body))),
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
    'operations', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'external_access_approved', coalesce((select s.external_access_approved from ops.member_launch_settings s where s.id), false)));
end;
$$;
comment on function public.app_founder_overview() is 'Founder: ecosystem intelligence. The North Star by week with its founder-dependent share and test data apart, and acquisition, activation, retention, discovery, content, rewards (simulated), advertising, governance and operations indicators, each labelled. Aggregates only.';
revoke all on function public.app_founder_overview() from public, anon;
grant execute on function public.app_founder_overview() to authenticated;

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
                    where (select count(*) from social.follows f where f.follower_id = m.id) >= 3
                      and exists (select 1 from social.clique_members c where c.fan_id = m.id and c.removed_at is null)
                      and exists (select 1 from meaningful g where g.member_id = m.id))),
    'consumer_previous', pg_catalog.jsonb_build_object(
      'definition', 'Previous metric (until 2026-12-26): within 7 days of registering, a follow and a qualifying connection',
      'denominator_definition', 'Registrations at least 7 days old',
      'denominator', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days')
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
comment on function public.app_founder_activation() is 'Founder: activation by the SP-PRG-001 definitions (effective 2026-11-26), with each definition, denominator and classification, and the previous consumer metric alongside until 2026-12-26. Aggregates only.';

-- ---------------------------------------------------------------------------
-- What 20261225000000 added.

drop function public.app_official_account();
drop function public.app_official_feed();
drop function public.app_official_dismiss(uuid);
drop function public.app_founder_official_status();
drop function public.app_founder_official_audience_count(jsonb);
drop function public.app_founder_official_publish(text, uuid, jsonb, uuid, text, boolean);
drop function public.app_founder_official_edit(uuid, text);
drop function public.app_founder_official_withdraw(uuid, text);
drop function ops.setup_official_account(uuid, text);
drop trigger points_ledger_not_official on sim.points_ledger;
drop function sim.official_award_guard();
drop trigger clique_members_not_official on social.clique_members;
drop trigger support_intents_not_official on intent.support_intents;
drop function ops.official_not_a_creator();
drop trigger member_access_not_official on ops.member_access;
drop function ops.official_not_a_member();
drop trigger profiles_official_names on public.profiles;
drop function ops.official_names_guard();
drop function social.official_onboarding_follow(uuid);
drop function social.official_audience(jsonb);
drop function social.official_audience_valid(jsonb);
drop function social.impersonates_official(text);
drop table ops.official_actions;
drop table social.official_auto_follows;
drop table social.official_deliveries;
drop table social.official_posts;
drop function social.is_official(uuid);
drop function social.official_id();
drop table social.official_account;
delete from supabase_migrations.schema_migrations where version = '20261225000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the official account records, distribution, guards and functions were removed, the earlier definitions restored, and the migration record removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
