-- Staging only: undoes 20261228000000 (early access cohort and pilot
-- baseline). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-acquisition-cohort-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-acquisition-cohort.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING ACQUISITION COHORT' -f ...
--
-- Removes the founder's program report, the acquisition cohort column and its
-- trigger, the pilot baseline with its history and helpers, and the migration
-- record. Nothing else existed before it, so nothing is restored: every
-- membership, registration and activity row is kept. Refuses, changing
-- nothing, if the record is missing, a later migration exists, or a pilot
-- start was ever set here (its recorded history would be lost).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING ACQUISITION COHORT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING ACQUISITION COHORT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261228000000')
     or to_regclass('ops.pilot_baseline') is null or to_regclass('ops.pilot_baseline_events') is null
     or to_regprocedure('public.app_founder_program()') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'member_access' and column_name = 'acquisition_cohort') then
    raise exception 'refused: expected objects are missing (20261228000000 acquisition cohort), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261228000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.pilot_baseline_events) or (select starts_at from ops.pilot_baseline where id) is not null then
    raise exception 'refused, nothing changed: a pilot start was set here, and its recorded history would be lost';
  end if;
end $$;

drop function public.app_founder_program();
drop function ops.program_period(timestamptz, timestamptz);
drop trigger member_access_acquisition_cohort on ops.member_access;
drop function ops.member_access_acquisition_cohort();
alter table ops.member_access drop column acquisition_cohort;
drop function ops.set_pilot_start(text, timestamptz, text);
drop function ops.acquisition_cohort_at(timestamptz);
drop function ops.pilot_starts_at();
drop table ops.pilot_baseline_events;
drop table ops.pilot_baseline;

delete from supabase_migrations.schema_migrations where version = '20261228000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the program report, the acquisition cohort and the pilot baseline were removed, every membership and activity row was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
