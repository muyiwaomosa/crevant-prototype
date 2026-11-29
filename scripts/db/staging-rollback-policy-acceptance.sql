-- Staging only: undoes 20261229000000 (member policy acceptance). Never run
-- it against a Production project.
-- Tested locally by scripts/db/rollback-policy-acceptance-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-policy-acceptance.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING POLICY ACCEPTANCE' -f ...
--
-- Puts back the account creation hook (public.hook_before_user_created)
-- exactly as 20261130000000 left it; drops the membership trigger, the
-- required versions with their history, the acceptance records and the
-- helpers; and removes the migration record. Refuses, changing nothing, if
-- the record is missing, a later migration exists, or versions were ever
-- required or an acceptance recorded here (that record would be lost).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING POLICY ACCEPTANCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING POLICY ACCEPTANCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261229000000')
     or to_regclass('ops.policy_acceptances') is null or to_regclass('ops.policy_requirements') is null
     or to_regprocedure('ops.member_access_requires_policies()') is null
     or position('ops.policies_accepted' in (select prosrc from pg_proc where oid = 'public.hook_before_user_created(jsonb)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20261229000000 policy acceptance), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261229000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.policy_requirement_events) or exists (select 1 from ops.policy_requirements)
     or exists (select 1 from ops.policy_acceptances) then
    raise exception 'refused, nothing changed: policy versions were required or acceptances recorded here, and that record would be lost';
  end if;
end $$;

-- As 20261130000000 left it.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(pg_catalog.btrim(coalesce(event -> 'user' ->> 'email', '')));
  v_meta jsonb := coalesce(event -> 'user' -> 'user_metadata', '{}'::jsonb);
  v_status text;
  refuse constant text := '{"error":{"http_code":403,"message":"%s"}}';
begin
  if v_email <> '' and ops.open_invitation_exists(v_email) then
    return '{}'::jsonb;
  end if;
  if coalesce(v_meta ->> 'adult_attested', '') <> 'true' then
    return pg_catalog.format(refuse, 'Registration needs confirmation that you are 18 or older.')::jsonb;
  end if;
  if v_email = '' or exists (
    select 1 from ops.blocked_email_domains d where v_email like '%@' || d.domain
  ) then
    return pg_catalog.format(refuse, 'Please use a permanent email address.')::jsonb;
  end if;
  v_status := (ops.registration_check(v_meta ->> 'registration_code')).status;
  if v_status = 'valid' then
    return '{}'::jsonb;
  end if;
  return pg_catalog.format(refuse, case v_status
    when 'paused' then 'Registration is paused right now. Please join the waitlist.'
    when 'closed' then 'The pilot is not open to new members yet. Please join the waitlist.'
    when 'full' then 'The pilot is full for now. Please join the waitlist.'
    when 'referrer_limit' then 'This invitation link has been used a lot today. Please try again tomorrow.'
    else 'This invitation or referral link is not valid.'
  end)::jsonb;
end;
$$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

drop trigger member_access_requires_policies on ops.member_access;
drop function ops.member_access_requires_policies();
drop table ops.policy_acceptances;
drop function ops.policy_acceptances_permanent();
drop function ops.policies_accepted(jsonb);
drop function ops.set_policy_requirements(text, text, text, text, text, text);
drop function ops.required_policies();
drop table ops.policy_requirement_events;
drop table ops.policy_requirements;

delete from supabase_migrations.schema_migrations where version = '20261229000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the account creation hook is as before 20261229000000, the policy requirement, the acceptance records and the membership check were removed, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
