-- Test ads in videos (founder, Dec 31, 2026: "Proceed with implementing simulated in-video advertising"). Additive only; behind
-- one new switch, ad_test_video, created OFF and apart from ad_test (the ads in the feed).
--
--   1. The switch ad_test_video (off), named by public.app_features (20270202000000's body plus the new name).
--   2. ops.ad_video_settings: how often (1 video in N) and how many breaks at most. Every change is a new row.
--      ops.ad_video_views: one row per test ad that came up in a video: which ad, before or during, how many minutes the video has,
--      and what happened. The post is NOT recorded, so it can't say which video a member watched.
--   3. Where they go (ops.ad_video_spots): under 3 minutes none; from 3 one before the video; from 8 also one half way; from 15
--      also two, at a third and at two thirds. Never in a reaction or in the member's own video, and only for a member who
--      accepted Privacy Notice 1.9 and is not in the ad free group. The ads are the founder's campaigns (20270204000000) that
--      are on and have a video.
--   4. A test ad hidden in the feed is hidden in videos, and the other way round (public.app_ad_test, otherwise 20270204000000's).
--   5. The founder's report and settings, and the Monetization Lab's chances for ads by the same rules (ops.video_lab_report):
--      its lengths are now the rules' own (under 3, 3 to 7, 8 to 14 and 15 or more minutes).
--
-- Simulated only: no advertiser pays, nothing is charged, earned or paid out, and no balance, reward, view or completion is read
-- or changed.
--
-- Rollback: first, switch ad_test_video off (none is shown or recorded). Full removal:
-- scripts/db/staging-rollback-video-ads.sql.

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
  if not ('ad_test_video' = any (v_list)) then
    v_list := v_list || 'ad_test_video'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('ad_test_video', false) on conflict (feature) do nothing;

-- The app's switch list: 20270202000000's body, plus ad_test_video.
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
    'ad_test_video', ops.feature_on('ad_test_video'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. What is kept.

create table ops.ad_video_settings (
  id      bigint generated always as identity primary key,
  set_at  timestamptz not null default pg_catalog.now(),
  -- Ads in 1 of this many videos that can carry them.
  one_in  smallint not null check (one_in between 1 and 10),
  -- At most this many during the video, besides the one before it.
  breaks  smallint not null check (breaks between 0 and 2)
);
alter table ops.ad_video_settings enable row level security;
revoke all on ops.ad_video_settings from public, anon, authenticated, service_role;

create function ops.ad_video_setting()
returns ops.ad_video_settings
language sql
stable
set search_path = ''
as $$
  select x.* from (
    (select s.* from ops.ad_video_settings s order by s.id desc limit 1)
    union all
    select 0::bigint, null::timestamptz, 1::smallint, 2::smallint) x
  limit 1;
$$;
revoke all on function ops.ad_video_setting() from public, anon, authenticated, service_role;

create table ops.ad_video_views (
  id          uuid primary key,
  member_id   uuid not null references auth.users (id) on delete cascade,
  ad          text not null check (ad ~ '^[a-z][a-z0-9_]{1,39}$'),
  -- 0: before the video. 1 and 2: its first and second break.
  spot        smallint not null check (spot between 0 and 2),
  minutes     smallint not null check (minutes between 3 and 60),
  shown_at    timestamptz not null default pg_catalog.now(),
  -- It played; it was in view while playing for 2 seconds; it played to the end or was skipped, after how many seconds.
  started_at  timestamptz,
  viewed_at   timestamptz,
  finished_at timestamptz,
  skipped_at  timestamptz,
  skipped_s   smallint check (skipped_s between 0 and 600),
  clicked_at  timestamptz,
  hidden_at   timestamptz,
  -- The video carried on after it, for 10 seconds or to its end.
  went_on_at  timestamptz,
  -- It couldn't be played, so the video went straight on.
  failed_at   timestamptz
);
create index ad_video_views_by_member on ops.ad_video_views (member_id, shown_at);
create index ad_video_views_by_time on ops.ad_video_views (shown_at);
alter table ops.ad_video_views enable row level security;
revoke all on ops.ad_video_views from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Where they go, and who sees them.

-- In whole minutes from the start; the app plays them there and the Monetization Lab counts the same ones.
create function ops.ad_video_spots(p_minutes integer, p_breaks integer default 2)
returns integer[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_minutes is null or p_minutes < 3 then '{}'::integer[]
    when p_minutes < 8 or p_breaks = 0 then array[0]
    when p_minutes < 15 or p_breaks = 1 then array[0, p_minutes / 2]
    else array[0, p_minutes / 3, p_minutes * 2 / 3] end;
$$;
revoke all on function ops.ad_video_spots(integer, integer) from public, anon, authenticated, service_role;

create function ops.ad_hidden(p_member_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(x.ad order by x.ad), '[]'::jsonb) from (
    select v.ad from ops.ad_test_views v where v.member_id = p_member_id and v.hidden_at is not null
    union
    select w.ad from ops.ad_video_views w where w.member_id = p_member_id and w.hidden_at is not null) x;
$$;
revoke all on function ops.ad_hidden(uuid) from public, anon, authenticated, service_role;

-- How many minutes the video of a post has, when ads can go in it for this member: they can see it, and it isn't a reaction. Null
-- otherwise. Their own video only when asked for (the founder's preview).
create function ops.ad_video_minutes(p_member uuid, p_post uuid, p_own boolean)
returns integer
language sql
stable
set search_path = ''
as $$
  select u.duration_ms / 60000
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id and m.kind = 'video'
  join social.media_uploads u on u.id = m.upload_id and u.kind = 'video'
  where s.id = p_post and s.deleted_at is null and u.duration_ms >= 180000 and (p_own or s.author_id <> p_member)
    and not exists (select 1 from social.reactions r where r.post_id = s.id)
  limit 1;
$$;
revoke all on function ops.ad_video_minutes(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- 20270204000000's, with the ads hidden in videos too.
create or replace function public.app_ad_test()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ad_test') or not ops.ad_test_notice_accepted(v_uid) then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true,
    'show', ops.ad_test_group(v_uid) = 'ads',
    'every', (ops.ad_test_setting()).posts_per_ad,
    'hidden', ops.ad_hidden(p_member_id => v_uid),
    'discover', (ops.ad_test_setting()).discover and ops.ad_test_real_notice_accepted(v_uid),
    'ads', coalesce((select pg_catalog.jsonb_agg(ops.ad_test_card(c) order by c.created_at, c.ad) from ops.ad_test_ads_for(v_uid) c), '[]'::jsonb));
end;
$$;

create function public.app_ad_video(p_post uuid, p_preview boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_set ops.ad_video_settings := ops.ad_video_setting();
  v_none jsonb := '{"spots": [], "ads": []}'::jsonb;
  v_minutes integer;
begin
  if p_post is null or p_preview is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_preview then
    -- The founder's own preview: any switch, their own videos too, and a real business's ads still waiting for permission.
    v_uid := social.current_founder();
  elsif not ops.feature_on('ad_test_video') or not ops.ad_test_real_notice_accepted(v_uid) then
    return v_none;
  end if;
  v_minutes := ops.ad_video_minutes(v_uid, p_post, p_preview);
  if v_minutes is null then
    return v_none;
  end if;
  if not p_preview and (ops.ad_test_group(v_uid) <> 'ads' or pg_catalog.random() * v_set.one_in >= 1) then
    return v_none;
  end if;
  return pg_catalog.jsonb_build_object(
    'spots', pg_catalog.to_jsonb(ops.ad_video_spots(v_minutes, v_set.breaks)),
    'ads', coalesce((select pg_catalog.jsonb_agg(ops.ad_test_card(c) || pg_catalog.jsonb_build_object('video', c.video) order by c.created_at, c.ad)
                     from ops.ad_test_campaigns c join ops.ad_test_advertisers a on a.id = c.advertiser_id
                     where ops.ad_test_file_ready(c.video, true)
                       and case when p_preview then c.enabled or not a.made_up
                           else c.enabled and (a.made_up or a.permission is not null) and not (ops.ad_hidden(v_uid) ? c.ad) end), '[]'::jsonb));
end;
$$;
comment on function public.app_ad_video(uuid, boolean) is 'Test ads in videos (20270205000000): where they go in this video for the caller, in minutes, and which. Nothing for a reaction, their own video or one under 3 minutes. p_preview: the founder only, never counted.';
revoke all on function public.app_ad_video(uuid, boolean) from public, anon;
grant execute on function public.app_ad_video(uuid, boolean) to authenticated;

create function public.app_ad_video_shown(p_id uuid, p_post uuid, p_ad text, p_spot integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_minutes integer;
begin
  if p_id is null or p_post is null or p_ad is null or p_spot is null or p_spot not between 0 and 2 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test_video') or not ops.ad_test_real_notice_accepted(v_uid) or ops.ad_test_group(v_uid) <> 'ads' then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_minutes := ops.ad_video_minutes(v_uid, p_post, false);
  if v_minutes is null or p_spot >= pg_catalog.cardinality(ops.ad_video_spots(v_minutes))
     or not exists (select 1 from ops.ad_test_campaigns c join ops.ad_test_advertisers a on a.id = c.advertiser_id
                    where c.ad = p_ad and c.enabled and c.video is not null and (a.made_up or a.permission is not null)) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if (select pg_catalog.count(*) from ops.ad_video_views v where v.member_id = v_uid and v.shown_at > pg_catalog.now() - interval '24 hours') >= 200 then
    return;
  end if;
  insert into ops.ad_video_views (id, member_id, ad, spot, minutes) values (p_id, v_uid, p_ad, p_spot, least(v_minutes, 60)) on conflict (id) do nothing;
end;
$$;
comment on function public.app_ad_video_shown(uuid, uuid, text, integer) is 'Test ads in videos (20270205000000): one came up in a video the caller chose. The post is checked, never kept. Earns nothing.';
revoke all on function public.app_ad_video_shown(uuid, uuid, text, integer) from public, anon;
grant execute on function public.app_ad_video_shown(uuid, uuid, text, integer) to authenticated;

create function public.app_ad_video_mark(p_id uuid, p_what text, p_seconds integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_id is null or p_what is null or p_what not in ('start', 'view', 'finish', 'skip', 'click', 'hide', 'went_on', 'fail') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test_video') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- Only the caller's own, each once. Finished, skipped, hidden or failed: only the first of them stands.
  update ops.ad_video_views v
  set started_at  = case when p_what in ('start', 'view', 'finish', 'skip', 'click') then coalesce(v.started_at, pg_catalog.now()) else v.started_at end,
      viewed_at   = case when p_what in ('view', 'finish') then coalesce(v.viewed_at, pg_catalog.now()) else v.viewed_at end,
      clicked_at  = case when p_what = 'click' then coalesce(v.clicked_at, pg_catalog.now()) else v.clicked_at end,
      hidden_at   = case when p_what = 'hide' then coalesce(v.hidden_at, pg_catalog.now()) else v.hidden_at end,
      finished_at = case when p_what = 'finish' and v.skipped_at is null and v.hidden_at is null and v.failed_at is null then coalesce(v.finished_at, pg_catalog.now()) else v.finished_at end,
      skipped_at  = case when p_what = 'skip' and v.finished_at is null and v.hidden_at is null and v.failed_at is null then coalesce(v.skipped_at, pg_catalog.now()) else v.skipped_at end,
      skipped_s   = case when p_what = 'skip' and v.finished_at is null and v.hidden_at is null and v.failed_at is null then coalesce(v.skipped_s, least(greatest(p_seconds, 0), 600)) else v.skipped_s end,
      failed_at   = case when p_what = 'fail' and v.finished_at is null and v.skipped_at is null and v.hidden_at is null then coalesce(v.failed_at, pg_catalog.now()) else v.failed_at end,
      went_on_at  = case when p_what = 'went_on' then coalesce(v.went_on_at, pg_catalog.now()) else v.went_on_at end
  where v.id = p_id and v.member_id = v_uid;
end;
$$;
comment on function public.app_ad_video_mark(uuid, text, integer) is 'Test ads in videos (20270205000000): what happened to one of the caller''s own, each once. Earns nothing.';
revoke all on function public.app_ad_video_mark(uuid, text, integer) from public, anon;
grant execute on function public.app_ad_video_mark(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The founder's side.

create function ops.ad_file_bytes(p_path text)
returns bigint
language plpgsql
stable
set search_path = ''
as $$
declare
  v_size text;
begin
  if p_path is null or pg_catalog.to_regclass('storage.objects') is null then
    return 0;
  end if;
  execute $q$select o.metadata->>'size' from storage.objects o where o.bucket_id = 'ad-creatives' and o.name = $1$q$ into v_size using p_path;
  return case when v_size ~ '^[0-9]{1,12}$' then v_size::bigint else 0 end;
end;
$$;
revoke all on function ops.ad_file_bytes(text) from public, anon, authenticated, service_role;

create function public.app_founder_ad_video(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_from timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
begin
  return (
    with rows as materialized (
      select v.*, v.shown_at < pg_catalog.now() - interval '30 minutes' as settled,
             coalesce(v.finished_at, v.skipped_at, v.hidden_at) is not null as over
      from ops.ad_video_views v where v.shown_at > v_from and ops.ad_test_counted(v.member_id)
    ),
    files as materialized (
      select c.ad, ops.ad_file_bytes(c.video) as bytes from ops.ad_test_campaigns c where c.ad in (select r.ad from rows r)
    )
    select pg_catalog.jsonb_build_object(
      'on', ops.feature_on('ad_test_video'),
      'settings', (select pg_catalog.jsonb_build_object('one_in', s.one_in, 'breaks', s.breaks) from ops.ad_video_setting() s),
      'ready', (select pg_catalog.count(*) from ops.ad_test_campaigns c where c.enabled and ops.ad_test_file_ready(c.video, true)),
      'since', pg_catalog.min(r.shown_at), 'members', pg_catalog.count(distinct r.member_id) filter (where r.started_at is not null),
      'shown', pg_catalog.count(*), 'started', pg_catalog.count(r.started_at), 'viewed', pg_catalog.count(r.viewed_at),
      'finished', pg_catalog.count(r.finished_at), 'skipped', pg_catalog.count(r.skipped_at),
      'skipped_s', coalesce(pg_catalog.avg(r.skipped_s), 0), 'clicks', pg_catalog.count(r.clicked_at), 'hidden', pg_catalog.count(r.hidden_at),
      'failed', pg_catalog.count(r.failed_at),
      -- Over 30 minutes old. Left before it played, while it played, or after it without going on with the video.
      'settled', pg_catalog.count(*) filter (where r.settled and r.failed_at is null),
      'left_before', pg_catalog.count(*) filter (where r.settled and r.failed_at is null and r.started_at is null and not r.over and r.went_on_at is null),
      'left_during', pg_catalog.count(*) filter (where r.settled and r.failed_at is null and r.started_at is not null and not r.over and r.went_on_at is null),
      'left_after', pg_catalog.count(*) filter (where r.settled and r.failed_at is null and r.over and r.went_on_at is null),
      -- An estimate, and a high one: the whole file each time one played.
      'bytes', coalesce(pg_catalog.sum((select f.bytes from files f where f.ad = r.ad)) filter (where r.started_at is not null), 0),
      -- Each only from 10 members.
      'by_spot', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by x.spot), '[]'::jsonb) from (
                    select least(q.spot, 1) as spot, pg_catalog.count(q.started_at) as started, pg_catalog.count(q.finished_at) as finished, pg_catalog.count(q.skipped_at) as skipped,
                           pg_catalog.count(q.clicked_at) as clicks, pg_catalog.count(distinct q.member_id) filter (where q.started_at is not null) as members
                    from rows q group by least(q.spot, 1) having pg_catalog.count(distinct q.member_id) filter (where q.started_at is not null) >= 10) x),
      'by_ad', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by x.ad), '[]'::jsonb) from (
                    select q.ad, pg_catalog.count(q.started_at) as started, pg_catalog.count(q.finished_at) as finished, pg_catalog.count(q.skipped_at) as skipped,
                           pg_catalog.count(q.clicked_at) as clicks, pg_catalog.count(distinct q.member_id) filter (where q.started_at is not null) as members
                    from rows q group by q.ad having pg_catalog.count(distinct q.member_id) filter (where q.started_at is not null) >= 10) x))
    from rows r);
end;
$$;
comment on function public.app_founder_ad_video(integer) is 'Founder only: test ads in videos in totals, genuine members only, each ad and place from 10 members (20270205000000).';
revoke all on function public.app_founder_ad_video(integer) from public, anon;
grant execute on function public.app_founder_ad_video(integer) to authenticated;

create function public.app_founder_ad_video_save(p_one_in integer, p_breaks integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_now ops.ad_video_settings;
begin
  if p_one_in is null or p_breaks is null or p_one_in not between 1 and 10 or p_breaks not between 0 and 2 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  lock table ops.ad_video_settings in share row exclusive mode;
  v_now := ops.ad_video_setting();
  if (v_now.one_in, v_now.breaks) = (p_one_in, p_breaks) then
    return;
  end if;
  insert into ops.ad_video_settings (one_in, breaks) values (p_one_in, p_breaks);
end;
$$;
comment on function public.app_founder_ad_video_save(integer, integer) is 'Founder only: test ads in 1 of how many videos, and at most how many breaks (20270205000000). Each change is kept.';
revoke all on function public.app_founder_ad_video_save(integer, integer) from public, anon;
grant execute on function public.app_founder_ad_video_save(integer, integer) to authenticated;

-- The lab's lengths and chances by the rules above (all of them, whatever the settings show for now). A break counts where
-- playback reached its minute.
create or replace function ops.video_lab_report(p_days integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with cut as (
    select (pg_catalog.now() at time zone 'America/Toronto')::date - least(greatest(coalesce(p_days, 30), 1), 365) + 1 as day
  ),
  rows as materialized (
    select p.*, case when p.minutes < 3 then 1 when p.minutes < 8 then 2 when p.minutes < 15 then 3 else 4 end as tier,
           p.chosen and not p.own and not p.reaction as ads, ops.ad_video_spots(p.minutes) as spots
    from ops.video_plays p, cut where p.day >= cut.day
  ),
  per as (
    select r.tier, pg_catalog.count(*) as plays, pg_catalog.count(*) filter (where r.chosen) as chosen,
           pg_catalog.sum(r.watched_s) as watched, coalesce(pg_catalog.sum(r.watched_s) filter (where r.chosen), 0) as watched_chosen,
           pg_catalog.sum(r.bytes) as bytes,
           pg_catalog.count(*) filter (where r.ads and pg_catalog.cardinality(r.spots) > 0) as before_ads,
           coalesce(pg_catalog.sum((select pg_catalog.count(*) from unnest(r.spots[2:]) m where m < 30 and r.passed & (1 << m) <> 0)) filter (where r.ads), 0) as break_ads
    from rows r where not r.team group by r.tier
  ),
  files as (
    select case when u.duration_ms < 180000 then 1 when u.duration_ms < 480000 then 2 when u.duration_ms < 900000 then 3 else 4 end as tier,
           pg_catalog.count(*) as videos, pg_catalog.sum(u.full_bytes::bigint) as bytes, pg_catalog.sum(u.duration_ms::bigint) / 1000 as seconds
    from social.media_uploads u where u.kind = 'video' and u.status = 'published' and u.duration_ms is not null and u.full_bytes is not null
    group by 1
  )
  select pg_catalog.jsonb_build_object(
    'tiers', true,
    'since', (select pg_catalog.min(r.day) from rows r),
    'bands', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'band', b.n, 'plays', coalesce(p.plays, 0), 'chosen', coalesce(p.chosen, 0), 'watched', coalesce(p.watched, 0),
                'watched_chosen', coalesce(p.watched_chosen, 0), 'bytes', coalesce(p.bytes, 0),
                'before_ads', coalesce(p.before_ads, 0), 'break_ads', coalesce(p.break_ads, 0),
                'videos', coalesce(f.videos, 0), 'file_bytes', coalesce(f.bytes, 0), 'file_seconds', coalesce(f.seconds, 0)) order by b.n)
              from pg_catalog.generate_series(1, 4) b(n) left join per p on p.tier = b.n left join files f on f.tier = b.n),
    'team', (select pg_catalog.jsonb_build_object('plays', pg_catalog.count(*), 'watched', coalesce(pg_catalog.sum(r.watched_s), 0), 'bytes', coalesce(pg_catalog.sum(r.bytes), 0))
             from rows r where r.team),
    'settings', (select pg_catalog.jsonb_build_object('cpm_cents', s.cpm_cents, 'fill', s.fill_percent, 'creator', s.creator_percent, 'watch', s.watch_percent,
                          'usd_per_gb', s.usd_per_gb, 'cad_per_usd', s.cad_per_usd, 'rate_date', s.rate_date)
                 from ops.video_lab_setting() s));
$$;
