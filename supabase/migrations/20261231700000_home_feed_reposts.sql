-- SP-UX-002 package B, migration M4: Home reposts, one card per original post,
-- and the visitor Reposts list behind its switch (docs/sp-ux-002/SP-UX-002.md
-- sections 3 and 6; home-reposts-assessment.md section 3; items UX-32, UX-40,
-- UX-33). One migration after 20261231600000 (M3), independent of the
-- migrations held from member Production (supabase/members-held-migrations.txt):
-- it widens the switch list, adds one switch (off), creates one member
-- function and replaces two functions that no held migration defines
-- (public.app_member_shares_page, 20261231400000, and public.app_features,
-- 20261217000000). public.app_feed_items_page is NOT replaced (the held
-- 20261225000000 replaces it); Home reads the new function instead. Read-only:
-- no point value, cap, award, ledger or settlement path is read or written.
--
--   1. public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit):
--      Home is relationships, newest first, one row per ORIGINAL post (the
--      original post's id is the card's id).
--        * Filters: 'all' (the default) and 'following' are the posts of the
--          people the member follows (the app puts unseen Clique posts first
--          on 'all', app_home_priority, as today); 'clique' is the Clique
--          creators' posts. Each also carries reposts (below) by the people it
--          covers: everyone followed, or the Clique.
--        * Never the member's own content (UX-43): no post they wrote, even
--          when someone they follow reposts it, and their own reposts are
--          never a source. Their posts stay on their Profile, in Insights and
--          at the post's own link.
--        * An original post by a followed creator is placed at its own
--          created_at: reposts never move or displace it, and every eligible
--          post by a followed (or, with 'clique', Clique) member appears
--          exactly once (the coverage commitment; the member's own posts are
--          left out by design, never a coverage gap).
--        * A post by a creator the member does not follow is introduced by
--          reposts of people the member follows (eligible reposters: visible
--          to the member, so no block either way and not suspended, profile
--          not hidden by moderation, not muted). It is placed at the EARLIEST
--          first-ever repost time (social.repost_firsts, append-only, 20261231500000)
--          among those reposters, undone reposts included, while at least one
--          of them still reposts it. Later reposts, undo and redo therefore
--          never move it; they only change its attribution. ('clique': at least
--          one Clique creator still reposts it; same position.)
--        * Attribution (reposted entries only): up to two eligible reposters
--          with an active repost, by earliest first repost (the same in every
--          filter, so the card reads the same), as reposters jsonb
--          [{id, username, display_name}], and how many eligible reposters
--          have an active repost (reposter_count), for "A reposted", "A and B
--          reposted", "A and 2 others reposted". reposted_by_* is the first
--          of them (the shape of app_feed_items_page).
--        * The rules of app_feed_items_page (20261202000000) otherwise: live
--          posts only (deleted_at is null also covers moderation hides), the
--          creator visible to the member (no block either way, not
--          suspended), muted creators left out, never the member's own
--          reposts. Official posts (the held 20261225000000) have their own
--          slot and are left out, read dynamically as in 20261231500000.
--        * Paged on (activity_at, id): one row per post, so the cursor is
--          stable and no post repeats across pages.
--   2. Visitor Reposts (UX-33): the `profile_reposts` switch, created OFF,
--      changed only by the founder through app_founder_set_switch (reason
--      recorded). public.app_member_shares_page: the member's own list as
--      before; another member's list only while the switch is on, the member
--      is visible to the caller (no block either way, not suspended) and
--      their profile is not hidden by moderation; otherwise not_found. Rows:
--      active reposts only (undo removes the row), the original post live and
--      by a creator visible to the caller; liked_by_me and the Clique flag are
--      the caller's.
--   3. public.app_features() gains `profile_reposts`, so the app shows the
--      Reposts tab on other members' profiles only while it is on, and
--      `follow_lists_public` (4).
--   4. Followers / Following lists (UX-44): public.app_member_follow_list. The
--      member's own lists always; another member's only while the
--      `follow_lists_public` switch (created OFF, founder only, reason
--      recorded; decision DD-09: who follows whom on someone else's profile
--      is a new disclosure that needs the notice line) is on, and only when
--      that member is visible to the caller with a profile not hidden.
--      Rows: members in social.visible_members (no block either way with the
--      caller, not suspended), profile not hidden by moderation, no block
--      either way with the list's owner; nothing when the caller and the
--      owner block each other. Name, username, when the follow began and
--      whether the caller follows them; no Clique, support or score field
--      (pictures come from the existing avatar read by id). Optional
--      case-insensitive search on username and display name; paged on the
--      follow time, at most 50 a page; members only.

-- ---------------------------------------------------------------------------
-- 1. The switch, off.

alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores', 'profile_covers', 'post_viewer_counts', 'profile_reposts', 'follow_lists_public'));
insert into ops.feature_switches (feature, enabled) values ('profile_reposts', false), ('follow_lists_public', false);

-- As 20261217000000 wrote it, plus profile_reposts.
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
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Home: one card per original post.

create function public.app_home_feed_page(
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
    where s.deleted_at is null
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and case when v_filter = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    union all
    -- Reposted: creators the member does not follow (never the member's own posts, UX-43), at the introduction time.
    select i.post_id, i.at, true
    from introduced i
    join social.posts s on s.id = i.post_id
    where i.active
      and (v_filter <> 'clique' or i.active_clique)
      and s.deleted_at is null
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
comment on function public.app_home_feed_page(text, timestamptz, uuid, integer) is 'Home (SP-UX-002 M4, 20261231700000): one row per original post, newest first, paged on (activity_at, id). Never the member''s own posts or reposts (UX-43). Followed (or, with ''clique'', the Clique''s) posts at their publishing time, never moved by reposts; posts by creators the member does not follow, introduced by reposts of people the member follows (or the Clique) at the earliest first-ever repost among them, never moved again; up to two reposter names the member may see and the reposter count. No muted, blocked, suspended, hidden, deleted or official posts.';
revoke all on function public.app_home_feed_page(text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.app_home_feed_page(text, timestamptz, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Reposts on a profile: the member's own always; another member's only while profile_reposts is on.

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
    and s.deleted_at is null
    and (p_before is null or r.created_at < p_before)
  order by r.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_member_shares_page(uuid, timestamptz, integer) is 'A member''s Reposts, newest first, each the original post attributed to its creator: active reposts only, no deleted or hidden posts, no creators blocked either way or suspended. Paged on the repost time. Your own always; another member''s only while the profile_reposts switch is on and they are visible to you with a profile not hidden (20261231400000; visitors, 20261231700000).';
revoke all on function public.app_member_shares_page(uuid, timestamptz, integer) from public, anon;
grant execute on function public.app_member_shares_page(uuid, timestamptz, integer) to authenticated;


-- ---------------------------------------------------------------------------
-- 4. Followers / Following (UX-44): your own lists always; another member's only while follow_lists_public is on.

create function public.app_member_follow_list(
  p_member uuid, p_kind text, p_query text default null, p_before timestamptz default null, p_limit integer default 30
)
returns table (id uuid, username text, display_name text, followed_at timestamptz, followed_by_me boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_query text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_query, '')));
begin
  if p_kind is null or p_kind not in ('followers', 'following') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  -- Your own lists always. Another member's only while the follow_lists_public switch is on.
  if p_member is null or (p_member <> v_uid and not ops.feature_on('follow_lists_public')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Nothing when you and the owner block each other, or the owner is suspended or their profile hidden.
  if p_member <> v_uid
     and (not exists (select 1 from social.visible_members vm where vm.id = p_member)
          or exists (select 1 from social.profile_details d where d.user_id = p_member and d.hidden_at is not null)) then
    return;
  end if;
  return query
  select vm.id, vm.username, vm.display_name, f.followed_at,
         exists (select 1 from social.follows m where m.follower_id = v_uid and m.creator_id = vm.id)
  from social.follows f
  join social.visible_members vm on vm.id = case when p_kind = 'followers' then f.follower_id else f.creator_id end
  where (case when p_kind = 'followers' then f.creator_id else f.follower_id end) = p_member
    and not exists (select 1 from social.profile_details d where d.user_id = vm.id and d.hidden_at is not null)
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = p_member and b.blocked_id = vm.id) or (b.blocker_id = vm.id and b.blocked_id = p_member))
    and (v_query = '' or pg_catalog.strpos(pg_catalog.lower(vm.username), v_query) > 0
         or pg_catalog.strpos(pg_catalog.lower(vm.display_name), v_query) > 0)
    and (p_before is null or f.followed_at < p_before)
  order by f.followed_at desc, vm.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_member_follow_list(uuid, text, text, timestamptz, integer) is 'Followers or Following of a member (UX-44, 20261231700000), newest follow first, paged on the follow time, at most 50 a page, optional case-insensitive search on username and display name. Your own lists always; another member''s only while the follow_lists_public switch is on, and nothing when you and they block each other or they are suspended or hidden. Rows: visible members (no block either way with you or with the owner, not suspended, profile not hidden), name, username, follow time and whether you follow them; no Clique, support or score fields.';
revoke all on function public.app_member_follow_list(uuid, text, text, timestamptz, integer) from public, anon;
grant execute on function public.app_member_follow_list(uuid, text, text, timestamptz, integer) to authenticated;
