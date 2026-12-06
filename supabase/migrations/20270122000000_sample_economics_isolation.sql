-- SP-ACT-001 Release 3, items R3.1 to R3.4 (docs/sp-act-001/DECISIONS.md D5
-- and D12, IMPLEMENTATION-REGISTER.md, docs/member-activation/ASSESSMENT.md
-- sections 9 to 11). Operator guide: docs/sp-act-001/SAMPLE-ECONOMICS.md.
-- Held from member Production until the founder authorizes its release
-- (supabase/members-held-migrations.txt).
--
-- D5 (founder, verbatim): "Genuine members earn normally from sample creator
-- content. Sample creators may accumulate simulated creator earnings.
-- Controlled synthetic fan rewards and settlement testing must use the
-- existing economic engine while remaining isolated from genuine members'
-- settlement calculations and organic traction metrics."
--
-- No rate, cap, split, threshold, goal, rule version or configuration is
-- changed or added here. The economic engine (sim.split, the point rules, the
-- loyalty configuration, sim.settlement_candidates, sim.close_month_consolidated,
-- creator qualification) is not replaced; nothing here writes a genuine
-- member's ledger entry or settlement.
--
--   R3.1 Simulated creator earnings for sample creators, through the existing
--        engine: content advertising revenue for a sample creator splits by
--        sim.split as for anyone (40% creator, locked until qualified), and
--        ops.sample_creator_earnings_refresh runs the existing creator
--        qualification check and release for a sample creator (who never
--        signs in, so app_my_progress never runs for them); the founder's
--        own decision (app_founder_decide_qualification) and settle
--        (app_founder_settle_eligible) are unchanged. Qualification counts
--        only genuine, eligible members (sim.goal_values), so a sample
--        creator qualifies on genuine members' behaviour alone.
--   R3.2 ops.synthetic_settlement_rehearsal: synthetic fans (ops.synthetic_accounts)
--        follow, Clique, save and read sample creators through the real award
--        engine (the reading qualification trigger and sim.capture), receive
--        controlled loyalty rewards inside a past month under the loyalty
--        configuration in force, sample creators receive simulated content
--        revenue, and the month closes through sim.close_month_consolidated.
--        Everything runs inside a subtransaction that is ALWAYS rolled back:
--        only the report is kept (ops.sample_economics_runs). A synthetic
--        account can never be committed (a deferred constraint trigger
--        refuses the commit), so no synthetic fan ever enters the genuine fan
--        pool, any genuine settlement, any member's view or any metric.
--   R3.3 Three reporting classes, decided at query time by
--        analytics.reporting_class(actor, creator):
--          1 genuine creator ecosystem (a genuine member with a genuine creator);
--          2 genuine members with sample creators (real behaviour on seeded content);
--          3 synthetic or controlled (a synthetic account on either side, a
--            sample account as the actor, a test account, the official account).
--        analytics.class_for (the event stream's data_class) answers
--        'simulated' for managed accounts. ops.connections (the North Star,
--        activation, retention, acquisition cohorts, the connection
--        overview, creator insights) leaves sample creators and synthetic
--        accounts out exactly as it leaves the official account out, so every
--        organic figure built on it is class 1 (with test pairs still
--        flagged). The founder overview and activation leave sample creators
--        out of every organic figure and report class 2 apart. Creator
--        insights are computed once (ops.creator_insights) for the member's
--        own (app_creator_insights, unchanged answer) and for the founder's
--        view of each sample creator (app_founder_sample_creators, marked
--        simulated). The founder sees every engagement fact, point and
--        settled value by class (app_founder_reporting_classes) with the
--        class 3 isolation check.
--   R3.4 Activation and retention measures (ASSESSMENT section 11), as SQL
--        views in analytics over the R1.8 registration funnel and the member
--        records, each for class 1, class 2 and in total, read by the founder
--        through app_founder_activation_measures. Views outside social never
--        read a social table (check 005): the ones that need social data read
--        it through owner-only functions.
--
-- Forward compatible (docs/RELEASE-GOVERNANCE.md rule 2): adds objects and
-- three founder functions; replaces ops.connections, analytics.class_for,
-- public.app_founder_overview, public.app_founder_activation and
-- public.app_creator_insights with the same signatures and answer shapes
-- (the founder overview and activation gain keys). Rollback (staging only):
-- scripts/db/staging-rollback-sample-economics.sql.

-- ---------------------------------------------------------------------------
-- 1. Synthetic accounts: they exist only inside a rolled-back rehearsal.

create table ops.synthetic_accounts (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  run_label   text not null check (char_length(run_label) between 1 and 100 and strpos(run_label, '@') = 0),
  created_at  timestamptz not null default pg_catalog.now()
);
comment on table ops.synthetic_accounts is 'SP-ACT-001 R3.2 (20270122000000): synthetic fan accounts of a settlement rehearsal. Written only inside ops.synthetic_settlement_rehearsal, which always rolls back; a committed row is refused (synthetic_accounts_never_committed), so this table is always empty outside a running rehearsal.';
alter table ops.synthetic_accounts enable row level security;
revoke all on table ops.synthetic_accounts from public, anon, authenticated, service_role;

create function ops.synthetic_never_committed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'synthetic_account_not_committable' using errcode = 'P0001',
    detail = 'Synthetic accounts exist only inside a rolled-back settlement rehearsal (ops.synthetic_settlement_rehearsal).';
end;
$$;
comment on function ops.synthetic_never_committed() is 'Deferred: refuses to commit any synthetic account (20270122000000). A rehearsal rolls its subtransaction back, which discards the pending check.';
revoke all on function ops.synthetic_never_committed() from public, anon, authenticated, service_role;
create constraint trigger synthetic_accounts_never_committed
after insert on ops.synthetic_accounts
deferrable initially deferred
for each row execute function ops.synthetic_never_committed();

create function ops.is_synthetic(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (select 1 from ops.synthetic_accounts s where s.user_id = p_user);
$$;
comment on function ops.is_synthetic(uuid) is 'Whether an account is a synthetic fan of a running rehearsal (20270122000000). Server use only.';
revoke all on function ops.is_synthetic(uuid) from public, anon, authenticated, service_role;

create function ops.is_managed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ops.is_sample(p_user) or ops.is_synthetic(p_user);
$$;
comment on function ops.is_managed(uuid) is 'Whether an account is managed by Splitpost for simulation: a sample creator (retired or not) or a synthetic fan (20270122000000). Organic figures leave these out. Server use only.';
revoke all on function ops.is_managed(uuid) from public, anon, authenticated, service_role;

-- Every earnings refresh and rehearsal, with the actor, the reason and the report (counts, cents and topics only). Append-only.
create table ops.sample_economics_runs (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default pg_catalog.now(),
  kind         text not null check (kind in ('earnings_refresh', 'rehearsal')),
  actor        text not null check (char_length(actor) between 1 and 100 and strpos(actor, '@') = 0),
  user_id      uuid,
  reason       text not null check (char_length(reason) between 1 and 500 and strpos(reason, '@') = 0),
  report       jsonb not null default '{}'::jsonb
);
comment on table ops.sample_economics_runs is 'SP-ACT-001 R3.1 and R3.2 (20270122000000): each sample creator earnings refresh and each settlement rehearsal, with the actor label, the reason and its report. Append-only.';
alter table ops.sample_economics_runs enable row level security;
revoke all on table ops.sample_economics_runs from public, anon, authenticated, service_role;
create trigger sample_economics_runs_no_update
before update or delete on ops.sample_economics_runs
for each row execute function ops.history_append_only();
create trigger sample_economics_runs_no_truncate
before truncate on ops.sample_economics_runs
for each statement execute function ops.history_append_only();

-- ---------------------------------------------------------------------------
-- 2. Reporting classes.

-- The event stream's data class (20261130000000), with managed accounts as 'simulated'.
create or replace function analytics.class_for(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
           -- SP-ACT-001 (20270122000000): sample creators and synthetic fans are simulated accounts.
           when ops.is_managed(p_user) then 'simulated'
           else case (select a.cohort from ops.member_access a where a.user_id = p_user)
                  when 'tester' then 'test'
                  when 'founder' then 'founder'
                  else 'actual'
                end
         end;
$$;
revoke all on function analytics.class_for(uuid) from public, anon, authenticated;

-- 1: genuine creator ecosystem; 2: genuine members with sample creators; 3: synthetic or controlled.
create function analytics.reporting_class(p_actor uuid, p_creator uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select (case
    when ops.is_synthetic(p_actor) or ops.is_synthetic(p_creator) or ops.is_sample(p_actor)
         or social.is_official(p_actor) or social.is_official(p_creator)
         or exists (select 1 from ops.member_access a where a.user_id in (p_actor, p_creator) and a.cohort = 'tester') then 3
    when ops.is_sample(p_creator) then 2
    else 1
  end)::smallint;
$$;
comment on function analytics.reporting_class(uuid, uuid) is 'SP-ACT-001 R3.3 (20270122000000): the reporting class of an action by p_actor toward p_creator. 1 genuine creator ecosystem; 2 genuine members with Splitpost-managed sample creators; 3 synthetic or controlled (a synthetic fan on either side, a sample account acting, a test account, the official account). Decided at query time. Server use only.';
revoke all on function analytics.reporting_class(uuid, uuid) from public, anon, authenticated, service_role;

create function analytics.class_name(p_class smallint)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_class when 1 then 'genuine_creator_ecosystem' when 2 then 'genuine_members_with_sample_creators'
                      when 3 then 'synthetic_or_controlled' when 0 then 'total' end;
$$;
revoke all on function analytics.class_name(smallint) from public, anon, authenticated, service_role;

-- North Star pairs in [p_from, p_to) with their class: ops.connections' acts and pairs (20261225000000), the official
-- account left out as there, sample creators and synthetic accounts kept and classed.
create function analytics.connection_pairs(p_from timestamptz, p_to timestamptz)
returns table (consumer uuid, creator uuid, test boolean, founder_dependent boolean, reporting_class smallint)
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
      and not social.is_official(a.consumer) and not social.is_official(a.creator)
      and exists (select 1 from social.follows f where f.follower_id = a.consumer and f.creator_id = a.creator and f.followed_at <= a.at)
      and not exists (select 1 from social.blocks b where (b.blocker_id = a.consumer and b.blocked_id = a.creator)
                                                      or (b.blocker_id = a.creator and b.blocked_id = a.consumer))
  )
  select p.consumer, p.creator,
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester'),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder'),
         analytics.reporting_class(p.consumer, p.creator)
  from pairs p;
$$;
comment on function analytics.connection_pairs(timestamptz, timestamptz) is 'SP-ACT-001 R3.3 (20270122000000): the North Star pairs of ops.connections with sample creators and synthetic accounts kept, each with its reporting class. Server use only.';
revoke all on function analytics.connection_pairs(timestamptz, timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The North Star stays organic: its 20261225000000 definition, with sample
--    creators and synthetic accounts left out exactly as the official account.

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
      -- Nor (20270122000000) a Splitpost-managed sample creator or a synthetic fan: class 2 and 3 are reported apart.
      and not ops.is_managed(a.consumer) and not ops.is_managed(a.creator)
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

-- ---------------------------------------------------------------------------
-- 4. Engagement facts by class (owner only), and the class 2 view per sample creator.

-- Every engagement fact of an account toward a creator, with its reporting class. Points facts carry the points
-- (legacy entries other than settlement bookkeeping, and every loyalty entry, so reversals net out); settled value
-- carries the cents each settled award was allocated.
create function analytics.engagement_fact_rows()
returns table (fact text, actor_id uuid, creator_id uuid, occurred_at timestamptz, points bigint, reporting_class smallint)
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select 'follow'::text as fact, e.follower_id as actor_id, e.creator_id, e.occurred_at, null::bigint as points
    from social.follow_events e where e.action = 'followed'
    union all
    select 'clique_join', c.fan_id, c.creator_id, c.added_at, null from social.clique_members c
    union all
    select 'qualified_view', q.member_id, q.author_id, q.qualified_at, null from sim.reading_qualifications q
    union all
    select 'post_open', o.viewer_id, s.author_id, o.opened_at, null from social.post_opens o join social.posts s on s.id = o.post_id
    union all
    select 'like', l.user_id, s.author_id, l.created_at, null from social.likes l join social.posts s on s.id = l.post_id
    union all
    select 'comment', c.author_id, s.author_id, c.created_at, null from social.comments c join social.posts s on s.id = c.post_id
    where c.deleted_at is null
    union all
    select 'save', v.member_id, s.author_id, v.saved_at, null from social.saves v join social.posts s on s.id = v.post_id
    union all
    select 'repost', r.reposter_id, s.author_id, r.created_at, null from social.reposts r join social.posts s on s.id = r.post_id
    union all
    select 'share', h.member_id, s.author_id, h.created_at, null from social.shares h join social.posts s on s.id = h.post_id
    union all
    select 'legacy_points', l.member_id, l.creator_id, l.created_at, l.points::bigint from sim.points_ledger l where l.status <> 'settled'
    union all
    select 'loyalty_points', l.member_id, l.creator_id, l.created_at, l.points::bigint from sim.loyalty_ledger l
    union all
    select 'settled_value_cents', e.member_id, coalesce(pl.creator_id, ll.creator_id), st.closed_at, e.value_cents
    from sim.settlement_entries e
    join sim.settlements st on st.id = e.settlement_id
    left join sim.points_ledger pl on e.ledger = 'legacy' and pl.id = e.entry_id
    left join sim.loyalty_ledger ll on e.ledger = 'loyalty' and ll.id = e.entry_id
  )
  select f.fact, f.actor_id, f.creator_id, f.occurred_at, f.points, analytics.reporting_class(f.actor_id, f.creator_id)
  from f
  where f.actor_id is not null and f.creator_id is not null and f.actor_id <> f.creator_id;
$$;
comment on function analytics.engagement_fact_rows() is 'SP-ACT-001 R3.3 (20270122000000): every follow, Clique join, qualified view, post open, like, comment, save, repost, share, points entry and settled value of an account toward a creator, with its reporting class. Owner only.';
revoke all on function analytics.engagement_fact_rows() from public, anon, authenticated, service_role;

create view analytics.engagement_facts as
  select f.fact, f.actor_id, f.creator_id, f.occurred_at, f.points, f.reporting_class from analytics.engagement_fact_rows() f;
comment on view analytics.engagement_facts is 'SP-ACT-001 R3.3 (20270122000000): every engagement fact with its reporting class (1 genuine creator ecosystem, 2 genuine members with sample creators, 3 synthetic or controlled). Owner only; the founder reads it through app_founder_reporting_classes.';
revoke all on table analytics.engagement_facts from public, anon, authenticated, service_role;

-- Class 2: genuine members' behaviour with each sample creator.
create view analytics.sample_creator_engagement as
  select m.user_id as creator_id, m.topic, m.retired_at,
         count(*) filter (where f.fact = 'follow') as follows,
         count(*) filter (where f.fact = 'clique_join') as clique_joins,
         count(*) filter (where f.fact = 'qualified_view') as qualified_views,
         count(*) filter (where f.fact = 'post_open') as post_opens,
         count(*) filter (where f.fact = 'like') as likes,
         count(*) filter (where f.fact = 'comment') as comments,
         count(*) filter (where f.fact = 'save') as saves,
         count(*) filter (where f.fact = 'repost') as reposts,
         count(*) filter (where f.fact = 'share') as shares,
         coalesce(sum(f.points) filter (where f.fact = 'legacy_points'), 0) as legacy_points_to_members,
         coalesce(sum(f.points) filter (where f.fact = 'loyalty_points'), 0) as loyalty_points_to_members,
         coalesce(sum(f.points) filter (where f.fact = 'settled_value_cents'), 0) as settled_value_cents_to_members,
         count(distinct f.actor_id) filter (where f.fact not in ('legacy_points', 'loyalty_points', 'settled_value_cents')) as members_engaged
  from ops.managed_accounts m
  left join analytics.engagement_facts f on f.creator_id = m.user_id and f.reporting_class = 2
  where m.kind = 'sample_creator'
  group by m.user_id, m.topic, m.retired_at;
comment on view analytics.sample_creator_engagement is 'SP-ACT-001 R3.3 (20270122000000): class 2 per sample creator: genuine members'' follows, Clique joins, qualified views, opens, likes, comments, saves, reposts, shares, the points they earned on its content and the value settled for them. Owner only.';
revoke all on table analytics.sample_creator_engagement from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Creator insights, computed once: the member's own (app_creator_insights,
--    unchanged answer) and the founder's view of a sample creator.

-- The 20261214000000 definition of app_creator_insights for any creator. Connections: the North Star pairs where
-- they are the creator (a synthetic fan never counts; a genuine creator's pairs are the same as before: sample
-- accounts never act and synthetic accounts are never committed).
create function ops.creator_insights(p_creator uuid, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := p_creator;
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
      'connections_this_week', (select count(*) from analytics.connection_pairs(v_week, pg_catalog.now()) c
                                where c.creator = v_uid and not ops.is_synthetic(c.consumer)),
      'connections_last_week', (select count(*) from analytics.connection_pairs(ops.week_start(pg_catalog.now(), -1), v_week) c
                                where c.creator = v_uid and not ops.is_synthetic(c.consumer))),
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
comment on function ops.creator_insights(uuid, integer) is 'Creator intelligence (Attention, Retention, Money) for one creator, as app_creator_insights answers its member (20261214000000), computed once for the member''s own view and the founder''s view of a sample creator (20270122000000). Server use only.';
revoke all on function ops.creator_insights(uuid, integer) from public, anon, authenticated, service_role;

create or replace function public.app_creator_insights(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- The member's own insights, computed by ops.creator_insights (20270122000000; the same answer as 20261214000000).
  return ops.creator_insights(v_uid, p_days);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The founder overview and activation: organic figures leave sample
--    creators and synthetic accounts out (class 1); class 2 is reported apart.

-- Class 2 figures for the founder overview (counts only).
create function ops.sample_overview_figures(p_week timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'kind', 'class_2',
    'definition', 'Genuine members'' behaviour with Splitpost-managed sample creators (SP-ACT-001 D5): real behaviour on seeded content, apart from every organic figure. Test accounts excluded.',
    'active', (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null),
    'retired', (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is not null),
    'posts_7d', (select count(*) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and ops.is_sample(s.author_id)),
    'follows_7d', (select count(*) from social.follow_events e where e.action = 'followed' and e.occurred_at > pg_catalog.now() - interval '7 days'
                   and analytics.reporting_class(e.follower_id, e.creator_id) = 2),
    'clique_joins_7d', (select count(*) from social.clique_members c where c.added_at > pg_catalog.now() - interval '7 days'
                        and analytics.reporting_class(c.fan_id, c.creator_id) = 2),
    'qualified_views_7d', (select count(*) from sim.reading_qualifications q where q.qualified_at > pg_catalog.now() - interval '7 days'
                           and analytics.reporting_class(q.member_id, q.author_id) = 2),
    'members_engaging_7d', (select count(distinct f.actor_id) from analytics.engagement_facts f
                            where f.reporting_class = 2 and f.occurred_at > pg_catalog.now() - interval '7 days'
                              and f.fact not in ('legacy_points', 'loyalty_points', 'settled_value_cents')),
    'connections_this_week', (select count(*) from analytics.connection_pairs(p_week, pg_catalog.now()) c where c.reporting_class = 2));
$$;
comment on function ops.sample_overview_figures(timestamptz) is 'SP-ACT-001 R3.3 (20270122000000): the founder overview''s class 2 block (genuine members with sample creators), counts only. Called by app_founder_overview.';
revoke all on function ops.sample_overview_figures(timestamptz) from public, anon, authenticated, service_role;

-- Class 3 isolation, for the founder: synthetic accounts and facts that involve them. Always 0 outside a rehearsal.
create function ops.synthetic_isolation_figures()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'kind', 'class_3',
    'definition', 'Synthetic fans exist only inside rolled-back settlement rehearsals (ops.synthetic_settlement_rehearsal); a committed synthetic account is refused, so both counts are always 0.',
    'synthetic_accounts', (select count(*) from ops.synthetic_accounts),
    'facts_with_synthetic_accounts', (select count(*) from analytics.engagement_facts f where ops.is_synthetic(f.actor_id) or ops.is_synthetic(f.creator_id)),
    'rehearsals', (select count(*) from ops.sample_economics_runs r where r.kind = 'rehearsal'));
$$;
comment on function ops.synthetic_isolation_figures() is 'SP-ACT-001 R3.2 and R3.3 (20270122000000): the class 3 isolation check (synthetic accounts and facts involving them, always 0 outside a rehearsal) and the number of rehearsals run. Counts only.';
revoke all on function ops.synthetic_isolation_figures() from public, anon, authenticated, service_role;

-- The founder overview: its 20261225000000 definition with sample creators and synthetic accounts left out of every
-- organic figure (as the official account), and class 2 and class 3 reported apart.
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
      'definition', 'Unique (consumer, creator) pairs; the consumer follows the creator and makes a meaningful comment, save, repost, share or post open on their content in the Monday to Sunday week (Toronto). Test accounts, the official Splitpost account, Splitpost-managed sample creators and synthetic accounts excluded (sample creators: sample_creators below); 8-second in-feed dwell not yet measured (undercounts).',
      'weeks', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'week_start', ops.week_start(pg_catalog.now(), -w),
                  'connections', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where not c.test),
                  'founder_dependent', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where not c.test and c.founder_dependent),
                  'test', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where c.test))
                order by w desc) from pg_catalog.generate_series(0, 7) w)),
    'members', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'active_members', (select count(*) from ops.member_access a where a.status = 'active' and a.cohort <> 'tester'),
      'test_members', (select count(*) from ops.member_access a where a.status = 'active' and a.cohort = 'tester' and not ops.is_managed(a.user_id)),
      'registrations_this_week', (select count(*) from ops.registrations r where r.claimed_at >= v_week),
      'registration_cap', (select s.total_cap from ops.registration_settings s where s.id),
      'registration_paused', (select s.paused from ops.registration_settings s where s.id),
      'by_referral', (select count(*) from ops.registrations r where r.kind = 'referral'),
      -- Consumer activation (6.2): within 7 days of registering, a follow and a qualifying meaningful activity.
      'activation_eligible', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days'
                                  and not social.is_official(f.creator_id) and not ops.is_managed(f.creator_id))
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id)),
      'retained', (select count(distinct c.consumer) from ops.connections(v_week, pg_catalog.now()) c
                   where not c.test and c.consumer in (select c2.consumer from ops.connections(ops.week_start(pg_catalog.now(), -1), v_week) c2))),
    'discovery', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'searches_7d', coalesce((select sum(m.searches) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'searches_with_results_7d', coalesce((select sum(m.with_results) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'follows_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and not ops.is_managed(e.creator_id) and not ops.is_managed(e.follower_id) and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_search_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and not ops.is_managed(e.creator_id) and not ops.is_managed(e.follower_id) and e.source = 'search' and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_discover_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and not ops.is_managed(e.creator_id) and not ops.is_managed(e.follower_id) and e.source = 'discover' and e.occurred_at > pg_catalog.now() - interval '7 days')),
    'content', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'posts_7d', (select count(*) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and not social.is_official(s.author_id) and not ops.is_managed(s.author_id)),
      'creators_posting_7d', (select count(distinct s.author_id) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and not social.is_official(s.author_id) and not ops.is_managed(s.author_id)),
      'meaningful_comments_7d', (select count(*) from social.comments c join social.posts s on s.id = c.post_id where c.deleted_at is null and not social.is_official(s.author_id) and not ops.is_managed(s.author_id) and not ops.is_managed(c.author_id) and c.created_at > pg_catalog.now() - interval '7 days' and social.meaningful_comment(c.body))),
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
    -- SP-ACT-001 (20270122000000): genuine members with sample creators (class 2), and the synthetic isolation check (class 3).
    'sample_creators', ops.sample_overview_figures(v_week),
    'synthetic', ops.synthetic_isolation_figures(),
    'operations', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'external_access_approved', coalesce((select s.external_access_approved from ops.member_launch_settings s where s.id), false)));
end;
$$;
comment on function public.app_founder_overview() is 'Founder: ecosystem intelligence. The North Star by week with its founder-dependent share and test data apart, and acquisition, activation, retention, discovery, content, rewards (simulated), advertising, governance and operations indicators, each labelled, and the official account apart (excluded from every organic figure). Since 20270122000000 Splitpost-managed sample creators and synthetic accounts are also excluded from every organic figure; genuine members'' behaviour with sample creators is reported apart (sample_creators, class 2) with the synthetic isolation check (synthetic, class 3). Aggregates only.';
revoke all on function public.app_founder_overview() from public, anon;
grant execute on function public.app_founder_overview() to authenticated;

-- Class 2 consumer activation for the founder: the consumer definition counted on sample creators only.
create function ops.sample_activation_figures()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mem as (
    select a.user_id as id from ops.member_access a
    where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder')
      and not ops.is_managed(a.user_id)),
  meaningful as (
    select l.member_id, l.creator_id from sim.points_ledger l
    where l.reverses is null and l.action in ('meaningful_comment', 'save', 'repost') and l.creator_id is not null
      and l.creator_id <> l.member_id and sim.award_state(l.id) in ('recognized', 'approved', 'settled') and ops.is_sample(l.creator_id))
  select pg_catalog.jsonb_build_object(
    'kind', 'class_2',
    'definition', 'The consumer definition counted on Splitpost-managed sample creators only: follows at least three sample creators, has one in their Clique and has made at least one meaningful engagement with one. Not comparable with the organic consumer figure; reported apart (SP-ACT-001 D5).',
    'denominator', (select count(*) from mem),
    'activated', (select count(*) from mem m
                  where (select count(*) from social.follows f where f.follower_id = m.id and ops.is_sample(f.creator_id)) >= 3
                    and exists (select 1 from social.clique_members c where c.fan_id = m.id and c.removed_at is null and ops.is_sample(c.creator_id))
                    and exists (select 1 from meaningful g where g.member_id = m.id)),
    'following_any', (select count(*) from mem m where exists (select 1 from social.follows f where f.follower_id = m.id and ops.is_sample(f.creator_id))),
    'clique_any', (select count(*) from mem m where exists (select 1 from social.clique_members c where c.fan_id = m.id and c.removed_at is null and ops.is_sample(c.creator_id))));
$$;
comment on function ops.sample_activation_figures() is 'SP-ACT-001 R3.3 (20270122000000): the consumer activation definition counted on sample creators only (class 2), for app_founder_activation. Counts only.';
revoke all on function ops.sample_activation_figures() from public, anon, authenticated, service_role;

-- Activation: its 20261225000000 definition, where follows, Cliques and engagement with sample creators (and synthetic
-- accounts) never count toward the organic figures, and class 2 is reported apart.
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
      and l.creator_id <> l.member_id and sim.award_state(l.id) in ('recognized', 'approved', 'settled')
      and not ops.is_managed(l.creator_id))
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
      'definition', 'Intentionally follows at least three creators, has at least one creator in their Clique and has completed at least one meaningful engagement (the official account and Splitpost-managed sample creators never count; see consumer_with_sample_creators)',
      'denominator_definition', 'Active pilot members, testers and the founder excluded',
      'denominator', (select count(*) from mem),
      'activated', (select count(*) from mem m
                    where (select count(*) from social.follows f where f.follower_id = m.id and not social.is_official(f.creator_id) and not ops.is_managed(f.creator_id)) >= 3
                      and exists (select 1 from social.clique_members c where c.fan_id = m.id and c.removed_at is null and not ops.is_managed(c.creator_id))
                      and exists (select 1 from meaningful g where g.member_id = m.id))),
    'consumer_previous', pg_catalog.jsonb_build_object(
      'definition', 'Previous metric (until 2026-12-26): within 7 days of registering, a follow and a qualifying connection',
      'denominator_definition', 'Registrations at least 7 days old',
      'denominator', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days'
                                  and not social.is_official(f.creator_id) and not ops.is_managed(f.creator_id))
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id))),
    -- SP-ACT-001 (20270122000000): the same consumer definition on sample creators only (class 2), apart.
    'consumer_with_sample_creators', ops.sample_activation_figures(),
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
comment on function public.app_founder_activation() is 'Founder: activation by the SP-PRG-001 definitions (effective 2026-11-26), with each definition, denominator and classification, and the previous consumer metric alongside until 2026-12-26. Follows of the official account never count; since 20270122000000 neither do follows, Cliques or engagement with Splitpost-managed sample creators, reported apart (consumer_with_sample_creators, class 2). Aggregates only.';

