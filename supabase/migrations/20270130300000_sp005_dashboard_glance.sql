-- SP-PRODUCT-005H founder dashboard, at a glance (Staging): the founder's business overview above the founder
-- intelligence dashboard (20270129600000, 20270130200000), behind the same founder_intelligence switch (created off by
-- 20270129200000). Held from member Production until a separate release approval, with them. Client contract:
-- src/app/api.ts (founderGlance), src/app/founderGlance.tsx and src/app/founderGlanceModel.ts (Control Center,
-- founder only).
--
-- Purpose (founder, Dec 19, 2026): within 30 seconds of opening the dashboard the founder should see whether Splitpost is
-- growing, healthy and economically sustainable, and what needs attention. Four verdicts (Growing, Healthy,
-- Economically sustainable, Needs attention), each with a plain status (on_track, watch, act), one number with its
-- trend against the previous period of the same length, and a one-line reason; Needs attention lists up to three
-- concrete items, each naming the dashboard section it comes from. Below them, the areas the dashboard did not yet
-- cover: acquisition and activation, active members and retention, creator and supporter engagement, Connection Points
-- issued with the engine's issuance limits, Clique growth and relationship depth, referral quality and suspicious
-- activity, waitlist applications and invitation progress.
--
-- One new founder-only read, public.app_founder_glance(p_days), with exactly the access checks of
-- public.app_founder_intelligence: the founder only (social.current_founder, not_founder otherwise), not_available
-- while founder_intelligence is off, 7, 28, 90 or 365 days (invalid_request otherwise), Cache-Control: no-store,
-- signed-in accounts only (never visitors). Aggregates only: counts, sums, shares and distributions; never a member's
-- id, name, username, email or any single member's figure (the largest referrer's share of joins is a share, never who).
-- It writes nothing and changes no earning rule, award, balance, ledger, switch or analytics id.
--
-- Genuine activity and simulated points. The population figures count genuine accounts only: the 'genuine' group of
-- sim.loyalty_founder_groups (20270129600000, unchanged), so founder, tester, test-marked, sample and excluded accounts
-- stay out exactly as on the rest of the founder dashboard (a pair counts only with both members genuine). Waitlist
-- applications (the founder's review queue, ops.waitlist_review) and invitations are counted as they are: they carry no
-- account class. This migration changes no existing function.
-- Connection Points are simulated everywhere (never redeemable); the only money is the simulated reward pool, a research
-- assumption. The engine's issuance limits (platform ceiling floor, creator review floor) are read from the revised
-- engine's configuration (sim.loyalty_cp_settings: Staging defaults 1,000 and 20), never copied.
--
-- The verdict thresholds are named constants of sim.loyalty_founder_verdicts (below) and returned in the answer
-- ('thresholds'), for the founder to confirm or change; they are proposals, not founder decisions yet.
--
-- Rollback: scripts/db/staging-rollback-sp005-dashboard-glance.sql (tested by
-- scripts/db/rollback-sp005-dashboard-glance-test.sh).

-- ---------------------------------------------------------------------------
-- 1. The loyalty awards of one population (owner only). The population figures (section 2) live in ops, because they
--    read likes, comments and registrations, which no loyalty function may read (check 072); only sim.loyalty_
--    functions read the loyalty records (check 072), so they read the awards through this one helper. Rows for the founder glance's own counting only: never returned to a caller.

create function sim.loyalty_founder_award_rows(p_members uuid[], p_from timestamptz)
returns table (id bigint, member_id uuid, creator_id uuid, outcome text, reason text, qualified_at timestamptz,
               review_due_at timestamptz, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.member_id, a.creator_id, a.outcome, a.reason, a.qualified_at, a.review_due_at, a.created_at
  from sim.loyalty_awards a
  where a.member_id = any (coalesce(p_members, '{}'::uuid[]))
    and (a.qualified_at >= p_from or a.created_at >= p_from or a.outcome = 'pending_review');
$$;
revoke all on function sim.loyalty_founder_award_rows(uuid[], timestamptz) from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_award_rows(uuid[], timestamptz) is 'SP-PRODUCT-005H (20270130300000), owner only: the loyalty awards of the given accounts qualified or recorded since p_from, or still held for review, for ops.founder_glance_population''s aggregate counting (the founder glance). Read only; never returned to a caller.';

-- ---------------------------------------------------------------------------
-- 2. One population's figures (owner only): the genuine accounts. In ops, not sim: it reads likes, comments and
--    registrations (no loyalty function may: check 072). Activity is a deliberate action; a plain post view is not
--    counted (viewed state is read only in the social core: check 033 and local test 067), a qualified view is.

create function ops.founder_glance_population(p_days integer, p_members uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_since timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => p_days);
  v_prev timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => 2 * p_days);
  v_prev2 timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => 3 * p_days);
  v_bucket text := case when p_days <= 28 then 'day' when p_days <= 90 then 'week' else 'month' end;
  v_tz constant text := 'America/Toronto';
  -- Activation: a new member who, within this many days of joining, published, liked, commented, reacted, followed,
  -- joined a Clique or had a qualified view.
  c_activation_days constant integer := 7;
  -- The revised economy's research benchmark (founder only, simulated): CA$3 per 1,000 qualified engagements.
  c_pool_cents constant numeric := 300;
  v_threshold bigint := (select s.qualification_threshold from sim.loyalty_live_settings s where s.id);
