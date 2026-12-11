-- Staging only: undoes 20270126500000 (SP-UX-002 v1.3 — Engagement & Experience
-- Update, S7 Community Champions). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-ux13-champions-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-champions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 CHAMPIONS' -f scripts/db/staging-rollback-ux13-champions.sql
--
-- Removes public.app_champions, public.app_champions_set_show, the refresh,
-- review, configure and counting functions, ops.champions_excluded, the Toronto
-- period helpers, social.champion_preferences, sim.champions_settings,
-- sim.champions_totals and sim.champions_week_holds; removes the migration
-- record. The community_champions switch itself belongs to 20270126000000 and is
-- kept. No existing function or table was changed by the migration, so nothing
-- is restored. Every member, ledger entry, block and other switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- the migration has acted: community_champions is on, a member saved a
-- preference, a refresh ran (totals, a held week or a launch day recorded) or the
-- settings were changed (those records are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array['public.app_champions(text)', 'public.app_champions_set_show(boolean)',
    'sim.champions_refresh()', 'sim.champions_review_week(uuid, date, boolean, text, text)', 'sim.champions_configure(numeric, integer, text)',
    'sim.champions_counted_entries(timestamptz)', 'sim.champions_week_of(timestamptz)', 'sim.champions_month_of(timestamptz)',
    'ops.champions_excluded(uuid)'];
  tabs constant text[] := array['social.champion_preferences', 'sim.champions_settings', 'sim.champions_totals', 'sim.champions_week_holds'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 CHAMPIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 CHAMPIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126500000')
     or exists (select 1 from unnest(tabs) t where to_regclass(t) is null)
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270126500000 ux13 champions), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126500000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'community_champions' and enabled) then
    raise exception 'refused, nothing changed: community_champions is on';
  end if;
  if exists (select 1 from social.champion_preferences)
     or exists (select 1 from sim.champions_totals)
     or exists (select 1 from sim.champions_week_holds)
     or exists (select 1 from sim.champions_settings
                where launched_on is not null or updated_by <> 'migration' or week_hold_multiple <> 3 or week_hold_min_weeks <> 3) then
    raise exception 'refused, nothing changed: a member saved a preference, a refresh ran or the settings were changed, and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(app_champions|champion_preferences|champions_(settings|totals|week_holds|refresh|review_week|configure|counted_entries|week_of|month_of|excluded))') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126500000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop function public.app_champions(text);
drop function public.app_champions_set_show(boolean);
drop function sim.champions_refresh();
drop function sim.champions_review_week(uuid, date, boolean, text, text);
drop function sim.champions_configure(numeric, integer, text);
drop function sim.champions_counted_entries(timestamptz);
drop function ops.champions_excluded(uuid);
drop function sim.champions_week_of(timestamptz);
drop function sim.champions_month_of(timestamptz);
drop table social.champion_preferences;
drop table sim.champions_week_holds;
drop table sim.champions_totals;
drop table sim.champions_settings;

delete from supabase_migrations.schema_migrations where version = '20270126500000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: SP-UX-002 v1.3 Community Champions (preferences, totals, held weeks, settings, the ranking, opt-in, refresh and review functions) is removed; the community_champions switch, every member, ledger entry, block and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
