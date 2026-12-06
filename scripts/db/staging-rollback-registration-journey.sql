-- Staging only: undoes 20270119000000 (SP-ACT-001 Release 1, registration
-- journey: the early capacity check, registration funnel events and finishing
-- joining). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-registration-journey-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-registration-journey.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING REGISTRATION JOURNEY' -f ...
--
-- Drops its seven functions and two funnel tables, removes the
-- registration_funnel switch, restores the acceptance source check to
-- registration and in_app (as 20261231200000 wrote it) and removes the
-- migration record. Memberships, registrations and 18+ confirmations made by
-- finishing joining are ordinary claim records and are kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, the registration_funnel switch was changed
-- (its history is kept), a funnel event or daily count exists, an account
-- accepted documents when finishing joining (acceptances are permanent), or
-- another function uses its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array[
    'public.app_registration_link_status(text)', 'public.app_record_funnel_event(text, text, text)',
    'ops.registration_funnel_record(text, text, text)', 'analytics.registration_funnel_retention()',
    'ops.registration_funnel_report(integer)', 'public.app_founder_registration_funnel(integer)',
    'public.app_joining_status()', 'public.app_finish_joining(text, boolean, text, text, jsonb)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING REGISTRATION JOURNEY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING REGISTRATION JOURNEY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270119000000')
     or not exists (select 1 from ops.feature_switches where feature = 'registration_funnel')
     or to_regclass('analytics.registration_funnel_events') is null or to_regclass('analytics.registration_funnel_daily') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270119000000 registration journey), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270119000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'registration_funnel'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'registration_funnel') then
    raise exception 'refused, nothing changed: the registration_funnel switch was changed (its history is kept)';
  end if;
  if exists (select 1 from analytics.registration_funnel_events) or exists (select 1 from analytics.registration_funnel_daily) then
    raise exception 'refused, nothing changed: registration funnel events or daily counts are recorded';
  end if;
  if exists (select 1 from ops.policy_acceptances where source = 'joining') then
    raise exception 'refused, nothing changed: accounts accepted documents when finishing joining, and acceptances are permanent';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(app_registration_link_status|app_record_funnel_event|registration_funnel_|app_joining_status|app_finish_joining|''registration_funnel''|''joining'')') then
    raise exception 'refused, nothing changed: another function uses an object of 20270119000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table ops.policy_acceptances in share row exclusive mode;

drop function public.app_finish_joining(text, boolean, text, text, jsonb);
drop function public.app_joining_status();
drop function public.app_founder_registration_funnel(integer);
drop function ops.registration_funnel_report(integer);
drop function analytics.registration_funnel_retention();
drop function public.app_record_funnel_event(text, text, text);
drop function ops.registration_funnel_record(text, text, text);
drop function public.app_registration_link_status(text);
drop table analytics.registration_funnel_daily;
drop table analytics.registration_funnel_events;

-- The switch, and its name in the switch list (the rest kept in order).
delete from ops.feature_switches where feature = 'registration_funnel';
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not ('registration_funnel' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  v_list := pg_catalog.array_remove(v_list, 'registration_funnel');
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- The acceptance source, as 20261231200000 wrote it.
alter table ops.policy_acceptances drop constraint policy_acceptances_source_check;
alter table ops.policy_acceptances add constraint policy_acceptances_source_check
  check (source in ('registration', 'in_app'));
comment on column ops.policy_acceptances.source is 'registration: accepted when signing up. in_app: an existing member accepted a later required version in the app (20261231200000).';

delete from supabase_migrations.schema_migrations where version = '20270119000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the link status, the registration funnel (functions, tables and switch) and finishing joining are removed; the acceptance source is registration or in_app again; every member, registration, confirmation, acceptance and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
