-- SP-UX-001 December 23 baseline, work package M (docs/SP-UX-001.md, section 7;
-- register items UX-01, UX-03, UX-04, UX-06 and UX-11). One consolidated
-- migration, independent of the migrations held from member Production
-- (supabase/members-held-migrations.txt): it creates only new objects, reads
-- only tables that member Production already has, and replaces nothing.
--
--   1. Member milestones (UX-01, UX-03). social.member_milestones records, per
--      account, when the welcome was completed and when the tour was completed
--      or dismissed, so each shows once across devices and interrupted setup.
--      public.app_my_milestones() reads them; public.app_mark_milestone(kind)
--      records a kind the first time only. Members whose first-time setup is
--      finished (social.profile_details.onboarded_at) are backfilled as
--      welcomed.
--
--      Identity. The welcome shows before setup, so both functions accept a
--      signed-in member whose profile is still incomplete: they use
--      social.current_access() (signed in, active pilot membership, adult
--      confirmation), not social.current_member() (which also needs a
--      username and display name).
--
--      Policy acceptance (20261231300000). The two functions are NOT exempt:
--      each refuses with policies_not_accepted, exactly like
--      social.current_member(), while the member has a required document
--      version they haven't accepted (ops.policies_outstanding). A new member
--      accepts the required versions when registering (20261229000000), so the
--      welcome before setup is unaffected. Only an account that registered
--      before a newer required version AND never finished setup is refused
--      until it accepts; the app keeps its browser record as the fallback and
--      records the milestone after acceptance. Nothing about accepting or
--      leaving needs a milestone, so the exempt set stays the six functions of
--      20261231300000.
--
--   2. The Shared list (UX-04). public.app_member_shares_page(member, before,
--      limit): a member's shares with followers (social.reposts), newest
--      first, each the original post attributed to its creator; deleted and
--      hidden posts, blocked and suspended creators are left out, as in the
--      other profile readers. Undoing a share (app_unrepost) removes it. In
--      this baseline only the member may read their own list (the privacy
--      notice names it in its next version); anyone else is refused.
--
--      Share resurfacing (UX-04, D3). public.app_feed_resurfaced(limit): the
--      posts that resurface on the member's Home because someone they follow
--      shared them, each the original post (one card, original counts) with
--      the first followed sharer and how many other followed members shared
--      it. A new function, so public.app_feed_items_page (which the held
--      20261225000000 also replaces) is untouched; the app places these cards
--      in Home's "all" view by their resurfacing time, never in "My Clique".
--      For viewer V, post P by creator C, and S the FIRST share of P (by time)
--      by someone V currently follows, P resurfaces at S's time when:
--        * S is within 7 days of P's creation, and in the last 7 days;
--        * V had not saved, commented on or shared P before S;
--        * P is live (not deleted or hidden), C and S's sharer are visible to V
--          (no block either way, not suspended) and neither is muted by V;
--        * P isn't V's own post (V's own share is never S: V doesn't follow V).
--      It applies even when V follows C. Because S is always the first
--      followed share, a post resurfaces at most once and later shares only add
--      to the count: no state is kept. (If S's sharer is muted or blocked, the
--      post doesn't resurface: the rule never moves on to a later share.) While
--      the held official account exists (staging), its posts are left out, as
--      Home leaves them out; the check reads that table only where it exists.

--   3. Progressive Discovery (UX-11). public.app_discover_feed(topic, limit):
--      For you in tiers, with the eligibility, exclusions and daily fair
--      rotation of public.app_discover_content (20261204000000), which is
--      unchanged. Tier 1: in the member's interests. Tier 2 (only while tier 1
--      has fewer than 6 posts, and only without a chosen topic): outside their
--      interests, labelled. Ordering is the tier, then the rotation: never
--      engagement, counts or a score. Tier 3 (people) is the existing
--      public.app_discover_people. public.app_discover_empty_reason() gives
--      the real reason For you is empty or outside the member's interests only.
--
--   4. Aggregate post insights (UX-06, D5, D10: existing data only, no new
--      view counting). public.app_post_insights(post), for the post's author
--      only, and public.app_my_audience_summary(days) across the author's
--      posts: unique viewers (post views and opens, plus engagers who never
--      logged a view), engaged viewers (comments, saves, shares with followers
--      or outside Splitpost, completed videos), passive viewers, engagement
--      rate, and follower and Clique splits by status at the time of the view
--      (social.follow_events, social.clique_members history). Every figure is
--      suppressed below 5 unique viewers. No member id is ever returned.
--
-- Every new public function runs as its owner with an empty search path and
-- is callable by signed-in members only.

-- ---------------------------------------------------------------------------
-- 1. Member milestones

