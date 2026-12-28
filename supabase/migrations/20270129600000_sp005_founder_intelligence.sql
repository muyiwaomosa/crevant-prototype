-- SP-PRODUCT-005H (Staging): the founder intelligence dashboard, behind the founder_intelligence switch (created off by
-- 20270129200000). Founder decisions of Dec 18, 2026 (consolidated implementation authorization: Staging
-- implementation; no Production activation, no economic activation). Held from member Production until a separate
-- release approval. Client contract: src/app/api.ts (founderIntelligence), src/app/founderIntelligence.tsx (Control
-- Center, founder only).
--
-- One founder-only read, public.app_founder_intelligence(p_days), for the last 7, 28, 90 or 365 days. Aggregates only:
-- counts, sums, shares and distributions; never a member's id, name, username or any single member's figure (no
-- existing report's holds review is repeated here: holds are counted, and decided where they always were). Refused for
-- anyone but the founder (social.current_founder), and not_available while founder_intelligence is off. Cache-Control:
-- no-store. It writes nothing, and changes no earning rule, award, balance or ledger.
--
-- Account groups (H11), decided at read time from the existing classifiers, never an exemption: founder, test (the
-- tester cohort) and sample (analytics.class_for 'simulated': Splitpost-managed sample creators, synthetic and managed
-- accounts); 'other' are actual accounts ops.champions_excluded leaves out (the official account, administrators,
-- accounts restricted, suspended or under an account hold right now); everyone else is genuine pilot activity. Unless a
-- figure says otherwise it is genuine accounts only (both sides, for a viewer and creator pair).
--
-- Sides (adopted founder default): referral points belong on the supporter side, with views and Boosts (view, boost,
-- referral); the creator side is creator_share and reaction_share; 'other' is feedback recognition and legacy points.
--
-- Sources, each labelled in the answer and the app:
--   * live: the engine in force (sim.loyalty_ledger and the legacy sim.points_ledger, through the confirmed states the
--     one balance uses). These are the pilot's actual Connection Points: simulated, never redeemable.
--   * live creator side (sim.loyalty_live_shares): written only while live_points is on (created off); empty until then.
--   * shadow: the earlier v3.1 proposal (superseded by the revised economy of Dec 18, 2026) (sim.shadow_ledger, sim.shadow_pairs, sim.shadow_qualifications), computed only
--     when the founder runs the shadow engine. Simulation only.
--   * exposure (H10): the revised economy's simulated reward pool (SP-PRODUCT-005I, founder instruction of Dec 18, 2026):
--     CA$3 per 1,000 qualified engagements across both participants (not per 1,000 CP), and the effective value per
--     1,000 CP that pool implies at the points actually issued. Founder only, never shown to members; nothing is
--     redeemable or paid.
--
-- The revised economy (1 CP per participant per qualified engagement, monthly relationship multipliers 1, 1.5, 2, 2.5,
-- 3.75, a 50/50 creator and supporter split, fixed-precision points) has no engine yet. Figures it alone can supply
-- (the average multiplier and the multiplier distribution) are null and listed under economy.pending, never derived
-- from the superseded 4, 6, 8, 10, 15 CP levels, which this report does not read. Every amount is numeric: points are
-- never assumed whole.
--
--   H1 issuance per day (week for 90 days, month for 365) with the cumulative total; H2 creator and supporter
--   allocations (the economy key: qualified engagements, points by side against the 50/50 split); H3 reaction
--   attribution including withheld shares; H4 qualification against the provisional 2,500 CP threshold and the
--   candidate thresholds (250, 500, 1,000, 1,500, 2,500); H5 weekly active consumers, creators and connections; H6
--   retention (multipliers pending the revised engine); H7 concentration (top 1% and 10% shares, Gini); H8 holds,
--   decisions, integrity flags and review signals (all accounts, and open holds by group); H9 referrals (10 CP once
--   per joiner); H10 the simulated pool; H11 the groups.
--
-- Rollback: scripts/db/staging-rollback-sp005-founder-intelligence.sql (tested by
-- scripts/db/rollback-sp005-founder-intelligence-test.sh).

-- ---------------------------------------------------------------------------
-- 1. The account groups (H11), read time only.

create function sim.loyalty_founder_groups()
returns table (member_id uuid, grp text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         case c.k when 'founder' then 'founder' when 'test' then 'test' when 'simulated' then 'sample'
                  else case when ops.champions_excluded(u.id) then 'other' else 'genuine' end end
  from auth.users u cross join lateral (select analytics.class_for(u.id) as k) c;
$$;
revoke all on function sim.loyalty_founder_groups() from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_groups() is 'SP-PRODUCT-005H (20270129600000), owner only: every account''s reporting group for the founder dashboard, at read time: founder, test, sample (analytics.class_for simulated), other (actual accounts ops.champions_excluded leaves out: official, administrators, restricted, suspended or held) or genuine. Decides nothing else; no exemption.';

-- ---------------------------------------------------------------------------
-- 2. Every issued entry of the engine in force, with its current state (read only).

create function sim.loyalty_founder_entries()
returns table (member_id uuid, source text, points numeric, at timestamptz, state text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.member_id, case l.component when 'base' then 'view' when 'bonus' then 'boost' else l.component end,
         l.points::numeric, l.created_at, sim.loyalty_entry_state(l.id)
  from sim.loyalty_ledger l
  where l.reverses is null and l.points > 0 and l.source_key not like 'loyalty:rehearsal:%'
  union all
  select l.member_id,
         case when l.action in ('qualified_referral', 'own_audience_referral') then 'referral'
              when l.action = 'feedback_recognition' then 'feedback_recognition' else 'legacy' end,
         l.points::numeric, l.created_at, sim.award_state(l.id)
  from sim.points_ledger l
  where l.member_id is not null and l.reverses is null and l.points > 0;
$$;
revoke all on function sim.loyalty_founder_entries() from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_entries() is 'SP-PRODUCT-005H (20270129600000), owner only: every issued entry of the engine in force (loyalty ledger: view, boost, creator_share, reaction_share; legacy ledger: referral, feedback_recognition, legacy) with its current state (recognized, approved and settled are confirmed). Read only.';

-- ---------------------------------------------------------------------------
-- 3. Concentration of a set of points (H7): members, total, top 1% and top 10% shares, Gini.

create function sim.loyalty_founder_concentration(p_points numeric[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with x as (select v, pg_catalog.row_number() over (order by v) as i, count(*) over () as n, sum(v) over () as t
             from unnest(p_points) v where v > 0),
       d as (select v, pg_catalog.row_number() over (order by v desc) as r, n, t from x)
  select pg_catalog.jsonb_build_object(
    'members', coalesce((select max(n) from x), 0),
    'points', coalesce((select max(t) from x), 0),
    'top1_share', (select pg_catalog.round(sum(v) / nullif(max(t), 0), 4) from d where r <= pg_catalog.ceil(n * 0.01)),
    'top10_share', (select pg_catalog.round(sum(v) / nullif(max(t), 0), 4) from d where r <= pg_catalog.ceil(n * 0.10)),
    'gini', (select pg_catalog.round(2 * sum(i * v) / nullif(max(n) * max(t), 0) - (max(n) + 1)::numeric / max(n), 4) from x));
$$;
revoke all on function sim.loyalty_founder_concentration(numeric[]) from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_concentration(numeric[]) is 'SP-PRODUCT-005H (20270129600000): for the positive values given, the number of members, the total, the share held by the top 1% and the top 10% (at least one member each) and the Gini coefficient. A pure calculation.';

-- ---------------------------------------------------------------------------
-- 4. The report (owner only).

create function sim.loyalty_founder_intelligence(p_days integer)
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
  v_bucket text := case when p_days <= 28 then 'day' when p_days <= 90 then 'week' else 'month' end;
  v_tz constant text := 'America/Toronto';
  v_ls sim.loyalty_live_settings;
  v_sc sim.shadow_configs := sim.shadow_config_active();
  -- The revised economy's research benchmark (founder only, simulated): CA$3 per 1,000 qualified engagements.
  v_pool_cents constant numeric := 300;
  v_candidates constant numeric[] := array[250, 500, 1000, 1500, 2500];
  v_live jsonb := sim.loyalty_live_report(p_days);
  v_groups constant text[] := array['genuine', 'founder', 'test', 'sample', 'other'];
begin
  if p_days is null or p_days not in (7, 28, 90, 365) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_ls from sim.loyalty_live_settings s where s.id;
  return (
    with g as materialized (select * from sim.loyalty_founder_groups()),
    e as materialized (
      select x.member_id, x.source, x.points, x.at, x.state, coalesce(g.grp, 'deleted') as grp,
             x.state in ('recognized', 'approved', 'settled') as confirmed
      from sim.loyalty_founder_entries() x left join g on g.member_id = x.member_id),
    ge as materialized (select * from e where e.grp = 'genuine'),
    aw as materialized (
      select a.id, a.member_id, a.creator_id, a.qualified_at, a.created_at, a.outcome, a.reason, a.hold_reasons, a.review_due_at,
             coalesce(gv.grp, 'deleted') as vg, coalesce(gc.grp, 'deleted') as cg
      from sim.loyalty_awards a left join g gv on gv.member_id = a.member_id left join g gc on gc.member_id = a.creator_id),
    buckets as (
      select b::timestamp as start
      from pg_catalog.generate_series(pg_catalog.date_trunc(v_bucket, v_since at time zone v_tz),
                                      pg_catalog.date_trunc(v_bucket, v_now at time zone v_tz),
                                      ('1 ' || v_bucket)::interval) b),
    weeks as (
      select w::timestamp as start
      from pg_catalog.generate_series(pg_catalog.date_trunc('week', v_since at time zone v_tz),
                                      pg_catalog.date_trunc('week', v_now at time zone v_tz), interval '1 week') w),
    wa as (
      select pg_catalog.date_trunc('week', a.qualified_at at time zone v_tz) as wk, a.member_id, a.creator_id from aw a
      where a.outcome <> 'not_awarded' and a.vg = 'genuine' and a.cg = 'genuine' and a.qualified_at >= v_since),
    bal as materialized (
      select gm.member_id,
             coalesce(sum(x.points) filter (where x.confirmed), 0)::numeric as balance,
             coalesce(sum(x.points) filter (where x.state in ('recognized', 'approved')), 0)::numeric as outstanding
      from g gm left join e x on x.member_id = gm.member_id
      where gm.grp = 'genuine' group by gm.member_id),
    rs as materialized (
      select s.* from sim.loyalty_live_shares s join g on g.member_id = s.viewer_id
      where g.grp = 'genuine' and s.attribution <> 'post' and s.created_at >= v_since),
    sl as materialized (
      select l.* from sim.shadow_ledger l join g on g.member_id = l.member_id where g.grp = 'genuine'),
    reg as materialized (
      select r.user_id, r.referrer_id, coalesce(gr.grp, 'deleted') as rg,
             exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null) as verified
      from ops.registrations r left join g gr on gr.member_id = r.referrer_id
      where r.kind = 'referral' and r.referrer_id is not null and r.claimed_at >= v_since),
    ref as materialized (select * from ge where ge.source = 'referral' and ge.at >= v_since),
    -- Qualified engagements: awarded qualified views between genuine viewers and creators, issued and not reversed.
    qe as materialized (
      select a.qualified_at from aw a
      where a.vg = 'genuine' and a.cg = 'genuine' and a.outcome = 'issued' and sim.loyalty_award_state(a.id) = 'issued'),
    side as materialized (
      select coalesce(sum(x.points) filter (where x.source in ('view', 'boost', 'referral')), 0) as supporter,
             coalesce(sum(x.points) filter (where x.source in ('creator_share', 'reaction_share')), 0) as creator,
             coalesce(sum(x.points) filter (where x.source not in ('view', 'boost', 'referral', 'creator_share', 'reaction_share')), 0) as other,
             coalesce(sum(x.points), 0) as total
      from ge x where x.confirmed and x.at >= v_since),
    tot as materialized (
      select (select count(*) from qe where qe.qualified_at >= v_since) as qe_period, (select count(*) from qe) as qe_all,
             (select coalesce(sum(x.points), 0) from ge x where x.confirmed and x.at >= v_since) as cp_period,
             (select coalesce(sum(x.points), 0) from ge x where x.confirmed) as cp_all)
    select pg_catalog.jsonb_build_object(
      'label', 'Founder only. Aggregates of the pilot''s activity: no member is named. Connection Points are simulated and never redeemable; money figures are research assumptions.',
      'days', p_days, 'since', v_since, 'generated_at', v_now, 'time_zone', v_tz,
      'sources', pg_catalog.jsonb_build_object(
        'live_points_on', coalesce((v_live ->> 'switch_on')::boolean, false),
        'live_shares', (select count(*) from sim.loyalty_live_shares),
        'shadow_engine_on', ops.feature_on('shadow_engine'),
        'shadow_config', v_sc.version,
        'shadow_last_run', (select max(r.finished_at) from sim.shadow_runs r),
        'shadow_entries', (select count(*) from sim.shadow_ledger)),

      -- H11: the groups (accounts, and confirmed points issued in the period).
      'groups', (select pg_catalog.jsonb_object_agg(k, pg_catalog.jsonb_build_object(
                   'accounts', (select count(*) from g where g.grp = k),
                   'points_period', (select coalesce(sum(x.points), 0) from e x where x.grp = k and x.confirmed and x.at >= v_since)))
                 from unnest(v_groups) k),

      -- H1: issuance (live, genuine).
      'issuance', pg_catalog.jsonb_build_object(
        'confirmed_all_time', (select coalesce(sum(x.points), 0) from ge x where x.confirmed),
        'confirmed_period', (select coalesce(sum(x.points), 0) from ge x where x.confirmed and x.at >= v_since),
        'members_period', (select count(distinct x.member_id) from ge x where x.confirmed and x.at >= v_since),
        'pending_now', (select coalesce(sum(x.points), 0) from ge x where x.state = 'pending_review'),
        'reversed_period', (select coalesce(sum(x.points), 0) from ge x where x.state in ('rejected', 'reversal') and x.at >= v_since),
        'bucket', v_bucket,
        'series', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'start', pg_catalog.to_char(b.start, 'YYYY-MM-DD'),
                     'points', (select coalesce(sum(x.points), 0) from ge x
                                where x.confirmed and x.at >= v_since and pg_catalog.date_trunc(v_bucket, x.at at time zone v_tz) = b.start),
                     'cumulative', (select coalesce(sum(x.points), 0) from ge x
                                    where x.confirmed and (x.at at time zone v_tz) < b.start + ('1 ' || v_bucket)::interval)) order by b.start), '[]'::jsonb)
                   from buckets b)),

      -- H2 and the revised economy: qualified engagements and points by side against the 50/50 split (live, genuine).
      'economy', (select pg_catalog.jsonb_build_object(
        'model', 'SP-PRODUCT-005I revised economy (founder, Dec 18, 2026): 1 CP per participant per qualified engagement, monthly relationship multipliers, 50/50 creator and supporter split',
        'engine', 'pending',
        'qualified_engagements_period', t.qe_period,
        'qualified_engagements_all_time', t.qe_all,
        'engagements_series', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'start', pg_catalog.to_char(b.start, 'YYYY-MM-DD'),
                                 'engagements', (select count(*) from qe where qe.qualified_at >= v_since
                                                   and pg_catalog.date_trunc(v_bucket, qe.qualified_at at time zone v_tz) = b.start)) order by b.start), '[]'::jsonb)
                               from buckets b),
        'points_by_side', pg_catalog.jsonb_build_object('supporter', sd.supporter, 'creator', sd.creator, 'other', sd.other),
        'target_creator_share', 0.5,
        'creator_share', case when sd.supporter + sd.creator > 0 then pg_catalog.round(sd.creator / (sd.supporter + sd.creator), 4) end,
        'points_per_engagement', case when t.qe_period > 0 then pg_catalog.round(sd.total / t.qe_period, 4) end,
        'average_multiplier', null,
        'multiplier_distribution', null,
        'pending', pg_catalog.jsonb_build_array('average_multiplier', 'multiplier_distribution'))
        from tot t cross join side sd),

      -- H2: audience and creator allocations (live, and the shadow simulation), genuine receivers.
      'allocations', pg_catalog.jsonb_build_object(
        'live', pg_catalog.jsonb_build_object(
          'by_source', (select pg_catalog.jsonb_object_agg(k, (select coalesce(sum(x.points), 0) from ge x where x.confirmed and x.at >= v_since and x.source = k))
                        from unnest(array['view', 'boost', 'creator_share', 'reaction_share', 'referral', 'feedback_recognition', 'legacy']) k),
          'audience_members', (select count(distinct x.member_id) from ge x where x.confirmed and x.at >= v_since and x.source in ('view', 'boost', 'referral')),
          'creator_members', (select count(distinct x.member_id) from ge x where x.confirmed and x.at >= v_since and x.source in ('creator_share', 'reaction_share')),
          'both_members', (select count(*) from (
                             select x.member_id from ge x where x.confirmed and x.at >= v_since
                             group by x.member_id
                             having bool_or(x.source in ('view', 'boost', 'referral')) and bool_or(x.source in ('creator_share', 'reaction_share'))) y)),
        'shadow', pg_catalog.jsonb_build_object(
          'by_kind', (select pg_catalog.jsonb_object_agg(k, (select coalesce(sum(l.points), 0) from sl l where l.kind = k and l.created_at >= v_since))
                      from unnest(array['view', 'creator', 'reaction_original', 'referral']) k),
          'audience_members', (select count(distinct l.member_id) from sl l where l.kind = 'view' and l.created_at >= v_since),
          'creator_members', (select count(distinct l.member_id) from sl l where l.kind in ('creator', 'reaction_original') and l.created_at >= v_since))),

      -- H3: reaction attribution, with what was withheld (live creator side) and the shadow split.
      'reactions', pg_catalog.jsonb_build_object(
        'live', pg_catalog.jsonb_build_object(
          'awards', (select count(*) from rs),
          'author_points', (select coalesce(sum(s.creator_points), 0) from rs s),
          'original_points', (select coalesce(sum(s.original_points), 0) from rs s),
          'withheld_points', (select coalesce(sum(s.withheld_points), 0) from rs s),
          'by_attribution', coalesce((select pg_catalog.jsonb_object_agg(y.attribution, y.n) from (select s.attribution, count(*) as n from rs s group by 1) y), '{}'::jsonb),
          'withheld_by_reason', coalesce((select pg_catalog.jsonb_object_agg(y.withheld_reason, y.p) from (
                                            select s.withheld_reason, sum(s.withheld_points) as p from rs s where s.withheld_points > 0 group by 1) y), '{}'::jsonb)),
        'shadow', pg_catalog.jsonb_build_object(
          'original_entries', (select count(*) from sl l where l.kind = 'reaction_original' and l.created_at >= v_since),
          'original_points', (select coalesce(sum(l.points), 0) from sl l where l.kind = 'reaction_original' and l.created_at >= v_since),
          'author_entries', (select count(*) from sl l where l.kind = 'creator' and l.created_at >= v_since
                               and exists (select 1 from sim.shadow_reaction_links k where k.reaction_post_id = l.post_id)),
          'author_points', (select coalesce(sum(l.points), 0) from sl l where l.kind = 'creator' and l.created_at >= v_since
                              and exists (select 1 from sim.shadow_reaction_links k where k.reaction_post_id = l.post_id)))),

      -- H4: qualification against the provisional threshold (confirmed balances, all time).
      'qualification', pg_catalog.jsonb_build_object(
        'threshold', v_ls.qualification_threshold,
        'provisional', v_ls.threshold_provisional,
        'members', (select count(*) from bal),
        'reached', (select count(*) from bal b where b.balance >= v_ls.qualification_threshold),
        'median_balance', (select pg_catalog.percentile_cont(0.5) within group (order by b.balance) from bal b where b.balance > 0),
        'bands', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('from', z.lo, 'to', z.hi,
                    'members', (select count(*) from bal b where b.balance >= z.lo and (z.hi is null or b.balance <= z.hi))) order by z.lo)
                  from (values (0::bigint, 0::bigint), (1, v_ls.qualification_threshold / 5 - 1),
                               (v_ls.qualification_threshold / 5, v_ls.qualification_threshold / 2 - 1),
                               (v_ls.qualification_threshold / 2, v_ls.qualification_threshold - 1),
                               (v_ls.qualification_threshold, null)) z(lo, hi)),
        'candidates', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('threshold', c.t,
                         'reached', (select count(*) from bal b where b.balance >= c.t)) order by c.t)
                       from unnest(v_candidates) c(t)),
        'preferred_candidate', 500,
        'shadow_qualified', (select count(*) from sim.shadow_qualifications q join g on g.member_id = q.member_id where g.grp = 'genuine')),

      -- H5: weekly active consumers, creators and connections (Toronto weeks; awarded qualified views, genuine pairs).
      'connections', pg_catalog.jsonb_build_object(
        'weeks', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'start', pg_catalog.to_char(w.start, 'YYYY-MM-DD'),
                    'consumers', (select count(distinct x.member_id) from wa x where x.wk = w.start),
                    'creators', (select count(distinct x.creator_id) from wa x where x.wk = w.start),
                    'connections', (select count(*) from (select distinct x.member_id, x.creator_id from wa x where x.wk = w.start) y)) order by w.start), '[]'::jsonb)
                  from weeks w),
        'consumers_period', (select count(distinct x.member_id) from wa x),
        'creators_period', (select count(distinct x.creator_id) from wa x),
        'connections_period', (select count(*) from (select distinct x.member_id, x.creator_id from wa x) y)),

      -- H6: retention (genuine viewers active in the previous period and again in this one). Relationship multipliers
      -- come with the revised engine; the superseded levels are not read.
      'retention', pg_catalog.jsonb_build_object(
        'active_previous', (select count(distinct a.member_id) from aw a
                            where a.vg = 'genuine' and a.outcome <> 'not_awarded' and a.qualified_at >= v_prev and a.qualified_at < v_since),
        'retained', (select count(distinct a.member_id) from aw a
                     where a.vg = 'genuine' and a.outcome <> 'not_awarded' and a.qualified_at >= v_prev and a.qualified_at < v_since
                       and exists (select 1 from aw b where b.member_id = a.member_id and b.outcome <> 'not_awarded' and b.qualified_at >= v_since)),
        'active_period', (select count(distinct a.member_id) from aw a where a.vg = 'genuine' and a.outcome <> 'not_awarded' and a.qualified_at >= v_since),
        'multipliers', null,
        'multipliers_pending', true),

      -- H7: concentration of confirmed points issued in the period (live), and of shadow points in the period.
      'concentration', pg_catalog.jsonb_build_object(
        'all', sim.loyalty_founder_concentration(array(select sum(x.points) from ge x where x.confirmed and x.at >= v_since group by x.member_id)),
        'audience', sim.loyalty_founder_concentration(array(select sum(x.points) from ge x where x.confirmed and x.at >= v_since and x.source in ('view', 'boost', 'referral') group by x.member_id)),
        'creator', sim.loyalty_founder_concentration(array(select sum(x.points) from ge x where x.confirmed and x.at >= v_since and x.source in ('creator_share', 'reaction_share') group by x.member_id)),
        'balances', sim.loyalty_founder_concentration(array(select b.balance from bal b)),
        'shadow_audience', sim.loyalty_founder_concentration(array(select sum(l.points) from sl l where l.kind = 'view' and l.created_at >= v_since group by l.member_id)),
        'shadow_creator', sim.loyalty_founder_concentration(array(select sum(l.points) from sl l where l.kind in ('creator', 'reaction_original') and l.created_at >= v_since group by l.member_id))),

      -- H8: suspicious activity, holds and decisions (every account; open holds also by group).
      'integrity', pg_catalog.jsonb_build_object(
        'awards', pg_catalog.jsonb_build_object(
          'issued', (select count(*) from aw a where a.created_at >= v_since and a.outcome = 'issued'),
          'pending_review', (select count(*) from aw a where a.created_at >= v_since and a.outcome = 'pending_review'),
          'not_awarded', (select count(*) from aw a where a.created_at >= v_since and a.outcome = 'not_awarded')),
        'not_awarded_by_reason', coalesce((select pg_catalog.jsonb_object_agg(y.reason, y.n) from (
                                             select a.reason, count(*) as n from aw a where a.created_at >= v_since and a.outcome = 'not_awarded' group by 1) y), '{}'::jsonb),
        'hold_reasons', coalesce((select pg_catalog.jsonb_object_agg(y.h, y.n) from (
                                    select h, count(*) as n from aw a cross join unnest(a.hold_reasons) h
                                    where a.created_at >= v_since and a.outcome = 'pending_review' group by 1) y), '{}'::jsonb),
        'open_holds', (select count(*) from aw a where a.outcome = 'pending_review' and sim.loyalty_award_state(a.id) = 'pending_review'),
        'open_ring_holds', coalesce((v_live ->> 'open_ring_holds')::bigint, 0),
        'overdue_holds', (select count(*) from aw a where a.outcome = 'pending_review' and a.review_due_at < v_now and sim.loyalty_award_state(a.id) = 'pending_review'),
        'open_holds_by_group', (select pg_catalog.jsonb_object_agg(k, (select count(*) from aw a where a.vg = k and a.outcome = 'pending_review'
                                                                                                   and sim.loyalty_award_state(a.id) = 'pending_review'))
                                from unnest(v_groups) k),
        'decisions', pg_catalog.jsonb_build_object(
          'released', (select count(*) from sim.loyalty_ledger l where l.reverses is not null and l.status = 'approved' and l.created_at >= v_since),
          'declined', (select count(*) from sim.loyalty_ledger l where l.reverses is not null and l.status = 'rejected' and l.created_at >= v_since),
          'reversed', (select count(*) from sim.loyalty_ledger l where l.reverses is not null and l.status = 'reversal' and l.created_at >= v_since),
          'restored', (select count(*) from sim.loyalty_ledger l where l.reverses is not null and l.status = 'recognized' and l.created_at >= v_since),
          'by_founder', (select count(*) from sim.loyalty_ledger l where l.reverses is not null and l.actor like 'founder:%' and l.created_at >= v_since),
          'automatic', (select count(*) from sim.loyalty_ledger l where l.reverses is not null and l.actor = 'engine' and l.created_at >= v_since)),
        'flags', coalesce((select pg_catalog.jsonb_object_agg(y.kind, y.n) from (
                             select f.kind, count(*) as n from sim.integrity_flags f where f.day >= (v_since at time zone v_tz)::date group by 1) y), '{}'::jsonb),
        'signals_opened', (select count(*) from sim.loyalty_review_signals s where s.created_at >= v_since),
        'signals_open', (select count(*) from sim.loyalty_review_signals s
                         where not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)),
        'findings_confirmed', (select count(*) from sim.loyalty_signal_resolutions r where r.outcome = 'confirmed' and r.resolved_at >= v_since),
        'account_holds_open', (select count(*) from sim.financial_holds h
                               where h.scope = 'account' and not exists (select 1 from sim.financial_hold_releases r where r.hold_id = h.id)),
        'legacy_holds_open', (select count(*) from sim.award_holds h
                              where not exists (select 1 from sim.award_hold_releases r where r.award_id = h.award_id))),

      -- H9: referrals (the referrer genuine): 10 CP once per joiner, nothing more.
      'referrals', pg_catalog.jsonb_build_object(
        'joined', (select count(*) from reg r where r.rg = 'genuine'),
        'verified', (select count(*) from reg r where r.rg = 'genuine' and r.verified),
        'referrers', (select count(distinct r.referrer_id) from reg r where r.rg = 'genuine'),
        'joined_other_referrers', (select count(*) from reg r where r.rg <> 'genuine'),
        'awarded', (select count(*) from ref x where x.confirmed),
        'points', (select coalesce(sum(x.points), 0) from ref x where x.confirmed),
        'pending', (select count(*) from ref x where x.state = 'pending_review'),
        'reversed', (select count(*) from ref x where x.state in ('rejected', 'reversal')),
        'points_values', coalesce((select pg_catalog.jsonb_object_agg(y.p::text, y.n) from (
                                     select x.points as p, count(*) as n from ref x where x.confirmed group by 1) y), '{}'::jsonb),
        'rule_points', 10,
        'shadow_referral_points', (select coalesce(sum(l.points), 0) from sl l where l.kind = 'referral' and l.created_at >= v_since)),

      -- H10: the revised economy's simulated reward pool (founder only; nothing is redeemable or paid): CA$3 per 1,000
      -- qualified engagements, and the value per 1,000 CP that implies at the points actually issued.
      'exposure', (select pg_catalog.jsonb_build_object(
        'pool_cents_per_1000_engagements', v_pool_cents,
        'qualified_engagements_period', t.qe_period,
        'qualified_engagements_all_time', t.qe_all,
        'pool_period_cents', pg_catalog.round(t.qe_period * v_pool_cents / 1000, 2),
        'pool_all_time_cents', pg_catalog.round(t.qe_all * v_pool_cents / 1000, 2),
        'points_period', t.cp_period,
        'points_all_time', t.cp_all,
        'effective_cents_per_1000_cp_period', case when t.cp_period > 0 then pg_catalog.round(t.qe_period * v_pool_cents / t.cp_period, 2) end,
        'effective_cents_per_1000_cp_all_time', case when t.cp_all > 0 then pg_catalog.round(t.qe_all * v_pool_cents / t.cp_all, 2) end,
        'outstanding_points', (select coalesce(sum(b.outstanding), 0) from bal b),
        'over_threshold_points', (select coalesce(sum(b.outstanding), 0) from bal b where b.balance >= v_ls.qualification_threshold),
        'shadow_outstanding_points', (select coalesce(sum(l.points), 0) from sl l),
        'redeemable', false) from tot t))
  );