-- ---------------------------------------------------------------------------
-- 7. The founder's reporting classes and sample creators (founder only).

create function ops.reporting_classes_report(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select least(greatest(coalesce(p_days, 28), 1), 400) as days),
  facts as (
    select f.fact, f.reporting_class, count(*) as events, count(distinct f.actor_id) as accounts, sum(f.points) as amount
    from analytics.engagement_facts f, d
    where f.occurred_at >= pg_catalog.now() - pg_catalog.make_interval(days => d.days)
    group by f.fact, f.reporting_class)
  select pg_catalog.jsonb_build_object(
    'days', (select d.days from d),
    'classes', pg_catalog.jsonb_build_object('1', analytics.class_name(1::smallint), '2', analytics.class_name(2::smallint),
                                             '3', analytics.class_name(3::smallint)),
    'note', 'Classes are decided at query time from the actor and the creator: 1 a genuine member with a genuine creator; 2 a genuine member with a Splitpost-managed sample creator; 3 synthetic or controlled (a synthetic fan, a sample account acting, a test account, the official account). Points are net of reversals; settled value is simulated cents. Reward and settlement computation is never filtered by class.',
    'facts', coalesce((select pg_catalog.jsonb_object_agg(x.fact, x.by_class) from (
                select g.fact, pg_catalog.jsonb_object_agg(g.reporting_class::text, pg_catalog.jsonb_build_object(
                         'events', g.events, 'accounts', g.accounts, 'amount', g.amount)) as by_class
                from facts g group by g.fact) x), '{}'::jsonb),
    'connections_this_week', coalesce((select pg_catalog.jsonb_object_agg(x.c::text, x.n) from (
                select c.reporting_class as c, count(*) as n from analytics.connection_pairs(ops.week_start(pg_catalog.now()), pg_catalog.now()) c
                group by c.reporting_class) x), '{}'::jsonb),
    'class_3_isolation', ops.synthetic_isolation_figures());