begin
  return (
    with pm as materialized (select distinct x as id from unnest(coalesce(p_members, '{}'::uuid[])) x),
    -- This population's loyalty awards since three periods ago, or still held (check 072: through the sim helper).
    la as materialized (select * from sim.loyalty_founder_award_rows(p_members, v_prev2)),
    acc as materialized (
      select u.id, u.created_at, u.email_confirmed_at is not null as verified
      from auth.users u where u.id in (select pm.id from pm)),
    -- Every member action since three periods ago, by side: publishing is the creator side; liking, commenting on or
    -- reacting to another member's post, following, joining a Clique and qualified views the supporter side.
    act as materialized (
      select p.author_id as member_id, p.created_at as at, 'creator'::text as side from social.posts p
      where p.author_id in (select pm.id from pm) and p.created_at >= v_prev2
      union all
      select l.user_id, l.created_at, 'supporter' from social.likes l join social.posts p on p.id = l.post_id
      where l.user_id in (select pm.id from pm) and l.created_at >= v_prev2 and p.author_id <> l.user_id
      union all
      select c.author_id, c.created_at, 'supporter' from social.comments c join social.posts p on p.id = c.post_id
      where c.author_id in (select pm.id from pm) and c.created_at >= v_prev2 and p.author_id <> c.author_id
      union all
      select r.reactor_id, r.created_at, 'supporter' from social.reactions r
      where r.reactor_id in (select pm.id from pm) and r.created_at >= v_prev2
      union all
      select f.follower_id, f.followed_at, 'supporter' from social.follows f
      where f.follower_id in (select pm.id from pm) and f.followed_at >= v_prev2
      union all
      select m.fan_id, m.added_at, 'supporter' from social.clique_members m
      where m.fan_id in (select pm.id from pm) and m.added_at >= v_prev2
      union all
      select a.member_id, a.qualified_at, 'supporter' from la a
      where a.outcome <> 'not_awarded' and a.qualified_at >= v_prev2),
    -- Activation of each member who joined in the last two periods.
    newm as materialized (
      select a.id, a.created_at, a.created_at >= v_since as current,
             exists (select 1 from act x where x.member_id = a.id and x.at >= a.created_at
                       and x.at < a.created_at + pg_catalog.make_interval(days => c_activation_days)) as activated
      from acc a where a.created_at >= v_prev),
    buckets as (
      select b::timestamp as start
      from pg_catalog.generate_series(pg_catalog.date_trunc(v_bucket, v_since at time zone v_tz),
                                      pg_catalog.date_trunc(v_bucket, v_now at time zone v_tz),
                                      ('1 ' || v_bucket)::interval) b),
    -- Qualified engagements: issued, unreversed qualified views, viewer and creator both in this population.
    qe as materialized (
      select a.qualified_at from la a
      where a.creator_id in (select pm.id from pm)
        and a.outcome = 'issued' and a.qualified_at >= v_prev and sim.loyalty_award_state(a.id) = 'issued'),
    -- Connection Points (simulated) of this population, confirmed or not, with their side.
    e as materialized (
      select x.member_id, x.source, x.points, x.at, x.state, x.state in ('recognized', 'approved', 'settled') as confirmed,
             sim.loyalty_founder_side(x.source) as side
      from sim.loyalty_founder_entries() x where x.member_id in (select pm.id from pm)),
    bal as materialized (
      select p.id as member_id, coalesce(sum(x.points) filter (where x.confirmed), 0)::numeric as balance
      from pm p left join e x on x.member_id = p.id group by p.id),
    cm as materialized (
      select m.fan_id, m.creator_id, m.added_at, m.removed_at from social.clique_members m
      where m.fan_id in (select pm.id from pm) and m.creator_id in (select pm.id from pm)),
    cma as materialized (select * from cm where cm.removed_at is null),
    reg as materialized (
      select r.user_id, r.referrer_id, r.claimed_at,
             exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null) as verified,
             exists (select 1 from newm n where n.id = r.user_id and n.activated) as activated
      from ops.registrations r
      where r.kind = 'referral' and r.referrer_id in (select pm.id from pm) and r.claimed_at >= v_prev),
    aw as materialized (
      select a.id, a.outcome, a.reason, a.review_due_at, a.created_at from la a
      where a.created_at >= v_prev or a.outcome = 'pending_review'),
    al as materialized (
      select k.kind, k.created_at from sim.loyalty_cp_alerts k
      where (k.account_id in (select pm.id from pm) or k.creator_id in (select pm.id from pm)) and k.created_at >= v_prev),
    fl as materialized (
      select f.kind, f.day from sim.integrity_flags f
      where f.member_id in (select pm.id from pm) and f.day >= (v_prev at time zone v_tz)::date)
    select pg_catalog.jsonb_build_object(
      'accounts', (select count(*) from acc),

      -- Acquisition and activation.
      'acquisition', pg_catalog.jsonb_build_object(
        'signups_period', (select count(*) from acc a where a.created_at >= v_since),
        'signups_previous', (select count(*) from acc a where a.created_at >= v_prev and a.created_at < v_since),
        'verified_period', (select count(*) from acc a where a.created_at >= v_since and a.verified),
        'by_route', pg_catalog.jsonb_build_object(
          'invitation', (select count(*) from acc a where a.created_at >= v_since
                           and exists (select 1 from ops.registrations r where r.user_id = a.id and r.kind = 'invitation')),
          'referral', (select count(*) from acc a where a.created_at >= v_since
                         and exists (select 1 from ops.registrations r where r.user_id = a.id and r.kind = 'referral')),
          'other', (select count(*) from acc a where a.created_at >= v_since
                      and not exists (select 1 from ops.registrations r where r.user_id = a.id))),
        'series', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'start', pg_catalog.to_char(b.start, 'YYYY-MM-DD'),
                     'signups', (select count(*) from acc a where a.created_at >= v_since
                                   and pg_catalog.date_trunc(v_bucket, a.created_at at time zone v_tz) = b.start)) order by b.start), '[]'::jsonb)
                   from buckets b)),
      'activation', pg_catalog.jsonb_build_object(
        'window_days', c_activation_days,
        'new_period', (select count(*) from newm n where n.current),
        'activated_period', (select count(*) from newm n where n.current and n.activated),
        'new_previous', (select count(*) from newm n where not n.current),
        'activated_previous', (select count(*) from newm n where not n.current and n.activated),
        'still_in_window', (select count(*) from newm n where n.current and not n.activated
                              and n.created_at > v_now - pg_catalog.make_interval(days => c_activation_days))),

      -- Active members and retention (any action above).
      'activity', pg_catalog.jsonb_build_object(
        'active_period', (select count(distinct x.member_id) from act x where x.at >= v_since),
        'active_previous', (select count(distinct x.member_id) from act x where x.at >= v_prev and x.at < v_since),
        'retained', (select count(*) from (select distinct x.member_id from act x where x.at >= v_prev and x.at < v_since) y
                     where exists (select 1 from act z where z.member_id = y.member_id and z.at >= v_since)),
        'active_before_previous', (select count(distinct x.member_id) from act x where x.at >= v_prev2 and x.at < v_prev),
        'retained_previous', (select count(*) from (select distinct x.member_id from act x where x.at >= v_prev2 and x.at < v_prev) y
                              where exists (select 1 from act z where z.member_id = y.member_id and z.at >= v_prev and z.at < v_since)),
        'weekly_active', (select count(distinct x.member_id) from act x where x.at >= v_now - interval '7 days'),
        'monthly_active', (select count(distinct x.member_id) from act x where x.at >= v_now - interval '30 days'),
        'series', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'start', pg_catalog.to_char(b.start, 'YYYY-MM-DD'),
                     'active', (select count(distinct x.member_id) from act x where x.at >= v_since
                                  and pg_catalog.date_trunc(v_bucket, x.at at time zone v_tz) = b.start)) order by b.start), '[]'::jsonb)
                   from buckets b)),

      -- Creator and supporter engagement.
      'engagement', pg_catalog.jsonb_build_object(
        'creators_period', (select count(distinct x.member_id) from act x where x.side = 'creator' and x.at >= v_since),
        'creators_previous', (select count(distinct x.member_id) from act x where x.side = 'creator' and x.at >= v_prev and x.at < v_since),
        'supporters_period', (select count(distinct x.member_id) from act x where x.side = 'supporter' and x.at >= v_since),
        'supporters_previous', (select count(distinct x.member_id) from act x where x.side = 'supporter' and x.at >= v_prev and x.at < v_since),
        'both_period', (select count(*) from (select x.member_id from act x where x.at >= v_since group by 1
                                             having bool_or(x.side = 'creator') and bool_or(x.side = 'supporter')) y),
        'posts_period', (select count(*) from social.posts p where p.author_id in (select pm.id from pm) and p.created_at >= v_since),
        'posts_previous', (select count(*) from social.posts p where p.author_id in (select pm.id from pm) and p.created_at >= v_prev and p.created_at < v_since),
        'reactions_period', (select count(*) from social.reactions r where r.reactor_id in (select pm.id from pm) and r.created_at >= v_since),
        'comments_period', (select count(*) from social.comments c where c.author_id in (select pm.id from pm) and c.created_at >= v_since),
        'likes_period', (select count(*) from social.likes l where l.user_id in (select pm.id from pm) and l.created_at >= v_since),
        'qualified_engagements_period', (select count(*) from qe where qe.qualified_at >= v_since),
        'qualified_engagements_previous', (select count(*) from qe where qe.qualified_at < v_since)),

      -- Connection Points issued (simulated, never redeemable) and the simulated pool.
      'points', pg_catalog.jsonb_build_object(
        'simulated', true,
        'issued_period', (select coalesce(sum(x.points), 0) from e x where x.confirmed and x.at >= v_since),
        'issued_previous', (select coalesce(sum(x.points), 0) from e x where x.confirmed and x.at >= v_prev and x.at < v_since),
        'issued_all_time', (select coalesce(sum(x.points), 0) from e x where x.confirmed),
        'pending_now', (select coalesce(sum(x.points), 0) from e x where x.state = 'pending_review'),
        'members_earning', (select count(distinct x.member_id) from e x where x.confirmed and x.at >= v_since),
        'by_side', pg_catalog.jsonb_build_object(
          'supporter', (select coalesce(sum(x.points), 0) from e x where x.confirmed and x.at >= v_since and x.side = 'supporter'),
          'creator', (select coalesce(sum(x.points), 0) from e x where x.confirmed and x.at >= v_since and x.side = 'creator'),
          'other', (select coalesce(sum(x.points), 0) from e x where x.confirmed and x.at >= v_since and x.side = 'other')),
        'series', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'start', pg_catalog.to_char(b.start, 'YYYY-MM-DD'),
                     'points', (select coalesce(sum(x.points), 0) from e x where x.confirmed and x.at >= v_since
                                  and pg_catalog.date_trunc(v_bucket, x.at at time zone v_tz) = b.start)) order by b.start), '[]'::jsonb)
                   from buckets b),
        'top10_share', sim.loyalty_founder_concentration(array(select sum(x.points) from e x where x.confirmed and x.at >= v_since group by x.member_id)) -> 'top10_share',
        'pool_cents_per_1000_engagements', c_pool_cents,
        'pool_period_cents', pg_catalog.round((select count(*) from qe where qe.qualified_at >= v_since) * c_pool_cents / 1000, 2),
        'value_per_1000_cp_cents', (select case when sum(x.points) > 0
                                                then pg_catalog.round((select count(*) from qe where qe.qualified_at >= v_since) * c_pool_cents / sum(x.points), 2) end
                                    from e x where x.confirmed and x.at >= v_since),
        'qualification', pg_catalog.jsonb_build_object(
          'threshold', v_threshold,
          'members', (select count(*) from bal),
          'reached', (select count(*) from bal b where b.balance >= v_threshold),
          'halfway', (select count(*) from bal b where b.balance >= v_threshold / 2 and b.balance < v_threshold),
          'started', (select count(*) from bal b where b.balance > 0 and b.balance < v_threshold / 2),
          'none', (select count(*) from bal b where b.balance <= 0),
          'median_balance', (select pg_catalog.percentile_cont(0.5) within group (order by b.balance) from bal b where b.balance > 0))),

      -- Clique growth and relationship depth (both sides in this population).
      'cliques', pg_catalog.jsonb_build_object(
        'memberships_now', (select count(*) from cma),
        'memberships_at_start', (select count(*) from cm where cm.added_at < v_since and (cm.removed_at is null or cm.removed_at >= v_since)),
        'creators_with_clique', (select count(distinct cma.creator_id) from cma),
        'members_in_cliques', (select count(distinct cma.fan_id) from cma),
        'joined_period', (select count(*) from cm where cm.added_at >= v_since),
        'joined_previous', (select count(*) from cm where cm.added_at >= v_prev and cm.added_at < v_since),
        'left_period', (select count(*) from cm where cm.removed_at >= v_since),
        'left_previous', (select count(*) from cm where cm.removed_at >= v_prev and cm.removed_at < v_since),
        'engaged_period', (select count(*) from cma m where exists (
                             select 1 from la a where a.member_id = m.fan_id and a.creator_id = m.creator_id
                               and a.outcome <> 'not_awarded' and a.qualified_at >= v_since)),
        'by_age', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('from_days', z.lo, 'to_days', z.hi,
                     'memberships', (select count(*) from cma m where m.added_at <= v_now - pg_catalog.make_interval(days => z.lo)
                                       and (z.hi is null or m.added_at > v_now - pg_catalog.make_interval(days => z.hi + 1)))) order by z.lo)
                   from (values (0, 29), (30, 89), (90, 179), (180, 364), (365, null::integer)) z(lo, hi)),
        -- The relationship multiplier of each current membership's latest revised award (none: no revised award yet).
        'by_multiplier', (select coalesce(pg_catalog.jsonb_object_agg(y.m, y.n), '{}'::jsonb) from (
                            select coalesce(pg_catalog.trim_scale(c.multiplier)::text, 'none') as m, count(*) as n
                            from cma m left join lateral (
                              select k.multiplier from sim.loyalty_cp_awards k where k.viewer_id = m.fan_id and k.creator_id = m.creator_id
                              order by k.qualified_at desc, k.award_id desc limit 1) c on true
                            group by 1) y)),

      -- Referral performance and suspicious activity.
      'referrals', pg_catalog.jsonb_build_object(
        'joined_period', (select count(*) from reg r where r.claimed_at >= v_since),
        'joined_previous', (select count(*) from reg r where r.claimed_at < v_since),
        'verified_period', (select count(*) from reg r where r.claimed_at >= v_since and r.verified),
        'activated_period', (select count(*) from reg r where r.claimed_at >= v_since and r.activated),
        'referrers_period', (select count(distinct r.referrer_id) from reg r where r.claimed_at >= v_since),
        -- The largest single referrer's share of the period's joins: a share, never who.
        'top_referrer_share', (select pg_catalog.round(max(y.n)::numeric / nullif(sum(y.n), 0), 4) from (
                                 select count(*) as n from reg r where r.claimed_at >= v_since group by r.referrer_id) y),
        'points_period', (select coalesce(sum(x.points), 0) from e x where x.source = 'referral' and x.confirmed and x.at >= v_since),
        'pending', (select count(*) from e x where x.source = 'referral' and x.state = 'pending_review'),
        'reversed_period', (select count(*) from e x where x.source = 'referral' and x.state in ('rejected', 'reversal') and x.at >= v_since),
        'lockstep_flags_period', (select count(*) from fl where fl.kind = 'referral_lockstep' and fl.day >= (v_since at time zone v_tz)::date),
        'escalations_period', (select count(*) from sim.referral_escalations s join sim.points_ledger l on l.id = s.award_id
                               where l.member_id in (select pm.id from pm) and s.created_at >= v_since)),
      'signals', pg_catalog.jsonb_build_object(
        'flags_period', (select count(*) from fl where fl.day >= (v_since at time zone v_tz)::date),
        'flags_previous', (select count(*) from fl where fl.day < (v_since at time zone v_tz)::date),
        'flags_by_kind', coalesce((select pg_catalog.jsonb_object_agg(y.kind, y.n) from (
                                     select fl.kind, count(*) as n from fl where fl.day >= (v_since at time zone v_tz)::date group by 1) y), '{}'::jsonb),
        'alerts_period', (select count(*) from al where al.created_at >= v_since),
        'alerts_previous', (select count(*) from al where al.created_at < v_since),
        'alerts_by_kind', coalesce((select pg_catalog.jsonb_object_agg(y.kind, y.n) from (
                                      select al.kind, count(*) as n from al where al.created_at >= v_since group by 1) y), '{}'::jsonb),
        'cluster_flags_open', (select count(*) from sim.loyalty_cp_cluster_flags f where f.cleared_at is null and f.account_id in (select pm.id from pm)),
        'open_holds', (select count(*) from aw a where a.outcome = 'pending_review' and sim.loyalty_award_state(a.id) = 'pending_review'),
        'overdue_holds', (select count(*) from aw a where a.outcome = 'pending_review' and a.review_due_at < v_now
                            and sim.loyalty_award_state(a.id) = 'pending_review'),
        'ceiling_refusals_period', (select count(*) from aw a where a.outcome = 'not_awarded' and a.reason = 'emergency_limit' and a.created_at >= v_since),
        'ceiling_refusals_previous', (select count(*) from aw a where a.outcome = 'not_awarded' and a.reason = 'emergency_limit' and a.created_at < v_since)))
  );
