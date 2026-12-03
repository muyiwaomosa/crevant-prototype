-- Staging only: undoes 20270106500000 (SP-MVP-EXT-001 integration: the
-- classifier snapshot, the observed creator profile and the founder's
-- classification backfill). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-intelligence-integration-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-intelligence-integration.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING INTELLIGENCE INTEGRATION' -f ...
--
-- Drops the three functions and removes only 'backfill_queued' from the
-- classification record actions, and the migration record. Every label,
-- job, switch and taxonomy version is kept (stream B then reads its
-- fallback taxonomy version again).
--
-- Refuses, changing nothing, if the record or the functions are missing, a
-- later migration is recorded, a backfill was recorded (the record is
-- append-only), or another function uses one of the three.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING INTELLIGENCE INTEGRATION' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING INTELLIGENCE INTEGRATION';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270106500000')
     or to_regprocedure('taxonomy.classifier_snapshot()') is null
     or to_regprocedure('public.app_observed_creator_profile(uuid)') is null
     or to_regprocedure('public.app_founder_classification_backfill(integer, text)') is null then
    raise exception 'refused: expected objects are missing (20270106500000 intelligence integration), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270106500000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from intel.admin_events where action = 'backfill_queued') then
    raise exception 'refused, nothing changed: a classification backfill is recorded (the record is kept)';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(array[
                 'taxonomy.classifier_snapshot()', 'public.app_observed_creator_profile(uuid)',
                 'public.app_founder_classification_backfill(integer, text)', 'intel.taxonomy_snapshot()']) x)
               and p.prosrc ~ '(taxonomy\.classifier_snapshot|app_observed_creator_profile|app_founder_classification_backfill)\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270106500000';
  end if;
end $$;

lock table intel.admin_events in share row exclusive mode;

drop function public.app_founder_classification_backfill(integer, text);
drop function public.app_observed_creator_profile(uuid);
-- intel.taxonomy_snapshot (20270105000000) calls it only dynamically, when it exists.
drop function taxonomy.classifier_snapshot();

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'intel.admin_events'::regclass and c.conname = 'admin_events_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not ('backfill_queued' = any (v_list)) then
    raise exception 'the classification record actions could not be read';
  end if;
  v_list := pg_catalog.array_remove(v_list, 'backfill_queued');
  alter table intel.admin_events drop constraint admin_events_action_check;
  execute pg_catalog.format('alter table intel.admin_events add constraint admin_events_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270106500000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the classifier snapshot, the observed creator profile and the backfill are removed; every label, job, switch and taxonomy version was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
