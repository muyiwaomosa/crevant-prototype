-- The creator path and active points (founder, Jan 2, 2027: "yes, plan the first version without real money"; "I also want the
-- points to be active, creators earn points for the views their content gets ... Supporters earn points by adding them to
-- their clique and connecting and repeat visits"). Additive only; two switches of their own, both created OFF.
--
--   1. The switches creator_path and active_points, named by public.app_features (20270205000000's body plus the two names).
--      The founder sees the path before it is switched on. Active points count only while their switch is on AND the
--      documents that describe them are required (Rewards Rules 1.6, Privacy Notice 1.11), so the switch alone starts nothing.
--   2. sim.active_points: what was earned. Creators: 1 point for each person who sees one of their posts, the first time,
--      whether or not that person has them in their Clique. Supporters: 10 for adding a creator to their Clique (once ever for
--      each creator), 2 for a real comment on a post of someone in their Clique (once a post), 2 for coming back on another day
--      to new posts of someone in their Clique. Daily limits for each. A creator's rows say how many people, never who.
--   3. public.app_active_points: the member's own totals, small enough to ask for every few seconds while the app is open.
--   4. public.app_my_creator_path: the member's own steps and community, as totals ("fewer than 5" for small ones).
--
-- Simulated, like every Connection Point: no value, never redeemable, in no settlement, qualification, ranking or payout.
-- Existing points, Boost, limits and balances are not read for writing or changed. The source of a view is the existing first
-- view of a post (social.post_views); viewing sessions (sim.reading_*) are not read.
--
-- Rollback: first, switch both off (earning stops, points already earned stay). Full removal:
-- scripts/db/staging-rollback-creator-path.sql.

-- ---------------------------------------------------------------------------
-- 1. The switches.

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
  if not ('creator_path' = any (v_list)) then
    v_list := v_list || 'creator_path'::text;
  end if;
  if not ('active_points' = any (v_list)) then
    v_list := v_list || 'active_points'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('creator_path', false), ('active_points', false) on conflict (feature) do nothing;

create function ops.creator_path_open(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ops.feature_on('creator_path')
      or exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = p_member);
$$;
revoke all on function ops.creator_path_open(uuid) from public, anon, authenticated;

-- On only with the switch, once members have to accept the documents that describe it, and while rewards are not paused.
create function ops.active_points_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ops.feature_on('active_points')
     and not coalesce((select s.paused from sim.reward_settings s where s.id), false)
     and not coalesce((sim.loyalty_emergency_effective()).earning_paused, false)
     and (select pg_catalog.count(*) from ops.policy_requirements r
          cross join lateral pg_catalog.regexp_match(r.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
          where r.document in ('rewards', 'privacy')
            and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= case r.document when 'rewards' then 6 else 11 end))) = 2;
$$;
revoke all on function ops.active_points_on() from public, anon, authenticated;

-- The app's switch list: 20270205000000's body, plus creator_path and active_points.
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
    'comment_photos', ops.feature_on('comment_photos'))
    -- 20270131990000: phone notifications (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'push_notifications', ops.feature_on('push_notifications'))
    -- 20270201000000: test ads in the feed (created off; on only once Privacy Notice 1.8 is required).
    || pg_catalog.jsonb_build_object(
    'ad_test', ops.feature_on('ad_test'))
    -- 20270202000000: watch time and delivery measurement (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'video_measurement', ops.feature_on('video_measurement'))
    -- 20270205000000: test ads in videos (created off; shown only to members on Privacy Notice 1.9).
    || pg_catalog.jsonb_build_object(
    'ad_test_video', ops.feature_on('ad_test_video'))
    -- 20270207000000: the creator path (created off; the founder sees it first) and active points (created off; they count
    -- only once the Rewards Rules and Privacy Notice that describe them are required).
    || pg_catalog.jsonb_build_object(
    'creator_path', ops.creator_path_open(v_uid),
    'active_points', ops.active_points_on());
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Active points.

