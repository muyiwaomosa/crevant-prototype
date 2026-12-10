-- Staging only: undoes 20270126100000 (SP-UX-002 v1.3 — Engagement & Experience
-- Update, S1 groundwork part 2, Home coverage and reach measurement). Never run it
-- against a Production project. Tested locally by
-- scripts/db/rollback-ux13-home-measurement-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-home-measurement.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 HOME MEASUREMENT' -f scripts/db/staging-rollback-ux13-home-measurement.sql
--
-- Removes public.app_home_page (the app then reads public.app_home_feed_page,
-- which this migration never changed), public.app_founder_home_measurement, the
-- server helpers ops.home_record, ops.home_measurement_report,
-- analytics.home_measure and analytics.home_measure_healthy, the settings row
-- ops.ux13_settings and the measurement tables analytics.home_served,
-- home_loads, home_post_measures and home_measure_runs, and the migration
-- record. The measurement records are ids and counts only, kept 30 days at
-- most, and are removed with their tables. Every member, post, follow, view and
-- switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- a setting was changed from its approved value (a founder decision, kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array['public.app_home_page(text, timestamptz, uuid, integer)', 'public.app_founder_home_measurement(integer)',
    'ops.home_record(uuid, uuid[])', 'ops.home_measurement_report(integer)', 'analytics.home_measure(date)', 'analytics.home_measure_healthy()'];
  tabs constant text[] := array['ops.ux13_settings', 'analytics.home_served', 'analytics.home_loads', 'analytics.home_post_measures', 'analytics.home_measure_runs'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 HOME MEASUREMENT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 HOME MEASUREMENT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126100000')
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or exists (select 1 from unnest(tabs) t where to_regclass(t) is null) then
    raise exception 'refused: expected objects are missing (20270126100000 ux13 home measurement), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126100000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.ux13_settings s
             where not (s.measure_home and s.home_rec_every_n = 5 and s.home_rec_min_relationship = 4 and s.coverage_failsafe_hours = 24)) then
    raise exception 'refused, nothing changed: a measurement setting was changed from its approved value, and that decision is kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(app_home_page|app_founder_home_measurement|home_record|home_measurement_report|home_measure|ux13_settings|home_served|home_loads|home_post_measures)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126100000';
  end if;
end $$;

drop function public.app_founder_home_measurement(integer);
drop function public.app_home_page(text, timestamptz, uuid, integer);
drop function ops.home_measurement_report(integer);
drop function ops.home_record(uuid, uuid[]);
drop function analytics.home_measure_healthy();
drop function analytics.home_measure(date);
drop table analytics.home_measure_runs;
drop table analytics.home_post_measures;
drop table analytics.home_loads;
drop table analytics.home_served;
drop table ops.ux13_settings;

delete from supabase_migrations.schema_migrations where version = '20270126100000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-UX-002 v1.3 Home measurement (app_home_page, the founder figures, the settings and the measurement records) is removed; Home reads app_home_feed_page as before; every member, post, follow, view and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
