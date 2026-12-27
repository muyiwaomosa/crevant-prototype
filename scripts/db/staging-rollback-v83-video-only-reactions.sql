-- Undoes 20270131970000 (Splitpost v8.3: reactions are videos). Staging first; on member Production only with the
-- founder's separate approval (the founder runs it in the SQL Editor, or psql with the postgres login).
-- Tested locally by scripts/db/rollback-v83-video-only-reactions-test.sh (newest first in scripts/db/rollback-test.sh).
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-v83-video-only-reactions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000' -f ...
--
-- Puts back public.app_create_reaction exactly as 20270130500000 wrote it and public.app_create_sequenced_reaction
-- exactly as 20270128300000 wrote it (their comments and grants were never changed), gives the server key
-- (service_role) back insert on social.reactions, social.take_segments and social.comment_shares (as the schema's
-- default privileges had it), and removes the migration record. Written and photo takes can then be published again.
-- The migration stored nothing: every take published since (all of them videos), every post, comment, upload, like,
-- report, point, ledger row and switch is kept as it is.
--
-- Refuses, changing nothing, if: the record is missing; a later migration is recorded; either function is not the one
-- 20270131970000 wrote (no reaction_video_required, or no sequenced mark); or another function reads the sequenced
-- mark (splitpost.sequenced_take_clips) or raises reaction_video_required.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  v_users text;
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000' then
    raise exception 'apply needs the confirmation phrase: REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131970000')
     or to_regprocedure('public.app_create_reaction(uuid, text, uuid, uuid, text)') is null
     or to_regprocedure('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)') is null
     or position('reaction_video_required' in pg_get_functiondef('public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) = 0
     or position('reaction_video_required' in pg_get_functiondef('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure)) = 0
     or position('splitpost.sequenced_take_clips' in pg_get_functiondef('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270131970000 v8.3 video-only reactions), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131970000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_users
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_temp'
    and p.oid not in ('public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure,
                      'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure)
    and p.prosrc ~ '(splitpost\.sequenced_take_clips|reaction_video_required)';
  if v_users is not null then
    raise exception 'refused, nothing changed: another function uses an object of 20270131970000: %', v_users;
  end if;
end $$;

do $$
begin
  if current_setting('crevant.rollback_mode') <> 'apply' then
    raise notice 'Check only: every check passed, nothing changed (mode=check)';
  end if;
end $$;

-- Everything below runs only in apply mode: a check run stops here.
select current_setting('crevant.rollback_mode') = 'apply' as v83vr_apply \gset
\if :v83vr_apply

-- public.app_create_reaction, exactly as 20270130500000 wrote it.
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

-- public.app_create_sequenced_reaction, exactly as 20270128300000 wrote it.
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
  v_id := public.app_create_reaction(p_original, p_body, p_request_id, null, null);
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

grant insert on table social.reactions, social.take_segments, social.comment_shares to service_role;

delete from supabase_migrations.schema_migrations where version = '20270131970000';

do $$
begin
  raise notice 'Applied: 20270131970000 removed (both take functions as their earlier migrations wrote them, the server key''s insert on the take tables, the migration record); every take published since is kept';
end $$;

\endif

commit;
