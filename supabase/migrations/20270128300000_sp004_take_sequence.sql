-- SP-PRODUCT-004 v1.1, 3.3 (Staging): sequenced takes, behind their own switch, created off. Founder approval of
-- decisions D1 to D4 (docs/sp-product-004/TAKES.md). Held from member Production (supabase/members-held-migrations.txt)
-- until a separate release approval.
--
-- A sequenced take is an ordinary take (public.app_create_reaction: the same rules, the same one take per member per
-- post, the same persistent attribution) plus up to ten pieces arranged around the original. Each piece is a recorded
-- clip or a line of text, placed before the original, after it, alongside it from a point (picture in picture), or at
-- a point where the original pauses, the piece plays, and the original resumes. The app plays them as one video.
--
--   D1: each clip is the member's own recording, stored as an ordinary video upload with every existing video check.
--       The original is referenced, never copied, so its creator's attribution, permissions and deletion still apply.
--   D2: at most ten pieces; all clips together no longer than one video may be (300 seconds).
--   D3: the creator's existing "who may take" setting decides (social.reaction_refusal, unchanged).
--   D4: text pieces and recorded pieces, in any mix.
--
--   1. take_sequencing: the switch.
--   2. social.take_segments: the pieces, one row each, written once with the take and never edited by members.
--   3. public.app_create_sequenced_reaction: the take and its pieces in one transaction, once per request id.
--   4. public.app_take_segments (the pieces of up to 100 live, visible takes) and public.app_take_segment_videos (the
--      stored paths of their clips, for the post-media function to sign, only while video playback is on).
--   5. Files: a take deleted by its author queues its clips for deletion (as post media); a hidden take keeps them
--      as evidence until pilot close, which queues them with the other hidden media (ops.queue_hidden_media).
--   6. public.app_features: names the switch, keeping every switch it named before.
--
-- Storage safeguards are the existing ones: every clip went through app_video_upload_begin (15 video uploads a day,
-- the member's 1 GB quota and the storage cap) and the server's file check; a take with clips counts as one of the
-- member's 5 video posts a day. Nothing here reads or writes points, rewards, views, balances, awards or ledgers, and
-- a take still earns nothing in the live economy.
--
-- Rollback: turn the switch off (takes then show as ordinary takes: their caption and the original). Full removal:
-- scripts/db/staging-rollback-sp004-take-sequence.sql.

-- ---------------------------------------------------------------------------
-- 1. The switch.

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
  if not ('take_sequencing' = any (v_list)) then
    v_list := v_list || 'take_sequencing'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('take_sequencing', false) on conflict (feature) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The pieces. Reached only through the functions below.

create table social.take_segments (
  take_id     uuid not null references social.reactions (post_id) on delete cascade,
  position    smallint not null check (position between 1 and 10),
  placement   text not null check (placement in ('before', 'after', 'alongside', 'pause')),
  at_ms       integer check (at_ms is null or at_ms between 0 and 300000),
  upload_id   uuid unique references social.media_uploads (id) on delete cascade,
  body        text check (body is null or (char_length(body) between 1 and 280 and body ~ '\S'
                                           and body !~ '[\u0001-\u0009\u000B-\u001F\u007F]')),
  duration_ms integer check (duration_ms is null or duration_ms between 1 and 300000),
  created_at  timestamptz not null default pg_catalog.now(),
  primary key (take_id, position),
  constraint take_segments_one_kind check (num_nonnulls(upload_id, body) = 1),
  constraint take_segments_clip_length check ((upload_id is null) = (duration_ms is null)),
  constraint take_segments_point check ((placement in ('alongside', 'pause')) = (at_ms is not null))
);
alter table social.take_segments enable row level security;
revoke all on table social.take_segments from public, anon, authenticated;
comment on table social.take_segments is 'SP-PRODUCT-004 3.3 (20270128300000): the pieces of a sequenced take (a recorded clip of the member''s own, or a line of text) and where each plays around the original. Written once with the take; never edited by members; removed with the take.';
create index take_segments_by_upload on social.take_segments (upload_id) where upload_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Publishing a sequenced take.

create function public.app_create_sequenced_reaction(p_original uuid, p_body text, p_request_id uuid, p_segments jsonb)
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
comment on function public.app_create_sequenced_reaction(uuid, text, uuid, jsonb) is 'SP-PRODUCT-004 3.3 (20270128300000): publishes the member''s take on a post (through app_create_reaction: the same rules and attribution) with up to ten pieces (their own stored video clips or lines of text) placed before, after, alongside or at pauses in the original, in one transaction, once per request id, while take_sequencing is on. Clips total at most 300 seconds; a take with clips is one of the 5 video posts a day. Earns nothing in the live economy.';
revoke all on function public.app_create_sequenced_reaction(uuid, text, uuid, jsonb) from public, anon;
grant execute on function public.app_create_sequenced_reaction(uuid, text, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Reading.

create function public.app_take_segments(p_takes uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_takes is null or pg_catalog.cardinality(p_takes) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('take_sequencing') then
    return '{}'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(g.take_id::text, g.pieces)
    from (
      select t.take_id, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'position', t.position, 'placement', t.placement, 'at_ms', t.at_ms, 'text', t.body,
               'clip', t.upload_id is not null, 'duration_ms', t.duration_ms) order by t.position) as pieces
      from social.take_segments t
      join social.posts s on s.id = t.take_id
      join social.visible_members p on p.id = s.author_id
      where t.take_id = any (p_takes) and s.deleted_at is null and s.hidden_at is null
      group by t.take_id) g), '{}'::jsonb);