end;
$$;
revoke all on function ops.founder_glance_population(integer, uuid[]) from public, anon, authenticated, service_role;
comment on function ops.founder_glance_population(integer, uuid[]) is 'SP-PRODUCT-005H (20270130300000), owner only: the founder glance''s figures for one population of accounts (the genuine accounts) over the last p_days and the period before: acquisition (sign-ups by route) and activation (an action within 7 days of joining), active members and retention (any post, like, comment, reaction, follow, Clique join or qualified view; a plain view is not an action), creators and supporters, simulated Connection Points with qualification progress and the simulated pool, Clique growth and depth (by age and relationship multiplier), referral quality and suspicious activity (flags, review alerts, cluster flags, holds, ceiling refusals). Pairs count only with both members in the population. Counts, sums and shares only; never a member identity. Read only.';

-- ---------------------------------------------------------------------------
-- 3. Waitlist applications and invitations (owner only; in ops, as every
--    reader of ops.invitations must be: check 002).

create function ops.founder_glance_waitlist(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_since timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => p_days);
  v_prev timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => 2 * p_days);
  -- An application still awaiting the founder's decision after this many days, and an invitation unanswered after
  -- this many, are reported as waiting; a pending copy that expires within this many days as expiring soon.
  c_stale_application_days constant integer := 14;
  c_stale_invitation_days constant integer := 7;
  c_expiring_days constant integer := 7;