create table sim.active_points (
  id         bigint generated always as identity primary key,
  member_id  uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('view', 'clique', 'comment', 'return')),
  -- The day in Toronto, as everywhere else in points.
  day        date not null,
  -- Supporters: whose post, or whom they added. Creators: always empty, so a row never points to who viewed.
  creator_id uuid references auth.users (id) on delete set null,
  post_id    uuid references social.posts (id) on delete set null,
  -- Creators: how many people saw the post for the first time that day. Otherwise 1.
  times      integer not null default 1 check (times > 0),
  points     integer not null check (points > 0),
  created_at timestamptz not null default pg_catalog.now(),
  constraint active_points_no_viewer check (kind <> 'view' or creator_id is null)
);
comment on table sim.active_points is 'Active points (20270207000000): simulated Connection Points for the views a creator''s posts get and for a supporter''s Clique, comments and repeat visits. No value, never redeemable, in no settlement. A creator''s row counts people and never says who.';
create unique index active_points_view_once on sim.active_points (member_id, post_id, day) where kind = 'view';
create unique index active_points_clique_once on sim.active_points (member_id, creator_id) where kind = 'clique';
create unique index active_points_comment_once on sim.active_points (member_id, post_id) where kind = 'comment';
create unique index active_points_return_once on sim.active_points (member_id, creator_id, day) where kind = 'return';
create index active_points_by_member_day on sim.active_points (member_id, day);
create index active_points_by_creator on sim.active_points (creator_id) where creator_id is not null;
create index active_points_by_post on sim.active_points (post_id) where post_id is not null;
alter table sim.active_points enable row level security;
revoke all on table sim.active_points from public, anon, authenticated, service_role;

-- What each thing earns and the most in a day. One place to change; any change goes forward only, with new Rewards Rules.
create function sim.active_points_rules()
returns table (kind text, points integer, a_day integer)
language sql
immutable
set search_path = ''
as $$
  values ('view', 1, 500), ('clique', 10, 5), ('comment', 2, 10), ('return', 2, 10);
$$;
comment on function sim.active_points_rules() is 'Points each, and the most times a day. A creator also earns from at most 10 posts a day for the same person.';
revoke all on function sim.active_points_rules() from public, anon, authenticated;

create function sim.active_points_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (pg_catalog.now() at time zone 'America/Toronto')::date;
$$;
revoke all on function sim.active_points_today() from public, anon, authenticated;

