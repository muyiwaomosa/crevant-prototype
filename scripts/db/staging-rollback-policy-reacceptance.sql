-- Staging only: undoes 20261231200000 (existing members accept a later
-- required document version in the app). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-policy-reacceptance-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-reacceptance.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING POLICY REACCEPTANCE' -f ...
--
-- Drops public.app_my_policy_status and public.app_accept_current_policies,
-- restores the acceptance source to registration only (as 20261229000000
-- wrote it) and removes the migration record. Acceptances are permanent, so it
-- refuses, changing nothing, once any member has accepted in the app. It also
-- refuses if the record or the functions are missing, or a later migration
-- exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING POLICY REACCEPTANCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING POLICY REACCEPTANCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231200000')
     or to_regprocedure('public.app_my_policy_status()') is null
     or to_regprocedure('public.app_accept_current_policies(text, jsonb)') is null then
    raise exception 'refused: expected objects are missing (20261231200000 policy re-acceptance), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231200000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.policy_acceptances where source = 'in_app') then
    raise exception 'refused, nothing changed: members have accepted in the app, and acceptances are permanent';
  end if;
end $$;

drop function public.app_accept_current_policies(text, jsonb);
drop function public.app_my_policy_status();
alter table ops.policy_acceptances drop constraint policy_acceptances_source_check;
alter table ops.policy_acceptances add constraint policy_acceptances_source_check check (source in ('registration'));
comment on column ops.policy_acceptances.source is null;

delete from supabase_migrations.schema_migrations where version = '20261231200000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: acceptance is recorded at registration only, as 20261229000000 wrote it; every acceptance was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
