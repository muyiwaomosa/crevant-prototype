-- Undoes 20270131700000 (Splitpost v8.1: Community Champions for member Production) on a database where it CREATED every
-- Champions object: member Production's set, without any held Champions migration (20270126500000, 20270129400000,
-- 20270129550000, 20270130100000, 20270131400000). Refused anywhere one of those is recorded, so never on Staging, where
-- 20270131700000 changed nothing. Tested by hand on a local copy of member Production's set (every unheld migration, then
-- 20270131700000): check passes, a wrong phrase and community_champions on are refused, apply leaves the schema exactly
-- as before 20270131700000 (pg_dump -s identical).
--
-- On member Production the everyday way back is the switch: community_champions off (every member function refuses and
-- the refresh does nothing; nothing is shown). Running this there needs the founder's separate approval: it DELETES every
-- member's Champions choice, the recorded opt-in wordings, the ranking totals and held weeks, the founder's approved
-- privacy versions, row fields and source categories, and their histories, unschedules the daily refresh job
-- (ux13-champions-refresh, where pg_cron has it), then removes the migration record. It changes no
-- point, ledger, award, balance, acceptance, profile or switch.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/rollback-v81-champions-member.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.1 CHAMPIONS 20270131700000' -f ...
--
-- Refuses, changing nothing, if: the record is missing; a held Champions migration or any later migration is recorded;
-- community_champions is on; or a function outside this migration mentions one of its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

create temporary table v81ch_functions (f regprocedure) on commit drop;

do $$
declare
  v_users text;
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE V8.1 CHAMPIONS 20270131700000' then
    raise exception 'apply needs the confirmation phrase: REMOVE V8.1 CHAMPIONS 20270131700000';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131700000') then
    raise exception 'refused, nothing changed: 20270131700000 is not recorded here';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations
             where version in ('20270126500000', '20270129400000', '20270129550000', '20270130100000', '20270131400000')) then
    raise exception 'refused, nothing changed: a held Champions migration is recorded here (Staging?), so 20270131700000 created none of these objects';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('community_champions') then
    raise exception 'refused, nothing changed: community_champions is on (turn it off first)';
  end if;
  insert into v81ch_functions
  select x::regprocedure from unnest(array[
    'public.app_champions(text)', 'public.app_champions_opt_in()', 'public.app_champions_set_show(boolean)', 'public.app_champions_set_show(boolean, text)',
    'sim.champions_board(uuid, text)', 'sim.champions_row_extras(uuid)', 'sim.champions_opt_in_wording()', 'ops.set_champions_board_fields(text, text[], text)',
    'sim.champions_counted_entries(timestamptz)', 'sim.champions_counted_entries_all(timestamptz)', 'ops.set_champions_source_category(text, text, text, text)',
    'sim.champions_privacy_approved(uuid)', 'ops.set_champions_privacy_versions(text, text[], text)', 'sim.champions_configure(numeric, integer, text)',
    'sim.champions_review_week(uuid, date, boolean, text, text)', 'sim.champions_refresh()', 'ops.champions_excluded(uuid)',
    'sim.champions_month_of(timestamptz)', 'sim.champions_week_of(timestamptz)']) x;
  select string_agg(p.oid::regprocedure::text, ', ') into v_users
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema')
    and p.oid not in (select f from v81ch_functions)
    and p.prosrc ~ '(champion_preferences|champions_settings|champions_totals|champions_week_holds|champions_privacy_version|champions_board_fields|champions_source_categor|champions_excluded|champions_counted_entries|champions_refresh|champions_row_extras|champions_opt_in_wording|champions_board|app_champions)';
  if v_users is not null then
    raise exception 'refused, nothing changed: other functions mention objects of 20270131700000: %', v_users;
  end if;
end $$;

select (select count(*) from social.champion_preferences where show_in_champions) as members_shown_choices_lost,
       (select count(*) from social.champion_preferences) as choices_lost,
       (select count(*) from sim.champions_totals) as totals_lost,
       (select count(*) from ops.champions_privacy_versions) as approved_privacy_versions_lost,
       to_regnamespace('cron') is not null as pg_cron_installed;

do $$
declare
  f regprocedure;
begin
  if current_setting('crevant.rollback_mode') <> 'apply' then
    raise notice 'check passed: nothing changed (mode=check)';
    return;
  end if;
  for f in select x.f from v81ch_functions x loop
    execute format('drop function %s', f);
  end loop;
  drop table ops.champions_board_fields_events, ops.champions_board_fields, sim.champions_source_category_events, sim.champions_source_categories,
             ops.champions_privacy_version_events, ops.champions_privacy_versions, sim.champions_week_holds, sim.champions_totals,
             sim.champions_settings, social.champion_preferences;
  -- The daily refresh job (section 7), where pg_cron has it.
  if to_regnamespace('cron') is not null and to_regprocedure('cron.unschedule(text)') is not null then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'ux13-champions-refresh';
  end if;
  delete from supabase_migrations.schema_migrations where version = '20270131700000';
  raise notice 'applied: 20270131700000 removed (every Champions object, the refresh job and the migration record); no point, ledger, award, acceptance or switch changed';
end $$;

commit;
