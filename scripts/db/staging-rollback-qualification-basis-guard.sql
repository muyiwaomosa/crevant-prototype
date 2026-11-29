-- Staging only: undoes 20261231100000 (the qualification basis guard,
-- SP-GAM-003 Production release). Never run it against a Production project:
-- there, switch the unified economy off instead (docs/SP-GAM-003-RELEASE.md).
-- Tested locally by scripts/db/rollback-qualification-basis-guard-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-qualification-basis-guard.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING QUALIFICATION GUARD' -f ...
--
-- Restores sim.qualification_status and sim.check_qualification exactly as
-- 20261218000000 wrote them and removes the migration record. The migration
-- created and stored nothing, so nothing else changes: every qualification,
-- decision, allocation and state is kept. Refuses, changing nothing, if the
-- record is missing, the functions are not the ones 20261231100000 wrote, or
-- a later migration exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING QUALIFICATION GUARD' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING QUALIFICATION GUARD';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231100000')
     or to_regprocedure('sim.qualification_status(uuid, text)') is null
     or to_regprocedure('sim.check_qualification(uuid, text)') is null
     or position('connection_score' in (select prosrc from pg_proc where oid = to_regprocedure('sim.qualification_status(uuid, text)'))) = 0
     or position('unified_economy' in (select prosrc from pg_proc where oid = to_regprocedure('sim.check_qualification(uuid, text)'))) = 0 then
    raise exception 'refused: expected objects are missing (20261231100000 qualification basis guard), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231100000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- Both functions exactly as 20261218000000 wrote them.
create or replace function sim.qualification_status(p_member uuid, p_audience text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = p_audience) then 'in_progress'
    else coalesce((select case d.decision
                            when 'revoked' then 'revoked'
                            else case when sim.in_good_standing(p_member) and not sim.account_held(p_member) then 'qualified' else 'eligibility_paused' end
                          end
                   from sim.qualification_decisions d where d.member_id = p_member and d.audience = p_audience
                   order by d.id desc limit 1), 'under_review')
  end;
$$;
revoke all on function sim.qualification_status(uuid, text) from public, anon, authenticated;

create or replace function sim.check_qualification(p_member uuid, p_audience text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version sim.goal_versions%rowtype;
begin
  if exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = p_audience) then
    return true;
  end if;
  select * into v_version from sim.goal_versions g where g.audience = p_audience order by g.id desc limit 1;
  if not found or not sim.in_good_standing(p_member)
     or not sim.goals_met(sim.goal_values(p_member, p_audience), v_version.targets, sim.goal_metrics(p_audience)) then
    return false;
  end if;
  insert into sim.qualifications (member_id, audience, version_id) values (p_member, p_audience, v_version.id)
  on conflict (member_id, audience) do nothing;
  return true;
end;
$$;
revoke all on function sim.check_qualification(uuid, text) from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20261231100000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: supporter qualification is as 20261218000000 wrote it, every qualification, decision and allocation was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
