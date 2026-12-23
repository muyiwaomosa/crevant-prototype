-- SP-PRODUCT-007 section 1, visual first (founder approval of D1 to D4, December 23, 2026; docs/sp-product-007/VISUAL-FIRST.md).
-- Behind a new switch, visual_first, created off. Off: everything is exactly as before.
--
-- On:
--   1. A new original post needs a photo or video. public.app_create_post(text) and (text, uuid) refuse with
--      media_required (a repeat of a request stored earlier still returns its post). The media overload is unchanged
--      (its call without media reaches the text overload and is refused there). A take may still be written:
--      public.app_create_reaction marks its own call (a transaction-local setting it clears straight after), and
--      app_create_comment_reaction and app_create_sequenced_reaction go through it. The founder's Official posts are
--      published by their own functions and are untouched (D4).
--   2. social.post_listable(post): false only for a standalone text post (no photo or video, not a take, not by the
--      official account) and for a take on one (D2). The member surfaces that list posts leave those out, before their
--      limits and cursors, so pages, counts and empty states stay true: Home (app_home_feed_page, app_feed_items_page,
--      app_feed_page, app_feed, app_feed_resurfaced, app_home_priority and the suggestions of ops.home_suggest), the
--      Clique strip and catch up (app_unseen_creators, app_catch_up), Discover (app_discover_feed, app_discover_content,
--      app_discover_topic_posts, app_popular_posts, app_topic_posts, discover.rank for For you), search
--      (app_search_posts, app_search_all) and reposts (app_member_shares_page and the repost count).
--   3. Profiles: another member sees only listable posts and counts (app_member_posts_page, app_member_posts,
--      app_member_posts_kind_page, app_member_post_counts); the member sees every post of their own, and its count.
--   4. Creator recommendations (app_suggested_creators, and the lists of app_discover_people, app_discover and so
--      app_discover_people_cards and app_discover_creators) hold only creators with a live photo or video post; a search
--      by name still finds everyone, and every profile, follower and Clique is kept.
--   5. A single post by its link (app_post and the post page), comments, Activity, notifications, moderation, reports,
--      insights (app_my_top_posts), the points engine and every ledger are untouched (D3).
--
-- Nothing is stored or changed: no post, take, comment, like, repost, report, moderation record, point or ledger row is
-- updated or deleted. Every replaced function keeps its signature, result columns, grants and comment. Rollback: turn
-- visual_first off (instant); scripts/db/staging-rollback-sp007-visual-first.sql removes the migration while the switch
-- was never changed.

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
  if not ('visual_first' = any (v_list)) then
    v_list := v_list || 'visual_first'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('visual_first', false) on conflict (feature) do nothing;

-- app_features names the new switch.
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
    'visual_first', ops.feature_on('visual_first'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Which posts member surfaces list.

create function social.post_listable(p_post uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not ops.feature_on('visual_first')
      or exists (
        select 1 from social.posts s
        where s.id = p_post
          and (s.media_kind is not null
               -- The founder's Official posts are not member posts (D4).
               or exists (select 1 from social.official_account oa where oa.user_id = s.author_id)
               -- A take, unless the post it reacts to is a standalone text post (D2).
               or exists (select 1 from social.reactions x
                          left join social.posts o on o.id = x.original_post_id
                          where x.post_id = s.id
                            and (o.id is null or o.media_kind is not null
                                 or exists (select 1 from social.reactions y where y.post_id = o.id)
                                 or exists (select 1 from social.official_account ob where ob.user_id = o.author_id)))))
$$;
comment on function social.post_listable(uuid) is 'SP-PRODUCT-007 (20270130500000): true unless visual_first is on and the post is a standalone text post (no photo or video, not a take, not by the official account) or a take on one. Read by the member surfaces that list posts; never changes anything. Caller''s privileges; not callable by members.';
revoke all on function social.post_listable(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Publishing: a new original post needs a photo or video; a take may be written.

create or replace function public.app_create_post(p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), e' \t\r\n');
  v_id uuid;
begin
  -- SP-PRODUCT-007 (20270130500000): with visual_first on, a new original post needs a photo or video (the media
  -- overload). Only a written take (app_create_reaction, which marks its own call) may still be text alone.
  if ops.feature_on('visual_first') and coalesce(pg_catalog.current_setting('splitpost.visual_first_take', true), '') <> 'on' then
    raise exception 'media_required' using errcode = 'P0001';
  end if;
  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  perform social.rate_check('post', v_uid);
  insert into social.posts (author_id, body) values (v_uid, v_body) returning social.posts.id into v_id;
  return v_id;
end;
$$;

create or replace function public.app_create_post(p_body text, p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), e' \t\r\n');
  v_id uuid;
  v_existing_body text;
begin
  if p_request_id is null then
    return public.app_create_post(p_body);
  end if;

  -- A repeat of a request already stored: same text, same post.
  select s.id, s.body into v_id, v_existing_body
  from social.posts s where s.author_id = v_uid and s.client_request_id = p_request_id;
  if v_id is not null then
    if v_existing_body is distinct from v_body then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return v_id;
  end if;

  -- SP-PRODUCT-007 (20270130500000): with visual_first on, a new original post needs a photo or video (the media
  -- overload). Only a written take (app_create_reaction, which marks its own call) may still be text alone.
  if ops.feature_on('visual_first') and coalesce(pg_catalog.current_setting('splitpost.visual_first_take', true), '') <> 'on' then
    raise exception 'media_required' using errcode = 'P0001';
  end if;
  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  perform social.rate_check('post', v_uid);

  insert into social.posts (author_id, body, client_request_id)
  values (v_uid, v_body, p_request_id)
  on conflict (author_id, client_request_id) where client_request_id is not null do nothing
  returning social.posts.id into v_id;

  -- Lost a race with a simultaneous request with the same id: return its post.
  if v_id is null then
    select s.id, s.body into v_id, v_existing_body
    from social.posts s where s.author_id = v_uid and s.client_request_id = p_request_id;
    if v_existing_body is distinct from v_body then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
  end if;
  return v_id;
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
-- 4. Home, the Clique strip, Discover, search and reposts: listable posts only.

create or replace function public.app_home_feed_page(
  p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  activity_at timestamptz, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text,
  reposters jsonb, reposter_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_filter text := coalesce(p_filter, 'all');
  v_official uuid;
  v_own boolean := v_filter = 'all' and ops.feature_on('home_own_posts');
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if v_filter not in ('all', 'following', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  -- The official account (held 20261225000000) exists only where that migration is applied; Home leaves its
  -- posts out (they have their own slot). Read dynamically, so nothing here depends on the held migration.
  if pg_catalog.to_regclass('social.' || 'official_account') is not null then
    execute 'select o.user_id from social.' || 'official_account o' into v_official;
  end if;
  return query
  with sharers as (
    -- People the member follows whose reposts may introduce a post: visible to the member (no block either
    -- way, not suspended), profile not hidden by moderation, not muted. in_clique: in the member's Clique.
    select f.creator_id as reposter_id,
           exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null) as in_clique
    from social.follows f
    join social.visible_members vm on vm.id = f.creator_id
    where f.follower_id = v_uid
      and f.creator_id <> v_uid  -- UX-43: the member's own reposts are never a source
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
      -- Package A (20270126900000): reposts muted by the member introduce nothing (their own posts are unaffected).
      and not exists (select 1 from social.repost_mutes rm where rm.member_id = v_uid and rm.reposter_id = f.creator_id)
      and not exists (select 1 from social.profile_details d where d.user_id = f.creator_id and d.hidden_at is not null)
  ),
  introduced as (
    -- Each post's introduction for this member: the earliest first-ever repost (append-only, undone ones
    -- included) among eligible reposters. It never moves while one of them still reposts the post.
    select rf.post_id, pg_catalog.min(rf.first_at) as at,
           pg_catalog.bool_or(r.post_id is not null) as active,
           pg_catalog.bool_or(r.post_id is not null and sh.in_clique) as active_clique
    from sharers sh
    join social.repost_firsts rf on rf.reposter_id = sh.reposter_id
    left join social.reposts r on r.reposter_id = rf.reposter_id and r.post_id = rf.post_id
    group by rf.post_id
  ),
  items as (
    -- Originals: followed (or the Clique's) posts at their publishing time, never moved by reposts. Never the
    -- member's own (UX-43).
    select s.id as post_id, s.created_at as at, false as via_repost
    from social.posts s
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and case when v_filter = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    union all
    -- SP-PRODUCT-004 (20270127700000, behind home_own_posts): the member's own original posts and takes, in the
    -- default Home list only, at their publishing time like every followed post. Never their reposts (the sharers
    -- above still leave the member out), never in Following or My Clique, never official posts; deleted and
    -- moderator-hidden posts are left out as everywhere (hidden_at sets deleted_at). Viewing them earns nothing:
    -- every reward and view path refuses the member's own posts on its own.
    select s.id, s.created_at, false
    from social.posts s
    where v_own
      and s.author_id = v_uid
      and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and (v_official is null or s.author_id <> v_official)
    union all
    -- Reposted: creators the member does not follow (never the member's own posts, UX-43), at the introduction time.
    select i.post_id, i.at, true
    from introduced i
    join social.posts s on s.id = i.post_id
    where i.active
      and (v_filter <> 'clique' or i.active_clique)
      and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  page as (
    select i.post_id, i.at, i.via_repost
    from items i
    join social.posts s on s.id = i.post_id
    join social.visible_members p on p.id = s.author_id
    where (p_before_at is null or (i.at, i.post_id) < (p_before_at, p_before_id))
    order by i.at desc, i.post_id desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ),
  attribution as (
    -- Eligible reposters with an active repost, for the reposted entries on this page only; the same names
    -- and count in every filter.
    select pg.post_id, vm.id as reposter_id, vm.username, vm.display_name,
           pg_catalog.row_number() over (partition by pg.post_id
             order by coalesce(rf.first_at, r.created_at), vm.id) as n,
           pg_catalog.count(*) over (partition by pg.post_id) as total
    from page pg
    join social.reposts r on r.post_id = pg.post_id
    join sharers sh on sh.reposter_id = r.reposter_id
    join social.visible_members vm on vm.id = r.reposter_id
    left join social.repost_firsts rf on rf.reposter_id = r.reposter_id and rf.post_id = r.post_id
    where pg.via_repost
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select pg_catalog.count(*) from social.likes l where l.post_id = s.id),
         (select pg_catalog.count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         pg.at,
         a1.reposter_id, a1.username, a1.display_name,
         case when pg.via_repost then
           coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.reposter_id, 'username', a.username, 'display_name', a.display_name) order by a.n)
                     from attribution a where a.post_id = pg.post_id and a.n <= 2), '[]'::jsonb)
         else '[]'::jsonb end,
         coalesce(a1.total, 0)::integer
  from page pg
  join social.posts s on s.id = pg.post_id
  join social.visible_members p on p.id = s.author_id
  left join attribution a1 on a1.post_id = pg.post_id and a1.n = 1
  order by pg.at desc, pg.post_id desc;
end;
$$;

create or replace function public.app_feed_items_page(
  p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20, p_filter text default 'all'
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  activity_at timestamptz, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if coalesce(p_filter, 'all') not in ('all', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  return query
  with own_and_followed as (
    select s.id as post_id, s.created_at as at, null::uuid as by_id
    from social.posts s
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      -- Official posts (20261225000000) have their own labelled slot, never the organic feed.
      and not social.is_official(s.author_id)
      and case when coalesce(p_filter, 'all') = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else (s.author_id = v_uid or exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id))
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  reposted as (
    select distinct on (r.post_id) r.post_id, r.created_at as at, r.reposter_id as by_id
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
    join social.posts s on s.id = r.post_id
    where coalesce(p_filter, 'all') = 'all'
      and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.author_id <> v_uid and not social.is_official(s.author_id)
      and not exists (select 1 from social.follows f2 where f2.follower_id = v_uid and f2.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, r.reposter_id))
    order by r.post_id, r.created_at, r.reposter_id
  ),
  items as (
    select * from own_and_followed
    union all
    select * from reposted
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         i.at, i.by_id, rp.username, rp.display_name
  from items i
  join social.posts s on s.id = i.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.visible_members rp on rp.id = i.by_id
  where (i.by_id is null or rp.id is not null)
    and (p_before_at is null or (i.at, s.id) < (p_before_at, p_before_id))
  order by i.at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_feed_page(
  p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20, p_filter text default 'all'
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if coalesce(p_filter, 'all') not in ('all', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
    and case when coalesce(p_filter, 'all') = 'clique'
             then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
             else (s.author_id = v_uid or exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id))
        end
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    and (p_before_at is null or (s.created_at, s.id) < (p_before_at, p_before_id))
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_feed(p_before timestamptz default null, p_limit integer default 20)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
    and (s.author_id = v_uid or exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id))
    and (p_before is null or s.created_at < p_before)
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_feed_resurfaced(p_limit integer default 50)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  resurfaced_at timestamptz, shared_by_id uuid, shared_by_username text, shared_by_display_name text,
  other_sharers integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_official uuid;
begin
  -- The official account (held 20261225000000) exists only where that migration is applied; Home leaves its
  -- posts out (they have their own slot). Read dynamically, so nothing here depends on the held migration.
  if pg_catalog.to_regclass('social.' || 'official_account') is not null then
    execute 'select o.user_id from social.' || 'official_account o' into v_official;
  end if;
  return query
  with followed_shares as (
    -- Active shares by followed members, each at its first-ever time.
    select r.post_id, r.reposter_id, least(coalesce(rf.first_at, r.created_at), r.created_at) as created_at
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
    left join social.repost_firsts rf on rf.reposter_id = r.reposter_id and rf.post_id = r.post_id
  ),
  first_share as (
    select distinct on (fs.post_id) fs.post_id, fs.reposter_id, fs.created_at
    from followed_shares fs
    order by fs.post_id, fs.created_at, fs.reposter_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         false,
         social.post_media_json(s.id),
         fs.created_at, fs.reposter_id, sp.username, sp.display_name,
         (select count(*)::integer from followed_shares o
          join social.visible_members ov on ov.id = o.reposter_id
          where o.post_id = s.id and o.reposter_id <> fs.reposter_id
            and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = o.reposter_id))
  from first_share fs
  join social.posts s on s.id = fs.post_id
  join social.visible_members p on p.id = s.author_id
  join social.visible_members sp on sp.id = fs.reposter_id
  where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
    and s.author_id <> v_uid
    and (v_official is null or s.author_id <> v_official)
    and fs.created_at <= s.created_at + interval '7 days'
    and fs.created_at > pg_catalog.now() - interval '7 days'
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, fs.reposter_id))
    -- Not if the member had already engaged with the post before the share (their own first repost included).
    and not exists (select 1 from social.saves sv where sv.member_id = v_uid and sv.post_id = s.id and sv.saved_at < fs.created_at)
    and not exists (select 1 from social.comments c where c.author_id = v_uid and c.post_id = s.id and c.created_at < fs.created_at)
    and not exists (select 1 from social.repost_firsts mr where mr.reposter_id = v_uid and mr.post_id = s.id and mr.first_at < fs.created_at)
    and not exists (select 1 from social.shares sh where sh.member_id = v_uid and sh.post_id = s.id and sh.created_at < fs.created_at)
  order by fs.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

create or replace function public.app_home_priority(p_limit integer default 10)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         true,
         false,
         social.post_media_json(s.id)
  from social.clique_members m
  join social.follows f on f.follower_id = v_uid and f.creator_id = m.creator_id
  join social.posts s on s.author_id = m.creator_id
  join social.visible_members p on p.id = s.author_id
  where m.fan_id = v_uid and m.removed_at is null
    and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
    and s.created_at >= f.followed_at
    and s.created_at >= pg_catalog.now() - interval '7 days'
    and not exists (select 1 from social.post_views v where v.viewer_id = v_uid and v.post_id = s.id)
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 20);
end;
$$;

