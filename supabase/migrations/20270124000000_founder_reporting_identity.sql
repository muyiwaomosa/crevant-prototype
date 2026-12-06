-- SP-ACT-001 founder decision F13: founder activity separately identifiable in
-- the business validation reports. Operator guide:
-- docs/sp-act-001/SAMPLE-ECONOMICS.md (section 4 and 5). Held from member
-- Production until the founder approves SP-ACT-001 for member Production
-- (supabase/members-held-migrations.txt).
--
-- F13 (founder, verbatim): "Approve the three reporting classes. Make founder
-- activity separately identifiable in business validation reports without
-- introducing another rewards engine or changing the North Star Metric."
--
-- The three reporting classes of 20270122000000 are unchanged: the founder's
-- own behaviour stays in class 1 (with genuine creators) and class 2 (with
-- sample creators). Each founder report now also shows the founder's share
-- of every class, so a class can be read with and without the founder:
--
--   * app_founder_reporting_classes(p_days) (through ops.reporting_classes_report)
--     keeps every key it had, with the same figures, and gains
--     founder_activity: per fact and class, the facts BY the founder (the
--     founder acting), the facts of other accounts WITH the founder's content
--     (the founder as the creator) and the facts EXCLUDING the founder on
--     either side; and this week's North Star pairs per class, founder
--     dependent (the founder on either side, the founder_dependent flag
--     ops.connections already carries) and excluding the founder.
--   * app_founder_activation_measures() (through ops.activation_measures_report)
--     keeps every key it had and gains founder_activity. The founder is
--     never a measured member there (20270122000000), so the only founder
--     activity in those measures is genuine members' activity with the
--     founder's own content (class 1): how many class 1 members engaged with
--     it, how many class 1 follows went to the founder, and how many members
--     activated within 7 days would still have activated without the founder
--     (a follow and a qualified view of another creator within 7 days).
--
-- The founder: the account in the founder cohort of ops.member_access, the
-- same identification as social.current_founder(), analytics.class_for
-- ('founder') and the North Star's founder_dependent flag.
--
-- Not changed: the North Star (ops.connections), every other founder figure,
-- the reporting class rules (analytics.reporting_class), the analytics views,
-- the founder functions themselves (same signatures, grants, founder check
-- and jsonb answer; only keys are added), and anything in settlement,
-- qualification, points or rewards. No new function, table or privilege:
-- the two owner-only report functions are replaced in place (same
-- signature, security definer, empty search path, no client privilege).
-- Rollback (staging only): scripts/db/staging-rollback-founder-reporting-identity.sql.

-- ---------------------------------------------------------------------------
-- 1. Reporting classes, with the founder's share of each class.

create or replace function ops.reporting_classes_report(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select least(greatest(coalesce(p_days, 28), 1), 400) as days),
  founder as (select a.user_id from ops.member_access a where a.cohort = 'founder'),
  fact_rows as (
    select f.fact, f.reporting_class, f.actor_id, f.points,
           f.actor_id in (select x.user_id from founder x) as by_founder,
           f.creator_id in (select x.user_id from founder x) as with_founder
    from analytics.engagement_facts f, d
    where f.occurred_at >= pg_catalog.now() - pg_catalog.make_interval(days => d.days)),
  facts as (
    select g.fact, g.reporting_class, count(*) as events, count(distinct g.actor_id) as accounts, sum(g.points) as amount
    from fact_rows g
    group by g.fact, g.reporting_class),
  founder_facts as (
    select g.fact, g.reporting_class,
           count(*) filter (where g.by_founder) as by_events,
           sum(g.points) filter (where g.by_founder) as by_amount,
           count(*) filter (where g.with_founder and not g.by_founder) as with_events,
           count(distinct g.actor_id) filter (where g.with_founder and not g.by_founder) as with_accounts,
           sum(g.points) filter (where g.with_founder and not g.by_founder) as with_amount,
           count(*) filter (where not g.by_founder and not g.with_founder) as excl_events,
           count(distinct g.actor_id) filter (where not g.by_founder and not g.with_founder) as excl_accounts,
           sum(g.points) filter (where not g.by_founder and not g.with_founder) as excl_amount
    from fact_rows g
    group by g.fact, g.reporting_class),
  pairs as (
    select c.reporting_class, c.founder_dependent
    from analytics.connection_pairs(ops.week_start(pg_catalog.now()), pg_catalog.now()) c)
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
                select p.reporting_class as c, count(*) as n from pairs p group by p.reporting_class) x), '{}'::jsonb),
    'class_3_isolation', ops.synthetic_isolation_figures(),
    -- SP-ACT-001 F13 (20270124000000): the founder's share of each class, apart. Counts and points only.
    'founder_activity', pg_catalog.jsonb_build_object(
      'definition', 'The founder (the founder cohort, as founder_dependent in the North Star) stays inside classes 1 and 2 above. by_founder: facts where the founder acts; with_founder_content: facts of other accounts with the founder''s own content; excluding_founder: facts with the founder on neither side. The three add up to each class''s events. North Star pairs this week: founder_dependent (the founder on either side) and excluding_founder. No figure above or in the North Star changes.',
      'founder_accounts', (select count(*) from founder),
      'facts', coalesce((select pg_catalog.jsonb_object_agg(x.fact, x.by_class) from (
                  select g.fact, pg_catalog.jsonb_object_agg(g.reporting_class::text, pg_catalog.jsonb_build_object(
                           'by_founder', pg_catalog.jsonb_build_object('events', g.by_events, 'amount', g.by_amount),
                           'with_founder_content', pg_catalog.jsonb_build_object('events', g.with_events, 'accounts', g.with_accounts, 'amount', g.with_amount),
                           'excluding_founder', pg_catalog.jsonb_build_object('events', g.excl_events, 'accounts', g.excl_accounts, 'amount', g.excl_amount))) as by_class
                  from founder_facts g group by g.fact) x), '{}'::jsonb),
      'connections_this_week', coalesce((select pg_catalog.jsonb_object_agg(x.c::text, pg_catalog.jsonb_build_object(
                                            'founder_dependent', x.dependent, 'excluding_founder', x.n - x.dependent)) from (
                  select p.reporting_class as c, count(*) as n, count(*) filter (where p.founder_dependent) as dependent
                  from pairs p group by p.reporting_class) x), '{}'::jsonb)));