create table social.member_milestones (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  welcome_completed_at timestamptz,
  tour_completed_at    timestamptz,
  tour_dismissed_at    timestamptz
);
comment on table social.member_milestones is 'Per account, when the welcome was completed and the tour completed or dismissed (SP-UX-001 UX-01, UX-03; 20261231400000). Each is recorded the first time only. Private: reached only through app_my_milestones and app_mark_milestone.';
alter table social.member_milestones enable row level security;
revoke all on table social.member_milestones from public, anon, authenticated;

-- Existing members have seen the welcome: every account that finished
-- first-time setup.
insert into social.member_milestones (user_id, welcome_completed_at)
select d.user_id, d.onboarded_at
from social.profile_details d
join auth.users u on u.id = d.user_id
where d.onboarded_at is not null
on conflict (user_id) do nothing;

create function public.app_my_milestones()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Signed in, active membership, adult confirmation; the profile may be incomplete.
  v_uid uuid := social.current_access();
  v_m social.member_milestones%rowtype;
begin
  -- Like every ordinary member function: nothing until the required document versions are accepted.
  if ops.policies_outstanding(v_uid) then
    raise exception 'policies_not_accepted' using errcode = 'P0001',
      detail = 'Please accept the updated Splitpost terms and policies to continue.';
  end if;
  select * into v_m from social.member_milestones m where m.user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'welcome_completed_at', v_m.welcome_completed_at,
    'tour_completed_at', v_m.tour_completed_at,
    'tour_dismissed_at', v_m.tour_dismissed_at);
end;
$$;
comment on function public.app_my_milestones() is 'Members (profile may be incomplete): when the signed-in member completed the welcome and completed or dismissed the tour (20261231400000).';
revoke all on function public.app_my_milestones() from public, anon;
grant execute on function public.app_my_milestones() to authenticated;

create function public.app_mark_milestone(p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Signed in, active membership, adult confirmation; the profile may be incomplete.
  v_uid uuid := social.current_access();
begin
  if ops.policies_outstanding(v_uid) then
    raise exception 'policies_not_accepted' using errcode = 'P0001',
      detail = 'Please accept the updated Splitpost terms and policies to continue.';
  end if;
  if p_kind is null or p_kind not in ('welcome_completed', 'tour_completed', 'tour_dismissed') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.member_milestones (user_id) values (v_uid) on conflict (user_id) do nothing;
  -- The first time only: a replay never moves a recorded time.
  update social.member_milestones m
  set welcome_completed_at = case when p_kind = 'welcome_completed' then coalesce(m.welcome_completed_at, pg_catalog.now()) else m.welcome_completed_at end,
      tour_completed_at    = case when p_kind = 'tour_completed' then coalesce(m.tour_completed_at, pg_catalog.now()) else m.tour_completed_at end,
      tour_dismissed_at    = case when p_kind = 'tour_dismissed' then coalesce(m.tour_dismissed_at, pg_catalog.now()) else m.tour_dismissed_at end
  where m.user_id = v_uid;
  return public.app_my_milestones();
end;
$$;
comment on function public.app_mark_milestone(text) is 'Members (profile may be incomplete): records welcome_completed, tour_completed or tour_dismissed for the signed-in member, the first time only (20261231400000).';
revoke all on function public.app_mark_milestone(text) from public, anon;
grant execute on function public.app_mark_milestone(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The Shared list

create function public.app_member_shares_page(p_member uuid, p_before timestamptz default null, p_limit integer default 20)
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
  -- Baseline: the Shared tab shows only on your own profile until the privacy notice names it.
  if p_member is null or p_member <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         s.topic,
         r.created_at
  from social.reposts r
  join social.posts s on s.id = r.post_id
  join social.visible_members p on p.id = s.author_id
  where r.reposter_id = v_uid
    and s.deleted_at is null
    and (p_before is null or r.created_at < p_before)
  order by r.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_member_shares_page(uuid, timestamptz, integer) is 'The member''s own shares with followers, newest first, each the original post attributed to its creator; no deleted or hidden posts, blocked or suspended creators. Paged on the share time. Only the member themselves (20261231400000 baseline).';
revoke all on function public.app_member_shares_page(uuid, timestamptz, integer) from public, anon;
grant execute on function public.app_member_shares_page(uuid, timestamptz, integer) to authenticated;

create function public.app_feed_resurfaced(p_limit integer default 50)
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
    select r.post_id, r.reposter_id, r.created_at
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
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
  where s.deleted_at is null
    and s.author_id <> v_uid
    and (v_official is null or s.author_id <> v_official)
    and fs.created_at <= s.created_at + interval '7 days'
    and fs.created_at > pg_catalog.now() - interval '7 days'
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, fs.reposter_id))
    -- Not if the member had already engaged with the post before the share.
    and not exists (select 1 from social.saves sv where sv.member_id = v_uid and sv.post_id = s.id and sv.saved_at < fs.created_at)
    and not exists (select 1 from social.comments c where c.author_id = v_uid and c.post_id = s.id and c.created_at < fs.created_at)
    and not exists (select 1 from social.reposts mr where mr.reposter_id = v_uid and mr.post_id = s.id and mr.created_at < fs.created_at)
    and not exists (select 1 from social.shares sh where sh.member_id = v_uid and sh.post_id = s.id and sh.created_at < fs.created_at)
  order by fs.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;
