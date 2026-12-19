-- Staging only: undoes 20270130100000 (SP-PRODUCT-005D leaderboard categories: Overall, Top Creators, Top Supporters;
-- referral points on no board). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-sp005-leaderboard-categories-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-leaderboard-categories.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 LEADERBOARD CATEGORIES' -f ...
--
-- Drops public.app_champions_category, sim.champions_category_board, the two category triggers and their functions,
-- sim.champions_category_totals, sim.champions_category_previous_totals, sim.champions_category_entries,
-- sim.champions_source_entries, sim.champions_category_of and the filtering sim.champions_counted_entries; renames
-- sim.champions_counted_entries_all back to sim.champions_counted_entries (its source, comment and privileges are the
-- ones it had before the migration); drops ops.set_champions_source_category, sim.champions_source_category_events and
-- sim.champions_source_categories; removes the migration record. Every member, preference, acceptance, Overall total,
-- hold, ledger row and switch is kept. The Overall totals count referral points again from the next refresh.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, champions_periods is
-- on, the founder ever recorded a category change (sim.champions_source_category_events is the founder's decision
-- record), or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 LEADERBOARD CATEGORIES' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 LEADERBOARD CATEGORIES';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130100000')
     or to_regclass('sim.champions_source_categories') is null or to_regclass('sim.champions_source_category_events') is null
     or to_regclass('sim.champions_category_totals') is null or to_regclass('sim.champions_category_previous_totals') is null
     or to_regprocedure('ops.set_champions_source_category(text, text, text, text)') is null
     or to_regprocedure('sim.champions_category_of(text)') is null or to_regprocedure('sim.champions_source_entries(timestamptz)') is null
     or to_regprocedure('sim.champions_category_entries()') is null or to_regprocedure('sim.champions_category_sync()') is null
     or to_regprocedure('sim.champions_category_previous_sync()') is null
     or to_regprocedure('sim.champions_category_board(uuid, text, text)') is null
     or to_regprocedure('public.app_champions_category(text, text)') is null
     or to_regprocedure('sim.champions_counted_entries_all(timestamptz)') is null
     or to_regprocedure('sim.champions_counted_entries(timestamptz)') is null
     or position('sim.champions_counted_entries_all(p_since)' in pg_get_functiondef('sim.champions_counted_entries(timestamptz)'::regprocedure)) = 0
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.champions_totals'::regclass and tgname = 'champions_category_sync')
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.champions_previous_totals'::regclass and tgname = 'champions_category_previous_sync') then
    raise exception 'refused: expected objects are missing (20270130100000 SP-PRODUCT-005D leaderboard categories), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130100000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('champions_periods') then
    raise exception 'refused, nothing changed: champions_periods is on (turn it off first)';
  end if;
  if exists (select 1 from sim.champions_source_category_events) then
    raise exception 'refused, nothing changed: the founder recorded a leaderboard source category change, which this rollback would remove';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_champions_category(text, text)'::regprocedure, 'sim.champions_category_board(uuid, text, text)'::regprocedure,
                        'sim.champions_category_sync()'::regprocedure, 'sim.champions_category_previous_sync()'::regprocedure,
                        'sim.champions_category_entries()'::regprocedure, 'sim.champions_source_entries(timestamptz)'::regprocedure,
                        'sim.champions_category_of(text)'::regprocedure, 'sim.champions_counted_entries(timestamptz)'::regprocedure,
                        'ops.set_champions_source_category(text, text, text, text)'::regprocedure)
      and p.prosrc ~ '(champions_source_categor|champions_category_(totals|previous_totals|board|entries|of|sync|previous_sync)|champions_source_entries|champions_counted_entries_all|set_champions_source_category|app_champions_category)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130100000';
  end if;
end $$;

lock table sim.champions_totals, sim.champions_previous_totals in share row exclusive mode;

drop function public.app_champions_category(text, text);
drop function sim.champions_category_board(uuid, text, text);
drop trigger champions_category_sync on sim.champions_totals;
drop trigger champions_category_previous_sync on sim.champions_previous_totals;
drop function sim.champions_category_sync();
drop function sim.champions_category_previous_sync();
drop table sim.champions_category_previous_totals;
drop table sim.champions_category_totals;
drop function sim.champions_category_entries();
drop function sim.champions_source_entries(timestamptz);
drop function sim.champions_category_of(text);

-- The counted entries exactly as before the migration (renamed back, with their own source, comment and privileges).
drop function sim.champions_counted_entries(timestamptz);
alter function sim.champions_counted_entries_all(timestamptz) rename to champions_counted_entries;

drop function ops.set_champions_source_category(text, text, text, text);
drop table sim.champions_source_category_events;
drop table sim.champions_source_categories;

delete from supabase_migrations.schema_migrations where version = '20270130100000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-PRODUCT-005D leaderboard categories are removed (Top Creators and Top Supporters, their totals, the source categories, their history and setter are gone; the counted entries are exactly as before, so referral points count in Overall again from the next refresh); every member, preference, acceptance, Overall total, hold, ledger row and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
