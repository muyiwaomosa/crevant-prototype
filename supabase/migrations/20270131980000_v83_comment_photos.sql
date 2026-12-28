-- Splitpost v8.3: photos in comments. Founder approval of the plan and screen designs with the recommended defaults
-- (Dec 27, 2026: "Approve with defaults"). Additive only; behind one new switch, comment_photos, created OFF. It stays
-- off until Member Privacy Notice 1.6 (photos in comments) is published; turning it on is the founder's separate step.
--
-- A member may add ONE photo to a comment or a reply, with or without words. Comment photos go through the same photo
-- pipeline as post photos: the same post-media Edge Function upload (the server decodes and re-encodes the image, so
-- no location, camera or other metadata is stored), the same private post-photos bucket and path pattern, the same
-- storage cap, the same short-lived signed links, the same deletion queue and the same evidence holds. No new bucket,
-- service or cost.
--
--   1. The switch comment_photos (off), named by public.app_features (20270131100000's body plus the new name).
--   2. social.comments.attachment_kind ('photo' or null) and comments_body_valid re-created to also allow an empty body
--      when the comment carries a photo (as posts_body_valid, 20261127000000). Every existing row stays valid; nothing
--      is backfilled.
--   3. social.comment_media: the comment's photo (one per comment, one comment per upload) and its optional
--      description for screen readers (1 to 250 characters, the post_media rule). Closed to members.
--   4. social.comment_media_json: the photo's kind, width, height and description, for app_conversation.
--   5. public.app_comment_photo_ready(): asked by post-media before it stores a comment photo, so a refusal comes
--      before the upload: conversations and comment_photos on, photos open for the caller (ops.photos_open: the photo
--      switch, the cap and the photo audience, unchanged), and under 20 comment photos in the last day
--      (comment_photo_limit). The upload itself then goes through app_photo_upload_begin unchanged, so the shared
--      limits still apply: every comment photo is one of the member's 30 photo uploads a day, and a member who has
--      published 10 photo posts in the last day cannot upload a comment photo either (photo_limit).
--   6. public.app_add_comment_photo(post, body, request id, upload, parent, description): a new function (the existing
--      app_add_comment and app_add_conversation_comment are untouched). The same post, parent, text, rate limit and
--      request id rules as a conversation comment, plus: the caller's own stored photo upload, not used, stored within
--      30 minutes; the 20 a day limit. The comment row carries attachment_kind, so every existing comment trigger (standing
--      guard, sample guard, mentions, points, events, deletion register) runs unchanged.
--   7. public.app_comment_photos(comments): the two stored paths of up to 100 comment photos the caller may see
--      (exactly app_conversation's visibility), for post-media to sign (route comment-links). No switch check: with the
--      switch off, photos already in comments keep showing (founder decision 13).
--   8. public.app_conversation (20270127200000's body word for word) adds each comment's media (null without one).
--   9. public.app_report (20270131600000's body word for word): a reported comment's snapshot also keeps its photo's
--      paths and description with the same keys as a post's, so ops.snapshot_holds_path holds the files as evidence
--      and moderators see the photo (app_mod_report_media, post-media mod-photo, ReportPhoto) with no change to them.
--  10. Deletion: an author deleting a comment queues its photo's files; an author deleting a post queues the photos of
--      its comments; a removed comment_media row queues its files; a moderator's hide (hidden_at) queues nothing so a
--      restore works; account deletion is already covered (media_uploads cascade). A guard on ops.media_deletions drops
--      any queue row naming the photo of a live comment on a live post (defence in depth; nothing queues one today).
--      ops.queue_hidden_comment_media is the pilot-close step for moderator-hidden comments, beside
--      ops.queue_hidden_media (unchanged).
--
-- Points: unchanged. Nothing here reads or writes points, rewards, views, balances, awards or ledgers. The only
-- comment earning rule (the legacy meaningful comment, social.meaningful_comment) reads the words alone, so a photo
-- adds nothing and a photo-only comment (empty body) earns nothing.
--
-- Rollback: first, switch comment_photos off (no new photo comments; existing ones keep showing). Full removal:
-- scripts/db/staging-rollback-v83-comment-photos.sql (its header: photo-only comments are soft-deleted first, a founder
-- decision of Dec 27, 2026, and every comment photo's files are queued for deletion unless a report holds them).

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
  if not ('comment_photos' = any (v_list)) then
    v_list := v_list || 'comment_photos'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('comment_photos', false) on conflict (feature) do nothing;

-- The app's switch list: 20270131100000's body, plus comment_photos.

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
    'take_sequencing', ops.feature_on('take_sequencing'))
    -- 20270128500000: SP-PRODUCT-004, the live camera's rollback switch (created on for Staging).
    || pg_catalog.jsonb_build_object(
    'live_camera', ops.feature_on('live_camera'))
    -- 20270128600000: SP-PRODUCT-004, muted video autoplay (created off).
    || pg_catalog.jsonb_build_object(
    'video_autoplay', ops.feature_on('video_autoplay'))
    -- 20270129000000: SP-PRODUCT-005 interface switches (created off).
    || pg_catalog.jsonb_build_object(
    'reaction_identity', ops.feature_on('reaction_identity'),
    'profile_reactions', ops.feature_on('profile_reactions'),
    'activity_feed', ops.feature_on('activity_feed'))
    -- 20270129200000: SP-PRODUCT-005 program switches (created off).
    || pg_catalog.jsonb_build_object(
    'live_points', ops.feature_on('live_points'),
    'reaction_permanence', ops.feature_on('reaction_permanence'),
    'split_journey', ops.feature_on('split_journey'),
    'champions_periods', ops.feature_on('champions_periods'),
    'guide_v2', ops.feature_on('guide_v2'),
    'founder_intelligence', ops.feature_on('founder_intelligence'))
    -- 20270129800000: SP-PRODUCT-005 B3.5, @mentions in the text pieces of sequenced reactions (created off).
    || pg_catalog.jsonb_build_object(
    'sequenced_mentions', ops.feature_on('sequenced_mentions'))
    -- 20270130500000: SP-PRODUCT-007 visual first (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'visual_first', ops.feature_on('visual_first'))
    -- 20270131100000: the premium redesign, PR A (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'design_v3', ops.feature_on('design_v3'))
    -- 20270131980000: Splitpost v8.3, photos in comments (created off; on only once Privacy Notice 1.6 is published).
    || pg_catalog.jsonb_build_object(
    'comment_photos', ops.feature_on('comment_photos'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. A comment may carry a photo, and then needs no words.

alter table social.comments add column attachment_kind text check (attachment_kind is null or attachment_kind in ('photo'));
comment on column social.comments.attachment_kind is 'Splitpost v8.3 (20270131980000): photo when the comment carries one (social.comment_media), or null.';
-- The text rule is unchanged; a comment with a photo may have an empty body.
alter table social.comments drop constraint comments_body_valid;
alter table social.comments add constraint comments_body_valid check (
  (char_length(body) between 1 and 1000
   and body ~ '\S'
   and body !~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]')
  or (body = '' and attachment_kind is not null)
);

-- ---------------------------------------------------------------------------
-- 3. The comment's photo.

create table social.comment_media (
  comment_id  uuid primary key references social.comments (id) on delete cascade,
  upload_id   uuid not null unique references social.media_uploads (id) on delete cascade,
  kind        text not null check (kind in ('photo')),
  -- Optional, for screen readers (the post_media rule).
  description text check (description is null or (char_length(description) between 1 and 250 and description ~ '\S'
                          and description !~ '[\u0001-\u0009\u000A-\u001F\u007F]')),
  created_at  timestamptz not null default pg_catalog.now()
);
comment on table social.comment_media is 'Splitpost v8.3 (20270131980000): the one photo a comment carries (an upload through post-media, stored like a post photo) and its optional description. Written only by app_add_comment_photo; paths read only by app_comment_photos (signed by post-media) and kept in report snapshots.';
create index comment_media_by_created on social.comment_media (created_at);
alter table social.comment_media enable row level security;
revoke all on table social.comment_media from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. How a comment's photo is described to the app (never its paths).

create function social.comment_media_json(p_comment uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('kind', m.kind, 'width', u.width, 'height', u.height, 'description', m.description)
  from social.comment_media m join social.media_uploads u on u.id = m.upload_id
  where m.comment_id = p_comment;
$$;
comment on function social.comment_media_json(uuid) is 'Splitpost v8.3 (20270131980000): a comment''s photo as the app sees it (kind, width, height, description), or null. Never a path.';
revoke all on function social.comment_media_json(uuid) from public, anon, authenticated;

-- The photos a member added to comments in the last day (deleted comments included, so deleting does not reset it).
create function social.comment_photos_today(p_member uuid)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*) from social.comment_media m join social.comments c on c.id = m.comment_id
  where c.author_id = p_member and m.created_at > pg_catalog.now() - interval '1 day';
$$;
comment on function social.comment_photos_today(uuid) is 'Splitpost v8.3 (20270131980000): how many photos the member added to comments in the last 24 hours (the limit is 20).';
revoke all on function social.comment_photos_today(uuid) from public, anon, authenticated;

-- Whether a member may add a comment photo now: conversations and comment_photos on, photos open for them (the photo
-- switch, the storage cap and the photo audience), and under the daily limit. Raises the refusal.
create function social.comment_photo_gate(p_member uuid)
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not ops.feature_on('conversations') or not ops.feature_on('comment_photos') or not coalesce(ops.photos_open(), false) then
    raise exception 'photos_unavailable' using errcode = 'P0001';
  end if;
  if social.comment_photos_today(p_member) >= 20 then
    raise exception 'comment_photo_limit' using errcode = 'P0001', detail = 'You can add 20 photos to comments a day.';
  end if;
end;
$$;
comment on function social.comment_photo_gate(uuid) is 'Splitpost v8.3 (20270131980000): refuses (photos_unavailable, comment_photo_limit) unless conversations and comment_photos are on, ops.photos_open() allows the member, and they added fewer than 20 comment photos in the last day.';
revoke all on function social.comment_photo_gate(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Before the upload: may the caller add a comment photo now?

create function public.app_comment_photo_ready()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform social.comment_photo_gate(v_uid);
end;
$$;
comment on function public.app_comment_photo_ready() is 'Splitpost v8.3 (20270131980000): asked as the caller by post-media (route comment-photo) before it stores a comment photo, so a refusal (photos_unavailable, comment_photo_limit) comes before any upload. The upload then goes through app_photo_upload_begin unchanged (the shared 30 photo uploads a day and the 10 photo posts a day still apply). Members only; writes nothing.';
revoke all on function public.app_comment_photo_ready() from public, anon;
grant execute on function public.app_comment_photo_ready() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Adding a comment (or a reply) with a photo.

create function public.app_add_comment_photo(p_post uuid, p_body text, p_request_id uuid, p_media uuid, p_parent uuid default null,
                                             p_media_description text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), e' \t\r\n');
  v_desc text := nullif(pg_catalog.btrim(coalesce(p_media_description, ''), e' \t\r\n'), '');
  v_id uuid;
  v_root uuid;
  e record;
  u record;
begin
  if p_post is null or p_request_id is null or p_media is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- The comment lock first (as app_add_conversation_comment), then the media lock (as app_create_post): always in
  -- this order, and no other function takes them the other way round.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.comment:' || v_uid::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('media:' || v_uid::text, 0));

  -- A repeat of a request already stored: the same post, words, place and photo return the same comment.
  select c.id, c.post_id, c.body, r.parent_id, m.upload_id into e
  from social.comments c
  left join social.comment_replies r on r.comment_id = c.id
  left join social.comment_media m on m.comment_id = c.id
  where c.author_id = v_uid and c.client_request_id = p_request_id;
  if e.id is not null then
    if e.post_id is distinct from p_post or e.body is distinct from v_body or e.parent_id is distinct from p_parent
       or e.upload_id is distinct from p_media then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return e.id;
  end if;

  -- Conversations, comment photos and photos are on for the caller, and they are under the daily limit.
  perform social.comment_photo_gate(v_uid);

  -- The post: live, by a visible member (as every comment).
  if not exists (select 1 from social.posts s join social.visible_members a on a.id = s.author_id where s.id = p_post and s.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- A reply: exactly app_add_conversation_comment's rules.
  if p_parent is not null then
    if not exists (select 1 from social.comments c join social.visible_members a on a.id = c.author_id
                   where c.id = p_parent and c.post_id = p_post and c.deleted_at is null)
       or (social.comment_hidden(p_parent)
           and not exists (select 1 from social.posts s where s.id = p_post and s.author_id = v_uid)) then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    v_root := coalesce((select r.root_id from social.comment_replies r where r.comment_id = p_parent), p_parent);
  end if;
  -- The words: optional with a photo; otherwise the comment text rules.
  if char_length(v_body) > 1000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_body ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;
  if v_desc is not null and (char_length(v_desc) > 250 or v_desc ~ '[\u0001-\u001F\u007F]') then
    raise exception 'invalid_description' using errcode = 'P0001';
  end if;
  -- The photo: the caller's own stored photo upload, never used, stored within the last 30 minutes.
  select x.id, x.kind, x.status, x.stored_at, x.purpose into u
  from social.media_uploads x where x.id = p_media and x.user_id = v_uid for update;
  if u.id is null or u.kind <> 'photo' or u.status <> 'stored' or u.purpose <> 'post'
     or exists (select 1 from social.post_media m where m.upload_id = p_media)
     or exists (select 1 from social.comment_media m where m.upload_id = p_media) then
    raise exception 'upload_not_ready' using errcode = 'P0001';
  end if;
  if u.stored_at < pg_catalog.now() - interval '30 minutes' then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  -- The comment rate limit, as every comment.
  perform social.rate_check('comment', v_uid);

  insert into social.comments (post_id, author_id, body, client_request_id, attachment_kind)
  values (p_post, v_uid, v_body, p_request_id, 'photo')
  returning id into v_id;
  insert into social.comment_media (comment_id, upload_id, kind, description) values (v_id, p_media, 'photo', v_desc);
  update social.media_uploads set status = 'published', finished_at = pg_catalog.now() where id = p_media;
  if p_parent is not null then
    insert into social.comment_replies (comment_id, parent_id, root_id, post_id) values (v_id, p_parent, v_root, p_post);
  end if;
  -- What the member just answered counts as read (as app_add_conversation_comment).
  insert into social.conversation_reads (member_id, post_id, read_at) values (v_uid, p_post, pg_catalog.now())
  on conflict (member_id, post_id) do update set read_at = greatest(social.conversation_reads.read_at, excluded.read_at);
  return v_id;
end;
$$;
comment on function public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text) is 'Splitpost v8.3 (20270131980000): adds a comment, or a direct reply (p_parent), carrying the caller''s stored photo upload, with or without words (at most 1,000 characters) and an optional description (at most 250). Only while conversations and comment_photos are on and photos are open for the caller; 20 comment photos a day; the comment rate limit; one comment per request id. Earns nothing for the photo.';
revoke all on function public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The paths of the comment photos the caller may see, for post-media to sign.

create function public.app_comment_photos(p_comments uuid[])
returns table (comment_id uuid, full_path text, feed_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_comments is null or pg_catalog.cardinality(p_comments) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return query
  select c.id, u.full_path, u.feed_path
  from social.comments c
  join social.comment_media m on m.comment_id = c.id
  join social.media_uploads u on u.id = m.upload_id
  join social.visible_members a on a.id = c.author_id
  join social.posts s on s.id = c.post_id and s.deleted_at is null
  join social.visible_members pa on pa.id = s.author_id
  left join social.comment_replies r on r.comment_id = c.id
  where c.id = any (p_comments) and c.deleted_at is null and u.status = 'published'
    -- As app_conversation: a reply shows only under a live, visible first comment.
    and (r.root_id is null or exists (select 1 from social.comments rc join social.visible_members ra on ra.id = rc.author_id
                                      where rc.id = r.root_id and rc.deleted_at is null))
    -- Hidden by the creator: shown to the creator, and to the author of the comment that was hidden.
    and (s.author_id = v_uid
         or not social.comment_hidden(c.id)
         or (c.author_id = v_uid and exists (select 1 from social.comment_moderation mo where mo.comment_id = c.id)
             and (r.root_id is null or not social.comment_hidden(r.root_id))));
end;
$$;
comment on function public.app_comment_photos(uuid[]) is 'Splitpost v8.3 (20270131980000): the stored paths of up to 100 comment photos the caller may see (app_conversation''s visibility: live comment, live post, visible authors, live first comment, creator-hidden only to the creator and the author). For post-media to sign short-lived links (comment-links). Members only; no switch check, so photos already in comments keep showing while comment_photos is off.';
revoke all on function public.app_comment_photos(uuid[]) from public, anon;
grant execute on function public.app_comment_photos(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Reading a conversation: 20270127200000's body word for word, each comment adding its photo (media, or null).

create or replace function public.app_conversation(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_creator uuid;
begin
  select s.author_id into v_creator from social.posts s join social.visible_members p on p.id = s.author_id
  where s.id = p_post and s.deleted_at is null;
  if v_creator is null then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'post_id', p_post,
    'enabled', ops.feature_on('conversations'),
    'is_creator', v_creator = v_uid,
    'state', social.conversation_state(v_uid, p_post),
    'read_at', (select r.read_at from social.conversation_reads r where r.member_id = v_uid and r.post_id = p_post),
    'unread', social.conversation_unread(v_uid, p_post),
    'pinned_id', (select pn.comment_id from social.comment_pins pn where pn.post_id = p_post),
    'comments', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', x.id, 'parent_id', x.parent_id, 'root_id', x.root_id,
               'author', pg_catalog.jsonb_build_object('id', x.author_id, 'username', x.username, 'display_name', x.display_name),
               'reply_to', x.reply_to,
               'body', x.body, 'created_at', x.created_at, 'is_mine', x.author_id = v_uid,
               'hidden', x.hidden,
               -- 20270131980000: the comment's photo (kind, width, height, description), or null.
               'media', social.comment_media_json(x.id)) order by x.created_at, x.id)
      from (
        select c.id, r.parent_id, r.root_id, c.author_id, a.username, a.display_name, c.body, c.created_at,
               social.comment_hidden(c.id) as hidden,
               (select pg_catalog.jsonb_build_object('id', pa.id, 'username', pa.username, 'display_name', pa.display_name)
                from social.comments pc join social.visible_members pa on pa.id = pc.author_id
                where pc.id = r.parent_id) as reply_to
        from social.comments c
        join social.visible_members a on a.id = c.author_id
        left join social.comment_replies r on r.comment_id = c.id
        where c.post_id = p_post and c.deleted_at is null
          -- A reply shows only under a live, visible first comment.
          and (r.root_id is null or exists (select 1 from social.comments rc join social.visible_members ra on ra.id = rc.author_id
                                            where rc.id = r.root_id and rc.deleted_at is null))
          -- Hidden by the creator: shown to the creator, and to the author of the comment that was hidden.
          and (v_creator = v_uid
               or not social.comment_hidden(c.id)
               or (c.author_id = v_uid and exists (select 1 from social.comment_moderation m where m.comment_id = c.id)
                   and (r.root_id is null or not social.comment_hidden(r.root_id))))
        order by c.created_at, c.id
        limit 500) x), '[]'::jsonb));
end;
$$;
comment on function public.app_conversation(uuid) is 'Package D (20270127200000; Splitpost v8.3 20270131980000): a post''s conversation for the signed-in member: comments with their thread (parent, first comment, who a reply answers), the pinned comment, hidden comments for the creator (and their own for each author), the member''s follow state, when they last read it and how many replies are unread. Since 20270131980000 each comment also has media: its photo (kind, width, height, description) or null. Null for a post the member cannot see.';

-- ---------------------------------------------------------------------------
-- 9. Reports keep a comment's photo (20270131600000's definition, the photo added to a comment's snapshot).

create or replace function public.app_report(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_details text := nullif(pg_catalog.regexp_replace(coalesce(p_details, ''), '^\s+|\s+$', '', 'g'), '');
  v_owner uuid;
  v_snapshot jsonb;
begin
  perform ops.purge_expired_report_data();
  if p_target_type is null or p_target_type not in ('post', 'profile', 'comment') or p_target_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001', detail = 'Choose a reason from the list.';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_details is not null and v_details ~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;

  -- Live content by a current member. A block does not stop a report (20261206000000).
  if p_target_type = 'post' then
    select s.author_id, pg_catalog.jsonb_build_object(
             'body', s.body, 'author_username', a.username, 'author_display_name', a.display_name, 'posted_at', s.created_at)
             -- Photo posts (20261127000000): the photo's paths, held as evidence while this snapshot is kept.
             || coalesce((select pg_catalog.jsonb_build_object('media_kind', m.kind, 'media_full_path', u.full_path,
                                  'media_feed_path', u.feed_path, 'media_description', m.description)
                          from social.post_media m join social.media_uploads u on u.id = m.upload_id
                          where m.post_id = s.id), '{}'::jsonb)
             -- Sequenced takes (20270128400000): every piece in order, the clips' paths held as evidence like a
             -- photo's while this snapshot is kept, and each line of text as written.
             || coalesce((select pg_catalog.jsonb_build_object('segments', pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                    'position', t.position, 'placement', t.placement, 'at_ms', t.at_ms, 'duration_ms', t.duration_ms,
                                    'body', t.body, 'full_path', u.full_path, 'feed_path', u.feed_path) order by t.position))
                          from social.take_segments t left join social.media_uploads u on u.id = t.upload_id
                          where t.take_id = s.id
                          having count(*) > 0), '{}'::jsonb)
             -- Splitpost v8.1 (20270131600000): the post's long-form story, kept with the report like its caption.
             || coalesce((select pg_catalog.jsonb_build_object('story', e.story)
                          from social.post_extras e where e.post_id = s.id and e.story is not null), '{}'::jsonb)
      into v_owner, v_snapshot
    from social.posts s join social.listed_members a on a.id = s.author_id
    where s.id = p_target_id and s.deleted_at is null;
  elsif p_target_type = 'comment' then
    select c.author_id, pg_catalog.jsonb_build_object(
             'body', c.body, 'author_username', a.username, 'author_display_name', a.display_name,
             'post_id', c.post_id, 'commented_at', c.created_at)
             -- Splitpost v8.3 (20270131980000): a comment's photo, with the same keys as a post's, so its files are
             -- held as evidence (ops.snapshot_holds_path) and moderators see it (app_mod_report_media), while kept.
             || coalesce((select pg_catalog.jsonb_build_object('media_kind', m.kind, 'media_full_path', u.full_path,
                                  'media_feed_path', u.feed_path, 'media_description', m.description)
                          from social.comment_media m join social.media_uploads u on u.id = m.upload_id
                          where m.comment_id = c.id), '{}'::jsonb)
      into v_owner, v_snapshot
    from social.comments c
    join social.posts s on s.id = c.post_id and s.deleted_at is null
    join social.listed_members a on a.id = c.author_id
    where c.id = p_target_id and c.deleted_at is null;
  else
    select p.id, pg_catalog.jsonb_build_object(
             'username', p.username, 'display_name', p.display_name,
             'identity', d.identity, 'bio', d.bio, 'follow_reason', d.follow_reason)
      into v_owner, v_snapshot
    from social.listed_members p
    left join social.profile_details d on d.user_id = p.id
    where p.id = p_target_id;
  end if;
  if v_owner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_owner = v_uid then
    raise exception 'cannot_report_self' using errcode = 'P0001';
  end if;

  -- One open report per member and target; 10 an hour, 30 a day.
  if exists (select 1 from ops.content_reports r where r.reporter_id = v_uid and r.target_type = p_target_type and r.target_id = p_target_id and r.status = 'open') then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  if (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 hour') >= 10
     or (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 day') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, details, snapshot)
  values (v_uid, p_target_type, p_target_id, v_owner, p_reason, p_reason in ('violence', 'self_harm'), v_details, v_snapshot)
  on conflict do nothing;
  if not found then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Deletion, retention and evidence.

-- An author deleting a comment queues its photo's files (a moderator's hide, which sets hidden_at too, does not:
-- a hidden comment can be restored). A kept report snapshot still holds them (the drain's evidence rule).
create function ops.comment_media_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  if old.deleted_at is null and new.deleted_at is not null and new.hidden_at is null and new.attachment_kind is not null then
    for u in select x.full_path, x.feed_path from social.comment_media m join social.media_uploads x on x.id = m.upload_id
             where m.comment_id = new.id loop
      perform ops.queue_media_deletion('post-photos', u.full_path, 'comment deleted by its author');
      perform ops.queue_media_deletion('post-photos', u.feed_path, 'comment deleted by its author');
    end loop;
  end if;
  return null;
end;
$$;
comment on function ops.comment_media_on_delete() is 'Splitpost v8.3 (20270131980000): an author deleting a comment queues its photo''s files for deletion (never on a moderator''s hide).';
revoke all on function ops.comment_media_on_delete() from public, anon, authenticated;
create trigger comment_media_on_delete
after update of deleted_at on social.comments
for each row execute function ops.comment_media_on_delete();

-- An author deleting a post queues the photos of its comments (they can never be shown again). A moderator's hide
-- of the post does not.
create function ops.post_comment_media_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  if old.deleted_at is null and new.deleted_at is not null and new.hidden_at is null then
    for u in select x.full_path, x.feed_path from social.comments c
             join social.comment_media m on m.comment_id = c.id join social.media_uploads x on x.id = m.upload_id
             where c.post_id = new.id loop
      perform ops.queue_media_deletion('post-photos', u.full_path, 'post deleted by its author');
      perform ops.queue_media_deletion('post-photos', u.feed_path, 'post deleted by its author');
    end loop;
  end if;
  return null;
end;
$$;
comment on function ops.post_comment_media_on_delete() is 'Splitpost v8.3 (20270131980000): an author deleting a post queues the photos of its comments for deletion (never on a moderator''s hide).';
revoke all on function ops.post_comment_media_on_delete() from public, anon, authenticated;
create trigger post_comment_media_on_delete
after update of deleted_at on social.posts
for each row execute function ops.post_comment_media_on_delete();

-- A comment's photo record removed (the comment itself removed): its files are queued, so nothing is left behind.
create function ops.comment_media_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  select x.full_path, x.feed_path into u from social.media_uploads x where x.id = old.upload_id;
  if u.full_path is not null then
    perform ops.queue_media_deletion('post-photos', u.full_path, 'comment removed');
    perform ops.queue_media_deletion('post-photos', u.feed_path, 'comment removed');
  end if;
  return old;
end;
$$;
comment on function ops.comment_media_removed() is 'Splitpost v8.3 (20270131980000): a removed comment photo record queues its files for deletion (an account deletion queues them through media_uploads as before).';
revoke all on function ops.comment_media_removed() from public, anon, authenticated;
create trigger comment_media_removed
after delete on social.comment_media
for each row execute function ops.comment_media_removed();

-- Defence in depth: never queue the photo of a live comment on a live post. Nothing queues one today (its upload is
-- published, so expiry skips it; its record exists, so the orphan sweep skips it); a row that would is dropped.
create function ops.keep_live_comment_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.bucket = 'post-photos' and exists (
       select 1 from social.media_uploads x
       join social.comment_media m on m.upload_id = x.id
       join social.comments c on c.id = m.comment_id
       join social.posts s on s.id = c.post_id
       where (x.full_path = new.path or x.feed_path = new.path) and c.deleted_at is null and s.deleted_at is null) then
    return null;
  end if;
  return new;
end;
$$;
comment on function ops.keep_live_comment_media() is 'Splitpost v8.3 (20270131980000): drops a deletion queue row that names the photo of a live comment on a live post.';
revoke all on function ops.keep_live_comment_media() from public, anon, authenticated;
create trigger keep_live_comment_media
before insert on ops.media_deletions
for each row execute function ops.keep_live_comment_media();

-- Pilot close only, beside ops.queue_hidden_media (unchanged): the photos of comments a moderator hid.
create function ops.queue_hidden_comment_media(p_actor text, p_confirm text)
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
  if p_confirm is distinct from 'DELETE HIDDEN PILOT COMMENT PHOTOS' then
    raise exception 'refused: confirm with the exact phrase DELETE HIDDEN PILOT COMMENT PHOTOS';
  end if;
  for u in select x.full_path, x.feed_path from social.comments c
           join social.comment_media m on m.comment_id = c.id join social.media_uploads x on x.id = m.upload_id
           where c.hidden_at is not null loop
    perform ops.queue_media_deletion('post-photos', u.full_path, 'pilot close: hidden comment');
    perform ops.queue_media_deletion('post-photos', u.feed_path, 'pilot close: hidden comment');
    n := n + 1;
  end loop;
  insert into ops.media_admin_events (actor, action, detail)
  values (p_actor, 'hidden_media_queued', pg_catalog.format('%s hidden comment photo(s) queued for deletion', n));
  return n;
end;
$$;
comment on function ops.queue_hidden_comment_media(text, text) is 'Splitpost v8.3 (20270131980000): pilot close only (owner, SQL Editor): queues the photos of comments a moderator hid, recorded in ops.media_admin_events. Beside ops.queue_hidden_media, which is unchanged.';
revoke all on function ops.queue_hidden_comment_media(text, text) from public, anon, authenticated;