end;
$$;
comment on function public.app_take_segments(uuid[]) is 'SP-PRODUCT-004 3.3 (20270128300000): the pieces of up to 100 live, visible sequenced takes, in order (placement, point in the original, text, or whether a clip and its length). Empty while take_sequencing is off. Read-only.';
revoke all on function public.app_take_segments(uuid[]) from public, anon;
grant execute on function public.app_take_segments(uuid[]) to authenticated;

create function public.app_take_segment_videos(p_takes uuid[])
returns table (take_id uuid, piece smallint, video_path text, poster_path text, has_poster boolean, video_bytes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if pg_catalog.cardinality(coalesce(p_takes, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- Playback has its own switch: pausing new uploads never hides published videos; the emergency stop hides them all.
  if not ops.feature_on('video_playback') or not ops.feature_on('take_sequencing') then
    return;
  end if;
  return query
  select t.take_id, t.position, u.full_path, u.feed_path, u.feed_bytes is not null, u.full_bytes
  from social.take_segments t
  join social.posts s on s.id = t.take_id
  join social.visible_members a on a.id = s.author_id
  join social.media_uploads u on u.id = t.upload_id
  where t.take_id = any (coalesce(p_takes, '{}')) and s.deleted_at is null and s.hidden_at is null;
end;
$$;
comment on function public.app_take_segment_videos(uuid[]) is 'SP-PRODUCT-004 3.3 (20270128300000): the stored paths of the clips in up to 100 live, visible sequenced takes, for the post-media function to sign. Nothing while video_playback or take_sequencing is off. Read-only.';
revoke all on function public.app_take_segment_videos(uuid[]) from public, anon;
grant execute on function public.app_take_segment_videos(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Files.

-- An author deleting a take queues its clips, as their post media is queued (a hidden take keeps them as evidence).
create function ops.take_segments_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  if old.deleted_at is null and new.deleted_at is not null and new.hidden_at is null then
    for u in select x.full_path, x.feed_path, x.kind from social.take_segments t join social.media_uploads x on x.id = t.upload_id
             where t.take_id = new.id loop
      perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'take deleted by its author');
      perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'take deleted by its author');
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function ops.take_segments_on_delete() from public, anon, authenticated;
create trigger take_segments_on_delete
after update of deleted_at on social.posts
for each row execute function ops.take_segments_on_delete();

-- Pilot close: as in 20261213000000, now with the clips of hidden takes too.
create or replace function ops.queue_hidden_media(p_actor text, p_confirm text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
  u record;
begin
  if p_actor is null or char_length(p_actor) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'refused: give an actor label (not an email address)';
  end if;
  if p_confirm is distinct from 'DELETE HIDDEN PILOT PHOTOS' then
    raise exception 'refused: confirm with the exact phrase DELETE HIDDEN PILOT PHOTOS';
  end if;
  for u in select x.full_path, x.feed_path, x.kind from social.posts s
           join social.post_media m on m.post_id = s.id join social.media_uploads x on x.id = m.upload_id
           where s.hidden_at is not null
           union all
           select x.full_path, x.feed_path, x.kind from social.posts s
           join social.take_segments t on t.take_id = s.id join social.media_uploads x on x.id = t.upload_id
           where s.hidden_at is not null loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'pilot close: hidden post');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'pilot close: hidden post');
    n := n + 1;
  end loop;
  insert into ops.media_admin_events (actor, action, detail)
  values (p_actor, 'hidden_media_queued', pg_catalog.format('%s hidden photo or video post(s) queued for deletion', n));
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The app's switch list.

create or replace function public.app_features()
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
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'member_preferences', ops.feature_on('member_preferences'),
    'observed_summary_consent', ops.feature_on('observed_summary_consent'),
    'label_proposals', ops.feature_on('label_proposals'),
    'classification_outcomes', ops.feature_on('classification_outcomes'),
    'classification_real_provider', ops.feature_on('classification_real_provider'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'goal_discover', ops.feature_on('goal_discover'),
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    -- 20270116000000: legacy content awards retired (the app then shows no legacy award text, schedule or daily limit).
    'legacy_content_retired', sim.legacy_content_retired(),
    -- 20270117000000: the rewards consolidation acts (it is applied and the handover is recorded).
    'rewards_consolidated', sim.legacy_content_retired(),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false))
    -- 20270126000000: SP-UX-002 v1.3 switches (all off until each release is approved).
    || pg_catalog.jsonb_build_object(
    'ux13_navigation', ops.feature_on('ux13_navigation'),
    'ux13_post_layout', ops.feature_on('ux13_post_layout'),
    'ux13_three_topics', ops.feature_on('ux13_three_topics'),
    'ux13_my_interests', ops.feature_on('ux13_my_interests'),
    'ux13_discover', ops.feature_on('ux13_discover'),
    'ux13_home_suggestions', ops.feature_on('ux13_home_suggestions'),
    'ux13_layout', ops.feature_on('ux13_layout'),
    'ux13_feedback', ops.feature_on('ux13_feedback'),
    'feedback_recognition', ops.feature_on('feedback_recognition'),
    'community_champions', ops.feature_on('community_champions'))
    -- 20270126900000: SP-PRODUCT-003 v3.1 Package A switches (all off until the founder turns each on).
    || pg_catalog.jsonb_build_object(
    'my_split_tabs', ops.feature_on('my_split_tabs'),
    'membership_interest', ops.feature_on('membership_interest'),
    'repost_mutes', ops.feature_on('repost_mutes'))
    -- 20270127100000: SP-PRODUCT-003 v3.1 Package C (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'reactions', ops.feature_on('reactions'))
    -- 20270127200000: SP-PRODUCT-003 v3.1 Package D (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'conversations', ops.feature_on('conversations'))
    -- 20270127300000: SP-PRODUCT-003 v3.1 Package E (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'activity_centre', ops.feature_on('activity_centre'))
    -- 20270127400000: SP-PRODUCT-003 v3.1 Package F (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'pilot_split', ops.feature_on('pilot_split'))
    -- 20270127700000: SP-PRODUCT-004 v1.1, the member's own posts in Home (off until turned on).
    || pg_catalog.jsonb_build_object(
    'home_own_posts', ops.feature_on('home_own_posts'))
    -- 20270127800000: SP-PRODUCT-004 v1.1 interface switches (off until turned on).
    || pg_catalog.jsonb_build_object(
    'profile_grid', ops.feature_on('profile_grid'),
    'composer_v2', ops.feature_on('composer_v2'))
    -- 20270127900000: SP-PRODUCT-004 v1.1 recorded @mentions in Notifications (off until turned on).
    || pg_catalog.jsonb_build_object(
    'mentions', ops.feature_on('mentions'))
    -- 20270128000000: SP-PRODUCT-004 v1.1 Phase 2, the new visual system (off until turned on).
    || pg_catalog.jsonb_build_object(
    'design_v2', ops.feature_on('design_v2'))
    -- 20270128100000: SP-PRODUCT-004 v1.1 Phase 3 take switches (off until turned on).
    || pg_catalog.jsonb_build_object(
    'take_v2', ops.feature_on('take_v2'),
    'take_capture', ops.feature_on('take_capture'))
    -- 20270128200000: SP-PRODUCT-004 v1.1 creator styling (off until turned on).
    || pg_catalog.jsonb_build_object(
    'creator_styling', ops.feature_on('creator_styling'))
    -- 20270128300000: SP-PRODUCT-004 v1.1 sequenced takes (off until turned on).
    || pg_catalog.jsonb_build_object(
    'take_sequencing', ops.feature_on('take_sequencing'));
end;
$$;