$$;
comment on function ops.reporting_classes_report(integer) is 'SP-ACT-001 R3.3 (20270122000000): every engagement fact, net points and settled value over the last p_days days (1 to 400) by reporting class, this week''s North Star pairs by class, and the class 3 isolation check. Counts only. Called by app_founder_reporting_classes.';
revoke all on function ops.reporting_classes_report(integer) from public, anon, authenticated, service_role;

create function public.app_founder_reporting_classes(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.reporting_classes_report(p_days);
end;
$$;
comment on function public.app_founder_reporting_classes(integer) is 'Founder (SP-ACT-001 R3.3, 20270122000000): engagement, points and settled value by reporting class (genuine creator ecosystem; genuine members with sample creators; synthetic or controlled) and the class 3 isolation check. Aggregates only.';
revoke all on function public.app_founder_reporting_classes(integer) from public, anon;
grant execute on function public.app_founder_reporting_classes(integer) to authenticated;

create function ops.sample_creators_report(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'simulated', true,
    'note', 'Splitpost-managed fictional accounts (D12). Their earnings are simulated, have no monetary value and cannot be redeemed. Engagement is genuine members'' behaviour (class 2).',
    'creators', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'user_id', m.user_id, 'topic', m.topic, 'username', p.username, 'display_name', p.display_name,
        'retired_at', m.retired_at, 'publishing_paused', m.publishing_paused,
        'engagement', (select pg_catalog.to_jsonb(e) - 'creator_id' - 'topic' - 'retired_at' from analytics.sample_creator_engagement e where e.creator_id = m.user_id),
        'insights', ops.creator_insights(m.user_id, p_days),
        'qualification', sim.qualification_status(m.user_id, 'creator'),
        'goal_steps', sim.goal_steps(m.user_id, 'creator'),
        'earnings', sim.earnings_summary(m.user_id) -> 'creator')
      order by m.retired_at nulls first, m.topic)
      from ops.managed_accounts m left join public.profiles p on p.id = m.user_id
      where m.kind = 'sample_creator'), '[]'::jsonb));
