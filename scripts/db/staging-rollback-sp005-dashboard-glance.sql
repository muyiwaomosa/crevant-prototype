-- Staging only: undoes 20270130300000 (SP-PRODUCT-005H founder dashboard, at a glance). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp005-dashboard-glance-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-dashboard-glance.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 DASHBOARD GLANCE' -f ...
--
-- Drops public.app_founder_glance and its owner-only helpers (sim.loyalty_founder_glance_report,
-- sim.loyalty_founder_verdicts, sim.loyalty_founder_limits, ops.founder_glance_waitlist, ops.founder_glance_population,
-- sim.loyalty_founder_award_rows) and removes the migration record. The migration changed no existing function and
-- stored nothing: every member,
-- post, award, ledger row, application, invitation, switch are kept as they are.
-- public.app_founder_intelligence, sim.loyalty_founder_intelligence and sim.loyalty_founder_groups are not touched.
--
-- Refuses, changing nothing, if the record or an object is missing (or the report no longer reads the account groups),
-- a later migration is recorded, or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 DASHBOARD GLANCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 DASHBOARD GLANCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130300000')
     or to_regprocedure('public.app_founder_glance(integer)') is null
     or to_regprocedure('sim.loyalty_founder_glance_report(integer)') is null
     or to_regprocedure('sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb)') is null
     or to_regprocedure('sim.loyalty_founder_limits(integer)') is null
     or to_regprocedure('ops.founder_glance_waitlist(integer)') is null
     or to_regprocedure('ops.founder_glance_population(integer, uuid[])') is null
     or to_regprocedure('sim.loyalty_founder_award_rows(uuid[], timestamptz)') is null
     or coalesce((select position('sim.loyalty_founder_groups()' in p.prosrc) from pg_proc p
                  where p.oid = to_regprocedure('sim.loyalty_founder_glance_report(integer)')), 0) = 0 then
    raise exception 'refused: expected objects are missing (20270130300000 SP-PRODUCT-005H dashboard glance), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_founder_glance(integer)'::regprocedure, 'sim.loyalty_founder_glance_report(integer)'::regprocedure,
                        'sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb)'::regprocedure, 'sim.loyalty_founder_limits(integer)'::regprocedure,
                        'ops.founder_glance_waitlist(integer)'::regprocedure, 'ops.founder_glance_population(integer, uuid[])'::regprocedure,
                        'sim.loyalty_founder_award_rows(uuid[], timestamptz)'::regprocedure)
      and p.prosrc ~ '(app_founder_glance|founder_glance_(waitlist|population)|loyalty_founder_(glance_report|verdicts|limits|award_rows))') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130300000';
  end if;
end $$;

drop function public.app_founder_glance(integer);
drop function sim.loyalty_founder_glance_report(integer);
drop function sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb);
drop function sim.loyalty_founder_limits(integer);
drop function ops.founder_glance_waitlist(integer);
drop function ops.founder_glance_population(integer, uuid[]);
drop function sim.loyalty_founder_award_rows(uuid[], timestamptz);

delete from supabase_migrations.schema_migrations where version = '20270130300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_founder_glance and its helpers dropped; every member, post, award, ledger row, application, invitation, switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
