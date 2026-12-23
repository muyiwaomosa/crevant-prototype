-- SP-PRODUCT-007 Porcelain video thumbnails, P3: posters for existing videos without waiting for their creators
-- (docs/sp-product-007/VIDEO-THUMBNAILS.md; founder requirement, Dec 23: a backfill that does not depend on creators
-- revisiting their profile; Staging implementation authorized, member Production not authorized).
--
-- 20270130600000 lets a video's own author add its missing poster from their own profile. Videos whose creators do not
-- come back keep the placeholder. This adds the one read the founder's Staging poster workflow needs:
--
--   * public.svc_videos_without_poster(p_limit, p_upload) lists, for the service role only, published videos without a
--     poster on live posts (not deleted, not hidden by moderation), newest first, at most ten, with the paths the
--     database chose when each was uploaded; or, given p_upload, that one video only while it still qualifies. The
--     post-media Edge Function's keyed poster-backfill route (Staging and local only) signs a short link to read one frame
--     and stores the poster through the existing svc_video_poster_stored, which records a poster only while there is none
--     (never replaced).
--
-- Nothing else changes: no table, column, switch, view count, qualified view, earning rule, award, balance or ledger. A
-- poster is an image of at most 200 KB of the video itself, stored at the path the database chose when the video was
-- uploaded. Rollback: scripts/db/staging-rollback-sp007-video-poster-runner.sql.

create function public.svc_videos_without_poster(p_limit integer, p_upload uuid default null)
returns table (upload_id uuid, video_path text, poster_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 10 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return query
  select u.id, u.full_path, u.feed_path
  from social.media_uploads u
  where u.kind = 'video' and u.status = 'published' and u.purpose = 'post' and u.feed_bytes is null
    and (p_upload is null or u.id = p_upload)
    and exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
                where m.upload_id = u.id and m.kind = 'video' and s.author_id = u.user_id
                  and s.deleted_at is null and s.hidden_at is null)
  order by u.created_at desc, u.id
  limit p_limit;
end;
$$;
comment on function public.svc_videos_without_poster(integer, uuid) is 'Service only (SP-PRODUCT-007, 20270130700000): published videos without a poster on live posts, newest first, at most ten, or one given upload while it still qualifies, for the founder''s Staging poster workflow. Read only.';
revoke all on function public.svc_videos_without_poster(integer, uuid) from public, anon, authenticated;
grant execute on function public.svc_videos_without_poster(integer, uuid) to service_role;