$$;
comment on function ops.sample_creators_report(integer) is 'SP-ACT-001 R3.1 and R3.3 (20270122000000): each sample creator with genuine members'' engagement (class 2), its creator insights, creator qualification status and simulated earnings by state. Called by app_founder_sample_creators.';
revoke all on function ops.sample_creators_report(integer) from public, anon, authenticated, service_role;

create function public.app_founder_sample_creators(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.sample_creators_report(p_days);
end;
$$;
comment on function public.app_founder_sample_creators(integer) is 'Founder (SP-ACT-001 R3.1, R3.3, 20270122000000): each Splitpost-managed sample creator with genuine members'' engagement, its creator insights, qualification and simulated earnings, marked simulated. Aggregates and the sample accounts'' own labels only.';
revoke all on function public.app_founder_sample_creators(integer) from public, anon;
grant execute on function public.app_founder_sample_creators(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. R3.1: simulated creator earnings for sample creators, through the existing engine.

-- Runs the existing creator qualification check and release for a sample creator (who never signs in, so
-- app_my_progress never does it for them), and records the result. Changes no goal, rule or amount.
create function ops.sample_creator_earnings_refresh(p_actor text, p_user uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_met boolean;
  v_report jsonb;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if p_user is null or not exists (select 1 from ops.managed_accounts m where m.user_id = p_user and m.kind = 'sample_creator') then
    raise exception 'refused: not a sample creator';
  end if;
  v_met := sim.check_qualification(p_user, 'creator');
  perform sim.release_qualified(p_user);
  v_report := pg_catalog.jsonb_build_object(
    'simulated', true,
    'goals_met', v_met,
    'qualification', sim.qualification_status(p_user, 'creator'),
    'goal_steps', sim.goal_steps(p_user, 'creator'),
    'earnings', sim.earnings_summary(p_user) -> 'creator');
  insert into ops.sample_economics_runs (kind, actor, user_id, reason, report)
  values ('earnings_refresh', p_actor, p_user, pg_catalog.btrim(p_reason), v_report);
  return v_report;
end;
$$;
comment on function ops.sample_creator_earnings_refresh(text, uuid, text) is 'SP-ACT-001 R3.1 (20270122000000), owner only: runs the existing creator qualification check (sim.check_qualification) and release (sim.release_qualified) for a sample creator, as app_my_progress does for a member, and records it. The founder''s decision and settle are unchanged. Simulated; no goal, rule or amount changes.';
revoke all on function ops.sample_creator_earnings_refresh(text, uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. R3.2: the settlement rehearsal. Always rolled back; only the report is kept.

create function ops.synthetic_settlement_rehearsal(p_actor text, p_reason text, p_fans integer default 3, p_month date default null,
                                                   p_revenue_cents bigint default 10000)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_month date;
  v_cutoff timestamptz;
  v_at timestamptz;
  v_creators uuid[];
  v_fans uuid[] := '{}';
  v_fan uuid;
  v_c uuid;
  v_first uuid;
  v_first_at timestamptz;
  v_last uuid;
  v_last_at timestamptz;
  v_cfg sim.loyalty_configs;
  v_aw bigint;
  v_close record;
  v_report jsonb;
  v_run bigint;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); rehearsals run on staging and test databases only';
  end if;
  if p_fans is null or p_fans not between 1 and 50 then
    raise exception 'refused: give 1 to 50 synthetic fans';
  end if;
  if p_revenue_cents is null or p_revenue_cents not between 0 and 100000000 then
    raise exception 'refused: give simulated revenue per sample creator between 0 and 100000000 cents';
  end if;
  v_month := pg_catalog.date_trunc('month', coalesce(p_month,
               (pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto') - interval '1 month')::date))::date;
  v_cutoff := sim.settlement_cutoff(v_month);
  if pg_catalog.now() < v_cutoff then
    raise exception 'refused: % is not over (its cutoff is %)', v_month, v_cutoff;
  end if;
  if exists (select 1 from sim.settlements s where s.month = v_month) then
    raise exception 'refused: % is already closed; name an unclosed past month', v_month;
  end if;
  v_creators := array(select m.user_id from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null order by m.topic);
  if pg_catalog.cardinality(v_creators) = 0 then
    raise exception 'refused: no active sample creator to rehearse with';
  end if;
  if exists (select 1 from ops.synthetic_accounts) then
    raise exception 'refused: synthetic accounts exist outside a rehearsal';
  end if;
  -- Controlled rewards fall ten days before the cutoff, inside the month.
  v_at := v_cutoff - interval '10 days';

  begin
    -- 1. Synthetic fans: confirmed accounts, test cohort, the current documents accepted (all inside the rehearsal).
    for i in 1 .. p_fans loop
      v_fan := pg_catalog.gen_random_uuid();
      insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      values (v_fan, 'synthetic-' || pg_catalog.replace(v_fan::text, '-', '') || '@rehearsal.invalid', pg_catalog.now(), '{}'::jsonb);
      insert into ops.synthetic_accounts (user_id, run_label) values (v_fan, 'rehearsal');
      perform ops.grant_member_access(v_fan, 'tester', 'synthetic-rehearsal', null, 'SP-ACT-001 R3.2 rehearsal (rolled back)');
      insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
      select v_fan, r.document, r.version, 'synthetic-rehearsal', pg_catalog.now(), 'in_app' from ops.policy_requirements r
      on conflict do nothing;
      v_fans := v_fans || v_fan;
    end loop;

    -- 2. The award engine, at its own time: each fan follows and Cliques every active sample creator from before its
    --    first post, saves its latest post (sim.capture) and reads it (the reading qualification trigger awards it).
    foreach v_c in array v_creators loop
      v_first := null; v_first_at := null; v_last := null; v_last_at := null;
      select s.id, s.created_at into v_first, v_first_at from social.posts s
      where s.author_id = v_c and s.deleted_at is null order by s.created_at, s.id limit 1;
      select s.id, s.created_at into v_last, v_last_at from social.posts s
      where s.author_id = v_c and s.deleted_at is null order by s.created_at desc, s.id desc limit 1;
      foreach v_fan in array v_fans loop
        insert into social.follows (follower_id, creator_id, followed_at)
        values (v_fan, v_c, coalesce(v_first_at, pg_catalog.now()) - interval '2 days') on conflict do nothing;
        insert into social.follow_events (follower_id, creator_id, action, occurred_at)
        values (v_fan, v_c, 'followed', coalesce(v_first_at, pg_catalog.now()) - interval '2 days');
        insert into social.clique_members (fan_id, creator_id, added_at)
        values (v_fan, v_c, coalesce(v_first_at, pg_catalog.now()) - interval '1 day');
        if v_last is not null then
          insert into social.saves (member_id, post_id) values (v_fan, v_last) on conflict do nothing;
          insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version,
                                                  required_ms, visible_ms, qualified_at)
          values (v_fan, v_last, v_c, 'text', 'reading', pg_catalog.gen_random_uuid(), (sim.reading_rules_current()).version,
                  3000, 3000, least(pg_catalog.now(), v_last_at + interval '1 hour'))
          on conflict do nothing;
        end if;
      end loop;
    end loop;

    v_report := pg_catalog.jsonb_build_object(
      'award_engine', pg_catalog.jsonb_build_object(
        'clique_loyalty_on', ops.feature_on('clique_loyalty'),
        'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
        'qualified_views', (select count(*) from sim.reading_qualifications q where q.member_id = any (v_fans)),
        'loyalty_outcomes', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                               select coalesce(a.reason, a.outcome) as k, count(*) as n from sim.loyalty_awards a
                               where a.member_id = any (v_fans) group by 1) x), '{}'::jsonb),
        'loyalty_points', coalesce((select sum(l.points) from sim.loyalty_ledger l where l.member_id = any (v_fans)), 0),
        'legacy_points', coalesce((select sum(l.points) from sim.points_ledger l where l.member_id = any (v_fans)), 0),
        'sample_creator_consumer_points', (select count(*) from sim.points_ledger l where l.member_id = any (v_creators))
                                          + (select count(*) from sim.loyalty_ledger l where l.member_id = any (v_creators))));

    -- 3. Controlled synthetic fan rewards inside the month, under the loyalty configuration in force (its base
    --    points, unchanged), on each sample creator's first post; and simulated content revenue for each sample creator.
    v_cfg := sim.loyalty_config_current();
    foreach v_c in array v_creators loop
      v_first := null;
      select s.id into v_first from social.posts s where s.author_id = v_c and s.deleted_at is null order by s.created_at, s.id limit 1;
      if v_first is not null and v_cfg.base_points > 0 then
        foreach v_fan in array v_fans loop
          v_aw := null;
          insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points,
                                          config_version, integrity_class)
          values (v_fan, v_first, v_first, v_c, v_at, 'issued', v_cfg.base_points, v_cfg.version, 'legitimate_high_volume')
          on conflict (member_id, canonical_post_id) do nothing
          returning id into v_aw;
          if v_aw is not null then
            insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, created_at)
            values (v_fan, v_aw, 'base', 'recognized', v_cfg.base_points, v_cfg.version, 'loyalty:rehearsal:' || v_aw, v_c, v_first, v_at);
          end if;
        end loop;
      end if;
      if p_revenue_cents > 0 then
        insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
        values (v_month, 'content_ad', v_c, p_revenue_cents, 'SP-ACT-001 R3.2 rehearsal (rolled back)', 'rehearsal');
      end if;
    end loop;

    -- 4. The settlement engine: the month closes under the consolidated rules.
    select * into v_close from sim.close_month_consolidated(v_month, 'rehearsal');

    v_report := v_report || pg_catalog.jsonb_build_object(
      'settlement', pg_catalog.jsonb_build_object(
        'rules', 'consolidated-v1',
        'pool_cents', v_close.pool_cents, 'points', v_close.points, 'members', v_close.members,
        'allocated_cents', v_close.allocated_cents,
        'reconciles', v_close.allocated_cents <= v_close.pool_cents,
        'synthetic_fans', (select pg_catalog.jsonb_build_object('members', count(*), 'points', coalesce(sum(l.points), 0),
                                                                'value_cents', coalesce(sum(l.value_cents), 0))
                           from sim.settlement_lines l where l.settlement_id = v_close.settlement_id and l.member_id = any (v_fans)),
        'genuine_members_inside_rehearsal', (select pg_catalog.jsonb_build_object('members', count(*), 'points', coalesce(sum(l.points), 0),
                                                                                  'value_cents', coalesce(sum(l.value_cents), 0))
                                             from sim.settlement_lines l where l.settlement_id = v_close.settlement_id
                                               and not (l.member_id = any (v_fans)))),
      'creator_earnings', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                               'topic', m.topic,
                               'revenue_cents', p_revenue_cents,
                               'creator_cents', (sim.split('content_ad', p_revenue_cents)).creator_cents,
                               'accumulated_cents', sim.earnings_summary(m.user_id) -> 'creator' -> 'accumulated_cents',
                               'qualification', sim.qualification_status(m.user_id, 'creator')) order by m.topic)
                             from ops.managed_accounts m where m.user_id = any (v_creators)), '[]'::jsonb));
    -- Always rolled back.
    raise exception 'rehearsal rolled back' using errcode = 'SPRH1';
  exception when sqlstate 'SPRH1' then
    null;
  end;

  v_report := pg_catalog.jsonb_build_object(
    'simulated', true,
    'rolled_back', true,
    'month', v_month,
    'cutoff', v_cutoff,
    'handover_recorded', sim.legacy_content_retired(),
    'synthetic_fans', p_fans,
    'sample_creators', pg_catalog.cardinality(v_creators),
    'note', 'Everything above happened inside a subtransaction that was rolled back: no synthetic account, award, revenue, settlement or metric change was kept (identity sequences may have advanced). Inside the rehearsal the synthetic fans share the open pool with genuine members; the real close never sees them.',
    'left_behind', pg_catalog.jsonb_build_object('synthetic_accounts', (select count(*) from ops.synthetic_accounts),
                                                 'settlement', exists (select 1 from sim.settlements s where s.month = v_month)))
              || coalesce(v_report, '{}'::jsonb);
  insert into ops.sample_economics_runs (kind, actor, user_id, reason, report)
  values ('rehearsal', p_actor, null, pg_catalog.btrim(p_reason), v_report)
  returning id into v_run;
  return v_report || pg_catalog.jsonb_build_object('run_id', v_run);