create or replace function ops.home_suggest(p_member uuid, p_filter text, p_page uuid[], p_limit integer, p_before timestamptz, p_floor timestamptz)
returns table (s_after integer, s_seq integer, s_post uuid, s_reason text, s_topic text, s_label text, s_divider text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_set ops.ux13_settings;
  v_ver bigint;
  v_page uuid[] := coalesce(p_page, '{}'::uuid[]);
  v_n integer := pg_catalog.cardinality(coalesce(p_page, '{}'::uuid[]));
  v_lim integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_upper timestamptz := least(coalesce(p_before, pg_catalog.now()), pg_catalog.now());
  v_lower timestamptz := pg_catalog.now() - interval '7 days';
  v_cold boolean;
  v_clique uuid[];
  v_slots integer[] := '{}';
  v_pos integer;
  v_need integer;
  i integer;
  j integer;
  v_ids uuid[];
  v_authors uuid[];
  v_new boolean[];
  v_reasons text[];
  v_topics text[];
  v_labels text[];
  v_used boolean[];
  v_count jsonb := '{}'::jsonb;
  v_picked integer := 0;
  v_new_in_triple boolean := false;
  v_choice integer;
begin
  if p_member is null or coalesce(p_filter, 'all') <> 'all' or not ops.feature_on('ux13_home_suggestions') then
    return;
  end if;
  -- Fail-safe: no suggestion unless coverage is being measured.
  if not analytics.home_measure_healthy() then
    return;
  end if;
  if not coalesce((select m.suggestions_on from social.member_interest_settings m where m.member_id = p_member), true) then
    return;
  end if;
  if ops.home_in_comparison(p_member) then
    return;
  end if;
  v_ver := taxonomy.active_version();
  select * into v_set from ops.ux13_settings s where s.id;
  v_cold := v_n < v_set.home_rec_min_relationship;

  if v_cold then
    -- Cold start: up to one page in all, below the relationship rows.
    v_need := v_lim - v_n;
  else
    -- A full page covers only its own time span, so the next page's suggestions never repeat these.
    if v_n >= v_lim and p_floor is not null then
      v_lower := greatest(v_lower, p_floor);
    end if;
    -- The unseen Clique block as the app shows it (app_home_priority(10): unseen posts of the member's Clique, 7
    -- days, newest first) comes first on screen; positions are counted from its end and no suggestion follows one
    -- of its rows.
    v_clique := array(
      select s.id
      from social.clique_members m
      join social.follows f on f.follower_id = p_member and f.creator_id = m.creator_id
      join social.posts s on s.author_id = m.creator_id
      join social.visible_members vm on vm.id = s.author_id
      where m.fan_id = p_member and m.removed_at is null
        and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
        and s.created_at >= f.followed_at
        and s.created_at >= pg_catalog.now() - interval '7 days'
        and not exists (select 1 from social.post_views v where v.viewer_id = p_member and v.post_id = s.id)
        and not exists (select 1 from social.mutes mu where mu.member_id = p_member and mu.creator_id = s.author_id)
      order by s.created_at desc, s.id desc
      limit 10);
    v_pos := (select pg_catalog.count(*)::integer from unnest(v_page) x where x = any (v_clique));
    for i in 1 .. v_n loop
      continue when v_page[i] = any (v_clique);
      v_pos := v_pos + 1;
      if (v_pos + 1) % v_set.home_rec_every_n = 0 then
        v_slots := v_slots || i;
        v_pos := v_pos + 1;
      end if;
    end loop;
    v_need := pg_catalog.cardinality(v_slots);
  end if;
  if v_need <= 0 or v_ver is null then
    return;
  end if;

  with cand as (
    select p.id, p.author_id, p.created_at,
           (select pg_catalog.count(*) from social.post_views v where v.post_id = p.id) as viewers,
           -- A new creator: the one rule shared with Discover (social.is_new_creator, 20270126300000).
           social.is_new_creator(p.author_id) as is_new
    from social.posts p
    join social.visible_members vm on vm.id = p.author_id
    where p.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(p.id)) and p.hidden_at is null
      and p.created_at > v_lower and p.created_at <= v_upper
      and p.author_id <> p_member
      and not (p.id = any (v_page))
      and not exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = p.author_id)
      and not ops.is_managed(p.author_id)
      and not social.is_official(p.author_id)
      and ops.member_standing(p.author_id) is null
      and not exists (select 1 from social.blocks b where (b.blocker_id = p_member and b.blocked_id = p.author_id)
                                                     or (b.blocker_id = p.author_id and b.blocked_id = p_member))
      and not exists (select 1 from social.mutes mu where (mu.member_id = p_member and mu.creator_id = p.author_id)
                                                     or (mu.member_id = p.author_id and mu.creator_id = p_member))
      and not exists (select 1 from social.post_views v where v.viewer_id = p_member and v.post_id = p.id)
      and not exists (select 1 from social.reposts r join social.follows f on f.follower_id = p_member and f.creator_id = r.reposter_id
                      where r.post_id = p.id)
      and not exists (select 1 from ops.content_reports cr where cr.target_type = 'post' and cr.target_id = p.id and cr.status = 'open')
    order by p.created_at desc, p.id desc
    limit 500
  ),
  lab as (
    select l.post_id, l.node_id, n.kind,
           case when n.kind = 'topic' then n.parent_id else n.id end as area,
           (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high') as high
    from ops.home_topic_labels(array(select c.id from cand c)) l
    join taxonomy.nodes n on n.version_id = v_ver and n.id = l.node_id and n.kind in ('topic', 'interest')
    left join taxonomy.nodes par on par.version_id = v_ver and par.id = n.parent_id
  ),
  snoozed as (
    select z.node_id from social.member_topic_snoozes z where z.member_id = p_member and z.snoozed_until > pg_catalog.now()
  ),
  mine as (
    select m.node_id, coalesce(n.member_label, n.label) as label,
           case when n.kind = 'interest' then n.id else n.parent_id end as area,
           (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high') as high,
           m.consented_at is not null as consented
    from social.member_interest_nodes m
    join taxonomy.nodes n on n.version_id = v_ver and n.id = m.node_id and n.kind in ('interest', 'topic')
    left join taxonomy.nodes par on par.version_id = v_ver and par.id = n.parent_id
    where m.member_id = p_member
  ),
  -- Consent is asked per area: a high-sensitivity topic is used only where the member consented in its area.
  consented_areas as (select distinct mi.area from mine mi where mi.consented),
  eligible as (
    select c.* from cand c
    where not exists (select 1 from lab l where l.post_id = c.id and (l.node_id in (select z.node_id from snoozed z)
                                                                     or l.area in (select z.node_id from snoozed z)))
  ),
  matched as (
    select distinct on (l.post_id) l.post_id, l.node_id as topic, mi.label, (mi.high or l.high) as sensitive
    from lab l
    join mine mi on mi.node_id = l.node_id or (mi.node_id = l.area and l.kind = 'topic')
    where (not (mi.high or l.high)) or l.area in (select a.area from consented_areas a)
    order by l.post_id, (mi.node_id = l.node_id) desc, (l.kind = 'topic') desc, l.node_id, mi.node_id
  ),
  main_topic as (
    select distinct on (l.post_id) l.post_id, l.node_id
    from lab l
    order by l.post_id, (l.kind = 'topic') desc, l.node_id
  ),
  ranked as (
    select e.id, e.author_id, e.is_new,
           case when m.post_id is not null then 'interest' else 'popular' end as reason,
           coalesce(m.topic, mt.node_id) as topic,
           case when m.post_id is null then 'Popular on Splitpost · suggested while you find people to follow'
                when m.sensitive then 'Suggested for you · based on your interests'
                else 'Suggested for you · because you like ' || m.label end as label,
           pg_catalog.row_number() over (order by (m.post_id is not null) desc, e.viewers desc, e.created_at desc, e.id desc) as rk
    from eligible e
    left join matched m on m.post_id = e.id
    left join main_topic mt on mt.post_id = e.id
    -- Popular posts only at cold start, and never one on a high-sensitivity topic: a member sees such a post only as
    -- an interest match they chose, with consent.
    where m.post_id is not null
       or (v_cold and not exists (select 1 from lab l where l.post_id = e.id and l.high))
  )
  select coalesce(pg_catalog.array_agg(r.id order by r.rk), '{}'), coalesce(pg_catalog.array_agg(r.author_id order by r.rk), '{}'),
         coalesce(pg_catalog.array_agg(r.is_new order by r.rk), '{}'), coalesce(pg_catalog.array_agg(r.reason order by r.rk), '{}'),
         coalesce(pg_catalog.array_agg(r.topic order by r.rk), '{}'), coalesce(pg_catalog.array_agg(r.label order by r.rk), '{}')
  into v_ids, v_authors, v_new, v_reasons, v_topics, v_labels
  from ranked r;

  v_used := pg_catalog.array_fill(false, array[pg_catalog.cardinality(v_ids)]);
  while v_picked < v_need loop
    v_choice := null;
    -- At least 1 in 3 from a new creator: the third of each group of three is a new creator's when one is left.
    if v_picked % 3 = 2 and not v_new_in_triple then
      for j in 1 .. coalesce(pg_catalog.cardinality(v_ids), 0) loop
        if not v_used[j] and v_new[j] and coalesce((v_count ->> v_authors[j]::text)::integer, 0) < 2 then
          v_choice := j;
          exit;
        end if;
      end loop;
    end if;
    if v_choice is null then
      for j in 1 .. coalesce(pg_catalog.cardinality(v_ids), 0) loop
        -- At most 2 per creator.
        if not v_used[j] and coalesce((v_count ->> v_authors[j]::text)::integer, 0) < 2 then
          v_choice := j;
          exit;
        end if;
      end loop;
    end if;
    exit when v_choice is null;
    v_used[v_choice] := true;
    v_count := v_count || pg_catalog.jsonb_build_object(v_authors[v_choice]::text, coalesce((v_count ->> v_authors[v_choice]::text)::integer, 0) + 1);
    if v_picked % 3 = 0 then
      v_new_in_triple := false;
    end if;
    v_new_in_triple := v_new_in_triple or v_new[v_choice];
    v_picked := v_picked + 1;
    s_post := v_ids[v_choice];
    s_reason := v_reasons[v_choice];
    s_topic := v_topics[v_choice];
    s_label := v_labels[v_choice];
    if v_cold then
      s_after := v_n;
      s_seq := v_picked;
      s_divider := case when v_picked = 1 then case when v_n = 0 then 'Picked for you' else 'More from your interests' end end;
    else
      s_after := v_slots[v_picked];
      s_seq := 1;
      s_divider := null;
    end if;
    return next;
  end loop;
end;
$$;

create or replace function public.app_unseen_creators()
returns table (
  id uuid, username text, display_name text, in_my_clique boolean,
  unseen_count integer, latest_unseen_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select p.id, p.username, p.display_name, (m.fan_id is not null), u.n::integer, u.latest
  from social.follows f
  join social.visible_members p on p.id = f.creator_id
  left join social.clique_members m on m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null
  cross join lateral (
    -- At most 10 per creator: enough to show 9+, and it bounds the work.
    select count(*) as n, max(x.created_at) as latest
    from (
      select s.created_at
      from social.posts s
      where s.author_id = f.creator_id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.created_at >= f.followed_at
        and not exists (select 1 from social.post_views v where v.viewer_id = v_uid and v.post_id = s.id)
      order by s.created_at desc
      limit 10
    ) x
  ) u
  where f.follower_id = v_uid and u.n > 0
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
  order by (m.fan_id is null), u.latest desc, p.id;
end;
$$;

create or replace function public.app_catch_up(p_creator uuid, p_before_at timestamptz default null, p_before_id uuid default null)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_username text;
  v_display_name text;
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- One creator: look their name up once.
  select p.username, p.display_name into v_username, v_display_name from social.visible_members p where p.id = p_creator;
  return query
  select b.id, b.author_id, v_username, v_display_name, b.body, b.created_at,
         (select count(*) from social.likes l where l.post_id = b.id),
         (select count(*) from social.comments c where c.post_id = b.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = b.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = b.author_id and m.removed_at is null),
         false,
         social.post_media_json(b.id)
  from (
    select s.id, s.author_id, s.body, s.created_at
    from social.posts s
    join social.follows f on f.follower_id = v_uid and f.creator_id = s.author_id
    join social.visible_members a on a.id = s.author_id
    where s.author_id = p_creator and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.created_at >= f.followed_at
      and not exists (select 1 from social.post_views v where v.viewer_id = v_uid and v.post_id = s.id)
      and (p_before_at is null or (s.created_at, s.id) < (p_before_at, p_before_id))
    order by s.created_at desc, s.id desc
    limit 20
  ) b
  order by b.created_at asc, b.id asc;
end;
$$;

create or replace function public.app_discover_feed(p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text, tier integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_declared text[];
  v_affinity text[];
  v_engaged uuid[];
  v_has_d boolean;
  -- The creator subjects of recent posts without a legacy topic (D7): post, subject id, label, legacy slug.
  sj_id uuid[]; sj_node text[]; sj_label text[]; sj_slug text[];
  t1_id uuid[]; t1_topic text[]; t1_src text[]; t1_used boolean[];
  t2_id uuid[]; t2_topic text[]; t2_used boolean[];
  d_id uuid[] := '{}'; d_src text[] := '{}'; d_tier integer[] := '{}';
  pg_id uuid[] := '{}'; pg_src text[] := '{}'; pg_tier integer[] := '{}';
  v_counts jsonb := '{}';
  v_floor integer;
  v_reserved uuid[] := '{}';
  v_cap integer;
  v_explored integer := 0;
  v_t1_n integer := 0;
  v_aff_n integer := 0;
  v_pos integer;
  v_q integer;
  i integer;
  v_pick uuid;
  v_pick_topic text;
  v_pick_src text;
  v_pick_tier integer;
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  select coalesce(pg_catalog.array_agg(ps.post_id), '{}'), coalesce(pg_catalog.array_agg(ps.node_id), '{}'),
         coalesce(pg_catalog.array_agg(ps.label), '{}'), coalesce(pg_catalog.array_agg(ps.legacy_slug), '{}')
    into sj_id, sj_node, sj_label, sj_slug
  from discover.post_subjects(array(select s.id from social.posts s
                                    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.topic is null
                                      and s.created_at > pg_catalog.now() - interval '30 days')) ps;
  -- While discover_affinity is off, and always for a chosen topic: the order of 20261231500000, with the D7 eligibility.
  if p_topic is not null or not ops.feature_on('discover_affinity') then
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  -- D7 (20270118100000): live posts under 30 days old, with or without a topic, from visible members (no block
  -- either way, not suspended) the member doesn't follow or mute, never their own. A post's topic is its legacy
  -- topic, else its creator subject; one with neither is outside the member's interests (tier 2) when they have any.
  with candidates as (
    select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
           case when p_topic is not null or not v_has_interests
                  or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = coalesce(s.topic, sj.slug))
                then 1 else 2 end as t
    from social.posts s
    left join unnest(sj_id, sj_slug) as sj(post_id, slug) on sj.post_id = s.id
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and (p_topic is null or s.topic = p_topic or (s.topic is null and sj.slug = p_topic))
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  ranked as (
    select c.post_id, c.creator_id, c.t,
           pg_catalog.row_number() over (partition by c.creator_id, c.t order by c.posted_at desc, c.post_id desc) as nth_in_tier
    from candidates c
  ),
  tier_one as (
    select r.post_id, r.creator_id, r.t, r.nth_in_tier as nth from ranked r where r.t = 1 and r.nth_in_tier <= 2
  ),
  -- Tier 2 only while tier 1 has fewer than 6 posts. At most two per creator
  -- across both tiers: a creator's tier 2 posts come after their tier 1 posts.
  tier_two as (
    select r.post_id, r.creator_id, r.t,
           r.nth_in_tier + (select count(*) from tier_one o where o.creator_id = r.creator_id) as nth
    from ranked r
    where r.t = 2 and (select count(*) from tier_one) < 6
  ),
  chosen as (
    select o.post_id, o.creator_id, o.t, o.nth from tier_one o
    union all
    select w.post_id, w.creator_id, w.t, w.nth from tier_two w where w.nth <= 2
  ),
  -- M's order inside each band (tier, round): the daily rotation, then recency.
  placed as (
    select e.post_id, e.t, e.nth,
           pg_catalog.row_number() over (partition by e.t, e.nth
                                         order by pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id) as band_pos,
           s.created_at > pg_catalog.now() - interval '7 days' as recent
    from chosen e
    join social.posts s on s.id = e.post_id
    join social.visible_members p on p.id = s.author_id
  ),
  -- The bounded repost nudge: at most 2 places, inside the band only.
  nudged as (
    select x.post_id, x.t, x.nth, x.band_pos,
           case when x.recent then coalesce(l.places, 0) else 0 end as lift
    from placed x
    left join social.discover_repost_lift((select pg_catalog.array_agg(y.post_id) from placed y)) l on l.post_id = x.post_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, coalesce(tp.label, sj.label),
         case
           when e.t = 2 then 'New on Splitpost, outside your interests' || coalesce(': ' || coalesce(tp.label, sj.label), '')
           when p_topic is not null then 'In ' || coalesce(tp.label, sj.label) || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || coalesce(tp.label, sj.label)
           else coalesce('New in ' || coalesce(tp.label, sj.label) || '. Choose interests to tailor this',
                         'New on Splitpost. Choose interests to tailor this')
         end,
         e.t
  from nudged e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.topics tp on tp.slug = s.topic
  left join unnest(sj_id, sj_label) as sj(post_id, label) on sj.post_id = s.id
  -- Tier first, then the round (every creator's newest post before anyone's
  -- second); within that band, M's position less the repost lift (a tie goes
  -- to the lifted post, then to M's position). Never likes, views, followers,
  -- a score, points or rewards.
  order by e.t, e.nth, e.band_pos - e.lift, e.lift desc, e.band_pos
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
    return;
  end if;

  -- discover_affinity on, For you (proposal section 4).
  v_declared := array(select mt.topic from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
                      where mt.user_id = v_uid);
  v_has_d := pg_catalog.cardinality(v_declared) > 0;
  -- Empty while the member turned personalisation off (proposal 4.1, 4.2).
  v_affinity := social.discover_learned_topics(v_uid);
  -- Posts the member saved, commented on or ever reposted (even undone) are
  -- never shown here again. Likes are not used, even to exclude.
  v_engaged := array(select sv.post_id from social.saves sv where sv.member_id = v_uid
                     union select c.post_id from social.comments c where c.author_id = v_uid and c.deleted_at is null
                     union select rf.post_id from social.repost_firsts rf where rf.reposter_id = v_uid
                     union select r.post_id from social.reposts r where r.reposter_id = v_uid);

  v_floor := case when v_has_d then v_limit / 7 else 0 end;

  -- The exploration places are reserved first (proposal 3, at least floor(L / 7)
  -- of a page): the first tier 2 posts in tier 2's own order (each topic's
  -- first post before any topic's second; at most 2 per creator; the daily
  -- rotation, recency and the repost lift), chosen BEFORE a creator's two
  -- places are taken by their tier 1 posts. D7: a post with no topic is
  -- exploration, its topic the empty key '' (one shared topic round and cap).
  if v_floor > 0 then
    v_reserved := array(
      with c as (
        select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
               coalesce(s.topic, sj.slug, sj.node_id, '') as post_topic,
               pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth2
        from social.posts s
        join social.visible_members vm on vm.id = s.author_id
        left join unnest(sj_id, sj_node, sj_slug) as sj(post_id, node_id, slug) on sj.post_id = s.id
        where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
          and s.author_id <> v_uid
          and s.created_at > pg_catalog.now() - interval '30 days'
          and not (s.id = any (v_engaged))
          and not (coalesce(s.topic, sj.slug, '') = any (v_declared))
          and not (coalesce(s.topic, sj.slug, '') = any (v_affinity))
          and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
          and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
      ),
      b as (
        select c.*,
               pg_catalog.row_number() over (partition by c.nth2
                                             order by pg_catalog.md5(c.creator_id::text || v_day), c.posted_at desc, c.post_id) as band_pos,
               c.posted_at > pg_catalog.now() - interval '7 days' as recent
        from c
        where c.nth2 <= 2
      ),
      r as (
        select b.post_id, b.nth2, b.band_pos,
               case when b.recent then coalesce(l.places, 0) else 0 end as lift,
               pg_catalog.row_number() over (partition by b.post_topic order by b.nth2, b.band_pos) as topic_round
        from b
        left join social.discover_repost_lift((select pg_catalog.array_agg(z.post_id) from b z)) l on l.post_id = b.post_id
      )
      select r.post_id from r
      order by r.topic_round, r.nth2, r.band_pos - r.lift, r.lift desc, r.band_pos
      limit v_floor);
  end if;

  -- The two queues, each in its order (proposal 4.4, 4.5); the reserved exploration posts lead tier 2.
  select pg_catalog.array_agg(q.post_id order by q.nth, q.src_rank * v_has_d::integer, q.band_pos - q.lift - q.nudge, q.lift desc, q.band_pos) filter (where q.t = 1),
         pg_catalog.array_agg(q.post_topic order by q.nth, q.src_rank * v_has_d::integer, q.band_pos - q.lift - q.nudge, q.lift desc, q.band_pos) filter (where q.t = 1),
         pg_catalog.array_agg(q.src order by q.nth, q.src_rank * v_has_d::integer, q.band_pos - q.lift - q.nudge, q.lift desc, q.band_pos) filter (where q.t = 1),
         pg_catalog.array_agg(q.post_id order by pg_catalog.array_position(v_reserved, q.post_id) nulls last, q.topic_round, q.nth, q.band_pos - q.lift, q.lift desc, q.band_pos) filter (where q.t = 2),
         pg_catalog.array_agg(q.post_topic order by pg_catalog.array_position(v_reserved, q.post_id) nulls last, q.topic_round, q.nth, q.band_pos - q.lift, q.lift desc, q.band_pos) filter (where q.t = 2)
    into t1_id, t1_topic, t1_src, t2_id, t2_topic
  from (
    -- The eligibility of 20261231500000 with D7 (live, with or without a
    -- topic, under 30 days old, not the member's own, creator visible, not
    -- followed, not muted), less the member's engaged posts.
    with candidates as (
      select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
             coalesce(s.topic, sj.slug, sj.node_id, '') as post_topic,
             case when coalesce(s.topic, sj.slug) = any (v_declared) then 'declared'
                  when coalesce(s.topic, sj.slug) = any (v_affinity) then 'affinity'
                  when not v_has_d then 'open'
                  else 'explore' end as src
      from social.posts s
      join social.visible_members vm on vm.id = s.author_id
      left join unnest(sj_id, sj_node, sj_slug) as sj(post_id, node_id, slug) on sj.post_id = s.id
      where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
        and s.author_id <> v_uid
        and s.created_at > pg_catalog.now() - interval '30 days'
        and not (s.id = any (v_engaged))
        and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
        and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    ),
    classed as (
      select c.*, case when c.src = 'explore' then 2 else 1 end as t, case when c.src = 'affinity' then 1 else 0 end as src_rank
      from candidates c
    ),
    -- At most two per creator across the page: a reserved exploration post first, then their tier 1 posts
    -- (declared before affinity), newest first.
    capped as (
      select k.*, pg_catalog.row_number() over (partition by k.creator_id
                                                order by (k.post_id = any (v_reserved)) desc, k.t, k.src_rank, k.posted_at desc, k.post_id desc) as nth
      from classed k
    ),
    -- Inside each band (tier and round): the daily rotation, then recency.
    placed as (
      select x.*,
             pg_catalog.row_number() over (partition by x.t, x.nth
                                           order by pg_catalog.md5(x.creator_id::text || v_day), x.posted_at desc, x.post_id) as band_pos,
             x.posted_at > pg_catalog.now() - interval '7 days' as recent
      from capped x
      where x.nth <= 2
    )
    select y.post_id, y.post_topic, y.src, y.t, y.nth, y.src_rank, y.band_pos,
           -- The repost lift of 20261231500000 (0 to 2 places, posts under 7 days old).
           case when y.recent then coalesce(l.places, 0) else 0 end as lift,
           -- Without declared interests, an affinity post moves at most 1 place in its round.
           case when y.src = 'affinity' and not v_has_d then 1 else 0 end as nudge,
           -- Exploration: each topic's first post before any topic's second.
           pg_catalog.row_number() over (partition by y.t, y.post_topic order by y.nth, y.band_pos) as topic_round
    from placed y
    left join social.discover_repost_lift((select pg_catalog.array_agg(z.post_id) from placed z)) l on l.post_id = y.post_id
  ) q;
  t1_id := coalesce(t1_id, '{}'); t1_topic := coalesce(t1_topic, '{}'); t1_src := coalesce(t1_src, '{}');
  t2_id := coalesce(t2_id, '{}'); t2_topic := coalesce(t2_topic, '{}');
  t1_used := pg_catalog.array_fill(false, array[pg_catalog.cardinality(t1_id)]);
  t2_used := pg_catalog.array_fill(false, array[pg_catalog.cardinality(t2_id)]);

  -- Page assembly (proposal 4.6): an exploration place at every 7th position
  -- (floor(L / 7) of them, only with declared interests), at most
  -- floor(0.4 L) posts per topic (a post over it is deferred to the end),
  -- affinity at most a third of tier 1 (a post that doesn't fit yet waits in
  -- its queue; one that never fits is left out, never moved to tier 2).
  v_cap := pg_catalog.floor(0.4 * v_limit)::integer;
  for v_pos in 1 .. v_limit loop
    v_pick := null;
    foreach v_q in array (case when v_pos % 7 = 0 and v_explored < v_floor then array[2, 1] else array[1, 2] end) loop
      if v_q = 1 then
        for i in 1 .. pg_catalog.cardinality(t1_id) loop
          continue when t1_used[i];
          if coalesce((v_counts ->> t1_topic[i])::integer, 0) >= v_cap then
            t1_used[i] := true;
            d_id := d_id || t1_id[i]; d_src := d_src || t1_src[i]; d_tier := d_tier || 1;
            continue;
          end if;
          continue when t1_src[i] = 'affinity' and v_has_d and 3 * (v_aff_n + 1) > v_t1_n + 1;
          t1_used[i] := true;
          v_pick := t1_id[i]; v_pick_topic := t1_topic[i]; v_pick_src := t1_src[i]; v_pick_tier := 1;
          exit;
        end loop;
      else
        for i in 1 .. pg_catalog.cardinality(t2_id) loop
          continue when t2_used[i];
          if coalesce((v_counts ->> t2_topic[i])::integer, 0) >= v_cap then
            t2_used[i] := true;
            d_id := d_id || t2_id[i]; d_src := d_src || 'explore'::text; d_tier := d_tier || 2;
            continue;
          end if;
          t2_used[i] := true;
          v_pick := t2_id[i]; v_pick_topic := t2_topic[i]; v_pick_src := 'explore'; v_pick_tier := 2;
          exit;
        end loop;
      end if;
      exit when v_pick is not null;
    end loop;
    exit when v_pick is null;
    pg_id := pg_id || v_pick; pg_src := pg_src || v_pick_src; pg_tier := pg_tier || v_pick_tier;
    v_counts := v_counts || pg_catalog.jsonb_build_object(v_pick_topic, coalesce((v_counts ->> v_pick_topic)::integer, 0) + 1);
    if v_pick_tier = 1 then
      v_t1_n := v_t1_n + 1;
      if v_pick_src = 'affinity' then
        v_aff_n := v_aff_n + 1;
      end if;
    else
      v_explored := v_explored + 1;
    end if;
  end loop;
  -- The topic cap defers, never empties a page.
  i := 1;
  while pg_catalog.cardinality(pg_id) < v_limit and i <= pg_catalog.cardinality(d_id) loop
    pg_id := pg_id || d_id[i]; pg_src := pg_src || d_src[i]; pg_tier := pg_tier || d_tier[i];
    i := i + 1;
  end loop;

  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, coalesce(tp.label, sj.label),
         case pg.src
           when 'explore' then 'New on Splitpost, outside your interests' || coalesce(': ' || coalesce(tp.label, sj.label), '')
           when 'declared' then 'Because you''re interested in ' || coalesce(tp.label, sj.label)
           -- Only ever returned to the member themselves.
           when 'affinity' then 'Because you''ve engaged with posts about ' || coalesce(tp.label, sj.label)
           else coalesce('New in ' || coalesce(tp.label, sj.label) || '. Choose interests to tailor this',
                         'New on Splitpost. Choose interests to tailor this')
         end,
         pg.tier
  from unnest(pg_id, pg_src, pg_tier) with ordinality as pg(post_id, src, tier, ord)
  join social.posts s on s.id = pg.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.topics tp on tp.slug = s.topic
  left join unnest(sj_id, sj_label) as sj(post_id, label) on sj.post_id = s.id
  order by pg.ord;
end;
$$;

create or replace function public.app_discover_content(p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  with sj as (
    select ps.post_id, ps.label, ps.legacy_slug as slug
    from discover.post_subjects(array(select s.id from social.posts s
                                         where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.topic is null
                                           and s.created_at > pg_catalog.now() - interval '30 days')) ps
  ),
  -- D7 (20270118100000): with or without a topic (a post's topic is its legacy topic, else its creator subject).
  eligible as (
    select s.id, s.author_id, s.created_at,
           pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth
    from social.posts s
    left join sj on sj.post_id = s.id
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
      and case
            when p_topic is not null then coalesce(s.topic, sj.slug) = p_topic
            when v_has_interests then exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = coalesce(s.topic, sj.slug))
            else true
          end
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, coalesce(t.label, sj.label),
         case
           when p_topic is not null then 'In ' || coalesce(t.label, sj.label) || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || coalesce(t.label, sj.label)
           else coalesce('New in ' || coalesce(t.label, sj.label) || '. Choose interests to tailor this',
                         'New on Splitpost. Choose interests to tailor this')
         end
  from eligible e
  join social.posts s on s.id = e.id
  join social.visible_members p on p.id = s.author_id
  left join social.topics t on t.slug = s.topic
  left join sj on sj.post_id = s.id
  where e.nth <= 2
  -- Every creator's newest post first (round one), then second posts; within
  -- a round, a daily rotation of creators, so frequency and recency of
  -- posting don't decide who leads.
  order by e.nth, pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

create or replace function public.app_discover_topic_posts(p_topic text, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint := taxonomy.active_version();
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_node text;
  v_slug text;
  v_label text;
begin
  if v_ver is not null and ops.feature_on('creator_profiles') then
    select n.id, n.legacy_slug, n.label into v_node, v_slug, v_label
    from taxonomy.nodes n
    where n.version_id = v_ver and n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id)
      and (n.id = p_topic or n.legacy_slug = p_topic)
    order by (n.id = p_topic) desc, n.id
    limit 1;
  end if;
  if v_node is null then
    select t.slug, t.label into v_slug, v_label from social.topics t where t.slug = p_topic and t.active;
    if v_slug is null then
      raise exception 'unknown_topic' using errcode = 'P0001';
    end if;
  end if;
  return query
  with sj as (
    select ps.post_id
    from discover.post_subjects(array(select s.id from social.posts s
                                         where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.topic is null
                                           and s.created_at > pg_catalog.now() - interval '30 days')) ps
    where ps.node_id = v_node
  ),
  eligible as (
    select s.id, s.author_id, s.created_at,
           pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth
    from social.posts s
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and ((v_slug is not null and s.topic = v_slug) or s.id in (select sj.post_id from sj))
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, v_label,
         'In ' || v_label || ', the topic you chose'
  from eligible e
  join social.posts s on s.id = e.id
  join social.visible_members p on p.id = s.author_id
  where e.nth <= 2
  order by e.nth, pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

create or replace function public.app_popular_posts(p_kind text default null, p_limit integer default 20)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_kind is not null and p_kind not in ('photo', 'video', 'text') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Approved by the frozen v1.3 baseline: 07-TRACEABILITY AC-3.5-1 (Popular Posts, "Popular on Splitpost").
  return query
  with candidates as (
    select s.id, s.created_at, s.author_id,
           (select count(*) from social.post_views v where v.post_id = s.id) as viewers
    from social.posts s
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.hidden_at is null
      and s.created_at > pg_catalog.now() - interval '7 days'
      and s.author_id <> v_uid
      and (p_kind is null or (p_kind = 'text' and s.media_kind is null) or s.media_kind = p_kind)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
      -- Never the official account, a sample creator or any other managed account.
      and not social.is_official(s.author_id)
      and not exists (select 1 from ops.managed_accounts ma where ma.user_id = s.author_id)
  ),
  recent as (
    -- At most 2 posts per creator.
    select c.id, c.created_at, c.viewers
    from (select c0.*, pg_catalog.row_number() over (partition by c0.author_id order by c0.viewers desc, c0.created_at desc, c0.id desc) as n
          from candidates c0) c
    where c.n <= 2
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         false,
         social.post_media_json(s.id),
         s.topic, lt.label
  from recent r
  join social.posts s on s.id = r.id
  join social.visible_members p on p.id = s.author_id
  left join social.topics lt on lt.slug = s.topic
  order by r.viewers desc, r.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_topic_posts(p_node text, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20,
                                       p_via text default null)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint;
  v_kind text;
  v_slug text;
  v_sensitive boolean;
  v_nodes text[];
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_ver := taxonomy.active_version();
  if v_ver is null then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- A deprecated topic keeps its posts (tx-0.3): any interest or topic of the active version has a page.
  select n.kind, n.legacy_slug,
         n.sensitivity <> 'standard' or coalesce((select par.sensitivity from taxonomy.nodes par where par.version_id = v_ver and par.id = n.parent_id), 'standard') <> 'standard'
    into v_kind, v_slug, v_sensitive
  from taxonomy.nodes n where n.version_id = v_ver and n.id = p_node and n.kind in ('interest', 'topic');
  if v_kind is null then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  -- Topic page views (04-TECHNICAL-IMPACT §8, AC-10-1): one server-side event per page opened (its first page),
  -- the topic id only for standard topics (AC-4.6-4: sensitive topics stay out of analytics), and whether it was
  -- opened from a post's tag (p_via 'tag') or from anywhere else (AC-10-2).
  if p_before_at is null then
    perform ops.topic_page_record(v_uid, p_node, v_kind, v_sensitive, p_via);
  end if;
  v_nodes := array[p_node] || case when v_kind = 'interest'
                                   then array(select t.id from taxonomy.nodes t where t.version_id = v_ver and t.parent_id = p_node and t.kind = 'topic')
                                   else '{}'::text[] end;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         s.topic, lt.label
  from social.posts s
  -- What the caller may see: the rules of app_post_topics (a live post by a visible member: no block either way).
  join social.visible_members p on p.id = s.author_id
  left join social.topics lt on lt.slug = s.topic
  where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.hidden_at is null
    and (s.id in (select x.post_id from intel.post_labels x
                  where x.node_id = any (v_nodes) and x.source = 'creator' and x.facet in ('topic', 'interest')
                    and x.review_state in ('accepted', 'confirmed'))
         or (v_kind = 'interest' and v_slug is not null and s.topic = v_slug))
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    and (p_before_at is null or s.created_at < p_before_at
         or (s.created_at = p_before_at and p_before_id is not null and s.id < p_before_id))
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function discover.rank(p_member uuid, p_limit integer, p_targets jsonb)
returns table (post_id uuid, ord integer, tier integer, source text, cold_start boolean, label text, sensitivity text,
               signals text[], score double precision)
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_engaged uuid[];
  v_persp text[];
  v_subjects_on boolean := ops.feature_on('creator_profiles');
  v_public_only boolean := (c ->> 'creator_subjects_public_only')::boolean;
  v_floor double precision := (c ->> 'freshness_floor')::double precision;
  v_half double precision := (c ->> 'freshness_half_life_hours')::double precision;
  v_max_creator integer := (c ->> 'max_per_creator')::integer;
  v_cf double precision := (c ->> 'creator_repeat_factor')::double precision;
  v_tf double precision := (c ->> 'topic_repeat_factor')::double precision;
  v_topic_cap integer;
  v_explore_every integer := (c ->> 'explore_every')::integer;
  v_cold_every integer := (c ->> 'cold_start_every')::integer;
  a_id uuid[]; a_auth uuid[]; a_slug text[]; a_rel boolean[]; a_cold boolean[]; a_score double precision[];
  a_route text[]; a_label text[]; a_sens text[]; a_sig text[];
  a_used boolean[];
  n integer;
  v_cc jsonb := '{}';
  v_tc jsonb := '{}';
  v_pos integer;
  v_pass integer;
  v_mode text;
  v_modes text[];
  v_best integer;
  v_best_eff double precision;
  v_eff double precision;
  v_ccount integer;
  v_tcount integer;
  i integer;
  o_id uuid[] := '{}'; o_mode text[] := '{}';
begin
  if c is null then
    return;
  end if;
  v_topic_cap := greatest(pg_catalog.floor((c ->> 'topic_cap_share')::numeric * v_limit)::integer, 1);
  v_engaged := array(select sv.post_id from social.saves sv where sv.member_id = p_member
                     union select cm.post_id from social.comments cm where cm.author_id = p_member and cm.deleted_at is null
                     union select rf.post_id from social.repost_firsts rf where rf.reposter_id = p_member
                     union select r.post_id from social.reposts r where r.reposter_id = p_member);
  v_persp := coalesce((select s.perspectives from discover.member_settings s where s.member_id = p_member), '{}');

  with
  t as (
    select x.key, x.kind, x.route, x.w, x.dim, x.sens, x.label
    from pg_catalog.jsonb_to_recordset(coalesce(p_targets, '[]'::jsonb)) as x(key text, kind text, route text, w numeric, dim text, sens text, label text)
  ),
  base as (
    select s.id, s.author_id, s.created_at, s.topic, tp.label as topic_label
    from social.posts s
    join social.visible_members vm on vm.id = s.author_id
    left join social.topics tp on tp.slug = s.topic
    where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
      and s.author_id <> p_member
      and s.created_at > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'max_age_days')::integer)
      and not (s.id = any (v_engaged))
      and not exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = p_member and mu.creator_id = s.author_id)
  ),
  -- A post with no legacy topic takes part through its creator subject (20270117000000); a post with neither takes part
  -- as exploration under the empty key '' (D7, 20270118100000): never relevant, one shared topic cap.
  csub as (
    select cs.* from discover.creator_subjects(array(select base.id from base where base.topic is null), v_ver) cs
  ),
  cand as (
    select base.id, base.author_id, base.created_at, coalesce(base.topic, csub.node_id, '') as topic,
           coalesce(base.topic_label, csub.label) as topic_label
    from base left join csub on csub.post_id = base.id
  ),
  lab as (
    select l.* from discover.post_labels(array(select cand.id from cand), v_ver) l
  ),
  keys as (
    select cand.id as post_id, discover.interest_key(cand.topic, v_ver) as key, 'interest' as kind from cand
    union
    select lab.post_id, lab.node_id, 'topic' from lab where lab.facet = 'topic'
    union
    select lab.post_id, lab.parent_key, 'interest' from lab where lab.facet = 'topic' and lab.parent_key is not null
    union
    select lab.post_id, lab.node_id, 'interest' from lab where lab.facet = 'interest'
  ),
  anchored as (
    select distinct k.post_id, t.dim from keys k join t on t.route = 'context' and t.key = k.key and t.kind = k.kind
  ),
  m as (
    select k.post_id, t.route, t.w, t.key, t.kind, t.sens, t.label
    from keys k join t on t.key = k.key and t.kind = k.kind and t.route <> 'context' and t.w > 0
    where t.route <> 'capability'
       or exists (select 1 from anchored a where a.post_id = k.post_id and a.dim = t.dim)
  ),
  per_route as (
    select m.post_id, m.route, max(m.w) as w from m group by m.post_id, m.route
  ),
  rel as (
    select pr.post_id, least(sum(pr.w), (c ->> 'relevance_cap')::numeric) as rel,
           pg_catalog.array_agg(pr.route order by pr.route) as routes
    from per_route pr group by pr.post_id
  ),
  -- The match the explanation names: the highest weight, then route precedence.
  best as (
    select distinct on (m.post_id) m.post_id, m.route, m.label, m.sens
    from m
    order by m.post_id, m.w desc,
             pg_catalog.array_position(array['declared_interest', 'aspiration', 'dimension', 'dimension_interest', 'capability', 'behavioural'], m.route),
             m.key
  ),
  subj as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join social.creator_subjects cs on cs.user_id = cand.author_id and cs.node_id = m.key
    where v_subjects_on
      and (not v_public_only
           or exists (select 1 from social.creator_profile_settings st where st.user_id = cand.author_id and st.subjects_public))
  ),
  obs as (
    select o.* from discover.creator_observed_topics(array(select distinct cand.author_id from cand), v_ver,
                                                     (c ->> 'observed_min_posts')::integer) o
  ),
  obsm as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join obs o on o.creator_id = cand.author_id
              and ((m.kind = 'topic' and o.node_id = m.key) or (m.kind = 'interest' and o.parent_key = m.key))
  ),
  persp as (
    select distinct lab.post_id from lab where lab.facet = 'perspective' and lab.node_id = any (v_persp)
  ),
  cold as (
    select a.author_id,
           (min(p.created_at) > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'cold_start_days')::integer)
            or count(*) filter (where p.created_at > pg_catalog.now() - interval '30 days') <= (c ->> 'cold_start_max_posts')::integer) as is_cold
    from (select distinct cand.author_id from cand) a
    join social.posts p on p.author_id = a.author_id and p.deleted_at is null
    group by a.author_id
  ),
  scored as (
    select cand.id, cand.author_id, cand.topic, cand.created_at, cand.topic_label,
           coalesce(rel.rel, 0) > 0 as is_rel,
           coalesce(cold.is_cold, false) as is_cold,
           rel.routes,
           b.route, b.label, b.sens,
           subj.post_id is not null as has_subj, obsm.post_id is not null as has_obs, persp.post_id is not null as has_persp,
           v_floor + (1 - v_floor) * pg_catalog.power(2::double precision,
             - (extract(epoch from (pg_catalog.now() - cand.created_at)) / 3600.0) / v_half) as fresh,
           coalesce(rel.rel, 0)::double precision as relevance
    from cand
    left join rel on rel.post_id = cand.id
    left join best b on b.post_id = cand.id
    left join subj on subj.post_id = cand.id
    left join obsm on obsm.post_id = cand.id
    left join persp on persp.post_id = cand.id
    left join cold on cold.author_id = cand.author_id
  ),
  final as (
    select s.*,
           case when s.is_rel
                then (s.relevance
                      + case when s.has_subj then (c ->> 'w_creator_subject')::double precision else 0 end
                      + case when s.has_obs then (c ->> 'w_creator_observed')::double precision else 0 end
                      + case when s.has_persp then (c ->> 'w_perspective')::double precision else 0 end) * s.fresh
                else (c ->> 'w_explore')::double precision * s.fresh end as score
    from scored s
  ),
  pool as (
    select f.* from final f
    order by f.is_rel desc, f.score desc, pg_catalog.md5(f.author_id::text || v_day), f.created_at desc, f.id
    limit (c ->> 'candidate_pool')::integer
  )
  select pg_catalog.array_agg(p.id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.author_id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.topic order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_rel order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_cold order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.score order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.route, 'explore') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.label, p.topic_label) order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.sens, 'standard') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(pg_catalog.array_to_string(
           coalesce(p.routes, '{}'::text[])
           || case when p.has_subj then array['creator_subject'] else '{}'::text[] end
           || case when p.has_obs then array['creator_observed'] else '{}'::text[] end
           || case when p.has_persp then array['perspective'] else '{}'::text[] end
           || case when p.is_cold then array['cold_start'] else '{}'::text[] end
           || case when not p.is_rel then array['explore'] else '{}'::text[] end, ',')
           order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id)
    into a_id, a_auth, a_slug, a_rel, a_cold, a_score, a_route, a_label, a_sens, a_sig
  from pool p;

  n := coalesce(pg_catalog.cardinality(a_id), 0);
  if n = 0 then
    return;
  end if;
  a_used := pg_catalog.array_fill(false, array[n]);

  for v_pos in 1 .. v_limit loop
    v_modes := case
      when v_explore_every > 0 and v_pos % v_explore_every = 0 then array['explore', 'relevant']
      when v_cold_every > 0 and v_pos % v_cold_every = 0 then array['cold_relevant', 'cold_explore', 'relevant', 'explore']
      else array['relevant', 'explore'] end;
    v_best := null;
    -- Pass 1 keeps the topic cap; pass 2 (only when nothing fits) defers it, never emptying a page.
    for v_pass in 1 .. 2 loop
      foreach v_mode in array v_modes loop
        v_best_eff := -1;
        for i in 1 .. n loop
          continue when a_used[i];
          continue when (v_mode in ('relevant', 'cold_relevant') and not a_rel[i])
                     or (v_mode in ('explore', 'cold_explore') and a_rel[i])
                     or (v_mode like 'cold%' and not a_cold[i]);
          v_ccount := coalesce((v_cc ->> a_auth[i]::text)::integer, 0);
          continue when v_ccount >= v_max_creator;
          v_tcount := coalesce((v_tc ->> a_slug[i])::integer, 0);
          continue when v_pass = 1 and v_tcount >= v_topic_cap;
          v_eff := a_score[i] * pg_catalog.power(v_cf, v_ccount) * pg_catalog.power(v_tf, v_tcount);
          -- Strictly greater: on a tie the earlier post (rotation, newest, id) keeps its place.
          if v_eff > v_best_eff then
            v_best := i;
            v_best_eff := v_eff;
          end if;
        end loop;
        exit when v_best is not null;
      end loop;
      exit when v_best is not null;
    end loop;
    exit when v_best is null;
    a_used[v_best] := true;
    v_cc := v_cc || pg_catalog.jsonb_build_object(a_auth[v_best]::text, coalesce((v_cc ->> a_auth[v_best]::text)::integer, 0) + 1);
    v_tc := v_tc || pg_catalog.jsonb_build_object(a_slug[v_best], coalesce((v_tc ->> a_slug[v_best])::integer, 0) + 1);
    o_id := o_id || a_id[v_best];
    o_mode := o_mode || v_mode;
  end loop;

  return query
  select x.pid, x.ord::integer,
         case when a_rel[x.idx] then 1 else 2 end,
         case when x.mode like 'cold%' and a_cold[x.idx] then 'cold_start'
              when a_rel[x.idx] then a_route[x.idx] else 'explore' end,
         a_cold[x.idx], a_label[x.idx], a_sens[x.idx],
         pg_catalog.string_to_array(a_sig[x.idx], ','),
         a_score[x.idx]
  from (
    select u.pid, u.ord, u.mode, pg_catalog.array_position(a_id, u.pid) as idx
    from unnest(o_id, o_mode) with ordinality as u(pid, mode, ord)
  ) x
  order by x.ord;
