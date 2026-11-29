-- Staging only: undoes 20261231300000 (acceptance of the required member
-- documents enforced by the server). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-policy-acceptance-enforcement-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance-enforcement.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING POLICY ENFORCEMENT' -f ...
--
-- Restores social.current_member exactly as 20261122000000 wrote it, the award
-- function under its own name (sim.award, its body untouched), the six
-- exempt functions calling social.current_member() again (nothing else in
-- them changes) and the unrewarded reasons of 20261230000000; drops
-- social.current_member_policy_exempt and ops.policies_outstanding and removes the migration
-- record. Refuses, changing nothing, if the record or the objects are missing,
-- a later migration exists, or a contribution was already recorded as
-- policies_not_accepted (records are kept).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING POLICY ENFORCEMENT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING POLICY ENFORCEMENT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231300000')
     or to_regprocedure('ops.policies_outstanding(uuid)') is null
     or to_regprocedure('sim.award_core(uuid, text, text, uuid, uuid)') is null
     or to_regprocedure('social.current_member_policy_exempt()') is null then
    raise exception 'refused: expected objects are missing (20261231300000 policy acceptance enforcement), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from sim.unrewarded where reason = 'policies_not_accepted') then
    raise exception 'refused, nothing changed: contributions were already recorded as policies_not_accepted, and records are kept';
  end if;
end $$;

-- social.current_member exactly as 20261122000000 wrote it.
create or replace function social.current_member()
returns uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := social.current_access();
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.username is not null and p.display_name is not null
  ) then
    raise exception 'profile_incomplete' using errcode = 'P0001', detail = 'Choose a username and display name first.';
  end if;
  return v_uid;
end;
$$;

-- The six exempt functions call social.current_member() again, with nothing
-- else in them changed.
do $$
declare
  f regprocedure;
  d text;
begin
  foreach f in array array['public.app_my_policy_status()', 'public.app_accept_current_policies(text, jsonb)',
                           'public.app_submit_member_request(text, text)', 'public.app_my_member_requests()',
                           'public.app_withdraw_member_request(bigint)', 'public.app_my_deletion_consequences()']::regprocedure[] loop
    d := pg_catalog.pg_get_functiondef(f);
    if (length(d) - length(replace(d, 'social.current_member_policy_exempt()', ''))) <> length('social.current_member_policy_exempt()') then
      raise exception 'refused, nothing changed: expected exactly one call of social.current_member_policy_exempt() in %', f;
    end if;
    execute replace(d, 'social.current_member_policy_exempt()', 'social.current_member()');
  end loop;
  if exists (select 1 from pg_proc where position('social.current_member_policy_exempt()' in prosrc) > 0) then
    raise exception 'refused, nothing changed: another function calls social.current_member_policy_exempt()';
  end if;
end $$;
drop function social.current_member_policy_exempt();

drop function sim.award(uuid, text, text, uuid, uuid);
alter function sim.award_core(uuid, text, text, uuid, uuid) rename to award;
comment on function sim.award(uuid, text, text, uuid, uuid) is null;
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

alter table sim.unrewarded drop constraint unrewarded_reason_check;
alter table sim.unrewarded add constraint unrewarded_reason_check
  check (reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit', 'duplicate_comment',
                    'repetitive_post', 'already_rewarded'));

drop function ops.policies_outstanding(uuid);

delete from supabase_migrations.schema_migrations where version = '20261231300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: member access and awards no longer check document acceptance (the app step remains); every record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
