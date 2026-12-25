-- Staging only: undoes 20270131300000 (premium redesign v8: the small reads: Member since, Insights totals, Activity's new
-- posts and the first takes of several posts). Never run it
-- against a Production project. Tested locally by scripts/db/rollback-v8-small-reads-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-v8-small-reads.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING V8 SMALL READS' -f ...
--
-- The everyday way back is a switch: with design_v3 off, every read answers nothing. This removes the migration:
-- drops public.app_member_since, public.app_insights_totals, public.app_activity_new_posts and public.app_posts_takes,
-- and the migration record. The migration stored nothing and replaced no function, so every member, post, reaction,
-- like, Activity read mark, ledger row and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or a function is missing, a later migration is recorded, or another
-- function uses one of them.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING V8 SMALL READS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING V8 SMALL READS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131300000')
     or to_regprocedure('public.app_member_since(uuid)') is null
     or to_regprocedure('public.app_insights_totals(integer)') is null
     or to_regprocedure('public.app_activity_new_posts(timestamptz, integer)') is null
     or to_regprocedure('public.app_posts_takes(uuid[], integer)') is null then
    raise exception 'refused: expected objects are missing (20270131300000 v8 small reads), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_member_since(uuid)'::regprocedure, 'public.app_insights_totals(integer)'::regprocedure,
                        'public.app_activity_new_posts(timestamptz, integer)'::regprocedure, 'public.app_posts_takes(uuid[], integer)'::regprocedure)
      and p.prosrc ~ '(app_member_since|app_insights_totals|app_activity_new_posts|app_posts_takes)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270131300000';
  end if;
end $$;

drop function public.app_member_since(uuid);
drop function public.app_insights_totals(integer);
drop function public.app_activity_new_posts(timestamptz, integer);
drop function public.app_posts_takes(uuid[], integer);

delete from supabase_migrations.schema_migrations where version = '20270131300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the v8 small reads are removed; every member, post, reaction, like, Activity read mark, ledger row and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