end;
$$;

create or replace function public.app_search_posts(p_query text, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_query text := pg_catalog.btrim(coalesce(p_query, ''));
  v_ts tsquery;
begin
  if pg_catalog.char_length(v_query) < 2 or pg_catalog.char_length(v_query) > 100 then
    raise exception 'invalid_query' using errcode = 'P0001';
  end if;
  v_ts := pg_catalog.plainto_tsquery('simple'::regconfig, v_query);
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         s.topic, t.label
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  left join social.topics t on t.slug = s.topic
  where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    and (
      (v_ts::text <> '' and pg_catalog.to_tsvector('simple'::regconfig, s.body) @@ v_ts)
      or (t.label is not null and pg_catalog.strpos(pg_catalog.lower(t.label), pg_catalog.lower(v_query)) > 0)
    )
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

create or replace function public.app_search_all(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_query text := pg_catalog.btrim(coalesce(p_query, ''));
  v_low text;
  v_ts tsquery;
  v_ver bigint;
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if pg_catalog.char_length(v_query) < 2 or pg_catalog.char_length(v_query) > 100 then
    raise exception 'invalid_query' using errcode = 'P0001';
  end if;
  v_low := pg_catalog.lower(v_query);
  v_ts := pg_catalog.plainto_tsquery('simple'::regconfig, v_query);
  v_ver := taxonomy.active_version();
  return pg_catalog.jsonb_build_object(
    'creators', coalesce((
      select pg_catalog.jsonb_agg(c.j order by c.exact desc, c.name)
      from (select pg_catalog.jsonb_build_object(
                     'id', p.id, 'username', p.username, 'display_name', p.display_name,
                     'followed_by_me', exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id),
                     'in_my_clique', exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = p.id and m.removed_at is null)) as j,
                   (pg_catalog.lower(p.username) = v_low or pg_catalog.lower(p.display_name) = v_low) as exact,
                   pg_catalog.lower(p.display_name) as name
            from social.visible_members p
            where p.id <> v_uid
              and (pg_catalog.strpos(pg_catalog.lower(p.username), v_low) > 0 or pg_catalog.strpos(pg_catalog.lower(p.display_name), v_low) > 0)
            order by 2 desc, 3
            limit 10) c), '[]'::jsonb),
    'topics', coalesce((
      select pg_catalog.jsonb_agg(t.j order by t.rank, t.sort)
      from (select pg_catalog.jsonb_build_object(
                     'id', n.id, 'kind', n.kind, 'label', coalesce(n.member_label, n.label),
                     'interest', coalesce(par.id, n.id), 'interest_label', coalesce(par.member_label, par.label, n.member_label, n.label)) as j,
                   case when pg_catalog.strpos(pg_catalog.lower(coalesce(n.member_label, n.label)), v_low) > 0 then 0 else 1 end as rank,
                   (case when n.kind = 'interest' then 0 else 1 end) * 100000 + coalesce(par.sort_order, n.sort_order) * 1000 + n.sort_order as sort
            from taxonomy.nodes n
            left join taxonomy.nodes par on par.version_id = n.version_id and par.id = n.parent_id
            where v_ver is not null and n.version_id = v_ver
              and ((n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id))
                   or (n.kind = 'topic' and n.status = 'active' and taxonomy.selectable_subject(v_ver, n.parent_id)
                       and coalesce(n.attributes ->> 'commercial', 'false') = 'false'))
              and (pg_catalog.strpos(pg_catalog.lower(coalesce(n.member_label, n.label)), v_low) > 0
                   or pg_catalog.strpos(pg_catalog.lower(n.label), v_low) > 0
                   or exists (select 1 from unnest(n.synonyms) y where pg_catalog.strpos(pg_catalog.lower(y), v_low) > 0))
            order by 2, 3
            limit 8) t), '[]'::jsonb),
    'posts', coalesce((
      select pg_catalog.jsonb_agg(r.j order by r.created_at desc, r.id desc)
      from (select s.id, s.created_at,
                   pg_catalog.jsonb_build_object(
                     'id', s.id, 'author_id', s.author_id, 'author_username', p.username, 'author_display_name', p.display_name,
                     'body', s.body, 'created_at', s.created_at,
                     'like_count', (select count(*) from social.likes l where l.post_id = s.id),
                     'comment_count', (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
                     'liked_by_me', exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
                     'author_in_my_clique', exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
                     'is_mine', s.author_id = v_uid,
                     'media', social.post_media_json(s.id),
                     'topic', s.topic, 'topic_label', lt.label) as j
            from social.posts s
            join social.visible_members p on p.id = s.author_id
            left join social.topics lt on lt.slug = s.topic
            where s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.hidden_at is null
              and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
              and ((v_ts::text <> '' and pg_catalog.to_tsvector('simple'::regconfig, s.body) @@ v_ts)
                   or (lt.label is not null and pg_catalog.strpos(pg_catalog.lower(lt.label), v_low) > 0))
            order by s.created_at desc, s.id desc
            limit 20) r), '[]'::jsonb));
