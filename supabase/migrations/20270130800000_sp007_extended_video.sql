-- SP-PRODUCT-007 Extended video support (docs/sp-product-007/EXTENDED-VIDEO.md; founder approval, Dec 23: "Approve for
-- Staging", member Production not authorized).
--
-- Original video posts, uploaded or recorded in the app, may run 15 minutes (900 seconds) and be up to 300 MiB
-- (314572800 bytes) once processed. Video reactions stay at 5 minutes, now enforced by the server, and sequenced takes
-- keep their limits. Nothing about points, views, attribution or the ledger changes.
--
--   * Storage: the private post-videos bucket accepts files up to 314572800 bytes (was 115343360). The project's global
--     Storage upload limit must be at least that before this is applied (a dashboard setting, founder only).
--   * social.media_uploads: duration_ms up to 900000 (was 300000); declared_bytes and a video's full_bytes up to
--     314572800 (was 115343360). Photos are unchanged (600 KB).
--   * public.app_video_status answers max_seconds 900, max_bytes 314572800, reaction_max_seconds 300 (new key) and the
--     member's video allowance from ops.media_settings.video_member_cap_bytes; everything else as before.
--   * public.app_video_upload_begin and public.svc_video_upload_stored accept up to 900 seconds and 314572800 bytes; every
--     other rule unchanged (switch, testers, 15 uploads and 5 video posts a day, the project cap, H.264 within
--     1280 x 720, the declared size, the 2 hours, pilot access).
--   * ops.video_member_bytes counts an upload on its way at the new maximum (the signed token accepts up to that).
--   * ops.media_settings.video_member_cap_bytes (new): the video each member may keep, 1 GiB by default, exactly as
--     before. This migration never changes it. On Staging the founder raises it to 3 GiB with the Staging-only script
--     scripts/db/staging-video-member-cap.sql (approved Dec 23); member Production keeps 1 GiB until the founder
--     decides its own allowance.
--   * Video reactions: social.reaction_video_length refuses a reaction whose video runs over 300 seconds
--     (video_too_long). It runs on every new reaction (app_create_reaction and sequenced takes alike), so raising the
--     upload limit can never lengthen a reaction. A sequenced take's clips keep their 300 second limits (each and in
--     all), unchanged.
--   * social.take_segments.at_ms up to 900000 (was 300000): an "alongside" or "pause" moment may sit anywhere in a
--     15-minute original. It was always also bound by the original's own length; that check is unchanged.
--
-- The app reads max_seconds, so an app without this migration behind it simply stays at 5 minutes. The post-media Edge
-- Function must accept 900 seconds and 314572800 bytes before this is applied (it is a separate deploy, founder only).
-- Rollback: scripts/db/staging-rollback-sp007-extended-video.sql.

-- ---------------------------------------------------------------------------
-- 1. Storage and the stored limits.

do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 314572800 where id = 'post-videos';
  end if;
end;
$$;

alter table social.media_uploads drop constraint media_uploads_duration_ms_check;
alter table social.media_uploads add constraint media_uploads_duration_ms_check
  check (duration_ms is null or duration_ms between 1 and 900000);
alter table social.media_uploads drop constraint media_uploads_declared_bytes_check;
alter table social.media_uploads add constraint media_uploads_declared_bytes_check
  check (declared_bytes is null or declared_bytes between 1 and 314572800);
alter table social.media_uploads drop constraint media_uploads_full_bytes_check;
alter table social.media_uploads add constraint media_uploads_full_bytes_check
  check (full_bytes is null or full_bytes between 1 and case when kind = 'video' then 314572800 else 614400 end);
comment on column social.media_uploads.duration_ms is 'Videos: the duration read from the stored file by the server (at most 15 minutes since 20270130800000; reactions at most 5).';

alter table social.take_segments drop constraint take_segments_at_ms_check;
alter table social.take_segments add constraint take_segments_at_ms_check check (at_ms is null or at_ms between 0 and 900000);

alter table ops.media_settings add column video_member_cap_bytes bigint not null default 1073741824
  check (video_member_cap_bytes between 1073741824 and 10737418240);