end;
$$;
revoke all on function sim.loyalty_founder_intelligence(integer) from public, anon, authenticated, service_role;
comment on function sim.loyalty_founder_intelligence(integer) is 'SP-PRODUCT-005H (20270129600000), owner only: the founder dashboard''s aggregates over the last p_days (7, 28, 90 or 365): issuance with its cumulative total, allocations, reaction attribution and withheld shares, qualification (provisional and candidate thresholds), weekly connections, retention, concentration, holds and integrity, referrals, qualified engagements and points by side, the revised economy''s simulated pool (CA$3 per 1,000 qualified engagements), by account group. Amounts numeric; multiplier figures pending the revised engine. Genuine accounts only unless a figure says otherwise; counts and sums, no member identity. Read only.';

-- ---------------------------------------------------------------------------
-- 5. The founder's read.

create function public.app_founder_intelligence(p_days integer default 28)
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
  return sim.loyalty_founder_intelligence(p_days);
end;
$$;
comment on function public.app_founder_intelligence(integer) is 'SP-PRODUCT-005H (20270129600000), founder only, while founder_intelligence is on (not_available otherwise): the founder dashboard for the last 7, 28, 90 or 365 days (invalid_request otherwise). Aggregates only (sim.loyalty_founder_intelligence), genuine pilot activity apart from founder, test, sample and other excluded accounts, each source labelled (live engine, live creator side, shadow simulation of the superseded v3.1 proposal, simulated pool). Writes nothing. Cache-Control: no-store.';
revoke all on function public.app_founder_intelligence(integer) from public, anon;
grant execute on function public.app_founder_intelligence(integer) to authenticated;