end;
$$;

create or replace function public.app_member_shares_page(p_member uuid, p_before timestamptz default null, p_limit integer default 20)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, shared_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- Your own Reposts always. Another member's only while the profile_reposts switch is on, and only when
  -- they are visible to you (no block either way, not suspended) and their profile is not hidden.
  if p_member is null
     or (p_member <> v_uid
         and not (ops.feature_on('profile_reposts')
                  and exists (select 1 from social.visible_members vm where vm.id = p_member)
                  and not exists (select 1 from social.profile_details d where d.user_id = p_member and d.hidden_at is not null))) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select pg_catalog.count(*) from social.likes l where l.post_id = s.id),
         (select pg_catalog.count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         s.topic,
         r.created_at
  from social.reposts r
  join social.posts s on s.id = r.post_id
  join social.visible_members p on p.id = s.author_id
  where r.reposter_id = p_member
    and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
    and (p_before is null or r.created_at < p_before)
  order by r.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Profiles: another member sees listable posts and counts; the member sees all of their own.

create or replace function public.app_member_posts_page(
  p_member uuid, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.deleted_at is null and (s.author_id = v_uid or ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)))
    and s.author_id = p_member
    and (p_before_at is null or (s.created_at, s.id) < (p_before_at, p_before_id))
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_member_posts(p_member uuid, p_before timestamptz default null, p_limit integer default 20)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.deleted_at is null and (s.author_id = v_uid or ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)))
    and s.author_id = p_member
    and (p_before is null or s.created_at < p_before)
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_member_posts_kind_page(
  p_member uuid, p_kind text, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('profile_reactions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('originals', 'reactions') or p_member is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.deleted_at is null and (s.author_id = v_uid or ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)))
    and s.author_id = p_member
    and (exists (select 1 from social.reactions x where x.post_id = s.id)) = (p_kind = 'reactions')
    and (p_before_at is null or (s.created_at, s.id) < (p_before_at, p_before_id))
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;

create or replace function public.app_member_post_counts(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('profile_reactions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if v_uid is null or p_member is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.visible_members v where v.id = p_member) then
    return pg_catalog.jsonb_build_object('originals', 0, 'reactions', 0, 'reposts', 0);
  end if;
  return pg_catalog.jsonb_build_object(
    'originals', (select pg_catalog.count(*) from social.posts s
                  where s.author_id = p_member and s.deleted_at is null and (p_member = v_uid or ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)))
                    and not exists (select 1 from social.reactions x where x.post_id = s.id)),
    'reactions', (select pg_catalog.count(*) from social.posts s
                  join social.reactions x on x.post_id = s.id
                  where s.author_id = p_member and s.deleted_at is null and (p_member = v_uid or ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)))),
    'reposts', (select pg_catalog.count(*) from social.reposts r
                join social.posts s on s.id = r.post_id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
                join social.visible_members a on a.id = s.author_id
                where r.reposter_id = p_member));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Creator recommendations: creators with a live photo or video post (a search by name finds everyone).

