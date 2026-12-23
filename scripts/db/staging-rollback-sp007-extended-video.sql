-- Staging only: undoes 20270130700000 (SP-PRODUCT-007 extended video). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-sp007-extended-video-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp007-extended-video.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 EXTENDED VIDEO' -f ...
--
-- Puts back ops.video_member_bytes, public.app_video_status, public.app_video_upload_begin and
-- public.svc_video_upload_stored exactly as 20261213000000 wrote them (with their comments and grants): 5 minutes,
-- 110 MB and 1 GB a member again for new uploads. Drops the reaction length check (social.reaction_video_length and its
-- trigger) and ops.media_settings.video_member_cap_bytes (the Staging 3 GB setting goes with it), and sets the
-- post-videos bucket back to 115343360 bytes.
--
-- The column checks (social.media_uploads duration_ms, declared_bytes, full_bytes; social.take_segments at_ms) go back
-- to their 20261213000000 and 20270128300000 limits only when no stored row is beyond them. If a longer or larger video,
-- or a moment past 5:00, was kept while this migration was applied, the wider checks stay (a notice says which), so
-- nothing already posted is lost or broken: every member, post, upload, reaction, take, view, ledger row and switch is
-- kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses social.reaction_video_length or ops.media_settings.video_member_cap_bytes.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP007 EXTENDED VIDEO' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP007 EXTENDED VIDEO';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130700000')
     or to_regprocedure('social.reaction_video_length()') is null
     or not exists (select 1 from pg_trigger t where t.tgname = 'reactions_video_length' and t.tgrelid = 'social.reactions'::regclass)
     or not exists (select 1 from pg_attribute where attrelid = 'ops.media_settings'::regclass and attname = 'video_member_cap_bytes' and not attisdropped)
     or position('p_duration_ms > 900000' in pg_get_functiondef('public.app_video_upload_begin(integer, integer, text)'::regprocedure)) = 0
     or position('p_duration_ms > 900000' in pg_get_functiondef('public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270130700000 SP-PRODUCT-007 extended video), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('social.reaction_video_length()'::regprocedure, 'public.app_video_status()'::regprocedure,
                        'public.app_video_upload_begin(integer, integer, text)'::regprocedure)
      and (p.prosrc ~ '\mreaction_video_length\M' or p.prosrc ~ '\mvideo_member_cap_bytes\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270130700000';
  end if;
  if exists (select 1 from pg_trigger t where t.tgfoid = 'social.reaction_video_length()'::regprocedure and t.tgname <> 'reactions_video_length') then
    raise exception 'refused, nothing changed: another trigger uses an object of 20270130700000';
  end if;
  raise notice 'longer than 5 minutes kept: %; larger than 110 MB: %; moments past 5:00: %',
    (select count(*) from social.media_uploads where duration_ms > 300000),
    (select count(*) from social.media_uploads where declared_bytes > 115343360 or (kind = 'video' and full_bytes > 115343360)),
    (select count(*) from social.take_segments where at_ms > 300000);
end $$;

-- Exactly as 20261213000000 wrote them.
create or replace function ops.video_member_bytes(p_user uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  -- A pending upload counts at the 110 MB maximum: the signed token accepts up to that, whatever was declared.
  select coalesce(sum(case when u.status = 'pending' then greatest(u.declared_bytes, 115343360) else u.full_bytes + coalesce(u.feed_bytes, 0) end), 0)::bigint
  from social.media_uploads u
  where u.user_id = p_user and u.kind = 'video'
    and (u.status in ('stored', 'published') or (u.status = 'pending' and u.created_at > pg_catalog.now() - interval '2 hours'))
    and (u.status <> 'published' or exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
                                            where m.upload_id = u.id and s.deleted_at is null));
$$;

create or replace function public.app_video_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'enabled', ops.videos_open(),
    'can_test', ops.video_tester(v_uid),
    'max_seconds', 300,
    'max_bytes', 115343360,
    'max_source_bytes', 2147483648,
    'daily_limit', 5,
    'posted_today', (select count(*) from social.posts s where s.author_id = v_uid and s.media_kind = 'video' and s.created_at > pg_catalog.now() - interval '1 day'),
    'member_cap_bytes', 1073741824,
    'member_used_bytes', ops.video_member_bytes(v_uid));
end;
$$;

create or replace function public.app_video_upload_begin(p_bytes integer, p_duration_ms integer, p_purpose text default 'post')
returns table (upload_id uuid, video_path text, poster_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_id uuid := gen_random_uuid();
  v_cap bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('media:' || v_uid::text, 0));
  if p_purpose is null or p_purpose not in ('post', 'device_test') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_purpose = 'post' and not ops.videos_open() then
    raise exception 'videos_unavailable' using errcode = 'P0001';
  end if;
  if p_purpose = 'device_test' and not ops.video_tester(v_uid) then
    raise exception 'not_tester' using errcode = 'P0001';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 115343360 then
    raise exception 'video_too_large' using errcode = 'P0001';
  end if;
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > 300000 then
    raise exception 'video_too_long' using errcode = 'P0001';
  end if;
  if p_purpose = 'post' then
    if (select count(*) from social.media_uploads u where u.user_id = v_uid and u.kind = 'video' and u.purpose = 'post'
        and u.created_at > pg_catalog.now() - interval '1 day') >= 15
       or (select count(*) from social.posts s where s.author_id = v_uid and s.media_kind = 'video' and s.created_at > pg_catalog.now() - interval '1 day') >= 5 then
      raise exception 'video_limit' using errcode = 'P0001';
    end if;
  elsif (select count(*) from social.media_uploads u where u.user_id = v_uid and u.kind = 'video' and u.purpose = 'device_test'
         and u.created_at > pg_catalog.now() - interval '1 day') >= 20 then
    raise exception 'video_limit' using errcode = 'P0001';
  end if;
  if ops.video_member_bytes(v_uid) + p_bytes > 1073741824 then
    raise exception 'video_quota' using errcode = 'P0001';
  end if;
  select s.video_storage_cap_bytes into v_cap from ops.media_settings s where s.id;
  -- Device tests run before the cap is set; they still count once it is.
  if v_cap is not null and ops.video_storage_used()
     + coalesce((select sum(u.declared_bytes) from social.media_uploads u where u.kind = 'video' and u.status = 'pending'
                 and u.created_at > pg_catalog.now() - interval '2 hours'), 0)
     + p_bytes > v_cap then
    raise exception 'storage_full' using errcode = 'P0001';
  end if;
  insert into social.media_uploads (id, user_id, kind, purpose, declared_bytes, full_path, feed_path)
  values (v_id, v_uid, 'video', p_purpose, p_bytes, v_uid::text || '/' || v_id::text || '.mp4', v_uid::text || '/' || v_id::text || '-poster.jpg');
  return query select v_id, v_uid::text || '/' || v_id::text || '.mp4', v_uid::text || '/' || v_id::text || '-poster.jpg';
end;
$$;

create or replace function public.svc_video_upload_stored(p_upload uuid, p_bytes integer, p_width integer, p_height integer, p_duration_ms integer, p_codec text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  select x.id, x.user_id, x.status, x.kind, x.created_at, x.declared_bytes into u from social.media_uploads x where x.id = p_upload for update;
  if u.id is null or u.kind <> 'video' or u.status <> 'pending' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if u.created_at < pg_catalog.now() - interval '2 hours' then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  if not ops.member_access_active(u.user_id) then
    raise exception 'no_pilot_access' using errcode = 'P0001';
  end if;
  if p_codec is null or p_codec not in ('avc1', 'avc3') then
    raise exception 'video_codec' using errcode = 'P0001';
  end if;
  if p_width is null or p_height is null or least(p_width, p_height) < 16 or greatest(p_width, p_height) > 1280 or least(p_width, p_height) > 720 then
    raise exception 'video_dimensions' using errcode = 'P0001';
  end if;
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > 300000 then
    raise exception 'video_too_long' using errcode = 'P0001';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 115343360 or p_bytes <> u.declared_bytes then
    raise exception 'video_size' using errcode = 'P0001';
  end if;
  update social.media_uploads
  set status = 'stored', width = p_width, height = p_height, full_bytes = p_bytes, duration_ms = p_duration_ms, codec = p_codec, stored_at = pg_catalog.now()
  where id = p_upload;
end;
$$;

revoke all on function ops.video_member_bytes(uuid) from public, anon, authenticated;
comment on function public.app_video_status() is 'Whether the member can post videos now, whether they may run device tests, and the video limits with what they have used.';
comment on function public.app_video_upload_begin(integer, integer, text) is 'Authorises one video upload (post or device test) of the declared size and duration. The database chooses the paths.';
comment on function public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text) is null;
revoke all on function public.app_video_status() from public, anon;
grant execute on function public.app_video_status() to authenticated;
revoke all on function public.app_video_upload_begin(integer, integer, text) from public, anon;
grant execute on function public.app_video_upload_begin(integer, integer, text) to authenticated;
revoke all on function public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text) to service_role;

