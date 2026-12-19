-- Staging only: undoes 20270129600000 (SP-PRODUCT-005H founder intelligence). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-sp005-founder-intelligence-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-founder-intelligence.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 FOUNDER INTELLIGENCE' -f ...
--
-- The everyday way back is the switch: founder_intelligence off, and Control Center shows no dashboard. This removes
-- the migration: drops public.app_founder_intelligence and its four owner-only sim helpers (the migration stores
-- nothing: no table, row or setting), and removes the migration record. Every member, post, award, ledger row, shadow
-- entry, hold and switch (founder_intelligence included, which 20270129200000 created) is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, founder_intelligence
-- is on, or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 FOUNDER INTELLIGENCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 FOUNDER INTELLIGENCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129600000')
     or to_regprocedure('public.app_founder_intelligence(integer)') is null
     or to_regprocedure('sim.loyalty_founder_intelligence(integer)') is null
     or to_regprocedure('sim.loyalty_founder_groups()') is null or to_regprocedure('sim.loyalty_founder_entries()') is null
     or to_regprocedure('sim.loyalty_founder_concentration(numeric[])') is null then
    raise exception 'refused: expected objects are missing (20270129600000 SP-PRODUCT-005H founder intelligence), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129600000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('founder_intelligence') then
    raise exception 'refused, nothing changed: founder_intelligence is on (turn it off first)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_founder_intelligence(integer)'::regprocedure, 'sim.loyalty_founder_intelligence(integer)'::regprocedure,
                        'sim.loyalty_founder_groups()'::regprocedure, 'sim.loyalty_founder_entries()'::regprocedure,
                        'sim.loyalty_founder_concentration(numeric[])'::regprocedure)
      and p.prosrc ~ '(app_founder_intelligence|loyalty_founder_(intelligence|groups|entries|concentration))') then
    raise exception 'refused, nothing changed: another function uses an object of 20270129600000';
  end if;
end $$;

drop function public.app_founder_intelligence(integer);
drop function sim.loyalty_founder_intelligence(integer);
drop function sim.loyalty_founder_concentration(numeric[]);
drop function sim.loyalty_founder_entries();
drop function sim.loyalty_founder_groups();

delete from supabase_migrations.schema_migrations where version = '20270129600000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-PRODUCT-005H founder intelligence dashboard is removed (its read and helpers are gone; it stored nothing); every member, post, award, ledger row, shadow entry, hold and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
