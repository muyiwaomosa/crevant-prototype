-- READ ONLY. Explains, post by post, why a creator's posts do or don't appear
-- in a viewer's Discover (For you and Topics), using exactly the rules of
-- public.app_discover_content (20261204000000). Changes nothing.
--
-- Run it in the SQL Editor of the database being checked (staging) after
-- replacing the two usernames below. One row per post the creator has
-- published (newest first), or one row with no post if they have none.
--
-- Columns ending in _ok are true when that rule lets the post through.
-- in_topics: the post appears under its topic on Topics.
-- in_for_you: the post appears in For you (the topic must also be one of the
-- viewer's interests, when the viewer has chosen any).
-- Both also need the post to be among the creator's two newest eligible
-- posts (rank_for_creator <= 2), and For you shows at most 30 posts in all.

with params as (
  select 'VIEWER_USERNAME'::text as viewer, 'CREATOR_USERNAME'::text as creator
),
v as (
  select p.id, p.username from public.profiles p join params on lower(p.username) = lower(params.viewer)
),
c as (
  select p.id, p.username, p.display_name from public.profiles p join params on lower(p.username) = lower(params.creator)
),
viewer_interests as (
  select coalesce(array_agg(mt.topic order by mt.topic), '{}') as topics from social.member_topics mt where mt.user_id = (select id from v)
),
creator_state as (
  select
    c.id,
    (c.username is not null and c.display_name is not null) as profile_complete_ok,
    a.status as membership_status,
    a.expires_at as membership_expires_at,
    exists (select 1 from social.official_account o where o.user_id = c.id) as is_official,
    (a.status = 'active' and (a.expires_at is null or a.expires_at > now()))
      or exists (select 1 from social.official_account o where o.user_id = c.id) as membership_ok,
    not exists (select 1 from ops.enforcements e
                where e.member_id = c.id and e.level = 'suspension' and e.starts_at <= now()
                  and (e.ends_at is null or e.ends_at > now())
                  and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id)) as not_suspended_ok,
    not exists (select 1 from social.blocks b
                where (b.blocker_id = (select id from v) and b.blocked_id = c.id)
                   or (b.blocker_id = c.id and b.blocked_id = (select id from v))) as no_block_ok,
    not exists (select 1 from social.follows f where f.follower_id = (select id from v) and f.creator_id = c.id) as not_followed_ok,
    not exists (select 1 from social.mutes m where m.member_id = (select id from v) and m.creator_id = c.id) as not_muted_ok,
    (select coalesce(array_agg(ct.topic order by ct.topic), '{}') from social.creator_topics ct where ct.user_id = c.id) as creator_posts_about
  from c
  left join ops.member_access a on a.user_id = c.id
),
posts as (
  select s.*,
         row_number() over (order by (s.deleted_at is null and s.topic is not null and s.created_at > now() - interval '30 days') desc,
                                     s.created_at desc, s.id desc) as rank_for_creator
  from social.posts s where s.author_id = (select id from c)
)
select
  (select username from v) as viewer,
  (select id from v) is not null as viewer_found,
  vi.topics as viewer_interests,
  (select username from c) as creator,
  (select id from c) is not null as creator_found,
  cs.creator_posts_about,
  cs.membership_status, cs.membership_expires_at, cs.is_official,
  cs.profile_complete_ok, cs.membership_ok, cs.not_suspended_ok, cs.no_block_ok, cs.not_followed_ok, cs.not_muted_ok,
  s.id as post_id,
  s.created_at,
  round(extract(epoch from now() - s.created_at) / 86400.0, 1) as age_days,
  s.topic,
  left(s.body, 60) as body_start,
  (s.deleted_at is null) as live_ok,
  (s.topic is not null) as has_topic_ok,
  (s.created_at > now() - interval '30 days') as within_30_days_ok,
  (cardinality(vi.topics) = 0 or s.topic = any (vi.topics)) as interest_ok,
  s.rank_for_creator,
  (s.id is not null and s.deleted_at is null and s.topic is not null and s.created_at > now() - interval '30 days'
   and (select id from v) <> s.author_id
   and cs.profile_complete_ok and cs.membership_ok and cs.not_suspended_ok and cs.no_block_ok and cs.not_followed_ok and cs.not_muted_ok) as in_topics,
  (s.id is not null and s.deleted_at is null and s.topic is not null and s.created_at > now() - interval '30 days'
   and (select id from v) <> s.author_id
   and cs.profile_complete_ok and cs.membership_ok and cs.not_suspended_ok and cs.no_block_ok and cs.not_followed_ok and cs.not_muted_ok
   and (cardinality(vi.topics) = 0 or s.topic = any (vi.topics))) as in_for_you
from viewer_interests vi
left join creator_state cs on true
left join posts s on true
order by s.created_at desc nulls last;

-- Part 2 (run on its own, after Part 1). Calls the real
-- public.app_discover_content as the viewer, for For you and for each topic,
-- and counts the posts from the creator. Only this one statement's
-- transaction sees the viewer's identity; nothing is written.
with params as (
  select 'VIEWER_USERNAME'::text as viewer, 'CREATOR_USERNAME'::text as creator
),
who as materialized (
  select set_config('request.jwt.claims',
                    json_build_object('sub', (select p.id from public.profiles p join params on lower(p.username) = lower(params.viewer)), 'role', 'authenticated')::text,
                    true) as claims,
         (select p.username from public.profiles p join params on lower(p.username) = lower(params.creator)) as creator
),
surfaces as (
  select null::text as topic union all select t.slug from social.topics t where t.active
)
select coalesce('Topics: ' || s.topic, 'For you') as surface,
       count(d.id) as posts_shown,
       count(d.id) filter (where d.author_username = w.creator) as from_creator
from who w
cross join surfaces s
left join lateral public.app_discover_content(case when w.claims is not null then s.topic end, 50) d on true
group by s.topic
order by s.topic nulls first;