comment on function public.app_feed_resurfaced(integer) is 'Home share resurfacing (UX-04, 20261231400000): posts the member''s followed members shared, each once at the first followed share, within 7 days of the post and in the last 7 days, unless the member engaged before; with the first sharer and the count of other followed sharers. Never the member''s own posts, muted or blocked creators or sharers, or hidden posts.';
revoke all on function public.app_feed_resurfaced(integer) from public, anon;
grant execute on function public.app_feed_resurfaced(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Progressive Discovery

create function public.app_discover_feed(p_topic text default null, p_limit integer default 30)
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
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  -- The eligibility of app_discover_content (20261204000000): live posts with a
  -- topic, under 30 days old, from visible members (no block either way, not
  -- suspended) the member doesn't follow or mute, never their own.
  with candidates as (
    select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
           case when p_topic is not null or not v_has_interests
                  or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = s.topic)
                then 1 else 2 end as t
    from social.posts s
    where s.deleted_at is null
      and s.topic is not null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and (p_topic is null or s.topic = p_topic)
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
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, tp.label,
         case
           when e.t = 2 then 'New on Splitpost, outside your interests: ' || tp.label
           when p_topic is not null then 'In ' || tp.label || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || tp.label
           else 'New in ' || tp.label || '. Choose interests to tailor this'
         end,
         e.t
  from chosen e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  join social.topics tp on tp.slug = s.topic
  -- Tier first; within a tier, every creator's newest post before anyone's
  -- second, creators in the daily rotation. Never engagement or a score.
  order by e.t, e.nth, pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_feed(text, integer) is 'Progressive For you (UX-11, 20261231400000): tier 1 in the member''s interests (or the chosen topic), then, while tier 1 has fewer than 6 posts and no topic is chosen, tier 2 outside their interests, labelled. Eligibility, exclusions and the daily fair rotation of app_discover_content; at most two per creator; no popularity signal.';
revoke all on function public.app_discover_feed(text, integer) from public, anon;
grant execute on function public.app_discover_feed(text, integer) to authenticated;

create function public.app_discover_empty_reason()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_others bigint;
  v_unfollowed bigint;
  v_recent bigint;
  v_recent_topic bigint;
  v_in_interests bigint;
begin
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  -- Other members the member may see (no block either way, not suspended), and those they don't follow.
  select count(*), count(*) filter (where not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = m.id))
    into v_others, v_unfollowed
  from social.visible_members m
  where m.id <> v_uid;
  -- Live posts under 30 days old from visible members they neither follow nor mute.
  select count(*),
         count(*) filter (where s.topic is not null),
         count(*) filter (where s.topic is not null
                            and (not v_has_interests
                                 or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = s.topic)))
    into v_recent, v_recent_topic, v_in_interests
  from social.posts s
  join social.visible_members m on m.id = s.author_id
  where s.deleted_at is null
    and s.author_id <> v_uid
    and s.created_at > pg_catalog.now() - interval '30 days'
    and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id);
  if v_recent_topic > 0 then
    -- For you has posts: say so only when none is in the member's interests.
    return case when v_in_interests = 0 then 'outside_interests_only' end;
  end if;
  if v_others > 0 and v_unfollowed = 0 then
    return 'follows_everyone';
  end if;
  if v_recent = 0 then
    return 'no_recent_posts';
  end if;
  return 'no_topics';
end;
$$;
comment on function public.app_discover_empty_reason() is 'Why For you is empty, from real counts (UX-11, 20261231400000): follows_everyone, no_recent_posts, no_topics; outside_interests_only when it has posts but none in the member''s interests; null otherwise.';
revoke all on function public.app_discover_empty_reason() from public, anon;
grant execute on function public.app_discover_empty_reason() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Aggregate post insights