create or replace function public.app_suggested_creators(p_limit integer default 10)
returns table (
  id uuid, username text, display_name text, identity text, bio text, follow_reason text,
  topics text[], shared_topics integer, post_count bigint, follower_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  with c as (
    select p.id, p.username, p.display_name, d.identity, d.bio, d.follow_reason, d.hidden_at,
           (select array_agg(ct.topic order by t.sort_order) from social.creator_topics ct
            join social.topics t on t.slug = ct.topic and t.active where ct.user_id = p.id) as posting,
           (select array_agg(m.topic order by t.sort_order) from social.member_topics m
            join social.topics t on t.slug = m.topic and t.active where m.user_id = p.id) as interests,
           (select count(*) from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))) as posts,
           (select max(s.created_at) from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))) as last_post
    from social.visible_members p
    left join social.profile_details d on d.user_id = p.id
    where p.id <> v_uid
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id)
  )
  select c.id, c.username, c.display_name,
         case when c.hidden_at is null then c.identity end,
         case when c.hidden_at is null then c.bio end,
         case when c.hidden_at is null then c.follow_reason end,
         case when c.hidden_at is null then coalesce(c.posting, c.interests, '{}') else '{}'::text[] end,
         case when c.hidden_at is null then
           (select count(*)::integer from unnest(coalesce(c.posting, c.interests, '{}')) x
            where exists (select 1 from social.member_topics mine where mine.user_id = v_uid and mine.topic = x))
         else 0 end as shared,
         c.posts,
         (select count(*) from social.follows f where f.creator_id = c.id)
  from c
  where ((c.posting is not null and c.hidden_at is null) or c.posts > 0)
    -- SP-PRODUCT-007 (20270130500000): with visual_first on, only creators with a live photo or video post.
    and (c.posts > 0 or not ops.feature_on('visual_first'))
  order by shared desc,
           (c.posting is not null and c.hidden_at is null) desc,
           (c.hidden_at is null and c.follow_reason is not null) desc,
           c.last_post desc nulls last,
           c.username
  limit least(greatest(coalesce(p_limit, 10), 1), 20);