-- One thing a supporter did. Nothing when it already counted or the day's limit is reached.
create function sim.active_points_supporter(p_member uuid, p_kind text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := sim.active_points_today();
  v_points integer;
  v_most integer;
begin
  select r.points, r.a_day into strict v_points, v_most from sim.active_points_rules() r where r.kind = p_kind and p_kind <> 'view';
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.active_points:' || p_member::text, 0));
  if (select pg_catalog.count(*) from sim.active_points a where a.member_id = p_member and a.day = v_day and a.kind = p_kind) >= v_most then
    return;
  end if;
  insert into sim.active_points (member_id, kind, day, creator_id, post_id, points)
  values (p_member, p_kind, v_day, p_creator, p_post, v_points)
  on conflict do nothing;
end;
$$;
revoke all on function sim.active_points_supporter(uuid, text, uuid, uuid) from public, anon, authenticated;

-- First views of posts: the creator's points, and the viewer's repeat visit. An error here never stops a view being kept.
create function sim.active_points_from_views()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_day date := sim.active_points_today();
  v_start timestamptz := (v_day::timestamp at time zone 'America/Toronto');
  v_points integer;
  v_most integer;
  v_room integer;
begin
  if not ops.active_points_on() then
    return null;
  end if;
  select x.points, x.a_day into strict v_points, v_most from sim.active_points_rules() x where x.kind = 'view';
  -- Always in the same order, so two batches never wait for each other.
  for r in
    select v.viewer_id, s.author_id, pg_catalog.array_agg(s.id order by s.id) as posts
    from seen v join social.posts s on s.id = v.post_id
    where s.author_id <> v.viewer_id and not social.is_official(s.author_id) and not social.is_official(v.viewer_id)
    group by s.author_id, v.viewer_id
    order by s.author_id, v.viewer_id
  loop
    if not ops.is_sample(r.author_id) then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.active_points.views:' || r.author_id::text, 0));
      v_room := least(
        -- The same person counts for at most 10 of a creator's posts a day.
        10 - (select pg_catalog.count(*) from social.post_views v join social.posts s on s.id = v.post_id
              where v.viewer_id = r.viewer_id and v.viewed_at >= v_start and s.author_id = r.author_id and v.post_id <> all (r.posts)),
        v_most - (select coalesce(pg_catalog.sum(a.times), 0) from sim.active_points a where a.member_id = r.author_id and a.day = v_day and a.kind = 'view'));
      if v_room > 0 then
        insert into sim.active_points as a (member_id, kind, day, post_id, points)
        select r.author_id, 'view', v_day, p, v_points from unnest(r.posts[1:v_room]) p
        on conflict (member_id, post_id, day) where kind = 'view'
        do update set times = a.times + 1, points = a.points + excluded.points;
      end if;
    end if;
  end loop;
  -- A supporter back on another day to something new from someone in their Clique (its own lock, taken after every creator's).
  for r in
    select distinct v.viewer_id, s.author_id
    from seen v join social.posts s on s.id = v.post_id
    join social.clique_members m on m.fan_id = v.viewer_id and m.creator_id = s.author_id and m.removed_at is null
    where s.author_id <> v.viewer_id and v.viewed_at >= v_start and not social.is_official(v.viewer_id)
      and exists (select 1 from social.post_views e join social.posts x on x.id = e.post_id
                  where e.viewer_id = v.viewer_id and x.author_id = s.author_id
                    and e.viewed_at >= v_start - interval '7 days' and e.viewed_at < v_start)
    order by 1, 2
  loop
    perform sim.active_points_supporter(r.viewer_id, 'return', r.author_id, null);
  end loop;
  return null;
exception when others then
  raise warning 'active points: views not counted (%)', sqlstate;
  return null;
end;
$$;
revoke all on function sim.active_points_from_views() from public, anon, authenticated;
create trigger active_points_views after insert on social.post_views
  referencing new table as seen for each statement execute function sim.active_points_from_views();

-- Adding a creator to the Clique: once ever for each creator, and never for someone who was in it before.
create function sim.active_points_from_clique()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not ops.active_points_on() or social.is_official(new.fan_id)
     or exists (select 1 from social.clique_members m where m.fan_id = new.fan_id and m.creator_id = new.creator_id and m.id <> new.id) then
    return null;
  end if;
  perform sim.active_points_supporter(new.fan_id, 'clique', new.creator_id, null);
  return null;
exception when others then
  raise warning 'active points: a Clique addition not counted (%)', sqlstate;
  return null;
end;
$$;
revoke all on function sim.active_points_from_clique() from public, anon, authenticated;
create trigger active_points_clique after insert on social.clique_members
  for each row execute function sim.active_points_from_clique();

-- Connecting: a real comment (20 characters or more, not one they already posted in the last 28 days) on a post of someone in
-- their Clique.
create function sim.active_points_from_comments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creator uuid;
begin
  if not ops.active_points_on() or not social.meaningful_comment(new.body) or social.is_official(new.author_id) then
    return null;
  end if;
  select s.author_id into v_creator
  from social.posts s
  join social.clique_members m on m.fan_id = new.author_id and m.creator_id = s.author_id and m.removed_at is null
  where s.id = new.post_id and s.author_id <> new.author_id;
  if v_creator is null
     or exists (select 1 from social.comments c
                where c.author_id = new.author_id and c.id <> new.id and c.created_at > pg_catalog.now() - interval '28 days'
                  and pg_catalog.lower(pg_catalog.btrim(c.body)) = pg_catalog.lower(pg_catalog.btrim(new.body))) then
    return null;
  end if;
  perform sim.active_points_supporter(new.author_id, 'comment', v_creator, new.post_id);
  return null;
exception when others then
  raise warning 'active points: a comment not counted (%)', sqlstate;
  return null;
end;
$$;
revoke all on function sim.active_points_from_comments() from public, anon, authenticated;
create trigger active_points_comments after insert on social.comments
  for each row execute function sim.active_points_from_comments();

-- ---------------------------------------------------------------------------
-- 3. The member's own active points.

create function public.app_active_points()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_day date := sim.active_points_today();
  v_on boolean := ops.active_points_on();
begin
  -- Points already earned stay counted when earning stops.
  if not v_on and not exists (select 1 from sim.active_points a where a.member_id = v_uid) then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  return (
    select pg_catalog.jsonb_build_object(
      'available', true, 'earning', v_on, 'simulated', true, 'redeemable', false,
      'total', coalesce(pg_catalog.sum(k.points), 0), 'today', coalesce(pg_catalog.sum(k.today), 0),
      'kinds', pg_catalog.jsonb_object_agg(r.kind, pg_catalog.jsonb_build_object(
                 'each', r.points, 'a_day', r.a_day, 'points', coalesce(k.points, 0), 'times', coalesce(k.times, 0),
                 'today', coalesce(k.today, 0), 'times_today', coalesce(k.times_today, 0))))
    from sim.active_points_rules() r
    left join (select a.kind, pg_catalog.sum(a.points) as points, pg_catalog.sum(a.times) as times,
                      pg_catalog.sum(a.points) filter (where a.day = v_day) as today, pg_catalog.sum(a.times) filter (where a.day = v_day) as times_today
               from sim.active_points a where a.member_id = v_uid group by a.kind) k on k.kind = r.kind);
end;
$$;
revoke all on function public.app_active_points() from public, anon;
grant execute on function public.app_active_points() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The member's own creator path.

create function public.app_my_creator_path()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_few integer := ops.follow_source_minimum();
  v_week timestamptz := ops.week_start(pg_catalog.now());
  v_weeks integer := 0;
  v_missed boolean := false;
  v_this_week integer;
  v_posted boolean;
  v_regulars integer;
  v_waiting integer;
  v_waiting_post uuid;
begin
  if not ops.creator_path_open(v_uid) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select pg_catalog.count(*) into v_this_week from social.posts s where s.author_id = v_uid and s.deleted_at is null and s.created_at >= v_week;

  -- Weeks in a row with a post, newest first, one missed week forgiven. This week counts once there is a post in it and is
  -- never a missed one.
  for i in 0..12 loop
    v_posted := exists (select 1 from social.posts s where s.author_id = v_uid and s.deleted_at is null
                        and s.created_at >= ops.week_start(pg_catalog.now(), -i) and s.created_at < ops.week_start(pg_catalog.now(), 1 - i));
    if v_posted then
      v_weeks := v_weeks + 1;
    elsif i > 0 then
      exit when v_missed;
      v_missed := true;
    end if;
  end loop;

  -- People who saw something new from this member in at least 3 of the last 4 weeks (this one included).
  select pg_catalog.count(*) into v_regulars from (
    select v.viewer_id
    from social.posts s join social.post_views v on v.post_id = s.id
    join social.visible_members p on p.id = v.viewer_id
    where s.author_id = v_uid and v.viewer_id <> v_uid and v.viewed_at >= ops.week_start(pg_catalog.now(), -3)
    group by v.viewer_id
    having pg_catalog.count(distinct ops.week_start(v.viewed_at)) >= 3) x;

  -- Comments of the last 28 days on this member's posts with no answer from them: no reply in the thread, no later comment.
  select pg_catalog.count(*), (pg_catalog.array_agg(w.post_id order by w.created_at desc))[1] into v_waiting, v_waiting_post from (
    select c.post_id, c.created_at
    from social.posts s join social.comments c on c.post_id = s.id
    join social.visible_members p on p.id = c.author_id
    where s.author_id = v_uid and s.deleted_at is null and c.deleted_at is null and c.author_id <> v_uid
      and c.created_at > pg_catalog.now() - interval '28 days'
      and not exists (select 1 from social.comment_moderation h where h.comment_id = c.id)
      and not exists (select 1 from social.comment_replies r where r.comment_id = c.id)
      and not exists (select 1 from social.comments a left join social.comment_replies r on r.comment_id = a.id
                      where a.post_id = c.post_id and a.author_id = v_uid and a.deleted_at is null and a.created_at >= c.created_at
                        and (r.comment_id is null or r.root_id = c.id or r.parent_id = c.id))) w;

  return pg_catalog.jsonb_build_object(
    'available', true,
    'few', v_few,
    'posts_this_week', v_this_week,
    'has_posted', exists (select 1 from social.posts s where s.author_id = v_uid and s.deleted_at is null),
    'weeks', least(v_weeks, 4), 'weeks_goal', 4,
    -- Small numbers stay "fewer than 5".
    'regulars', case when v_regulars >= v_few then v_regulars end, 'regulars_goal', 25,
    'supporters_goal', 10,
    'followers', (select pg_catalog.count(*) from social.follows f where f.creator_id = v_uid),
    'new_followers', (select pg_catalog.count(*) from social.follow_events e
                      where e.creator_id = v_uid and e.action = 'followed' and e.occurred_at > pg_catalog.now() - interval '7 days'),
    'clique', (select pg_catalog.count(*) from social.clique_members m where m.creator_id = v_uid and m.removed_at is null),
    'waiting', v_waiting, 'waiting_post', v_waiting_post);
end;
$$;
revoke all on function public.app_my_creator_path() from public, anon;
grant execute on function public.app_my_creator_path() to authenticated;
