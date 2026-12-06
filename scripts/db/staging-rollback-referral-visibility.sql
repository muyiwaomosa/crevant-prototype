-- Staging only: undoes 20270123000000 (SP-ACT-001 R2.9, improved referral
-- visibility). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-referral-visibility-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-referral-visibility.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING REFERRAL VISIBILITY' -f scripts/db/staging-rollback-referral-visibility.sql
--
-- Drops public.app_my_referral_visibility() and removes the migration record.
-- The migration stores nothing, so nothing else changes: every referral link,
-- registration, member, block and registration setting is kept. The app then
-- shows the referral counts and the link as before (myReferralVisibility
-- answers null on "function not found").
--
-- Refuses, changing nothing, if the record or the function is missing, a
-- later migration is recorded, or another function uses it.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING REFERRAL VISIBILITY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING REFERRAL VISIBILITY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270123000000')
     or to_regprocedure('public.app_my_referral_visibility()') is null then
    raise exception 'refused: expected objects are missing (20270123000000 referral visibility), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270123000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid <> 'public.app_my_referral_visibility()'::regprocedure
      and p.prosrc ~ '\mapp_my_referral_visibility\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270123000000';
  end if;
end $$;

drop function public.app_my_referral_visibility();

delete from supabase_migrations.schema_migrations where version = '20270123000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the referral visibility read is removed; every referral link, registration, member, block and registration setting was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