$$;
comment on function ops.reporting_classes_report(integer) is 'SP-ACT-001 R3.3 (20270122000000): every engagement fact, net points and settled value over the last p_days days (1 to 400) by reporting class, this week''s North Star pairs by class, and the class 3 isolation check; since 20270124000000 (F13) also the founder''s share of each class (by the founder, with the founder''s content, excluding the founder). Counts only. Called by app_founder_reporting_classes.';
revoke all on function ops.reporting_classes_report(integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Activation measures, with the founder's share of class 1.

create or replace function ops.activation_measures_report()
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
    'not_measured', pg_catalog.jsonb_build_array('active seconds on the register screen', 'registration conversion by invite link before the account exists (the funnel keeps no link)'),
    -- SP-ACT-001 F13 (20270124000000): the founder's share of class 1, apart. Counts only.
    'founder_activity', (
      with founder as (select a.user_id from ops.member_access a where a.cohort = 'founder'),
      mem as (select m.user_id, m.joined_at, m.mature_7d, m.activated_7d from analytics.activation_members m where m.class_id = 1),
      acts as (
        select f.actor_id, f.fact, f.occurred_at, f.creator_id in (select x.user_id from founder x) as with_founder
        from analytics.engagement_fact_rows() f
        where f.reporting_class = 1 and f.fact not in ('legacy_points', 'loyalty_points', 'settled_value_cents')
          and f.actor_id in (select m.user_id from mem m))
      select pg_catalog.jsonb_build_object(
        'definition', 'The founder (the founder cohort) is never a measured member above. Genuine members'' activity with the founder''s own content counts in class 1 (genuine_creators) and the total; these figures show how much of class 1 involves the founder. activated_7d_excluding_founder: members activated within 7 days counting only follows and qualified views of creators other than the founder. No figure above changes.',
        'founder_is_measured_member', false,
        'class_1_members', (select count(*) from mem),
        'class_1_members_with_founder_content', (select count(distinct a.actor_id) from acts a where a.with_founder),
        'class_1_follows', (select count(*) from acts a where a.fact = 'follow'),
        'class_1_follows_to_founder', (select count(*) from acts a where a.fact = 'follow' and a.with_founder),
        'class_1_members_7d', (select count(*) from mem m where m.mature_7d),
        'class_1_activated_7d', (select count(*) from mem m where m.mature_7d and m.activated_7d),
        'class_1_activated_7d_excluding_founder', (select count(*) from mem m
            where m.mature_7d
              and exists (select 1 from acts a where a.actor_id = m.user_id and not a.with_founder and a.fact = 'follow'
                          and a.occurred_at < m.joined_at + interval '7 days')
              and exists (select 1 from acts a where a.actor_id = m.user_id and not a.with_founder and a.fact = 'qualified_view'
                          and a.occurred_at < m.joined_at + interval '7 days')))));
$$;
comment on function ops.activation_measures_report() is 'SP-ACT-001 R3.4 (20270122000000): the activation and retention measures (ASSESSMENT section 11) from the analytics views, by class, with their definitions; since 20270124000000 (F13) also the founder''s share of class 1 (members engaging with the founder''s content, follows to the founder, activation within 7 days without the founder). Counts and shares only. Called by app_founder_activation_measures.';
revoke all on function ops.activation_measures_report() from public, anon, authenticated, service_role;

-- The founder functions keep their 20270122000000 definitions (founder only, one ops report each); their
-- descriptions name the founder breakdown.
comment on function public.app_founder_reporting_classes(integer) is 'Founder (SP-ACT-001 R3.3, 20270122000000): engagement, points and settled value by reporting class (genuine creator ecosystem; genuine members with sample creators; synthetic or controlled) and the class 3 isolation check; since 20270124000000 (F13) the founder''s share of each class apart (founder_activity). Aggregates only.';
comment on function public.app_founder_activation_measures() is 'Founder (SP-ACT-001 R3.4, 20270122000000): registration conversion and recovery, activation, Clique adoption, first points, return in weeks 1, 2 and 4, Boost reached and genuine creation, for genuine creators, sample creators and in total; since 20270124000000 (F13) the founder''s share of class 1 apart (founder_activity). Aggregates only.';