begin
  return (
    -- The founder's review queue: the verified, consenting applicants copied from the waitlist project (BL-009), as
    -- the founder's waitlist and wave tools read them.
    with w as materialized (
      select x.* from ops.waitlist_review x),
    i as materialized (
      select x.* from ops.invitations x),
    wm as materialized (
      select m.wave_id, v.status from ops.waitlist_wave_members m join ops.waitlist_waves v on v.id = m.wave_id)
    select pg_catalog.jsonb_build_object(
      'applications', pg_catalog.jsonb_build_object(
        'total', (select count(*) from w),
        'period', (select count(*) from w where w.joined_at >= v_since),
        'previous', (select count(*) from w where w.joined_at >= v_prev and w.joined_at < v_since),
        'by_decision', (select pg_catalog.jsonb_object_agg(k, (select count(*) from w where w.decision = k))
                        from unnest(array['pending', 'approved', 'declined']) k),
        'by_participation', coalesce((select pg_catalog.jsonb_object_agg(y.p, y.n) from (
                                        select coalesce(w.participation, 'not_given') as p, count(*) as n from w group by 1) y), '{}'::jsonb),
        'waiting', (select count(*) from w where w.decision = 'pending'
                      and w.joined_at < v_now - pg_catalog.make_interval(days => c_stale_application_days)),
        'waiting_days', c_stale_application_days,
        'expiring_soon', (select count(*) from w where w.decision = 'pending'
                            and w.expires_at < v_now + pg_catalog.make_interval(days => c_expiring_days)),
        'expiring_days', c_expiring_days,
        'withdrawn_period', (select count(*) from ops.waitlist_withdrawals d
                             where d.withdrawn_at >= v_since)),
      'waves', pg_catalog.jsonb_build_object(
        'draft_members', (select count(*) from wm where wm.status = 'draft'),
        'confirmed_members', (select count(*) from wm where wm.status = 'confirmed'),
        'confirmed_waves', (select count(distinct wm.wave_id) from wm where wm.status = 'confirmed')),
      'invitations', pg_catalog.jsonb_build_object(
        'sent_period', (select count(*) from i where i.created_at >= v_since),
        'sent_previous', (select count(*) from i where i.created_at >= v_prev and i.created_at < v_since),
        'accepted_period', (select count(*) from i where i.accepted_at >= v_since),
        'accepted_previous', (select count(*) from i where i.accepted_at >= v_prev and i.accepted_at < v_since),
        'pending', (select count(*) from i where i.accepted_at is null and i.revoked_at is null and i.expires_at > v_now),
        'waiting', (select count(*) from i where i.accepted_at is null and i.revoked_at is null and i.expires_at > v_now
                      and i.created_at < v_now - pg_catalog.make_interval(days => c_stale_invitation_days)),
        'waiting_days', c_stale_invitation_days,
        'expired', (select count(*) from i where i.accepted_at is null and i.revoked_at is null and i.expires_at <= v_now),
        'delivery_failed_period', (select count(*) from i where i.created_at >= v_since and i.delivery_status in ('failed', 'bounced', 'complained')),
        'acceptance_rate', (select pg_catalog.round(count(*) filter (where i.accepted_at is not null)::numeric / nullif(count(*), 0), 4)
                            from i where i.revoked_at is null)))
  );