end;
$$;
comment on function ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint) is 'SP-ACT-001 R3.2 (20270122000000), owner only, staging and test databases: synthetic fans follow, Clique, save and read active sample creators through the real award engine, receive controlled loyalty rewards in a past unclosed month under the configuration in force, sample creators receive simulated content revenue, and the month closes through sim.close_month_consolidated. Always rolled back; only the report is kept (ops.sample_economics_runs). Changes no rule, rate, cap, split or threshold.';
revoke all on function ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10. R3.4: activation and retention measures (ASSESSMENT section 11), SQL views.

-- One row per genuine member and class (1 genuine creators, 2 sample creators, 0 total = classes 1 and 2): when they
-- joined and their first follow, view, qualified view, Clique join and points toward creators of that class, and the
-- section 11 flags. Genuine members: pilot members other than testers and the founder, never a managed or the
-- official account. Joined: the claim of their registration, else the membership grant.
create function analytics.activation_member_rows()
returns table (user_id uuid, cohort text, joined_at timestamptz, link_id uuid, registration_kind text, class_id smallint, class_name text,
               first_follow_at timestamptz, first_view_at timestamptz, first_qualified_view_at timestamptz, first_clique_at timestamptz,
               first_points_at timestamptz, first_post_at timestamptz, minutes_to_first_view numeric,
               mature_7d boolean, mature_14d boolean, mature_28d boolean,
               activated_7d boolean, clique_14d boolean, first_points_7d boolean,
               returned_week1 boolean, active_week2 boolean, active_week4 boolean, posted_14d boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with mem as (
    select a.user_id, a.cohort, coalesce(r.claimed_at, a.granted_at) as joined_at, r.link_id, r.kind as registration_kind
    from ops.member_access a left join ops.registrations r on r.user_id = a.user_id
    where a.cohort not in ('tester', 'founder') and not ops.is_managed(a.user_id) and not social.is_official(a.user_id)),
  acts as (
    select f.actor_id as user_id, f.fact, f.occurred_at, f.points, f.reporting_class
    from analytics.engagement_fact_rows() f
    where f.fact <> 'settled_value_cents' and f.actor_id in (select m.user_id from mem m)
    union all
    select v.viewer_id, 'post_view', v.viewed_at, null, analytics.reporting_class(v.viewer_id, s.author_id)
    from social.post_views v join social.posts s on s.id = v.post_id
    where v.viewer_id <> s.author_id and v.viewer_id in (select m.user_id from mem m)),
  classes as (select x.class_id::smallint as class_id from (values (1), (2), (0)) x(class_id)),
  per as (
    select m.user_id, c.class_id,
           min(a.occurred_at) filter (where a.fact = 'follow') as first_follow_at,
           min(a.occurred_at) filter (where a.fact in ('post_view', 'post_open', 'qualified_view')) as first_view_at,
           min(a.occurred_at) filter (where a.fact = 'qualified_view') as first_qualified_view_at,
           min(a.occurred_at) filter (where a.fact = 'clique_join') as first_clique_at,
           min(a.occurred_at) filter (where a.fact in ('legacy_points', 'loyalty_points') and a.points > 0) as first_points_at,
           coalesce(bool_or(a.fact not in ('legacy_points', 'loyalty_points')
                            and (a.occurred_at at time zone 'America/Toronto')::date
                                between (m.joined_at at time zone 'America/Toronto')::date + 1 and (m.joined_at at time zone 'America/Toronto')::date + 6), false) as returned_week1,
           coalesce(bool_or(a.fact not in ('legacy_points', 'loyalty_points')
                            and (a.occurred_at at time zone 'America/Toronto')::date
                                between (m.joined_at at time zone 'America/Toronto')::date + 7 and (m.joined_at at time zone 'America/Toronto')::date + 13), false) as active_week2,
           coalesce(bool_or(a.fact not in ('legacy_points', 'loyalty_points')
                            and (a.occurred_at at time zone 'America/Toronto')::date
                                between (m.joined_at at time zone 'America/Toronto')::date + 21 and (m.joined_at at time zone 'America/Toronto')::date + 27), false) as active_week4
    from mem m
    cross join classes c
    left join acts a on a.user_id = m.user_id and (a.reporting_class = c.class_id or (c.class_id = 0 and a.reporting_class in (1, 2)))
    group by m.user_id, m.joined_at, c.class_id)
  select m.user_id, m.cohort, m.joined_at, m.link_id, m.registration_kind, p.class_id,
         case p.class_id when 1 then 'genuine_creators' when 2 then 'sample_creators' else 'total' end,
         p.first_follow_at, p.first_view_at, p.first_qualified_view_at, p.first_clique_at, p.first_points_at,
         (select min(s.created_at) from social.posts s where s.author_id = m.user_id),
         pg_catalog.round((extract(epoch from p.first_view_at - m.joined_at) / 60)::numeric, 1),
         m.joined_at <= pg_catalog.now() - interval '7 days',
         m.joined_at <= pg_catalog.now() - interval '14 days',
         m.joined_at <= pg_catalog.now() - interval '28 days',
         coalesce(p.first_follow_at < m.joined_at + interval '7 days' and p.first_qualified_view_at < m.joined_at + interval '7 days', false),
         coalesce(p.first_clique_at < m.joined_at + interval '14 days', false),
         coalesce(p.first_points_at < m.joined_at + interval '7 days', false),
         p.returned_week1, p.active_week2, p.active_week4,
         exists (select 1 from social.posts s where s.author_id = m.user_id and s.created_at < m.joined_at + interval '14 days')
  from mem m join per p on p.user_id = m.user_id;
$$;
comment on function analytics.activation_member_rows() is 'SP-ACT-001 R3.4 (20270122000000): one row per genuine member and class (1 genuine creators, 2 sample creators, 0 total) with the section 11 first moments and flags. Owner only; read through analytics.activation_members.';
revoke all on function analytics.activation_member_rows() from public, anon, authenticated, service_role;

create view analytics.activation_members as
  select r.* from analytics.activation_member_rows() r;
comment on view analytics.activation_members is 'SP-ACT-001 R3.4 (20270122000000): per genuine member and class (genuine_creators, sample_creators, total): joined, first follow, first view, first qualified view, first Clique join, first points, first post, minutes to first view, and the section 11 flags (activated within 7 days: a follow and a qualified view; Clique within 14 days; first points within 7 days; returned on a later day of week 1; active in week 2; active in week 4; posted within 14 days), with maturity flags. Owner only.';
revoke all on table analytics.activation_members from public, anon, authenticated, service_role;

-- Section 11, per class, with counts (a small cohort needs counts beside shares).
create view analytics.activation_measures as
  select a.class_id, a.class_name,
         count(*) as members,
         count(*) filter (where a.mature_7d) as members_7d,
         count(*) filter (where a.mature_7d and a.activated_7d) as activated_7d,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_7d and a.activated_7d) / nullif(count(*) filter (where a.mature_7d), 0), 1) as activated_7d_pct,
         count(*) filter (where a.mature_14d and a.activated_7d) as activated_members_14d,
         count(*) filter (where a.mature_14d and a.activated_7d and a.clique_14d) as clique_adopted_14d,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_14d and a.activated_7d and a.clique_14d)
                          / nullif(count(*) filter (where a.mature_14d and a.activated_7d), 0), 1) as clique_adoption_pct,
         count(*) filter (where a.mature_7d and a.first_points_7d) as first_points_7d,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_7d and a.first_points_7d) / nullif(count(*) filter (where a.mature_7d), 0), 1) as first_points_7d_pct,
         count(*) filter (where a.mature_7d and a.returned_week1) as returned_week1,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_7d and a.returned_week1) / nullif(count(*) filter (where a.mature_7d), 0), 1) as returned_week1_pct,
         count(*) filter (where a.mature_14d) as members_14d,
         count(*) filter (where a.mature_14d and a.active_week2) as active_week2,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_14d and a.active_week2) / nullif(count(*) filter (where a.mature_14d), 0), 1) as active_week2_pct,
         count(*) filter (where a.mature_28d) as members_28d,
         count(*) filter (where a.mature_28d and a.active_week4) as active_week4,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_28d and a.active_week4) / nullif(count(*) filter (where a.mature_28d), 0), 1) as active_week4_pct,
         count(*) filter (where a.mature_14d and a.posted_14d) as posted_14d,
         pg_catalog.round(100.0 * count(*) filter (where a.mature_14d and a.posted_14d) / nullif(count(*) filter (where a.mature_14d), 0), 1) as posted_14d_pct,
         percentile_cont(0.5) within group (order by a.minutes_to_first_view) as median_minutes_to_first_view
  from analytics.activation_members a
  group by a.class_id, a.class_name;
