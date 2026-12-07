-- Staging only: undoes 20270124000000 (SP-ACT-001 F13, founder activity
-- separately identifiable in the business validation reports). Never run it
-- against a Production project. Tested locally by
-- scripts/db/rollback-founder-reporting-identity-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-founder-reporting-identity.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING FOUNDER REPORTING IDENTITY' -f scripts/db/staging-rollback-founder-reporting-identity.sql
--
-- Restores ops.reporting_classes_report and ops.activation_measures_report
-- exactly as 20270122000000 wrote them (source, settings, privileges and
-- comment) and the comments of app_founder_reporting_classes and
-- app_founder_activation_measures, then removes the migration record. The
-- migration stores nothing and creates no object, so nothing else changes:
-- the founder reports answer as before, without founder_activity.
--
-- Refuses, changing nothing, if the record is missing or the two report
-- functions are not the 20270124000000 versions, or a later migration is
-- recorded.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING FOUNDER REPORTING IDENTITY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING FOUNDER REPORTING IDENTITY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270124000000')
     or to_regprocedure('ops.reporting_classes_report(integer)') is null
     or to_regprocedure('ops.activation_measures_report()') is null
     or position('founder_activity' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('ops.reporting_classes_report(integer)'))) = 0
     or position('founder_activity' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('ops.activation_measures_report()'))) = 0 then
    raise exception 'refused: expected objects are missing (20270124000000 founder reporting identity), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270124000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- The two report functions exactly as 20270122000000 wrote them.
create or replace function ops.reporting_classes_report(p_days integer)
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
    'not_measured', pg_catalog.jsonb_build_array('active seconds on the register screen', 'registration conversion by invite link before the account exists (the funnel keeps no link)'));
$$;
comment on function ops.activation_measures_report() is 'SP-ACT-001 R3.4 (20270122000000): the activation and retention measures (ASSESSMENT section 11) from the analytics views, by class, with their definitions. Counts and shares only. Called by app_founder_activation_measures.';
revoke all on function ops.activation_measures_report() from public, anon, authenticated, service_role;

-- The founder functions' descriptions as 20270122000000 wrote them.
comment on function public.app_founder_reporting_classes(integer) is 'Founder (SP-ACT-001 R3.3, 20270122000000): engagement, points and settled value by reporting class (genuine creator ecosystem; genuine members with sample creators; synthetic or controlled) and the class 3 isolation check. Aggregates only.';
comment on function public.app_founder_activation_measures() is 'Founder (SP-ACT-001 R3.4, 20270122000000): registration conversion and recovery, activation, Clique adoption, first points, return in weeks 1, 2 and 4, Boost reached and genuine creation, for genuine creators, sample creators and in total. Aggregates only.';

delete from supabase_migrations.schema_migrations where version = '20270124000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the founder reports answer as before 20270124000000 (no founder_activity); every member, post, follow, point and settlement was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