comment on column ops.media_settings.video_member_cap_bytes is 'The video each member may keep (1 GiB by default, as since 20261213000000). Staging: 3 GiB, set by scripts/db/staging-video-member-cap.sql (founder approval, Dec 23). Member Production keeps the default until the founder decides.';

-- ---------------------------------------------------------------------------
-- 2. What a member's videos take, and their limits.

create or replace function ops.video_member_bytes(p_user uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  -- A pending upload counts at the 300 MiB maximum: the signed token accepts up to that, whatever was declared.
  select coalesce(sum(case when u.status = 'pending' then greatest(u.declared_bytes, 314572800) else u.full_bytes + coalesce(u.feed_bytes, 0) end), 0)::bigint
  from social.media_uploads u
  where u.user_id = p_user and u.kind = 'video'
    and (u.status in ('stored', 'published') or (u.status = 'pending' and u.created_at > pg_catalog.now() - interval '2 hours'))
    and (u.status <> 'published' or exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
                                            where m.upload_id = u.id and s.deleted_at is null));
$$;
revoke all on function ops.video_member_bytes(uuid) from public, anon, authenticated;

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
    'max_seconds', 900,
    'reaction_max_seconds', 300,
    'max_bytes', 314572800,
    'max_source_bytes', 2147483648,
    'daily_limit', 5,
    'posted_today', (select count(*) from social.posts s where s.author_id = v_uid and s.media_kind = 'video' and s.created_at > pg_catalog.now() - interval '1 day'),
    'member_cap_bytes', (select s.video_member_cap_bytes from ops.media_settings s where s.id),
    'member_used_bytes', ops.video_member_bytes(v_uid));
end;
$$;
comment on function public.app_video_status() is 'Whether the member can post videos now, whether they may run device tests, and the video limits with what they have used (since 20270130800000: 15 minutes and 300 MiB for originals, 5 minutes for reactions, the member allowance from ops.media_settings).';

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
  v_member_cap bigint;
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
  if p_bytes is null or p_bytes < 1 or p_bytes > 314572800 then
    raise exception 'video_too_large' using errcode = 'P0001';
  end if;
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > 900000 then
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
  select s.video_storage_cap_bytes, s.video_member_cap_bytes into v_cap, v_member_cap from ops.media_settings s where s.id;
  if ops.video_member_bytes(v_uid) + p_bytes > v_member_cap then
    raise exception 'video_quota' using errcode = 'P0001';
  end if;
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
comment on function public.app_video_upload_begin(integer, integer, text) is 'Authorises one video upload (post or device test) of the declared size and duration (since 20270130800000: at most 15 minutes and 300 MiB, within the member allowance in ops.media_settings). The database chooses the paths.';

-- The stored file's own header, read by the post-media Edge Function: H.264, at most 1280 x 720 either way round, at
-- most 900 seconds, the size declared and at most 300 MiB; membership re-checked at this moment.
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
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > 900000 then
    raise exception 'video_too_long' using errcode = 'P0001';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 314572800 or p_bytes <> u.declared_bytes then
    raise exception 'video_size' using errcode = 'P0001';
  end if;
  update social.media_uploads
  set status = 'stored', width = p_width, height = p_height, full_bytes = p_bytes, duration_ms = p_duration_ms, codec = p_codec, stored_at = pg_catalog.now()
  where id = p_upload;
end;
$$;
comment on function public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text) is 'Service only: records a video upload once the post-media Edge Function has read its header (H.264 within 1280 x 720; since 20270130800000 at most 15 minutes and 300 MiB, exactly the declared size).';

-- ---------------------------------------------------------------------------
-- 3. Video reactions stay at 5 minutes.

create function social.reaction_video_length()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (select 1 from social.post_media m join social.media_uploads u on u.id = m.upload_id
             where m.post_id = new.post_id and m.kind = 'video' and u.duration_ms > 300000) then
    raise exception 'video_too_long' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
comment on function social.reaction_video_length() is 'SP-PRODUCT-007 (20270130800000): a reaction''s own video runs at most 5 minutes (original videos may run 15).';
revoke all on function social.reaction_video_length() from public, anon, authenticated;

create trigger reactions_video_length before insert on social.reactions
for each row execute function social.reaction_video_length();