end;
$$;

create or replace function public.app_discover_people(p_query text default null, p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, identity text, bio text, follow_reason text,
  topics text[], shared_topics integer, post_count bigint, follower_count bigint,
  followed_by_me boolean, in_my_clique boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := nullif(lower(pg_catalog.btrim(coalesce(p_query, ''))), '');
  v_topic text := nullif(lower(pg_catalog.btrim(coalesce(p_topic, ''))), '');
  -- The search, lower case, without "&", "and" or punctuation.
  v_norm text := pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(coalesce(p_query, '')), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g'));
  v_topics text[];
begin
  -- The approved topics the search names (none under two letters).
  v_topics := case when pg_catalog.char_length(v_norm) < 2 then '{}'::text[] else
    (select coalesce(array_agg(t.slug), '{}')
     from social.topics t
     cross join lateral (select pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(t.label), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g')) as label) l
     where t.active
       and (pg_catalog.strpos(' ' || l.label, ' ' || v_norm) > 0
            or t.slug = v_norm
            or exists (select 1 from pg_catalog.regexp_split_to_table(v_norm, ' ') w
                       where pg_catalog.char_length(w) >= 3
                         and w <> all (array['and', 'the', 'for', 'with', 'about', 'from', 'into', 'post', 'posts', 'people', 'topic', 'topics'])
                         and (w = t.slug
                              or exists (select 1 from pg_catalog.regexp_split_to_table(l.label, ' ') lw
                                         where pg_catalog.starts_with(lw, w)
                                            or (pg_catalog.char_length(lw) >= 4 and pg_catalog.starts_with(w, lw)))))))
  end;
  return query
  select p.id, p.username, p.display_name,
         case when d.hidden_at is null then d.identity end,
         case when d.hidden_at is null then d.bio end,
         case when d.hidden_at is null then d.follow_reason end,
         case when d.hidden_at is null then
           coalesce((select array_agg(m.topic order by t.sort_order)
                     from social.member_topics m join social.topics t on t.slug = m.topic
                     where m.user_id = p.id and t.active), '{}')
         else '{}'::text[] end,
         case when d.hidden_at is null then
           (select count(*)::integer from social.member_topics m
            join social.member_topics mine on mine.topic = m.topic and mine.user_id = v_uid
            join social.topics t on t.slug = m.topic and t.active
            where m.user_id = p.id)
         else 0 end as shared,
         (select count(*) from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))),
         (select count(*) from social.follows f where f.creator_id = p.id),
         exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id),
         exists (select 1 from social.clique_members c where c.fan_id = v_uid and c.creator_id = p.id and c.removed_at is null)
  from social.visible_members p
  left join social.profile_details d on d.user_id = p.id
  where p.id <> v_uid
    -- SP-PRODUCT-007 (20270130500000): with visual_first on, the list (not a search by name) holds only creators with a
    -- live photo or video post; every creator stays findable by name and reachable by their profile.
    and (v_q is not null or not ops.feature_on('visual_first')
         or exists (select 1 from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))))
    and (v_q is null
         or pg_catalog.strpos(p.username, v_q) > 0
         or pg_catalog.strpos(lower(p.display_name), v_q) > 0
         -- What they have made public: a word of their bio or why follow (three letters at least).
         or (d.hidden_at is null and pg_catalog.char_length(v_norm) >= 3
             and (pg_catalog.strpos(' ' || pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(coalesce(d.bio, '')), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g'), ' ' || v_norm) > 0
                  or pg_catalog.strpos(' ' || pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(coalesce(d.follow_reason, '')), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g'), ' ' || v_norm) > 0))
         -- What they post about, when the search names it.
         or (d.hidden_at is null and exists (select 1 from social.creator_topics ct
                                             where ct.user_id = p.id and ct.topic = any (v_topics)))
         -- The topics of their own live posts.
         or exists (select 1 from social.posts s
                    where s.author_id = p.id and s.deleted_at is null and s.topic = any (v_topics) and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))))
    and (v_topic is null or (d.hidden_at is null and exists (
         select 1 from social.member_topics m join social.topics t on t.slug = m.topic and t.active
         where m.user_id = p.id and m.topic = v_topic)))
  order by (v_q is not null and (pg_catalog.strpos(p.username, v_q) > 0 or pg_catalog.strpos(lower(p.display_name), v_q) > 0)) desc,
           shared desc,
           (select max(s.created_at) from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))) desc nulls last,
           p.username
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

