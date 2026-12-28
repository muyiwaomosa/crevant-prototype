-- Staging only: undoes 20270130700000 (SP-PRODUCT-007 Porcelain video thumbnails, posters for existing videos). Never run
-- it against a Production project. Tested locally by scripts/db/rollback-sp007-video-poster-runner-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp007-video-poster-runner.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 VIDEO POSTER RUNNER' -f ...
--
-- Drops public.svc_videos_without_poster and removes the migration record. Posters the founder's Staging poster workflow
-- added are kept (each is an image of the video itself, at the path chosen at upload): every member, post, upload,
-- poster, view, ledger row and switch is kept as it is. The post-media route that reads the list then answers
-- unavailable until the migration is applied again; nothing else uses it.
--
-- Refuses, changing nothing, if the record or the function is missing, a later migration is recorded, or another
-- function uses public.svc_videos_without_poster.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP007 VIDEO POSTER RUNNER' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP007 VIDEO POSTER RUNNER';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130700000')
     or to_regprocedure('public.svc_videos_without_poster(integer, uuid)') is null then
    raise exception 'refused: expected objects are missing (20270130700000 SP-PRODUCT-007 video poster runner), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid <> 'public.svc_videos_without_poster(integer, uuid)'::regprocedure
      and p.prosrc ~ '\msvc_videos_without_poster\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130700000';
  end if;
end $$;

drop function public.svc_videos_without_poster(integer, uuid);

delete from supabase_migrations.schema_migrations where version = '20270130700000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: svc_videos_without_poster is gone; posters already added and everything recorded are kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