comment on view analytics.activation_measures is 'SP-ACT-001 R3.4 (20270122000000): ASSESSMENT section 11 per class (genuine_creators, sample_creators, total): activated within 7 days, Clique adoption within 14 days of activated members, first points within 7 days, returned in week 1, active in weeks 2 and 4, posted within 14 days, and the median minutes from joining to the first view, each with its denominator (members old enough). Owner only.';
revoke all on table analytics.activation_measures from public, anon, authenticated, service_role;

-- Activation by registration link (section 11: conversion by invite link), total class.
create view analytics.activation_by_link as
  select a.link_id, a.registration_kind,
         count(*) as members,
         count(*) filter (where a.mature_7d) as members_7d,
         count(*) filter (where a.mature_7d and a.activated_7d) as activated_7d
  from analytics.activation_members a
  where a.class_id = 0
  group by a.link_id, a.registration_kind;
comment on view analytics.activation_by_link is 'SP-ACT-001 R3.4 (20270122000000): members and those activated within 7 days by registration link (null: no registration link). Owner only.';
revoke all on table analytics.activation_by_link from public, anon, authenticated, service_role;

-- Registration conversion and recovery (R1.8 funnel, kept events: the last 90 days). Sessions, never accounts: the
-- funnel holds no account, so it cannot be split by class.
create view analytics.registration_conversion as
  with s as (
    select e.session_id,
           bool_or(e.event = 'link_opened') as opened,
           bool_or(e.event = 'form_submitted') as submitted,
           bool_or(e.event = 'signup_sent') as sent,
           bool_or(e.event in ('link_expired', 'resend_requested')) as needed_recovery,
           bool_or(e.event = 'confirmed') as confirmed,
           bool_or(e.event = 'setup_completed') as setup_completed,
           bool_or(e.event = 'refused') as refused
    from analytics.registration_funnel_events e
    group by e.session_id)
  select count(*) as sessions,
         count(*) filter (where s.opened) as link_opened,
         count(*) filter (where s.submitted) as form_submitted,
         count(*) filter (where s.sent) as signup_sent,
         count(*) filter (where s.confirmed) as confirmed,
         count(*) filter (where s.setup_completed) as setup_completed,
         count(*) filter (where s.refused) as refused,
         count(*) filter (where s.opened and s.confirmed) as opened_then_confirmed,
         pg_catalog.round(100.0 * count(*) filter (where s.opened and s.confirmed) / nullif(count(*) filter (where s.opened), 0), 1) as conversion_pct,
         count(*) filter (where s.needed_recovery) as recovery_sessions,
         count(*) filter (where s.needed_recovery and s.confirmed) as recovered,
         pg_catalog.round(100.0 * count(*) filter (where s.needed_recovery and s.confirmed) / nullif(count(*) filter (where s.needed_recovery), 0), 1) as recovery_pct
  from s;
