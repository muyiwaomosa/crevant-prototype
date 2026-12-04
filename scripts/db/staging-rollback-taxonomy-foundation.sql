-- Staging only: undoes 20270104000000 (SP-MVP-EXT-001 stream A foundations,
-- the versioned taxonomy). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-taxonomy-foundation-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-taxonomy-foundation.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING TAXONOMY FOUNDATION' -f ...
--
-- Drops the member read, the six founder functions and the taxonomy schema
-- with its tables and helpers, and removes the migration record.
-- social.topics, every member and every switch is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, any taxonomy version was loaded (versions and
-- their change record are kept), or another function uses an object of
-- 20270104000000.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING TAXONOMY FOUNDATION' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING TAXONOMY FOUNDATION';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270104000000')
     or to_regprocedure('public.app_taxonomy()') is null or to_regprocedure('public.app_founder_taxonomy_versions()') is null
     or to_regprocedure('public.app_founder_taxonomy_version(bigint)') is null or to_regprocedure('public.app_founder_taxonomy_changes(bigint)') is null
     or to_regprocedure('public.app_founder_taxonomy_load(jsonb, text)') is null or to_regprocedure('public.app_founder_taxonomy_activate(bigint, text)') is null
     or to_regprocedure('public.app_founder_taxonomy_edit(bigint, text, jsonb, text)') is null
     or to_regclass('taxonomy.versions') is null or to_regclass('taxonomy.nodes') is null
     or to_regclass('taxonomy.mappings') is null or to_regclass('taxonomy.changes') is null then
    raise exception 'refused: expected objects are missing (20270104000000 taxonomy foundation), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270104000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from taxonomy.versions) or exists (select 1 from taxonomy.changes) then
    raise exception 'refused, nothing changed: a taxonomy version was loaded (versions and their change record are kept)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname <> 'taxonomy'
               and p.oid not in (select to_regprocedure(x) from unnest(array[
                 'public.app_taxonomy()', 'public.app_founder_taxonomy_versions()', 'public.app_founder_taxonomy_version(bigint)',
                 'public.app_founder_taxonomy_changes(bigint)', 'public.app_founder_taxonomy_load(jsonb, text)',
                 'public.app_founder_taxonomy_activate(bigint, text)', 'public.app_founder_taxonomy_edit(bigint, text, jsonb, text)']) x)
               and (p.prosrc ~ '\mtaxonomy\.' or p.prosrc ~ 'public\.app_(founder_)?taxonomy')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270104000000';
  end if;
end $$;

drop function public.app_founder_taxonomy_edit(bigint, text, jsonb, text);
drop function public.app_founder_taxonomy_activate(bigint, text);
drop function public.app_founder_taxonomy_load(jsonb, text);
drop function public.app_founder_taxonomy_changes(bigint);
drop function public.app_founder_taxonomy_version(bigint);
drop function public.app_founder_taxonomy_versions();
drop function public.app_taxonomy();
drop function taxonomy.edit_node(bigint, text, jsonb, text, text);
drop function taxonomy.activate_version(bigint, text, text);
drop function taxonomy.load_version(jsonb, text, text);
drop function taxonomy.clean_text(text, integer);
drop function taxonomy.dimension_of(text);
drop function taxonomy.active_node(text);
drop function taxonomy.active_version();
drop table taxonomy.changes;
drop table taxonomy.mappings;
drop table taxonomy.nodes;
drop table taxonomy.versions;
drop function taxonomy.guard();
-- Without cascade: refused if anything else is left in it.
drop schema taxonomy;

delete from supabase_migrations.schema_migrations where version = '20270104000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the taxonomy foundation is removed; social.topics, every member and every switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
