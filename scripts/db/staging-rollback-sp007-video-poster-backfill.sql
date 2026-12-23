-- Staging only: undoes 20270130600000 (SP-PRODUCT-007 Porcelain video thumbnails, poster backfill). Never run it against
-- a Production project. Tested locally by scripts/db/rollback-sp007-video-poster-backfill-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp007-video-poster-backfill.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 VIDEO POSTER BACKFILL' -f ...
--
-- Puts back public.app_video_upload_paths and public.svc_video_poster_stored exactly as 20261213000000 wrote them (with
-- their comments and grants), drops public.app_my_videos_without_poster and removes the migration record. Posters added
-- while the migration was applied are kept (each is the owner's own video's image, at the path chosen at upload): every
-- member, post, upload, poster, view, ledger row and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses public.app_my_videos_without_poster.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP007 VIDEO POSTER BACKFILL' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP007 VIDEO POSTER BACKFILL';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130600000')
     or to_regprocedure('public.app_my_videos_without_poster(integer)') is null
     or to_regprocedure('public.app_video_upload_paths(uuid)') is null
     or to_regprocedure('public.svc_video_poster_stored(uuid, integer)') is null
     or position('''published''' in pg_get_functiondef('public.app_video_upload_paths(uuid)'::regprocedure)) = 0
     or position('''published''' in pg_get_functiondef('public.svc_video_poster_stored(uuid, integer)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270130600000 SP-PRODUCT-007 video poster backfill), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130600000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid <> 'public.app_my_videos_without_poster(integer)'::regprocedure
      and p.prosrc ~ '\mapp_my_videos_without_poster\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130600000';
  end if;
end $$;

-- The member's own open video upload, exactly as 20261213000000 wrote it.
create or replace function public.app_video_upload_paths(p_upload uuid)
returns table (video_path text, poster_path text, status text, purpose text, declared_bytes integer, has_poster boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select u.full_path, u.feed_path, u.status, u.purpose, u.declared_bytes, u.feed_bytes is not null
  from social.media_uploads u
  where u.id = p_upload and u.user_id = v_uid and u.kind = 'video' and u.status in ('pending', 'stored')
    and u.created_at > pg_catalog.now() - interval '24 hours';
end;
$$;
comment on function public.app_video_upload_paths(uuid) is 'The member''s own open video upload, for the post-media Edge Function to check, add a poster or play back a device test.';
revoke all on function public.app_video_upload_paths(uuid) from public, anon;
grant execute on function public.app_video_upload_paths(uuid) to authenticated;

-- The video's poster is stored, exactly as 20261213000000 wrote it (it had no comment).
create or replace function public.svc_video_poster_stored(p_upload uuid, p_bytes integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_bytes is null or p_bytes not between 1 and 204800 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update social.media_uploads set feed_bytes = p_bytes
  where id = p_upload and kind = 'video' and status in ('pending', 'stored');
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.svc_video_poster_stored(uuid, integer) is null;
revoke all on function public.svc_video_poster_stored(uuid, integer) from public, anon, authenticated;
grant execute on function public.svc_video_poster_stored(uuid, integer) to service_role;

drop function public.app_my_videos_without_poster(integer);

delete from supabase_migrations.schema_migrations where version = '20270130600000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_video_upload_paths and svc_video_poster_stored are as 20261213000000 wrote them; app_my_videos_without_poster is gone; posters already added and everything recorded are kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
