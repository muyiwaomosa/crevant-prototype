-- Staging only: undoes 20270129400000 (SP-PRODUCT-005D split journey and Champions periods). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp005-split-journey-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-split-journey.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 SPLIT JOURNEY' -f ...
--
-- The everyday way back is the switches: split_journey and champions_periods off, and the app shows My Split and the
-- Champions board exactly as before. This removes the migration: puts back sim.champions_refresh exactly as
-- 20270126500000 wrote it and public.app_activity_summary exactly as 20270127500000 wrote it (with their comments and
-- grants), drops public.app_champions_period, public.app_my_points_by_source, public.app_my_achievements, their sim
-- helpers and sim.champions_previous_totals (previous period points only: numbers the refresh recomputes, never shown
-- by themselves), and removes the migration record. Every member, post, comment, preference, ledger row, award,
-- Champions total, hold and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, split_journey or
-- champions_periods is on, or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 SPLIT JOURNEY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 SPLIT JOURNEY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129400000')
     or to_regclass('sim.champions_previous_totals') is null
     or to_regprocedure('public.app_champions_period(text)') is null or to_regprocedure('public.app_my_points_by_source()') is null
     or to_regprocedure('public.app_my_achievements()') is null or to_regprocedure('sim.champions_period_board(uuid, text)') is null
     or to_regprocedure('sim.split_journey_entries(uuid)') is null
     or position('champions_previous_totals' in pg_get_functiondef('sim.champions_refresh()'::regprocedure)) = 0
     or position('conversations_unread' in pg_get_functiondef('public.app_activity_summary()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270129400000 SP-PRODUCT-005D split journey), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('split_journey') or ops.feature_on('champions_periods') then
    raise exception 'refused, nothing changed: split_journey or champions_periods is on (turn them off first)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('sim.champions_refresh()'::regprocedure, 'public.app_activity_summary()'::regprocedure,
                        'public.app_champions_period(text)'::regprocedure, 'public.app_my_points_by_source()'::regprocedure,
                        'public.app_my_achievements()'::regprocedure, 'sim.champions_period_board(uuid, text)'::regprocedure,
                        'sim.champions_privacy_minimum()'::regprocedure, 'sim.champions_privacy_accepted(uuid, integer)'::regprocedure,
                        'sim.split_journey_entries(uuid)'::regprocedure, 'sim.split_journey_sources(uuid)'::regprocedure,
                        'sim.split_journey_achievements(uuid)'::regprocedure)
      and p.prosrc ~ '(champions_previous_totals|champions_period_board|champions_privacy_(minimum|accepted)|split_journey_(entries|sources|achievements)|app_champions_period|app_my_points_by_source|app_my_achievements|conversations_unread)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270129400000';
  end if;
end $$;

lock table sim.champions_totals in share row exclusive mode;

-- The refresh exactly as 20270126500000 wrote it.
create or replace function sim.champions_refresh()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.champions_settings%rowtype;
  v_today date := (pg_catalog.now() at time zone 'America/Toronto')::date;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_held integer;
  v_rows integer;
begin
  if not ops.feature_on('community_champions') then
    return pg_catalog.jsonb_build_object('refreshed', false, 'reason', 'switch_off');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:champions_refresh', 0));
  update sim.champions_settings set launched_on = v_today, updated_by = 'refresh', updated_at = pg_catalog.now()
  where id and launched_on is null;
  select * into v_set from sim.champions_settings where id;

  drop table if exists pg_temp.champions_entries;
  create temporary table champions_entries on commit drop as
  select e.member_id, e.points, e.confirmed_at, sim.champions_week_of(e.confirmed_at) as week_start
  from sim.champions_counted_entries((v_set.launched_on::timestamp) at time zone 'America/Toronto') e
  where not ops.champions_excluded(e.member_id);

  -- The fraud safeguard: a week above the multiple of the member's median week (their up to 12 earlier weeks with
  -- points, weeks kept hidden left out, at least week_hold_min_weeks of them) is held until the founder decides.
  with w as (
    select c.member_id, c.week_start, sum(c.points)::bigint as pts from pg_temp.champions_entries c group by 1, 2
  ), m as (
    select w.member_id, w.week_start, w.pts, h.n, h.med
    from w
    cross join lateral (
      select count(*) as n, pg_catalog.percentile_cont(0.5) within group (order by p.pts) as med
      from (select w2.pts from w w2
            where w2.member_id = w.member_id and w2.week_start < w.week_start
              and not exists (select 1 from sim.champions_week_holds k
                              where k.member_id = w2.member_id and k.week_start = w2.week_start and k.decision = 'kept_hidden')
            order by w2.week_start desc limit 12) p
    ) h
  )
  insert into sim.champions_week_holds (member_id, week_start, points, median_points, multiple)
  select m.member_id, m.week_start, m.pts, m.med, v_set.week_hold_multiple
  from m
  where m.n >= v_set.week_hold_min_weeks and m.pts > v_set.week_hold_multiple * m.med
  on conflict (member_id, week_start) do nothing;
  get diagnostics v_held = row_count;

  delete from pg_temp.champions_entries c
  where exists (select 1 from sim.champions_week_holds k
                where k.member_id = c.member_id and k.week_start = c.week_start and k.decision is distinct from 'released');

  -- Replace the totals: this week, this month and all time (from launch). Reversed rows have dropped out above.
  delete from sim.champions_totals;
  insert into sim.champions_totals (period, period_start, member_id, points)
  select 'week', v_week, c.member_id, sum(c.points) from pg_temp.champions_entries c where c.week_start = v_week group by c.member_id
  union all
  select 'month', v_month, c.member_id, sum(c.points) from pg_temp.champions_entries c
  where sim.champions_month_of(c.confirmed_at) = v_month group by c.member_id
  union all
  select 'all', v_set.launched_on, c.member_id, sum(c.points) from pg_temp.champions_entries c group by c.member_id;
  get diagnostics v_rows = row_count;
  return pg_catalog.jsonb_build_object('refreshed', true, 'week', v_week, 'month', v_month, 'launched_on', v_set.launched_on,
                                       'rows', v_rows, 'weeks_held', v_held);
