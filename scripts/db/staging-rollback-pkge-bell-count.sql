-- Staging only: undoes 20270127500000 (SP-PRODUCT-003 v3.1 Package E correction: the bell counts each thing once).
-- Never run it against a Production project. Tested locally by scripts/db/rollback-pkge-bell-count-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pkge-bell-count.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE E BELL FIX' -f ...
--
-- Puts back public.app_activity_summary exactly as 20270127300000 wrote it (with its comment and grants) and drops
-- social.bell_unread_after and the migration record. The correction recorded nothing, so every member, post, comment,
-- conversation record, Notifications time and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses social.bell_unread_after.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING PACKAGE E BELL FIX' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING PACKAGE E BELL FIX';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270127500000')
     or to_regprocedure('social.bell_unread_after(uuid, uuid, timestamptz)') is null
     or to_regprocedure('public.app_activity_summary()') is null
     or position('bell_unread_after' in pg_get_functiondef('public.app_activity_summary()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270127500000 Package E bell correction), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270127500000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('social.bell_unread_after(uuid, uuid, timestamptz)'::regprocedure, 'public.app_activity_summary()'::regprocedure)
      and p.prosrc ~ '\mbell_unread_after\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270127500000';
  end if;
end $$;

-- The bell's counts, exactly as 20270127300000 wrote them.
create or replace function public.app_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    -- At most 100 are counted: the bell shows 99+ beyond that.
    'new', (select pg_catalog.count(*) from social.activity_items(v_uid, null, 100) i where v_seen is null or i.at > v_seen),
    'unread_replies', case when ops.feature_on('conversations') then coalesce((
       select pg_catalog.sum((c ->> 'unread')::integer) from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c), 0)
       else 0 end);
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000): the bell''s counts: notifications since the member last opened Notifications (at most 100 counted) and unread replies in followed conversations (while conversations is on). Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;

drop function social.bell_unread_after(uuid, uuid, timestamptz);

delete from supabase_migrations.schema_migrations where version = '20270127500000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the Package E bell correction is removed (app_activity_summary is as 20270127300000 wrote it; social.bell_unread_after is gone); nothing recorded was touched, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
