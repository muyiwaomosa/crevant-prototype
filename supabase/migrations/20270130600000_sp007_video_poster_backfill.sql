-- SP-PRODUCT-007 Porcelain video thumbnails, P1 and P2 (docs/sp-product-007/VIDEO-THUMBNAILS.md; founder approval,
-- Dec 23: Staging implementation authorized, member Production not authorized).
--
-- A video post published without a poster (the browser could not make one, or its upload failed) used to keep the
-- placeholder for good: a poster could only be added while the upload was still open. This lets the post's own author,
-- and nobody else, add the missing poster later, once, from their own browser:
--
--   * public.app_video_upload_paths also answers for the caller's own published video whose post is live (not deleted,
--     not hidden by moderation) and which has no poster yet. The post-media Edge Function's video-poster action already
--     checks ownership through it, so the Edge Function needs no change. Its other two callers are unaffected:
--     video-verify refuses a published upload (svc_video_upload_stored accepts only 'pending'), and video-test-link
--     needs a device test.
--   * public.svc_video_poster_stored also records the poster of such an upload, only while it has none: a poster is
--     never replaced.
--   * public.app_my_videos_without_poster(p_limit) lists, for the caller only, at most three of their own live video
--     posts without a poster, newest first, for the app to fill in on their own profile. Read only; nothing while video
--     playback is off.
--
-- Nothing else changes: no table, column, switch, earning rule, view count, award, balance or ledger. A poster is an
-- image of at most 200 KB of the member's own video, stored at the path the database chose when the video was uploaded.
-- Rollback: scripts/db/staging-rollback-sp007-video-poster-backfill.sql.

-- The member's own video upload, for the post-media Edge Function: open uploads as before (24 hours), and since
-- 20270130600000 their own published video without a poster on a live post, so the poster can be added once.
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
  where u.id = p_upload and u.user_id = v_uid and u.kind = 'video'
    and ((u.status in ('pending', 'stored') and u.created_at > pg_catalog.now() - interval '24 hours')
      or (u.status = 'published' and u.purpose = 'post' and u.feed_bytes is null
          and exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
                      where m.upload_id = u.id and m.kind = 'video' and s.author_id = v_uid
                        and s.deleted_at is null and s.hidden_at is null)));
end;
$$;
comment on function public.app_video_upload_paths(uuid) is 'The member''s own open video upload, for the post-media Edge Function to check, add a poster or play back a device test; since 20270130600000 also their own published video without a poster on a live post, so the poster can be added once.';
revoke all on function public.app_video_upload_paths(uuid) from public, anon;
grant execute on function public.app_video_upload_paths(uuid) to authenticated;

-- The video's poster is stored (the feed copy the photo checks made): an open upload as before, and since
-- 20270130600000 a published one on a live post that has no poster yet (never replaced).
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
  update social.media_uploads u set feed_bytes = p_bytes
  where u.id = p_upload and u.kind = 'video'
    and (u.status in ('pending', 'stored')
      or (u.status = 'published' and u.purpose = 'post' and u.feed_bytes is null
          and exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
                      where m.upload_id = u.id and m.kind = 'video' and s.author_id = u.user_id
                        and s.deleted_at is null and s.hidden_at is null)));
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.svc_video_poster_stored(uuid, integer) is 'Service only: records a video''s poster (at most 200 KB): an open upload, or since 20270130600000 a published video on a live post that has none yet (a poster is never replaced).';
revoke all on function public.svc_video_poster_stored(uuid, integer) from public, anon, authenticated;
grant execute on function public.svc_video_poster_stored(uuid, integer) to service_role;

-- The caller's own live video posts without a poster, newest first, at most three: the app makes their posters on the
-- owner's own profile. Read only; nothing while video playback is off.
create function public.app_my_videos_without_poster(p_limit integer default 3)
returns table (post_id uuid, upload_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_limit is null or p_limit < 1 or p_limit > 3 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if v_uid is null or not ops.feature_on('video_playback') then
    return;
  end if;
  return query
  select s.id, u.id
  from social.posts s
  join social.post_media m on m.post_id = s.id and m.kind = 'video'
  join social.media_uploads u on u.id = m.upload_id
  where s.author_id = v_uid and s.deleted_at is null and s.hidden_at is null
    and u.user_id = v_uid and u.kind = 'video' and u.status = 'published' and u.purpose = 'post' and u.feed_bytes is null
  order by s.created_at desc, s.id
  limit p_limit;
end;
$$;
comment on function public.app_my_videos_without_poster(integer) is 'SP-PRODUCT-007 (20270130600000): the member''s own live video posts without a poster, newest first, at most three, for the app to add their posters on the owner''s own profile. Read only; none while video playback is off.';
revoke all on function public.app_my_videos_without_poster(integer) from public, anon;
grant execute on function public.app_my_videos_without_poster(integer) to authenticated;