create or replace function public.app_discover(p_query text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, post_count bigint, follower_count bigint,
  followed_by_me boolean, in_my_clique boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := nullif(lower(pg_catalog.btrim(coalesce(p_query, ''))), '');
begin
  return query
  select p.id, p.username, p.display_name,
         (select count(*) from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))) as posts,
         (select count(*) from social.follows f where f.creator_id = p.id),
         exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = p.id and m.removed_at is null)
  from social.visible_members p
  where p.id <> v_uid
    -- SP-PRODUCT-007 (20270130500000): with visual_first on, the list (not a search by name) holds only creators with a
    -- live photo or video post; every creator stays findable by name and reachable by their profile.
    and (v_q is not null or not ops.feature_on('visual_first')
         or exists (select 1 from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))))
    and p.username is not null and p.display_name is not null
    and (v_q is null
         or pg_catalog.strpos(p.username, v_q) > 0
         or pg_catalog.strpos(lower(p.display_name), v_q) > 0)
  order by (select max(s.created_at) from social.posts s where s.author_id = p.id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))) desc nulls last,
           p.username
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

create or replace function public.app_discover_people_cards(p_query text default null, p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, statement text, statement_source text,
  posting_topics jsonb, reason text, followed_by_me boolean, in_my_clique boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint := taxonomy.active_version();
  v_subjects boolean := v_ver is not null and ops.feature_on('creator_profiles');
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_search boolean := nullif(pg_catalog.btrim(coalesce(p_query, '')), '') is not null;
  v_mine text[];
begin
  v_mine := array(select mt.topic from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
                  where mt.user_id = v_uid);
  return query
  with people as (
    select dp.id as member_id, dp.username as uname, dp.display_name as dname, dp.bio as pbio, dp.follow_reason as pwhy,
           dp.shared_topics as shared, dp.followed_by_me as following, dp.in_my_clique as clique, dp.ord
    -- Its post and follower counts are not read (the cards show neither).
    from public.app_discover_people(p_query, p_topic, 50)
         with ordinality as dp(id, username, display_name, identity, bio, follow_reason, topics, shared_topics, unused_a,
                               unused_b, followed_by_me, in_my_clique, ord)
  ),
  candidates as (
    -- 1. Public creator subjects.
    select pp.member_id, n.id as tid, n.label as tlabel, n.legacy_slug as tslug, 1 as prio, n.sort_order as tsort
    from people pp
    join social.creator_subjects cs on cs.user_id = pp.member_id and cs.kind = 'interest'
    join taxonomy.nodes n on n.version_id = v_ver and n.id = cs.node_id and n.kind = 'interest'
    where v_subjects
      and taxonomy.selectable_subject(v_ver, cs.node_id)
      and exists (select 1 from social.creator_profile_settings st where st.user_id = pp.member_id and st.subjects_public)
    union all
    -- 2. What they said they post about (the 17 legacy topics), named as the matching subject while subjects are on.
    select pp.member_id, coalesce(n.id, t.slug), coalesce(n.label, t.label), t.slug, 2, t.sort_order
    from people pp
    join social.creator_topics ct on ct.user_id = pp.member_id
    join social.topics t on t.slug = ct.topic and t.active
    left join social.profile_details d on d.user_id = pp.member_id
    left join taxonomy.nodes n on v_subjects and n.version_id = v_ver and n.kind = 'interest' and n.legacy_slug = t.slug
                               and n.status <> 'deprecated'
    where d.hidden_at is null
    union all
    -- 3. The topics of their own live posts of the last 90 days, most used first.
    select pp.member_id, coalesce(n.id, t.slug), coalesce(n.label, t.label), t.slug, 3, -count(*)::integer
    from people pp
    join social.posts s on s.author_id = pp.member_id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id))
                       and s.created_at > pg_catalog.now() - interval '90 days'
    join social.topics t on t.slug = s.topic and t.active
    left join taxonomy.nodes n on v_subjects and n.version_id = v_ver and n.kind = 'interest' and n.legacy_slug = t.slug
                               and n.status <> 'deprecated'
    group by pp.member_id, n.id, n.label, t.slug, t.label
  ),
  firsts as (
    select distinct on (c.member_id, c.tid) c.*
    from candidates c
    order by c.member_id, c.tid, c.prio, c.tsort
  ),
  numbered as (
    select f.*, pg_catalog.row_number() over (partition by f.member_id order by f.prio, f.tsort, f.tid) as pos
    from firsts f
  ),
  posting as (
    select x.member_id,
           pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.tid, 'label', x.tlabel, 'legacy_slug', x.tslug) order by x.pos) as topics,
           pg_catalog.bool_or(x.tslug = any (v_mine)) as matches
    from numbered x
    where x.pos <= 3
    group by x.member_id
  ),
  cards as (
    select pp.*, coalesce(po.topics, '[]'::jsonb) as topics,
           case when coalesce(po.matches, false) then 'matches_interests'
                when coalesce(pp.shared, 0) > 0 then 'shares_interests'
                else 'new_to_explore' end as why
    from people pp
    left join posting po on po.member_id = pp.member_id
  )
  select c.member_id, c.uname, c.dname,
         case when c.pwhy is not null and c.pwhy ~ '\S' then c.pwhy
              when c.pbio is not null and c.pbio ~ '\S' then c.pbio end,
         case when c.pwhy is not null and c.pwhy ~ '\S' then 'follow_reason'
              when c.pbio is not null and c.pbio ~ '\S' then 'bio' end,
         c.topics, c.why, c.following, c.clique
  from cards c
  order by case when v_search then 0
                else pg_catalog.array_position(array['matches_interests', 'shares_interests', 'new_to_explore'], c.why) end,
           c.ord
  limit v_limit;
end;
$$;