end;
$$;
revoke all on function ops.founder_glance_waitlist(integer) from public, anon, authenticated, service_role;
comment on function ops.founder_glance_waitlist(integer) is 'SP-PRODUCT-005H (20270130300000), owner only: waitlist applications in the founder''s review queue, ops.waitlist_review (by decision and participation, awaiting a decision over 14 days, pending copies expiring within 7 days, withdrawn), wave members and invitations (sent, accepted, pending, waiting over 7 days, expired, failed delivery, acceptance rate) over the last p_days and the period before. Counts and shares only; never an email or applicant. Read only.';

-- ---------------------------------------------------------------------------
-- 4. The engine's issuance limits, platform wide (owner only): as the revised engine counts them, every account.

create function sim.loyalty_founder_limits(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cs sim.loyalty_cp_settings;
  v_tz text;
  v_today date;
  v_from date;
begin
  select * into v_cs from sim.loyalty_cp_settings s where s.id;
  v_tz := coalesce(v_cs.time_zone, 'America/Toronto');
  v_today := (pg_catalog.now() at time zone v_tz)::date;
  v_from := ((pg_catalog.now() - pg_catalog.make_interval(days => p_days)) at time zone v_tz)::date;
  return (
    with days as (
      select d::date as day from pg_catalog.generate_series(v_from, v_today, interval '1 day') d),
    per as (
      select d.day,
             (select count(*) from sim.loyalty_cp_awards x
              where x.qualified_at >= (d.day::timestamp at time zone v_tz) and x.qualified_at < ((d.day + 1)::timestamp at time zone v_tz)) as engagements,
             case when v_cs.ceiling_platform_multiple is not null then
               greatest(v_cs.ceiling_platform_floor::numeric, v_cs.ceiling_platform_multiple * (
                 select count(*) from sim.loyalty_cp_awards x
                 where x.qualified_at >= ((d.day - v_cs.baseline_days)::timestamp at time zone v_tz)
                   and x.qualified_at < (d.day::timestamp at time zone v_tz)) / v_cs.baseline_days) end as limit_
      from days d),
    peak as (select * from per order by case when per.limit_ > 0 then per.engagements / per.limit_ else 0 end desc, per.engagements desc, per.day desc limit 1)
    select pg_catalog.jsonb_build_object(
      'scope', 'all_accounts',
      'platform_floor', v_cs.ceiling_platform_floor,
      'platform_multiple', v_cs.ceiling_platform_multiple,
      'baseline_days', v_cs.baseline_days,
      'creator_alert_floor', v_cs.review_creator_floor,
      'creator_alert_multiple', v_cs.review_creator_multiple,
      'today_engagements', (select per.engagements from per where per.day = v_today),
      'today_limit', (select pg_catalog.round(per.limit_, 2) from per where per.day = v_today),
      'peak_day', (select pg_catalog.to_char(peak.day, 'YYYY-MM-DD') from peak),
      'peak_engagements', coalesce((select peak.engagements from peak), 0),
      'peak_limit', (select pg_catalog.round(peak.limit_, 2) from peak),
      'peak_share', (select case when peak.limit_ > 0 then pg_catalog.round(peak.engagements / peak.limit_, 4) end from peak),
      'creator_alerts_period', (select count(*) from sim.loyalty_cp_alerts k where k.kind = 'creator_received' and k.day >= v_from),
      'ceiling_refusals_period', (select count(*) from sim.loyalty_awards a where a.outcome = 'not_awarded' and a.reason = 'emergency_limit'
                                    and a.created_at >= pg_catalog.now() - pg_catalog.make_interval(days => p_days)))
  );
end;
$$;
revoke all on function sim.loyalty_founder_limits(integer) from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_limits(integer) is 'SP-PRODUCT-005H (20270130300000), owner only: the revised engine''s issuance limits as it applies them, platform wide (every account, as the engine counts): the platform ceiling (ceiling_platform_multiple times the trailing baseline_days daily average of qualified engagements, at least ceiling_platform_floor) today and on the period''s busiest day relative to its limit, the creator review alert floor, creator alerts and ceiling refusals in the period. Read from sim.loyalty_cp_settings, never copied. Counts only. Read only.';

-- ---------------------------------------------------------------------------
-- 5. The verdicts (a pure calculation over one population's figures and the limits).

create function sim.loyalty_founder_verdicts(p jsonb, p_limits jsonb, p_waitlist jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  -- The verdict thresholds: proposals for the founder to confirm (returned with the answer as 'thresholds').
  c_min_base constant integer := 5;                      -- fewer members than this in a ratio's base: too few to judge (watch)
  c_growth_act_drop constant numeric := 0.20;            -- sign-ups down by this share or more on the previous period: act
  c_retention_on_track constant numeric := 0.40;         -- previous period's active members active again: on track at or above
  c_retention_act constant numeric := 0.25;              -- act below
  c_activation_on_track constant numeric := 0.50;        -- new members active within 7 days: on track at or above
  c_activation_act constant numeric := 0.30;             -- act below
  c_activation_drop_act constant numeric := 0.10;        -- activation down by 10 points or more on the previous period: act
  c_exposure_watch constant numeric := 0.80;             -- busiest day at or above 80% of the platform ceiling: watch
  c_exposure_act constant numeric := 1.00;               -- at or above the ceiling (refusals): act
  c_concentration_watch constant numeric := 0.60;        -- top 10% of earners hold this share of the period's CP or more: watch
  c_top_referrer_watch constant numeric := 0.50;         -- one referrer brings this share of joins or more ...
  c_referral_min_joins constant integer := 5;            -- ... with at least this many joins: watch
  v_items jsonb := '[]'::jsonb;
  v_status text;
  v_reason text;
  -- Figures.
  s_now numeric := coalesce((p #>> '{acquisition,signups_period}')::numeric, 0);
  s_prev numeric := coalesce((p #>> '{acquisition,signups_previous}')::numeric, 0);
  a_new numeric := coalesce((p #>> '{activation,new_period}')::numeric, 0);
  a_ok numeric := coalesce((p #>> '{activation,activated_period}')::numeric, 0);
  a_new_prev numeric := coalesce((p #>> '{activation,new_previous}')::numeric, 0);
  a_ok_prev numeric := coalesce((p #>> '{activation,activated_previous}')::numeric, 0);
  r_base numeric := coalesce((p #>> '{activity,active_previous}')::numeric, 0);
  r_kept numeric := coalesce((p #>> '{activity,retained}')::numeric, 0);
  r_base_prev numeric := coalesce((p #>> '{activity,active_before_previous}')::numeric, 0);
  r_kept_prev numeric := coalesce((p #>> '{activity,retained_previous}')::numeric, 0);
  cp_now numeric := coalesce((p #>> '{points,issued_period}')::numeric, 0);
  cp_prev numeric := coalesce((p #>> '{points,issued_previous}')::numeric, 0);
  top10 numeric := (p #>> '{points,top10_share}')::numeric;
  peak numeric := (p_limits ->> 'peak_share')::numeric;
  refusals numeric := coalesce((p #>> '{signals,ceiling_refusals_period}')::numeric, 0);
  creator_alerts numeric := coalesce((p #> '{signals,alerts_by_kind}' ->> 'creator_received')::numeric, 0);
  sig_now numeric := coalesce((p #>> '{signals,flags_period}')::numeric, 0) + coalesce((p #>> '{signals,alerts_period}')::numeric, 0)
                     + coalesce((p #>> '{referrals,escalations_period}')::numeric, 0);
  sig_prev numeric := coalesce((p #>> '{signals,flags_previous}')::numeric, 0) + coalesce((p #>> '{signals,alerts_previous}')::numeric, 0);
  ref_joins numeric := coalesce((p #>> '{referrals,joined_period}')::numeric, 0);
  ref_top numeric := (p #>> '{referrals,top_referrer_share}')::numeric;
  ref_bad numeric := coalesce((p #>> '{referrals,lockstep_flags_period}')::numeric, 0) + coalesce((p #>> '{referrals,escalations_period}')::numeric, 0);
  overdue numeric := coalesce((p #>> '{signals,overdue_holds}')::numeric, 0);
  open_holds numeric := coalesce((p #>> '{signals,open_holds}')::numeric, 0);
  clusters numeric := coalesce((p #>> '{signals,cluster_flags_open}')::numeric, 0);
  wl_waiting numeric := coalesce((p_waitlist #>> '{applications,waiting}')::numeric, 0);
  wl_expiring numeric := coalesce((p_waitlist #>> '{applications,expiring_soon}')::numeric, 0);
  inv_waiting numeric := coalesce((p_waitlist #>> '{invitations,waiting}')::numeric, 0);
  inv_failed numeric := coalesce((p_waitlist #>> '{invitations,delivery_failed_period}')::numeric, 0);
  v_act numeric;
  v_act_prev numeric;
  v_ret numeric;
  v_ret_prev numeric;
  v_growing jsonb;
  v_healthy jsonb;
  v_econ jsonb;
begin
  v_act := case when a_new > 0 then a_ok / a_new end;
  v_act_prev := case when a_new_prev > 0 then a_ok_prev / a_new_prev end;
  v_ret := case when r_base > 0 then r_kept / r_base end;
  v_ret_prev := case when r_base_prev > 0 then r_kept_prev / r_base_prev end;

  -- Growing: new members this period against the previous one.
  if s_now = 0 and s_prev = 0 then
    v_status := 'watch'; v_reason := 'No new members joined in this period or the previous one.';
  elsif s_prev > 0 and (s_now - s_prev) / s_prev <= -c_growth_act_drop then
    v_status := 'act'; v_reason := pg_catalog.format('New members fell %s%% on the previous period.', pg_catalog.round((s_prev - s_now) / s_prev * 100));
  elsif s_now >= s_prev then
    v_status := 'on_track'; v_reason := case when s_prev = 0 then 'New members joined after none in the previous period.'
                                             else pg_catalog.format('New members up %s%% on the previous period.', pg_catalog.round((s_now - s_prev) / s_prev * 100)) end;
  else
    v_status := 'watch'; v_reason := pg_catalog.format('New members down %s%% on the previous period.', pg_catalog.round((s_prev - s_now) / s_prev * 100));
  end if;
  v_growing := pg_catalog.jsonb_build_object('status', v_status, 'metric', 'signups', 'value', s_now, 'previous', s_prev, 'reason', v_reason, 'section', 'acquisition');
  if v_status = 'act' then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'signups_drop', 'status', 'act', 'section', 'acquisition', 'text', v_reason);
  end if;

  -- Healthy: retention (previous period's active members active again), with activation.
  if r_base < c_min_base then
    v_status := 'watch';
    v_reason := pg_catalog.format('Too few active members in the previous period (%s) to judge retention.', r_base);
  elsif v_ret < c_retention_act or (a_new >= c_min_base and v_act < c_activation_act) then
    v_status := 'act';
    v_reason := pg_catalog.format('%s%% of last period''s active members came back%s.', pg_catalog.round(v_ret * 100),
                                  case when a_new > 0 then pg_catalog.format('; %s%% of new members activated', pg_catalog.round(v_act * 100)) else '' end);
  elsif v_ret >= c_retention_on_track and (a_new < c_min_base or v_act >= c_activation_on_track) then
    v_status := 'on_track';
    v_reason := pg_catalog.format('%s%% of last period''s active members came back%s.', pg_catalog.round(v_ret * 100),
                                  case when a_new > 0 then pg_catalog.format('; %s%% of new members activated', pg_catalog.round(v_act * 100)) else '' end);
  else
    v_status := 'watch';
    v_reason := pg_catalog.format('%s%% of last period''s active members came back%s.', pg_catalog.round(v_ret * 100),
                                  case when a_new > 0 then pg_catalog.format('; %s%% of new members activated', pg_catalog.round(v_act * 100)) else '' end);
  end if;
  v_healthy := pg_catalog.jsonb_build_object('status', v_status, 'metric', 'retention_rate', 'value', pg_catalog.round(v_ret, 4),
                                             'previous', pg_catalog.round(v_ret_prev, 4), 'reason', v_reason, 'section', 'active');
  if r_base >= c_min_base and v_ret < c_retention_act then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'retention_low', 'status', 'act', 'section', 'active',
                 'text', pg_catalog.format('Retention is %s%%, below %s%%.', pg_catalog.round(v_ret * 100), pg_catalog.round(c_retention_act * 100)));
  end if;
  if a_new >= c_min_base and a_new_prev >= c_min_base and v_act_prev - v_act >= c_activation_drop_act then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'activation_drop', 'status', 'act', 'section', 'acquisition',
                 'text', pg_catalog.format('Activation fell from %s%% to %s%% of new members.', pg_catalog.round(v_act_prev * 100), pg_catalog.round(v_act * 100)));
  end if;

  -- Economically sustainable: simulated CP issued, against the engine's platform ceiling, creator alerts and concentration.
  if refusals > 0 or (peak is not null and peak >= c_exposure_act) then
    v_status := 'act';
    v_reason := pg_catalog.format('The busiest day reached %s%% of the platform ceiling (%s refused).', pg_catalog.round(coalesce(peak, 0) * 100), refusals);
  elsif (peak is not null and peak >= c_exposure_watch) or creator_alerts > 0 or (top10 is not null and top10 >= c_concentration_watch) then
    v_status := 'watch';
    v_reason := case when peak is not null and peak >= c_exposure_watch
                       then pg_catalog.format('The busiest day reached %s%% of the platform ceiling.', pg_catalog.round(peak * 100))
                     when creator_alerts > 0 then pg_catalog.format('%s creator review alerts (above the creator floor).', creator_alerts)
                     else pg_catalog.format('The top 10%% of earners hold %s%% of this period''s CP.', pg_catalog.round(top10 * 100)) end;
  else
    v_status := 'on_track';
    v_reason := pg_catalog.format('Issuance within limits: busiest day at %s%% of the platform ceiling.', pg_catalog.round(coalesce(peak, 0) * 100));
  end if;
  v_econ := pg_catalog.jsonb_build_object('status', v_status, 'metric', 'simulated_cp_issued', 'value', cp_now, 'previous', cp_prev, 'reason', v_reason, 'section', 'points');
  if refusals > 0 or (peak is not null and peak >= c_exposure_act) then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'exposure_ceiling', 'status', 'act', 'section', 'points', 'text', v_reason);
  elsif peak is not null and peak >= c_exposure_watch then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'exposure_near_ceiling', 'status', 'watch', 'section', 'points',
                 'text', pg_catalog.format('Busiest day at %s%% of the platform ceiling.', pg_catalog.round(peak * 100)));
  end if;

  -- Needs attention: the concrete items, act first.
  if ref_bad > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'referral_suspicious', 'status', 'act', 'section', 'signals',
                 'text', pg_catalog.format('%s suspicious referral signals (lockstep joins or escalations).', ref_bad));
  elsif ref_joins >= c_referral_min_joins and ref_top >= c_top_referrer_watch then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'referral_concentrated', 'status', 'watch', 'section', 'signals',
                 'text', pg_catalog.format('One referrer brought %s%% of %s referral joins.', pg_catalog.round(ref_top * 100), ref_joins));
  end if;
  if overdue > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'holds_overdue', 'status', 'act', 'section', 'signals',
                 'text', pg_catalog.format('%s held awards are past their review date.', overdue));
  elsif open_holds > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'holds_open', 'status', 'watch', 'section', 'signals',
                 'text', pg_catalog.format('%s held awards wait for your decision.', open_holds));
  end if;
  if clusters > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'cluster_flags', 'status', 'act', 'section', 'signals',
                 'text', pg_catalog.format('%s closed cluster flags are open.', clusters));
  end if;
  if creator_alerts > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'creator_alerts', 'status', 'watch', 'section', 'signals',
                 'text', pg_catalog.format('%s creator review alerts this period.', creator_alerts));
  end if;
  if top10 is not null and top10 >= c_concentration_watch then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'concentration', 'status', 'watch', 'section', 'points',
                 'text', pg_catalog.format('The top 10%% of earners hold %s%% of this period''s CP.', pg_catalog.round(top10 * 100)));
  end if;
  if wl_waiting > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'waitlist_waiting', 'status', 'watch', 'section', 'waitlist',
                 'text', pg_catalog.format('%s applications have waited over %s days for your decision.', wl_waiting, p_waitlist #>> '{applications,waiting_days}'));
  end if;
  if wl_expiring > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'waitlist_expiring', 'status', 'watch', 'section', 'waitlist',
                 'text', pg_catalog.format('%s pending applications expire within %s days.', wl_expiring, p_waitlist #>> '{applications,expiring_days}'));
  end if;
  if inv_failed > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'invitations_failed', 'status', 'watch', 'section', 'waitlist',
                 'text', pg_catalog.format('%s invitations could not be delivered.', inv_failed));
  elsif inv_waiting > 0 then
    v_items := v_items || pg_catalog.jsonb_build_object('key', 'invitations_waiting', 'status', 'watch', 'section', 'waitlist',
                 'text', pg_catalog.format('%s invitations unanswered after %s days.', inv_waiting, p_waitlist #>> '{invitations,waiting_days}'));
  end if;
  -- Act before watch, otherwise in the order found.
  v_items := (select coalesce(pg_catalog.jsonb_agg(x.v order by (x.v ->> 'status') = 'act' desc, x.o), '[]'::jsonb)
              from pg_catalog.jsonb_array_elements(v_items) with ordinality x(v, o));

  return pg_catalog.jsonb_build_object(
    'growing', v_growing,
    'healthy', v_healthy,
    'sustainable', v_econ,
    'attention', pg_catalog.jsonb_build_object(
      'status', case when exists (select 1 from pg_catalog.jsonb_array_elements(v_items) x where x ->> 'status' = 'act') then 'act'
                     when pg_catalog.jsonb_array_length(v_items) > 0 then 'watch' else 'on_track' end,
      'metric', 'review_signals', 'value', sig_now, 'previous', sig_prev,
      'reason', case when pg_catalog.jsonb_array_length(v_items) = 0 then 'Nothing needs your attention.'
                     else pg_catalog.format('%s item%s need%s your attention.', pg_catalog.jsonb_array_length(v_items),
                                            case when pg_catalog.jsonb_array_length(v_items) = 1 then '' else 's' end,
                                            case when pg_catalog.jsonb_array_length(v_items) = 1 then 's' else '' end) end,
      'total', pg_catalog.jsonb_array_length(v_items),
      'items', (select coalesce(pg_catalog.jsonb_agg(x.v order by x.o), '[]'::jsonb)
                from pg_catalog.jsonb_array_elements(v_items) with ordinality x(v, o) where x.o <= 3)),
    'thresholds', pg_catalog.jsonb_build_object(
      'min_base', c_min_base, 'growth_act_drop', c_growth_act_drop,
      'retention_on_track', c_retention_on_track, 'retention_act', c_retention_act,
      'activation_on_track', c_activation_on_track, 'activation_act', c_activation_act, 'activation_drop_act', c_activation_drop_act,
      'exposure_watch', c_exposure_watch, 'exposure_act', c_exposure_act, 'concentration_watch', c_concentration_watch,
      'top_referrer_watch', c_top_referrer_watch, 'referral_min_joins', c_referral_min_joins,
      'platform_floor', p_limits -> 'platform_floor', 'creator_alert_floor', p_limits -> 'creator_alert_floor'));
end;
$$;
revoke all on function sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb) is 'SP-PRODUCT-005H (20270130300000), owner only: the four verdicts of the founder glance from one population''s figures (ops.founder_glance_population), the engine''s limits (sim.loyalty_founder_limits) and the waitlist (ops.founder_glance_waitlist): growing (sign-ups against the previous period), healthy (retention, with activation), economically sustainable (simulated CP issued; the busiest day against the platform ceiling, ceiling refusals, creator alerts, concentration), needs attention (up to three items, act before watch, each naming its section). Each has a status (on_track, watch, act), one number with the previous period''s and a one-line reason. The thresholds are named constants, returned as thresholds: proposals for the founder to confirm. A pure calculation.';

-- ---------------------------------------------------------------------------
-- 6. The glance report (owner only).

create function sim.loyalty_founder_glance_report(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_genuine uuid[];
  v_limits jsonb;
  v_pg jsonb;
  v_wl jsonb;
begin
  if p_days is null or p_days not in (7, 28, 90, 365) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Genuine accounts only, as everywhere on the founder dashboard.
  select coalesce(array_agg(g.member_id) filter (where g.grp = 'genuine'), '{}') into v_genuine
  from sim.loyalty_founder_groups() g;
  v_limits := sim.loyalty_founder_limits(p_days);
  v_pg := ops.founder_glance_population(p_days, v_genuine);
  v_wl := ops.founder_glance_waitlist(p_days);
  return pg_catalog.jsonb_build_object(
    'label', 'Founder only. Aggregates: no member is named. Activity figures count genuine members only; founder, tester, test, sample and excluded accounts are left out. Connection Points are simulated and never redeemable; money figures are research assumptions.',
    'days', p_days, 'since', pg_catalog.now() - pg_catalog.make_interval(days => p_days), 'generated_at', pg_catalog.now(),
    'time_zone', 'America/Toronto',
    'limits', v_limits,
    'genuine', v_pg || pg_catalog.jsonb_build_object('waitlist', v_wl, 'glance', sim.loyalty_founder_verdicts(v_pg, v_limits, v_wl)));
end;
$$;
revoke all on function sim.loyalty_founder_glance_report(integer) from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_glance_report(integer) is 'SP-PRODUCT-005H (20270130300000), owner only: the founder glance for the last 7, 28, 90 or 365 days (invalid_request otherwise): genuine activity (the genuine group of sim.loyalty_founder_groups) with the waitlist and invitations, its four verdicts, and the engine''s platform-wide issuance limits. Counts, sums and shares; no member identity. Read only.';

-- ---------------------------------------------------------------------------
-- 7. The founder's read: the access checks of public.app_founder_intelligence, exactly.

create function public.app_founder_glance(p_days integer default 28)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_founder uuid := social.current_founder();
begin
  if not ops.feature_on('founder_intelligence') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  return sim.loyalty_founder_glance_report(p_days);
end;
$$;
comment on function public.app_founder_glance(integer) is 'SP-PRODUCT-005H (20270130300000), founder only, while founder_intelligence is on (not_available otherwise): the founder dashboard''s glance for the last 7, 28, 90 or 365 days (invalid_request otherwise): four verdicts (growing, healthy, economically sustainable, needs attention) and acquisition, activation, retention, creators and supporters, simulated Connection Points against the engine''s limits, Cliques, referral quality and suspicious activity, waitlist and invitations; genuine members only, as on the rest of the founder dashboard. Aggregates only. Writes nothing. Cache-Control: no-store.';
revoke all on function public.app_founder_glance(integer) from public, anon;
grant execute on function public.app_founder_glance(integer) to authenticated;