-- The aggregate figures for a creator's posts. Each member counts once:
-- viewers are post views and opens; engaged members commented, saved, shared
-- (with followers or outside Splitpost) or completed the video, and are
-- counted as viewers even without a logged view. Follower and Clique status
-- are taken at the member's first view (their first engagement when no view
-- was logged). Nothing below 5 unique viewers. Never a member id.
create function social.audience_figures(p_author uuid, p_posts uuid[])
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with contact as (
    select v.viewer_id as member_id, v.viewed_at as at, false as engaged from social.post_views v where v.post_id = any (p_posts)
    union all
    select o.viewer_id, o.opened_at, false from social.post_opens o where o.post_id = any (p_posts)
    union all
    select c.author_id, c.created_at, true from social.comments c where c.post_id = any (p_posts) and c.deleted_at is null
    union all
    select sv.member_id, sv.saved_at, true from social.saves sv where sv.post_id = any (p_posts)
    union all
    select r.reposter_id, r.created_at, true from social.reposts r where r.post_id = any (p_posts)
    union all
    select h.member_id, h.created_at, true from social.shares h where h.post_id = any (p_posts)
    union all
    select vs.member_id, coalesce(vs.finished_at, vs.started_at), true from sim.video_sessions vs
    where vs.post_id = any (p_posts) and vs.outcome in ('recognized', 'pending_review', 'limit_reached')
  ),
  audience as (
    select x.member_id,
           pg_catalog.bool_or(x.engaged) as engaged,
           coalesce(min(x.at) filter (where not x.engaged), min(x.at)) as seen_at
    from contact x
    where x.member_id <> p_author
    group by x.member_id
  ),
  status as (
    select a.engaged,
           coalesce((select e.action = 'followed' from social.follow_events e
                     where e.follower_id = a.member_id and e.creator_id = p_author and e.occurred_at <= a.seen_at
                     order by e.occurred_at desc, e.id desc limit 1), false) as follower,
           exists (select 1 from social.clique_members m
                   where m.fan_id = a.member_id and m.creator_id = p_author
                     and m.added_at <= a.seen_at and (m.removed_at is null or m.removed_at > a.seen_at)) as clique
    from audience a
  ),
  totals as (
    select count(*) as unique_viewers,
           count(*) filter (where st.engaged) as engaged_viewers,
           count(*) filter (where st.follower) as follower_viewers,
           count(*) filter (where st.clique) as clique_viewers
    from status st
  )
  select case
           when t.unique_viewers < 5 then
             pg_catalog.jsonb_build_object('suppressed', true, 'threshold', 5,
               'unique_viewers', null, 'engaged_viewers', null, 'passive_viewers', null, 'engagement_rate', null,
               'follower_viewers', null, 'non_follower_viewers', null, 'clique_viewers', null, 'general_viewers', null)
           else
             pg_catalog.jsonb_build_object('suppressed', false, 'threshold', 5,
               'unique_viewers', t.unique_viewers,
               'engaged_viewers', t.engaged_viewers,
               'passive_viewers', greatest(t.unique_viewers - t.engaged_viewers, 0),
               'engagement_rate', round(t.engaged_viewers::numeric / t.unique_viewers, 4),
               'follower_viewers', t.follower_viewers,
               'non_follower_viewers', t.unique_viewers - t.follower_viewers,
               'clique_viewers', t.clique_viewers,
               'general_viewers', t.unique_viewers - t.clique_viewers)
         end
  from totals t;
$$;
comment on function social.audience_figures(uuid, uuid[]) is 'Aggregate viewer figures for a creator''s posts (20261231400000): unique, engaged and passive viewers, engagement rate, follower and Clique splits at view time; suppressed below 5 unique viewers; never a member id. Server use only.';
revoke all on function social.audience_figures(uuid, uuid[]) from public, anon, authenticated;

create function public.app_post_insights(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- The post's author only; anyone else (and a deleted or hidden post) is refused.
  if p_post is null or not exists (select 1 from social.posts s where s.id = p_post and s.author_id = v_uid and s.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return social.audience_figures(v_uid, array[p_post]);
end;
$$;
comment on function public.app_post_insights(uuid) is 'The author only: aggregate viewer figures for one of their live posts (UX-06, 20261231400000), suppressed below 5 unique viewers, never a member id.';
revoke all on function public.app_post_insights(uuid) from public, anon;
grant execute on function public.app_post_insights(uuid) to authenticated;

create function public.app_my_audience_summary(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 90);
  v_posts uuid[];
begin
  select coalesce(pg_catalog.array_agg(s.id), '{}') into v_posts
  from social.posts s
  where s.author_id = v_uid and s.deleted_at is null
    and s.created_at > pg_catalog.now() - pg_catalog.make_interval(days => v_days);
  return social.audience_figures(v_uid, v_posts)
         || pg_catalog.jsonb_build_object('days', v_days, 'posts', pg_catalog.cardinality(v_posts));
end;
$$;
comment on function public.app_my_audience_summary(integer) is 'The signed-in creator''s aggregate viewer figures across their live posts of the last p_days (1 to 90, default 30; UX-06, 20261231400000): each member counted once, status at their first view; suppressed below 5 unique viewers; never a member id.';
revoke all on function public.app_my_audience_summary(integer) from public, anon;
grant execute on function public.app_my_audience_summary(integer) to authenticated;
