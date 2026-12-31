-- Videos of up to 20 minutes for a small pilot (founder, Dec 30, 2026: "Limit initial access to the founder and selected pilot
-- creators"). Behind one new switch, long_videos, created OFF. With it off, or for anyone not in the pilot, every limit is as before.
--
--   1. The switch long_videos (off), and ops.long_video_members: who is in the pilot besides the founder (at most 10).
--   2. Room for longer files: the length and size checks of uploads, the moment in the original a reaction points at, and the
--      private post-videos bucket (250 MiB). The project's own Storage limit must be at least that too (a dashboard setting).
--   3. For the pilot only: 20 minutes and 250 MiB a video, 3 GB of videos in all. Up to 5 minutes the 110 MB limit stays.
--      Everyone else: 5 minutes, 110 MB, 1 GB, as today.
--   4. Reactions stay within 5 minutes for everyone, now checked by the server for a single video too. A reaction can point at
--      any moment of a longer original.
--   5. app_founder_long_videos and app_founder_long_video_member: the founder reads and changes who is in the pilot.
--
-- Changes no point, reward, view, ad, notice or policy, and no published video. The project's storage cap still holds.
-- The post-media Edge Function must accept the longer files first (supabase/functions/post-media/video.ts).
--
-- Rollback: first, switch long_videos off (new uploads are back to 5 minutes; longer videos already posted keep playing). Full
-- removal: scripts/db/staging-rollback-long-video-pilot.sql.

-- ---------------------------------------------------------------------------
-- 1. The switch and the pilot.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('long_videos' = any (v_list)) then
    v_list := v_list || 'long_videos'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

insert into ops.feature_switches (feature, enabled) values ('long_videos', false) on conflict (feature) do nothing;

create table ops.long_video_members (
  member_id uuid primary key references auth.users (id) on delete cascade,
  added_at  timestamptz not null default pg_catalog.now()
);
comment on table ops.long_video_members is 'Longer videos pilot (20270203000000): members the founder let post videos of up to 20 minutes. Removed with the account. Server only.';
alter table ops.long_video_members enable row level security;
revoke all on table ops.long_video_members from public, anon, authenticated, service_role;

create function ops.long_videos_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ops.feature_on('long_videos') and ops.member_access_active(p_user)
     and (exists (select 1 from ops.member_access a where a.user_id = p_user and a.cohort = 'founder')
          or exists (select 1 from ops.long_video_members m where m.member_id = p_user));
$$;
comment on function ops.long_videos_for(uuid) is 'Longer videos pilot (20270203000000): whether this member may post videos of up to 20 minutes now.';
revoke all on function ops.long_videos_for(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Room for longer files. (Who may use it is decided below.)

alter table social.media_uploads drop constraint media_uploads_duration_ms_check;
alter table social.media_uploads add constraint media_uploads_duration_ms_check check (duration_ms is null or duration_ms between 1 and 1200500);
alter table social.media_uploads drop constraint media_uploads_declared_bytes_check;
alter table social.media_uploads add constraint media_uploads_declared_bytes_check check (declared_bytes is null or declared_bytes between 1 and 262144000);
alter table social.media_uploads drop constraint media_uploads_full_bytes_check;
alter table social.media_uploads add constraint media_uploads_full_bytes_check
  check (full_bytes is null or full_bytes between 1 and case when kind = 'video' then 262144000 else 614400 end);
-- Up to 5 minutes a video still has the 110 MB limit.
alter table social.media_uploads add constraint media_uploads_long_video_size
  check (kind <> 'video' or full_bytes is null or full_bytes <= 115343360 or duration_ms > 300000);
alter table social.take_segments drop constraint take_segments_at_ms_check;
alter table social.take_segments add constraint take_segments_at_ms_check check (at_ms is null or at_ms between 0 and 1200500);

do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 262144000 where id = 'post-videos';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The limits, by member. Each function is 20261213000000's with the marked changes only; its grants are kept.

create or replace function ops.video_member_bytes(p_user uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  -- A pending upload counts at the 110 MB maximum, or what was declared if that is more (20270203000000).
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
  v_long boolean := ops.long_videos_for(v_uid);
begin
  return pg_catalog.jsonb_build_object(
    'enabled', ops.videos_open(),
    'can_test', ops.video_tester(v_uid),
    'max_seconds', case when v_long then 1200 else 300 end,
    'max_bytes', case when v_long then 262144000 else 115343360 end,
    'max_source_bytes', case when v_long then 6442450944 else 2147483648 end,
    'daily_limit', 5,
    'posted_today', (select count(*) from social.posts s where s.author_id = v_uid and s.media_kind = 'video' and s.created_at > pg_catalog.now() - interval '1 day'),
    'member_cap_bytes', case when v_long then 3221225472 else 1073741824 end,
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
  v_long boolean;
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
  -- 20270203000000: the pilot of longer videos may go to 20 minutes; the larger size is for those videos only.
  v_long := ops.long_videos_for(v_uid);
  if p_bytes is null or p_bytes < 1 or p_bytes > (case when v_long and p_duration_ms > 300000 then 262144000 else 115343360 end) then
    raise exception 'video_too_large' using errcode = 'P0001';
  end if;
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > (case when v_long then 1200000 else 300000 end) then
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
  if ops.video_member_bytes(v_uid) + p_bytes > (case when v_long then 3221225472 else 1073741824 end) then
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
  v_long boolean;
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
  -- 20270203000000: longer only for the pilot, with half a second for the rounding of a converted file.
  v_long := ops.long_videos_for(u.user_id);
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > (case when v_long then 1200500 else 300000 end) then
    raise exception 'video_too_long' using errcode = 'P0001';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > (case when v_long and p_duration_ms > 300000 then 262144000 else 115343360 end) or p_bytes <> u.declared_bytes then
    raise exception 'video_size' using errcode = 'P0001';
  end if;
  update social.media_uploads
  set status = 'stored', width = p_width, height = p_height, full_bytes = p_bytes, duration_ms = p_duration_ms, codec = p_codec, stored_at = pg_catalog.now()
  where id = p_upload;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Reactions (20270131970000's functions with one change each).

create or replace function public.app_create_reaction(p_original uuid, p_body text, p_request_id uuid, p_media uuid default null,
                                           p_media_description text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_id uuid;
  v_author uuid;
  v_refusal text;
begin
  if p_original is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.reaction:' || v_uid::text, 0));
  -- A repeat of a request already stored: the same take, whatever has changed since.
  select s.id into v_id from social.posts s where s.author_id = v_uid and s.client_request_id = p_request_id;
  if v_id is not null then
    if exists (select 1 from social.reactions r where r.post_id = v_id and r.original_post_id = p_original) then
      return v_id;
    end if;
    raise exception 'request_reused' using errcode = 'P0001';
  end if;
  v_refusal := social.reaction_refusal(v_uid, p_original);
  if v_refusal is not null then
    raise exception '%', v_refusal using errcode = 'P0001';
  end if;
  -- v8.3 (20270131970000): reactions are videos. A new take needs a video upload of the caller's own, or comes from
  -- app_create_sequenced_reaction with at least one of the caller's clips (its mark, local to that call).
  if coalesce(pg_catalog.current_setting('splitpost.sequenced_take_clips', true), '') <> 'on'
     and not exists (select 1 from social.media_uploads x where x.id = p_media and x.user_id = v_uid and x.kind = 'video') then
    raise exception 'reaction_video_required' using errcode = 'P0001';
  end if;
  -- 20270203000000: a reaction stays within 5 minutes, whoever makes it.
  if exists (select 1 from social.media_uploads x where x.id = p_media and x.user_id = v_uid and x.duration_ms > 300000) then
    raise exception 'video_too_long' using errcode = 'P0001';
  end if;
  select s.author_id into v_author from social.posts s where s.id = p_original;
  -- The take itself is an ordinary post: the same rules, limits and request id as every post.
  -- SP-PRODUCT-007 (20270130500000): a take may be written (visual first applies to original posts only); the mark is
  -- local to this call and cleared straight after.
  perform pg_catalog.set_config('splitpost.visual_first_take', 'on', true);
  v_id := public.app_create_post(p_body, p_request_id, p_media, p_media_description);
  perform pg_catalog.set_config('splitpost.visual_first_take', '', true);
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  values (v_id, v_uid, p_original, v_author);
  return v_id;
end;
$$;

create or replace function public.app_create_sequenced_reaction(p_original uuid, p_body text, p_request_id uuid, p_segments jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_id uuid;
  v_seg jsonb;
  v_pos integer := 0;
  v_placement text;
  v_at integer;
  v_upload uuid;
  v_text text;
  v_original_ms integer;
  v_clips uuid[] := '{}';
  v_total integer := 0;
  v_pauses integer[] := '{}';
  v_refusal text;
  u record;
begin
  if p_original is null or p_request_id is null or p_segments is null or pg_catalog.jsonb_typeof(p_segments) <> 'array'
     or pg_catalog.jsonb_array_length(p_segments) not between 1 and 10 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('take_sequencing') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- The same lock as app_create_reaction, so a request is decided once; then the media lock, as app_create_post.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.reaction:' || v_uid::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('media:' || v_uid::text, 0));
  -- A repeat of a request already stored: the same take, whatever has changed since.
  select s.id into v_id from social.posts s where s.author_id = v_uid and s.client_request_id = p_request_id;
  if v_id is not null then
    if exists (select 1 from social.reactions r where r.post_id = v_id and r.original_post_id = p_original)
       and exists (select 1 from social.take_segments t where t.take_id = v_id) then
      return v_id;
    end if;
    raise exception 'request_reused' using errcode = 'P0001';
  end if;
  v_refusal := social.reaction_refusal(v_uid, p_original);
  if v_refusal is not null then
    raise exception '%', v_refusal using errcode = 'P0001';
  end if;
  -- The original's length, when it is a video (a moment in it needs one).
  select u2.duration_ms into v_original_ms
  from social.post_media m join social.media_uploads u2 on u2.id = m.upload_id
  where m.post_id = p_original and m.kind = 'video';

  -- Every piece is checked before anything is stored.
  for v_seg in select e from pg_catalog.jsonb_array_elements(p_segments) e loop
    v_pos := v_pos + 1;
    if pg_catalog.jsonb_typeof(v_seg) <> 'object'
       or exists (select 1 from pg_catalog.jsonb_object_keys(v_seg) k where k not in ('placement', 'at_ms', 'upload_id', 'text')) then
      raise exception 'invalid_segments' using errcode = 'P0001';
    end if;
    v_placement := v_seg->>'placement';
    if v_placement is null or v_placement not in ('before', 'after', 'alongside', 'pause') then
      raise exception 'invalid_segments' using errcode = 'P0001';
    end if;
    if v_placement in ('alongside', 'pause') then
      if pg_catalog.jsonb_typeof(v_seg->'at_ms') is distinct from 'number' or (v_seg->>'at_ms') !~ '^[0-9]{1,7}$' then
        raise exception 'invalid_segments' using errcode = 'P0001';
      end if;
      v_at := (v_seg->>'at_ms')::integer;
      if v_original_ms is null or v_at > v_original_ms then
        raise exception 'segment_point_outside' using errcode = 'P0001';
      end if;
      if v_placement = 'pause' then
        v_pauses := v_pauses || v_at;
      end if;
    elsif v_seg ? 'at_ms' and pg_catalog.jsonb_typeof(v_seg->'at_ms') <> 'null' then
      raise exception 'invalid_segments' using errcode = 'P0001';
    end if;
    if (v_seg ? 'upload_id' and pg_catalog.jsonb_typeof(v_seg->'upload_id') <> 'null')
       = (v_seg ? 'text' and pg_catalog.jsonb_typeof(v_seg->'text') <> 'null') then
      raise exception 'invalid_segments' using errcode = 'P0001';
    end if;
    if v_seg ? 'text' and pg_catalog.jsonb_typeof(v_seg->'text') <> 'null' then
      if pg_catalog.jsonb_typeof(v_seg->'text') <> 'string' then
        raise exception 'invalid_segments' using errcode = 'P0001';
      end if;
      v_text := pg_catalog.btrim(v_seg->>'text', e' \t\r\n');
      if char_length(v_text) not between 1 and 280 or v_text ~ '[\u0001-\u0009\u000B-\u001F\u007F]' then
        raise exception 'segment_text_invalid' using errcode = 'P0001';
      end if;
    else
      if pg_catalog.jsonb_typeof(v_seg->'upload_id') <> 'string'
         or (v_seg->>'upload_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'invalid_segments' using errcode = 'P0001';
      end if;
      v_upload := (v_seg->>'upload_id')::uuid;
      if v_upload = any (v_clips) then
        raise exception 'invalid_segments' using errcode = 'P0001';
      end if;
      select x.id, x.status, x.stored_at, x.purpose, x.kind, x.duration_ms into u
      from social.media_uploads x where x.id = v_upload and x.user_id = v_uid for update;
      if u.id is null or u.kind <> 'video' or u.status <> 'stored' or u.purpose <> 'post' or u.duration_ms is null then
        raise exception 'upload_not_ready' using errcode = 'P0001';
      end if;
      if u.stored_at < pg_catalog.now() - interval '2 hours' then
        raise exception 'upload_expired' using errcode = 'P0001';
      end if;
      v_clips := v_clips || v_upload;
      v_total := v_total + u.duration_ms;
    end if;
  end loop;
  if v_total > 300000 then
    raise exception 'segments_too_long' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_pauses) with ordinality a(x, i) join unnest(v_pauses) with ordinality b(y, j) on a.i < b.j
             where abs(a.x - b.y) < 1000) then
    raise exception 'pauses_too_close' using errcode = 'P0001';
  end if;
  -- v8.3 (20270131970000): reactions are videos. A sequence of text pieces only is a written reaction.
  if pg_catalog.cardinality(v_clips) = 0 then
    raise exception 'reaction_video_required' using errcode = 'P0001';
  end if;
  if pg_catalog.cardinality(v_clips) > 0 then
    if not ops.videos_open() then
      raise exception 'videos_unavailable' using errcode = 'P0001';
    end if;
    -- A take with clips is one of the member's 5 video posts a day.
    if (select count(*) from social.posts s where s.author_id = v_uid and s.media_kind = 'video' and s.created_at > pg_catalog.now() - interval '1 day')
       + (select count(distinct t.take_id) from social.take_segments t join social.posts s on s.id = t.take_id
          where s.author_id = v_uid and t.upload_id is not null and s.created_at > pg_catalog.now() - interval '1 day') >= 5 then
      raise exception 'video_limit' using errcode = 'P0001';
    end if;
  end if;

  -- The take itself: an ordinary take, with the same rules, limits, request id and attribution.
  -- v8.3 (20270131970000): marked as carrying the caller's clips (checked above), local to this call and cleared
  -- straight after.
  perform pg_catalog.set_config('splitpost.sequenced_take_clips', 'on', true);
  v_id := public.app_create_reaction(p_original, p_body, p_request_id, null, null);
  perform pg_catalog.set_config('splitpost.sequenced_take_clips', '', true);
  v_pos := 0;
  for v_seg in select e from pg_catalog.jsonb_array_elements(p_segments) e loop
    v_pos := v_pos + 1;
    v_upload := case when v_seg ? 'upload_id' and pg_catalog.jsonb_typeof(v_seg->'upload_id') = 'string' then (v_seg->>'upload_id')::uuid end;
    insert into social.take_segments (take_id, position, placement, at_ms, upload_id, body, duration_ms)
    values (v_id, v_pos, v_seg->>'placement',
            case when v_seg->>'placement' in ('alongside', 'pause') then (v_seg->>'at_ms')::integer end,
            v_upload,
            case when v_upload is null then pg_catalog.btrim(v_seg->>'text', e' \t\r\n') end,
            (select x.duration_ms from social.media_uploads x where x.id = v_upload));
  end loop;
  update social.media_uploads set status = 'published', finished_at = pg_catalog.now() where id = any (v_clips);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The founder's list.

create function public.app_founder_long_videos()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return pg_catalog.jsonb_build_object(
    'on', ops.feature_on('long_videos'),
    'members', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('username', p.username, 'display_name', p.display_name,
                           'videos', (select pg_catalog.count(*) from social.media_uploads u where u.user_id = m.member_id and u.status = 'published' and u.duration_ms > 300000),
                           'used_bytes', ops.video_member_bytes(m.member_id)) order by m.added_at, p.username)
                         from ops.long_video_members m join public.profiles p on p.id = m.member_id), '[]'::jsonb));
end;
$$;
comment on function public.app_founder_long_videos() is 'Founder only: who is in the pilot of longer videos, how many they posted and the space they use (20270203000000).';
revoke all on function public.app_founder_long_videos() from public, anon;
grant execute on function public.app_founder_long_videos() to authenticated;

create function public.app_founder_long_video_member(p_username text, p_allowed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_member uuid;
begin
  if p_username is null or p_allowed is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select p.id into v_member from public.profiles p where p.username = pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(p_username), '@'));
  if v_member is null then
    raise exception 'member_not_found' using errcode = 'P0001';
  end if;
  lock table ops.long_video_members in share row exclusive mode;
  if not p_allowed then
    delete from ops.long_video_members where member_id = v_member;
    return;
  end if;
  if not ops.member_access_active(v_member) then
    raise exception 'member_not_found' using errcode = 'P0001';
  end if;
  if (select pg_catalog.count(*) from ops.long_video_members m where m.member_id <> v_member) >= 10 then
    raise exception 'pilot_full' using errcode = 'P0001';
  end if;
  insert into ops.long_video_members (member_id) values (v_member) on conflict do nothing;
end;
$$;
comment on function public.app_founder_long_video_member(text, boolean) is 'Founder only: lets a member post videos of up to 20 minutes, or stops it (20270203000000). Videos already posted stay.';
revoke all on function public.app_founder_long_video_member(text, boolean) from public, anon;
grant execute on function public.app_founder_long_video_member(text, boolean) to authenticated;
