-- Staging only: undoes 20270126700000 (IR-1 registration name guard). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-ir1-registration-name-guard-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ir1-registration-name-guard.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING IR-1 NAME GUARD' -f ...
--
-- Puts back the account creation hook as 20261229000000 left it and app_set_profile as 20261122000000 left it, drops
-- ops.name_looks_like_password and removes the migration record. The migration stores nothing, so nothing else
-- changes: every account, registration, profile and switch is kept. The register page's own checks stay (they are
-- in the app, not here).
--
-- Refuses, changing nothing, if the record or the function is missing, a later migration is recorded, or a function
-- other than the two it replaced uses ops.name_looks_like_password.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING IR-1 NAME GUARD' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING IR-1 NAME GUARD';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126700000')
     or to_regprocedure('ops.name_looks_like_password(text)') is null then
    raise exception 'refused: expected objects are missing (20270126700000 IR-1 registration name guard), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('ops.name_looks_like_password(text)'::regprocedure, 'public.hook_before_user_created(jsonb)'::regprocedure,
                        'public.app_set_profile(text, text)'::regprocedure)
      and p.prosrc ~ '\mname_looks_like_password\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126700000';
  end if;
end $$;

-- The account creation hook, exactly as 20261229000000 left it.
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
  if not ops.policies_accepted(v_meta) then
    return pg_catalog.format(refuse, 'Registration needs your acceptance of the current Splitpost terms and policies.')::jsonb;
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

-- app_set_profile, exactly as 20261122000000 left it.
create or replace function public.app_set_profile(p_username text, p_display_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_access();
begin
  update public.profiles set username = p_username, display_name = p_display_name where id = v_uid;
end;
$$;
comment on function public.app_set_profile(text, text) is 'Sets the member''s own username and display name (the existing profile rules apply). Needs active pilot membership.';
revoke all on function public.app_set_profile(text, text) from public, anon;
grant execute on function public.app_set_profile(text, text) to authenticated, service_role;

drop function ops.name_looks_like_password(text);

delete from supabase_migrations.schema_migrations where version = '20270126700000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the IR-1 name guard is removed (the hook and app_set_profile are as before it); every account, registration, profile and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