comment on view analytics.registration_conversion is 'SP-ACT-001 R3.4 (20270122000000): registration conversion (link opened to confirmed) and recovery (sessions with an expired link or a resend that end confirmed), by session, from the kept funnel events (the last 90 days, D7). No account: not split by class. Owner only.';
revoke all on table analytics.registration_conversion from public, anon, authenticated, service_role;

create view analytics.registration_refusals as
  select x.reason, sum(x.events)::bigint as events, sum(x.sessions)::bigint as sessions
  from (
    select coalesce(e.reason, '') as reason, count(*) as events, count(distinct e.session_id) as sessions
    from analytics.registration_funnel_events e where e.event = 'refused' group by 1
    union all
    select d.reason, d.events, d.sessions from analytics.registration_funnel_daily d where d.event = 'refused') x
  group by x.reason;
comment on view analytics.registration_refusals is 'SP-ACT-001 R3.4 (20270122000000): registration refusals by reason, from kept events and the daily counts (sessions are summed per day past 90 days). Owner only.';
revoke all on table analytics.registration_refusals from public, anon, authenticated, service_role;

-- Clique pairs that reached Boost or Boost Plus (a loyalty bonus entry), per class.
create function analytics.boost_rows()
returns table (fan_id uuid, creator_id uuid, reporting_class smallint, boosted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.fan_id, p.creator_id, analytics.reporting_class(p.fan_id, p.creator_id),
         exists (select 1 from sim.loyalty_ledger l where l.member_id = p.fan_id and l.creator_id = p.creator_id
                 and l.component = 'bonus' and l.reverses is null and l.points > 0)
  from (select distinct c.fan_id, c.creator_id from social.clique_members c) p;
$$;
revoke all on function analytics.boost_rows() from public, anon, authenticated, service_role;

create view analytics.boost_reached as
  select b.reporting_class as class_id, analytics.class_name(b.reporting_class) as class_name,
         count(*) as clique_pairs, count(*) filter (where b.boosted) as boost_reached,
         pg_catalog.round(100.0 * count(*) filter (where b.boosted) / nullif(count(*), 0), 1) as boost_reached_pct
  from analytics.boost_rows() b
  group by b.reporting_class;
comment on view analytics.boost_reached is 'SP-ACT-001 R3.4 (20270122000000): Clique pairs (ever formed) and those that reached Boost or Boost Plus (a standing loyalty bonus entry), per reporting class. Owner only.';
revoke all on table analytics.boost_reached from public, anon, authenticated, service_role;

-- The share of follows going to genuine creators, by Toronto week (seeding should matter less over time).
create function analytics.follow_class_rows()
returns table (occurred_at timestamptz, reporting_class smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.occurred_at, analytics.reporting_class(e.follower_id, e.creator_id)
  from social.follow_events e where e.action = 'followed';
$$;
revoke all on function analytics.follow_class_rows() from public, anon, authenticated, service_role;

create view analytics.follow_share_by_week as
  select ops.week_start(f.occurred_at) as week_start,
         count(*) filter (where f.reporting_class = 1) as follows_genuine_creators,
         count(*) filter (where f.reporting_class = 2) as follows_sample_creators,
         pg_catalog.round(100.0 * count(*) filter (where f.reporting_class = 1) / nullif(count(*) filter (where f.reporting_class in (1, 2)), 0), 1) as genuine_share_pct
  from analytics.follow_class_rows() f
  group by 1;
comment on view analytics.follow_share_by_week is 'SP-ACT-001 R3.4 (20270122000000): follows by genuine members to genuine creators (class 1) and to sample creators (class 2) per Toronto week, with the genuine share. Owner only.';
revoke all on table analytics.follow_share_by_week from public, anon, authenticated, service_role;

create function ops.activation_measures_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'definitions', pg_catalog.jsonb_build_object(
      'classes', 'genuine_creators: genuine members with genuine creators (class 1); sample_creators: genuine members with Splitpost-managed sample creators (class 2); total: both. Testers, the founder, managed accounts and the official account are never members here.',
      'joined', 'The claim of the member''s registration, else the membership grant.',
      'activated_7d', 'Within 7 days of joining: at least one follow and at least one qualified view (of that class).',
      'clique_adoption', 'Members activated within 7 days with a Clique join (of that class) within 14 days, among members joined 14 days or more.',
      'first_points_7d', 'A positive points entry (legacy or loyalty, of that class) within 7 days.',
      'return', 'An action of that class on a later Toronto day of week 1 (days 1 to 6), in week 2 (days 7 to 13) and in week 4 (days 21 to 27).',
      'genuine_creation', 'Members posting within 14 days; and the share of follows going to genuine creators by week.',
      'time_to_value', 'Median minutes from joining to the first post view, open or qualified view. Active seconds on the register screen are not recorded.',
      'registration', 'Funnel sessions (no account, so no class): link opened to confirmed, and recovery (an expired link or a resend that ends confirmed). Conversion by invite link is reported as activation by registration link.'),
    'registration', (select pg_catalog.to_jsonb(r) from analytics.registration_conversion r),
    'refusals', coalesce((select pg_catalog.jsonb_object_agg(nullif(r.reason, ''), pg_catalog.jsonb_build_object('events', r.events, 'sessions', r.sessions))
                          from analytics.registration_refusals r where r.reason <> ''), '{}'::jsonb),
    'by_class', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(m) order by case m.class_id when 0 then 9 else m.class_id end)
                          from analytics.activation_measures m), '[]'::jsonb),
    'boost', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(b) order by b.class_id) from analytics.boost_reached b), '[]'::jsonb),
    'follow_share_by_week', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(w) order by w.week_start desc)
                                      from (select * from analytics.follow_share_by_week order by week_start desc limit 12) w), '[]'::jsonb),
    'by_link', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(l) order by l.members desc) from analytics.activation_by_link l), '[]'::jsonb),
    'not_measured', pg_catalog.jsonb_build_array('active seconds on the register screen', 'registration conversion by invite link before the account exists (the funnel keeps no link)'));
$$;
comment on function ops.activation_measures_report() is 'SP-ACT-001 R3.4 (20270122000000): the activation and retention measures (ASSESSMENT section 11) from the analytics views, by class, with their definitions. Counts and shares only. Called by app_founder_activation_measures.';
revoke all on function ops.activation_measures_report() from public, anon, authenticated, service_role;

create function public.app_founder_activation_measures()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.activation_measures_report();
end;
$$;
comment on function public.app_founder_activation_measures() is 'Founder (SP-ACT-001 R3.4, 20270122000000): registration conversion and recovery, activation, Clique adoption, first points, return in weeks 1, 2 and 4, Boost reached and genuine creation, for genuine creators, sample creators and in total. Aggregates only.';
revoke all on function public.app_founder_activation_measures() from public, anon;
grant execute on function public.app_founder_activation_measures() to authenticated;
