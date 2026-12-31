-- Undoes 20270203000000 (the pilot of longer videos). Tested locally by scripts/db/rollback-long-video-pilot-test.sh.
-- Written for Staging; on member Production only by the founder's decision, after a fresh backup.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-long-video-pilot.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE LONG VIDEO PILOT' -f ...
--
-- The everyday way back needs no database change: switch long_videos off in Control Center. New uploads are back to 5 minutes at
-- once, and longer videos already posted keep playing.
--
-- The video functions are restored exactly as 20261213000000 wrote them and the reaction functions as 20270131970000 did (their
-- grants never changed); the checks and the bucket limit go back to 5 minutes and 110 MB; the list of members, the founder's two
-- functions, the switch (its history in ops.feature_switch_events is kept) and the migration record are removed.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, long_videos is on (switch it
-- off first), another function uses one of them, or anything stored is past the old limits: longer videos and reactions that
-- point past minute 5 must be deleted first, by their authors or by a decision of the founder.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE LONG VIDEO PILOT' then
    raise exception 'apply needs the confirmation phrase: REMOVE LONG VIDEO PILOT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270203000000')
     or not exists (select 1 from ops.feature_switches where feature = 'long_videos')
     or to_regclass('ops.long_video_members') is null
     or to_regprocedure('ops.long_videos_for(uuid)') is null
     or to_regprocedure('public.app_founder_long_videos()') is null
     or to_regprocedure('public.app_founder_long_video_member(text, boolean)') is null
     or position('ops.long_videos_for' in (select prosrc from pg_proc where oid = 'public.app_video_upload_begin(integer, integer, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270203000000 longer videos), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270203000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('long_videos') then
    raise exception 'refused, nothing changed: long_videos is on; switch it off in Control Center first';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('ops.long_videos_for(uuid)'::regprocedure, 'public.app_founder_long_videos()'::regprocedure, 'public.app_founder_long_video_member(text, boolean)'::regprocedure,
                        'public.app_video_status()'::regprocedure, 'public.app_video_upload_begin(integer, integer, text)'::regprocedure,
                        'public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)'::regprocedure)
      and p.prosrc ~ '(long_video_members|long_videos_for|app_founder_long_video)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270203000000';
  end if;
  if exists (select 1 from social.media_uploads u where u.duration_ms > 300000 or (u.kind = 'video' and greatest(u.declared_bytes, u.full_bytes) > 115343360))
     or exists (select 1 from social.take_segments t where t.at_ms > 300000) then
    raise exception 'refused, nothing changed: something stored is past the old limits (a video over 5 minutes, or a reaction pointing past minute 5)';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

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
      if pg_catalog.jsonb_typeof(v_seg->'at_ms') is distinct from 'number' or (v_seg->>'at_ms') !~ '^[0-9]{1,6}$' then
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

drop function public.app_founder_long_videos();
drop function public.app_founder_long_video_member(text, boolean);
drop function ops.long_videos_for(uuid);
drop table ops.long_video_members;

alter table social.media_uploads drop constraint media_uploads_long_video_size;
alter table social.media_uploads drop constraint media_uploads_duration_ms_check;
alter table social.media_uploads add constraint media_uploads_duration_ms_check check (duration_ms is null or duration_ms between 1 and 300000);
alter table social.media_uploads drop constraint media_uploads_declared_bytes_check;
alter table social.media_uploads add constraint media_uploads_declared_bytes_check check (declared_bytes is null or declared_bytes between 1 and 115343360);
alter table social.media_uploads drop constraint media_uploads_full_bytes_check;
alter table social.media_uploads add constraint media_uploads_full_bytes_check
  check (full_bytes is null or full_bytes between 1 and case when kind = 'video' then 115343360 else 614400 end);
alter table social.take_segments drop constraint take_segments_at_ms_check;
alter table social.take_segments add constraint take_segments_at_ms_check check (at_ms is null or at_ms between 0 and 300000);
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 115343360 where id = 'post-videos';
  end if;
end $$;

-- The switch, and the switch list without it (every other switch kept, in order; its history is kept).
delete from ops.feature_switches where feature = 'long_videos';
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'long_videos' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270203000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the pilot of longer videos is removed, every limit is as before; every member, post, video, reaction, ledger row and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
