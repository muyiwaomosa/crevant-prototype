-- Splitpost v8.3: reactions are videos (founder decisions, Dec 27, 2026: "limit reactions to video" and "block the
-- written reactions on the server too"). From the moment this migration is applied, a NEW reaction ("take") needs a
-- video of the reacting member's own; written and photo reactions are refused, and so is sharing a comment as a written
-- reaction. Comments keep taking words (and photos where they already do): that is where a written response belongs.
--
-- No switch: the founder asked for a block, and a switch would need a Control Center label (src/), which this change
-- does not touch. Every server path that creates a take, found from the latest definitions:
--   1. public.app_create_reaction (latest: 20270130500000): the only place a take is written (social.reactions). It now
--      refuses with reaction_video_required unless p_media is a video upload of the caller's own, or the call comes from
--      app_create_sequenced_reaction carrying at least one of the caller's clips (a transaction-local mark that function
--      sets straight before and clears straight after, exactly as visual_first's mark). The check comes after the
--      repeat of a stored request (a retry still returns the take it made) and after social.reaction_refusal (not
--      available, not found, own post, already reacted and the creator's setting keep their codes), and before the post
--      is written. The upload itself is still checked by app_create_post's media overload (stored, recent, the
--      member's own, videos open, 5 video posts a day), unchanged.
--   2. public.app_create_sequenced_reaction (latest: 20270128300000): refuses a sequence with no clip (text pieces
--      only) with reaction_video_required once every piece, length and pause is checked (those codes keep their
--      order), and marks its call to app_create_reaction when it carries clips. Text pieces alongside a clip stay
--      allowed (they are captions on a video reaction).
--   3. public.app_create_comment_reaction (latest: 20270127200000): not replaced. It publishes through
--      app_create_reaction (1), so sharing a comment without a video of the member's own is refused there with the
--      same code, in the same transaction, before any comment share is stored.
--   No Edge Function creates a take or attaches media to one: post-media only stores uploads (svc_*_stored) before the
--   take exists, and the create call names the stored upload, so a take and its video are written in one transaction.
--   There is no take that exists first and gets its video later: the sequenced take's own row is written a moment
--   before its pieces, inside the same function and transaction, which is why it is marked rather than inspected.
--   Members have no direct route: the social schema is closed to anon and authenticated (20261117000000), and
--   social.reactions, social.take_segments and social.comment_shares are revoked from them. The server key
--   (service_role) had insert on them through the schema's default privileges and no Edge Function uses it; this
--   migration revokes insert from service_role on those three tables, so only the owner-run functions above write a
--   take. Reads, deletes and the owner's own work are unchanged.
--
-- Nothing stored is changed: no existing reaction, post, comment, upload, like or report is updated or deleted, and
-- existing written and photo reactions keep displaying everywhere they do today. Every replaced function keeps its
-- name, signature, result, comment and grants; the only new behaviour is one refusal code, reaction_video_required
-- (raised with errcode P0001, as every app refusal). No switch, reward or points rule, amount, ledger, award, analytics
-- identifier or API contract changes; a video take earns exactly what it did.
--
-- Rollback: scripts/db/staging-rollback-v83-video-only-reactions.sql (restores both functions exactly as their earlier
-- migrations wrote them and the server key's insert privilege, keeping every take published since).

-- ---------------------------------------------------------------------------
-- 1. A take: the caller's own video, or a sequence with a clip.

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

-- ---------------------------------------------------------------------------
-- 2. A sequenced take needs at least one clip; with one, it marks its call to app_create_reaction.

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

-- ---------------------------------------------------------------------------
-- 3. Only the owner-run functions write a take: the server key loses insert on the take tables (members never had it).

revoke insert on table social.reactions, social.take_segments, social.comment_shares from service_role;
