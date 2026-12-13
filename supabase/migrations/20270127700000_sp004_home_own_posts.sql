-- SP-PRODUCT-004 v1.1, Phase 1 (Staging): the member's own posts in their Home feed. Founder development authorization
-- of Dec 13, 2026 and its correction of the same day: original posts and takes appear in the member's chronological
-- Home feed whatever the device, browser session or time since publishing. Held from member Production
-- (supabase/members-held-migrations.txt) until a separate release approval.
--
--   1. The switch, home_own_posts, created off. Off: Home is exactly as before (UX-43, never the member's own posts).
--   2. public.app_home_feed_page: with the switch on and the default list ('all'), also the member's own original posts
--      and takes, at their publishing time, ordered and paged with everything else on (activity_at, id). Each post
--      once: the member's posts come only from this branch (the others still leave them out). Their reposts are never
--      a source; Following and My Clique are unchanged; deleted, moderator-hidden and official posts are left out.
--   3. public.app_home_page: the member's own posts are never recorded as served nor counted in the suggestion share,
--      so the v1.3 Home measurement keeps measuring relationship rows only. Rows and order are app_home_feed_page's.
--   4. public.app_features: names home_own_posts.
--
-- Nothing here reads or writes points, rewards, views, balances, awards or ledgers. Viewing your own post earns
-- nothing: app_mark_viewed, reading sessions, video sessions, loyalty and takes each refuse the member's own posts.
--
-- Rollback: turn the switch off (Home is then exactly as before). Full removal:
-- scripts/db/staging-rollback-sp004-home-own-posts.sql.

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
  if not ('home_own_posts' = any (v_list)) then
    v_list := v_list || 'home_own_posts'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('home_own_posts', false) on conflict (feature) do nothing;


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
    'home_own_posts', ops.feature_on('home_own_posts'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Home's list.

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
    where s.deleted_at is null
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
      and s.deleted_at is null
      and (v_official is null or s.author_id <> v_official)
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
comment on function public.app_home_feed_page(text, timestamptz, uuid, integer) is 'Home (SP-UX-002 M4, 20261231700000): one row per original post, newest first, paged on (activity_at, id). Followed (or, with ''clique'', the Clique''s) posts at their publishing time, never moved by reposts; posts by creators the member does not follow, introduced by reposts of people the member follows (or the Clique) at the earliest first-ever repost among them, never moved again; up to two reposter names the member may see and the reposter count. No muted, blocked, suspended, hidden, deleted or official posts. Package A (20270126900000): reposts by members whose reposts the member muted introduce nothing. SP-PRODUCT-004 (20270127700000): with home_own_posts on, the default list also holds the member''s own original posts and takes at their publishing time (never their reposts, never in Following or My Clique); off, never the member''s own posts (UX-43).';

-- ---------------------------------------------------------------------------
-- 3. Home's measurement leaves the member's own posts out.

create or replace function public.app_home_page(p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20)
returns table (id uuid, author_id uuid, author_username text, author_display_name text, body text, created_at timestamptz,
               like_count bigint, comment_count bigint, liked_by_me boolean, author_in_my_clique boolean, is_mine boolean,
               media jsonb, activity_at timestamptz, reposted_by_id uuid, reposted_by_username text,
               reposted_by_display_name text, reposters jsonb, reposter_count integer,
               is_suggestion boolean, suggestion_reason text, suggestion_topic text, suggestion_label text, divider text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ux13_home_suggestions') then
    -- Exactly as 20270126100000: the feed page's rows and order, recorded while measurement is on.
    return query
    with page as materialized (
      select f.* from public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit) f
    ),
    rec as materialized (
      -- SP-PRODUCT-004: the member's own posts are not relationship rows; they are never recorded or counted.
      select ops.home_record(v_uid, array(select pg.id from page pg where not pg.is_mine)) as recorded,
             ops.home_mix_record(v_uid, p_filter, (select pg_catalog.count(*)::integer from page pg where not pg.is_mine), 0, 0) as mixed
    )
    select pg.id, pg.author_id, pg.author_username, pg.author_display_name, pg.body, pg.created_at,
           pg.like_count, pg.comment_count, pg.liked_by_me, pg.author_in_my_clique, pg.is_mine,
           pg.media, pg.activity_at, pg.reposted_by_id, pg.reposted_by_username,
           pg.reposted_by_display_name, pg.reposters, pg.reposter_count,
           null::boolean, null::text, null::text, null::text, null::text
    from page pg
    cross join rec
    order by pg.activity_at desc, pg.id desc;
    if not found then
      perform ops.home_record(v_uid, '{}'::uuid[]);
    end if;
    return;
  end if;

  return query
  with page as materialized (
    select f.*, pg_catalog.row_number() over (order by f.activity_at desc, f.id desc)::integer as rn
    from public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit) f
  ),
  -- Only relationship rows count as served (coverage); suggestions are not followed posts.
  -- SP-PRODUCT-004: nor are the member's own posts (never recorded or counted).
  rec as materialized (
    select ops.home_record(v_uid, array(select pg.id from page pg where not pg.is_mine)) as recorded
  ),
  sug as materialized (
    select s.* from ops.home_suggest(v_uid, p_filter, array(select pg.id from page pg order by pg.rn), p_limit, p_before_at,
                                     (select pg_catalog.min(pg.activity_at) from page pg)) s
  ),
  merged as materialized (
    select pg.id as post_id, false as sugg, pg.rn as k1, 0 as k2, 0 as k3 from page pg
    union all
    select s.s_post, true, s.s_after, 1, s.s_seq from sug s
  ),
  chk as materialized (
    select ops.home_coverage_check(v_uid,
                                   array(select pg.id from page pg order by pg.rn),
                                   array(select m.post_id from merged m where not m.sugg order by m.k1, m.k2, m.k3)) as ok
  ),
  -- Suggestion share (AC-10-2): the rows this page returns (no suggestion after a failed coverage check).
  mix as materialized (
    select ops.home_mix_record(v_uid, p_filter, (select pg_catalog.count(*)::integer from page pg where not pg.is_mine),
                               case when c.ok then (select pg_catalog.count(*)::integer from sug s where s.s_reason = 'interest') else 0 end,
                               case when c.ok then (select pg_catalog.count(*)::integer from sug s where s.s_reason = 'popular') else 0 end) as mixed
    from chk c
  )
  select coalesce(pg.id, sp.id), coalesce(pg.author_id, sp.author_id),
         case when m.sugg then pr.username else pg.author_username end,
         case when m.sugg then pr.display_name else pg.author_display_name end,
         coalesce(pg.body, sp.body), coalesce(pg.created_at, sp.created_at),
         case when m.sugg then (select pg_catalog.count(*) from social.likes l where l.post_id = sp.id) else pg.like_count end,
         case when m.sugg then (select pg_catalog.count(*) from social.comments c where c.post_id = sp.id and c.deleted_at is null) else pg.comment_count end,
         case when m.sugg then exists (select 1 from social.likes l where l.post_id = sp.id and l.user_id = v_uid) else pg.liked_by_me end,
         case when m.sugg then false else pg.author_in_my_clique end,
         case when m.sugg then false else pg.is_mine end,
         case when m.sugg then social.post_media_json(sp.id) else pg.media end,
         case when m.sugg then sp.created_at else pg.activity_at end,
         pg.reposted_by_id, pg.reposted_by_username, pg.reposted_by_display_name,
         case when m.sugg then '[]'::jsonb else pg.reposters end,
         case when m.sugg then 0 else pg.reposter_count end,
         m.sugg,
         s.s_reason, s.s_topic, s.s_label, s.s_divider
  from merged m
  cross join chk
  cross join rec
  cross join mix
  left join page pg on not m.sugg and pg.id = m.post_id
  left join sug s on m.sugg and s.s_post = m.post_id
  left join social.posts sp on m.sugg and sp.id = m.post_id
  left join public.profiles pr on m.sugg and pr.id = sp.author_id
  -- A failed coverage check (suggestions now suspended) still returns every relationship row.
  where not m.sugg or chk.ok
  order by m.k1, m.k2, m.k3;
  if not found then
    perform ops.home_record(v_uid, '{}'::uuid[]);
  end if;
end;
$$;
comment on function public.app_home_page(text, timestamptz, uuid, integer) is 'Home for the signed-in member: exactly the rows and order of app_home_feed_page, and, while measurement is on, a record of what was served (ids only) and that Home was loaded today (SP-UX-002 v1.3, 20270126100000). SP-UX-002 v1.3 S5 (20270126600000): while ux13_home_suggestions is on, labelled suggestions (is_suggestion, suggestion_reason interest or popular, suggestion_topic for Show fewer, suggestion_label, divider) are added between or after the relationship rows by ops.home_suggest, which never removes or moves one; every page is checked (ops.home_coverage_check) and any displacement suspends suggestions and returns the relationship rows only. Only relationship rows are recorded as served; the rows of each all-view page are counted for the suggestion share (ops.home_mix_record, AC-10-2). SP-PRODUCT-004 (20270127700000): the member''s own posts (home_own_posts) are returned but never recorded as served nor counted. Off: the five new columns are null and everything else is as before.';