end;
$$;
comment on function sim.champions_refresh() is 'Community Champions (20270126500000): recomputes this week''s, this month''s and the all-time totals (Toronto; from launch) from the counted entries, holding any week above the configured multiple of the member''s median week for founder review. Numbers only: who is shown is decided live by public.app_champions. Does nothing while community_champions is off. Owner only; scheduling (nightly) is an operator step.';
revoke all on function sim.champions_refresh() from public, anon, authenticated, service_role;

-- The bell exactly as 20270127500000 wrote it.
create or replace function public.app_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    -- At most 100 are counted: the bell shows 99+ beyond that.
    'new', (select pg_catalog.count(*) from social.activity_items(v_uid, null, 100) i where v_seen is null or i.at > v_seen),
    -- 20270127500000: only what Notifications does not list (conversations on other members' posts, not replies to the
    -- member or mentions of them), and only since Notifications was last opened, so each thing counts once and opening
    -- Notifications clears the bell.
    'unread_replies', case when ops.feature_on('conversations') then coalesce((
       select pg_catalog.sum(social.bell_unread_after(v_uid, s.id, v_seen))
       from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c
       join social.posts s on s.id = (c ->> 'post_id')::uuid and s.author_id <> v_uid), 0)
       else 0 end);
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000, corrected 20270127500000): the bell''s counts, each thing once: notifications since the member last opened Notifications (at most 100 counted), and unread comments since then in followed conversations on other members'' posts that Notifications does not list (while conversations is on). Opening Notifications clears both. Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;

drop function public.app_my_achievements();
drop function public.app_my_points_by_source();
drop function public.app_champions_period(text);
drop function sim.split_journey_achievements(uuid);
drop function sim.split_journey_sources(uuid);
drop function sim.split_journey_entries(uuid);
drop function sim.champions_period_board(uuid, text);
drop function sim.champions_privacy_accepted(uuid, integer);
drop function sim.champions_privacy_minimum();
drop table sim.champions_previous_totals;

delete from supabase_migrations.schema_migrations where version = '20270129400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-PRODUCT-005D split journey is removed (the Champions refresh and the bell are as before it; the period board, points by source, achievements and previous period points are gone); every member, post, comment, preference, ledger row, award, Champions total and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