drop trigger reactions_video_length on social.reactions;
drop function social.reaction_video_length();
alter table ops.media_settings drop column video_member_cap_bytes;

do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 115343360 where id = 'post-videos';
  end if;
  if not exists (select 1 from social.media_uploads where duration_ms > 300000) then
    alter table social.media_uploads drop constraint media_uploads_duration_ms_check;
    alter table social.media_uploads add constraint media_uploads_duration_ms_check check (duration_ms is null or duration_ms between 1 and 300000);
  else
    raise notice 'kept: social.media_uploads duration_ms up to 900000 (a video longer than 5 minutes is stored)';
  end if;
  if not exists (select 1 from social.media_uploads where declared_bytes > 115343360) then
    alter table social.media_uploads drop constraint media_uploads_declared_bytes_check;
    alter table social.media_uploads add constraint media_uploads_declared_bytes_check check (declared_bytes is null or declared_bytes between 1 and 115343360);
  else
    raise notice 'kept: social.media_uploads declared_bytes up to 314572800 (a video larger than 110 MB is stored)';
  end if;
  if not exists (select 1 from social.media_uploads where kind = 'video' and full_bytes > 115343360) then
    alter table social.media_uploads drop constraint media_uploads_full_bytes_check;
    alter table social.media_uploads add constraint media_uploads_full_bytes_check
      check (full_bytes is null or full_bytes between 1 and case when kind = 'video' then 115343360 else 614400 end);
  else
    raise notice 'kept: social.media_uploads full_bytes up to 314572800 for videos (a video larger than 110 MB is stored)';
  end if;
  if not exists (select 1 from social.take_segments where at_ms > 300000) then
    alter table social.take_segments drop constraint take_segments_at_ms_check;
    alter table social.take_segments add constraint take_segments_at_ms_check check (at_ms is null or at_ms between 0 and 300000);
  else
    raise notice 'kept: social.take_segments at_ms up to 900000 (a moment past 5:00 is stored)';
  end if;
end $$;
comment on column social.media_uploads.duration_ms is 'Videos: the duration read from the stored file by the server.';

delete from supabase_migrations.schema_migrations where version = '20270130700000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the video limits are as 20261213000000 wrote them (5 minutes, 110 MB, 1 GB a member) for new uploads; the reaction length check and the member allowance setting are gone; the bucket takes 110 MB; every video, reaction and take already kept is kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
