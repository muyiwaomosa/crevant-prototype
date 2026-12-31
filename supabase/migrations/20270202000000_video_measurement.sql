-- Video watch time and delivery, and the Monetization Lab (founder, Dec 30, 2026: "Start building the video measurement phase
-- immediately"). Additive only; behind one new switch, video_measurement, created OFF.
--
--   1. The switch video_measurement (off), named by public.app_features (20270201000000's body plus the new name).
--   2. ops.video_plays: one row per time a video was played: how long it was watched, how much of the file was loaded, and what
--      kind of play it was. NOBODY'S NAME: no member, no post and no time of day (the day only), so nothing here can say who
--      watched what. The founder sees totals only.
--      ops.video_lab_settings: the assumptions of the simulation (prices, split, delivery price, exchange rate). Every change
--      is a new row.
--   3. public.app_video_play: the app's report of a play. Repeated reports of one play only raise its numbers.
--   4. public.app_founder_video_lab and app_founder_video_lab_save: the founder's totals and assumptions.
--
-- This is apart from the video completion that already exists: nothing here reads or changes a balance, a reward, a view count, a
-- real or test ad, or what anyone sees. The prices are assumptions: they pay, charge and change nothing.
--
-- Delivery is an estimate: the share of the video the browser loaded, times the size of its file. Posters, page loads and files
-- opened outside a player are not in it. The Supabase usage page is the truth to check it against, monthly.
--
-- Rollback: first, switch video_measurement off (nothing is reported or recorded). Full removal:
-- scripts/db/staging-rollback-video-measurement.sql.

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
  if not ('video_measurement' = any (v_list)) then
    v_list := v_list || 'video_measurement'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('video_measurement', false) on conflict (feature) do nothing;

-- The app's switch list: 20270201000000's body, plus video_measurement.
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
    'video_measurement', ops.feature_on('video_measurement'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. What is kept.

create table ops.video_plays (
  id        uuid primary key,
  day       date not null default (pg_catalog.now() at time zone 'America/Toronto')::date,
  -- Length: 1 under 1 minute, 2 from 1 to 5, 3 from 5 to 10, 4 from 10 minutes. minutes: whole minutes, for where ad breaks fit.
  band      smallint not null check (band between 1 and 4),
  minutes   smallint not null check (minutes between 0 and 60),
  -- A play by Splitpost itself (the founder, testers, sample and official accounts): kept apart from members' plays.
  team      boolean not null,
  own       boolean not null,
  reaction  boolean not null,
  -- The member chose it (pressed play, turned the sound on, moved the timeline), rather than Home playing it by itself.
  chosen    boolean not null,
  watched_s integer not null check (watched_s between 0 and 21600),
  bytes     bigint not null check (bytes >= 0),
  -- Bit m is set when playback passed minute m of the video.
  passed    integer not null default 0 check (passed >= 0)
);
comment on table ops.video_plays is 'Video measurement (20270202000000): one row per play, with no member, no post and no time of day. watched_s: seconds it played on a visible page. bytes: estimated delivery, the loaded share of the file. Server only; the founder reads totals.';
create index video_plays_by_day on ops.video_plays (day);
alter table ops.video_plays enable row level security;
revoke all on table ops.video_plays from public, anon, authenticated, service_role;

create table ops.video_lab_settings (
  id              integer generated always as identity primary key,
  cpm_cents       integer not null default 600 check (cpm_cents between 0 and 100000),
  fill_percent    integer not null default 100 check (fill_percent between 0 and 100),
  creator_percent integer not null default 50 check (creator_percent between 0 and 100),
  -- How much of a video is assumed watched, where nothing has been measured yet.
  watch_percent   integer not null default 50 check (watch_percent between 1 and 100),
  usd_per_gb      numeric(8,4) not null default 0.09 check (usd_per_gb between 0 and 10),
  cad_per_usd     numeric(8,4) not null default 1.4426 check (cad_per_usd between 0.5 and 3),
  rate_date       date not null default date '2026-12-30',
  set_at          timestamptz not null default pg_catalog.now()
);
comment on table ops.video_lab_settings is 'Monetization Lab (20270202000000): the founder''s assumptions, one row per change; the newest is in force. CPM in Canadian cents; delivery in US dollars per GB (Supabase Pro, uncached: 0.09 on 2026-12-30) with the exchange rate and its date. A simulation: pays and charges nothing.';
alter table ops.video_lab_settings enable row level security;
revoke all on table ops.video_lab_settings from public, anon, authenticated, service_role;
insert into ops.video_lab_settings default values;

create function ops.video_lab_setting()
returns ops.video_lab_settings
language sql
stable
set search_path = ''
as $$
  select s from ops.video_lab_settings s order by s.id desc limit 1;
$$;
revoke all on function ops.video_lab_setting() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The app's report of a play.

create function public.app_video_play(p_id uuid, p_post uuid, p_chosen boolean, p_watched_ms bigint, p_loaded_ms bigint, p_passed integer, p_piece integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_author uuid;
  v_ms bigint;
  v_size bigint;
  v_minutes integer;
  v_day date := (pg_catalog.now() at time zone 'America/Toronto')::date;
begin
  if not ops.feature_on('video_measurement') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_id is null or p_chosen is null or p_watched_ms is null or p_loaded_ms is null or p_passed is null
     or p_watched_ms < 0 or p_loaded_ms < 0 or p_passed < 0 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- The length and size are the server's own: the post's video, or with p_piece the clip a reaction has at that place.
  select s.author_id, u.duration_ms, u.full_bytes into v_author, v_ms, v_size
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.media_uploads u on u.kind = 'video'
    and u.id = case when p_piece is null then (select m.upload_id from social.post_media m where m.post_id = s.id and m.kind = 'video' limit 1)
                    else (select g.upload_id from social.take_segments g where g.take_id = s.id and g.position = p_piece) end
  where s.id = p_post and s.deleted_at is null;
  if v_author is null or v_ms is null or v_size is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- A stop for a runaway or scripted app: far more plays in a day than this pilot has.
  if not exists (select 1 from ops.video_plays p where p.id = p_id)
     and (select pg_catalog.count(*) from ops.video_plays p where p.day = v_day) >= 50000 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  v_minutes := least(v_ms / 60000, 60);
  insert into ops.video_plays as p (id, day, band, minutes, team, own, reaction, chosen, watched_s, bytes, passed)
  values (p_id, v_day,
          case when v_ms < 60000 then 1 when v_ms < 300000 then 2 when v_ms < 600000 then 3 else 4 end, v_minutes,
          analytics.reporting_class(v_uid, null) <> 1 or exists (select 1 from ops.member_access a where a.user_id = v_uid and a.cohort = 'founder'),
          v_author = v_uid,
          exists (select 1 from social.reactions r where r.post_id = p_post),
          p_chosen,
          -- Watched again and again counts, up to four times the video.
          least(p_watched_ms, v_ms * 4, 21600000) / 1000,
          (v_size::numeric * least(p_loaded_ms, v_ms) / v_ms)::bigint,
          -- Only minutes the video has.
          p_passed & ((1 << least(v_minutes + 1, 30)) - 1))
  on conflict (id) do update
    set chosen = p.chosen or excluded.chosen,
        watched_s = greatest(p.watched_s, excluded.watched_s),
        bytes = greatest(p.bytes, excluded.bytes),
        passed = p.passed | excluded.passed
    where p.band = excluded.band and p.minutes = excluded.minutes and p.day >= excluded.day - 1;
end;
$$;
comment on function public.app_video_play(uuid, uuid, boolean, bigint, bigint, integer, integer) is 'Members only, while video_measurement is on: how long one play of a video was watched and how much of it was loaded (20270202000000). Keeps no member, no post and no time. Earns nothing.';
revoke all on function public.app_video_play(uuid, uuid, boolean, bigint, bigint, integer, integer) from public, anon;
grant execute on function public.app_video_play(uuid, uuid, boolean, bigint, bigint, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The founder's totals and assumptions.

-- Where a video ad would go (simulated, none is shown): only on videos of 5 minutes or more by someone else that the member
-- chose to play, never on a reaction. One before it starts; from 8 minutes also at 6 minutes, and from 14 also at 12, so none
-- falls in the last 2 minutes.
create function ops.video_lab_report(p_days integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with cut as (
    select (pg_catalog.now() at time zone 'America/Toronto')::date - least(greatest(coalesce(p_days, 30), 1), 365) + 1 as day
  ),
  rows as materialized (
    select p.*, p.band >= 3 and p.chosen and not p.own and not p.reaction as ads
    from ops.video_plays p, cut where p.day >= cut.day
  ),
  per as (
    select r.band, pg_catalog.count(*) as plays, pg_catalog.count(*) filter (where r.chosen) as chosen,
           pg_catalog.sum(r.watched_s) as watched, coalesce(pg_catalog.sum(r.watched_s) filter (where r.chosen), 0) as watched_chosen,
           pg_catalog.sum(r.bytes) as bytes,
           pg_catalog.count(*) filter (where r.ads) as before_ads,
           pg_catalog.count(*) filter (where r.ads and r.minutes >= 8 and r.passed & (1 << 6) <> 0)
             + pg_catalog.count(*) filter (where r.ads and r.minutes >= 14 and r.passed & (1 << 12) <> 0) as break_ads
    from rows r where not r.team group by r.band
  ),
  files as (
    select case when u.duration_ms < 60000 then 1 when u.duration_ms < 300000 then 2 when u.duration_ms < 600000 then 3 else 4 end as band,
           pg_catalog.count(*) as videos, pg_catalog.sum(u.full_bytes::bigint) as bytes, pg_catalog.sum(u.duration_ms::bigint) / 1000 as seconds
    from social.media_uploads u where u.kind = 'video' and u.status = 'published' and u.duration_ms is not null and u.full_bytes is not null
    group by 1
  )
  select pg_catalog.jsonb_build_object(
    'since', (select pg_catalog.min(r.day) from rows r),
    'bands', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'band', b.n, 'plays', coalesce(p.plays, 0), 'chosen', coalesce(p.chosen, 0), 'watched', coalesce(p.watched, 0),
                'watched_chosen', coalesce(p.watched_chosen, 0), 'bytes', coalesce(p.bytes, 0),
                'before_ads', coalesce(p.before_ads, 0), 'break_ads', coalesce(p.break_ads, 0),
                'videos', coalesce(f.videos, 0), 'file_bytes', coalesce(f.bytes, 0), 'file_seconds', coalesce(f.seconds, 0)) order by b.n)
              from pg_catalog.generate_series(1, 4) b(n) left join per p on p.band = b.n left join files f on f.band = b.n),
    'team', (select pg_catalog.jsonb_build_object('plays', pg_catalog.count(*), 'watched', coalesce(pg_catalog.sum(r.watched_s), 0), 'bytes', coalesce(pg_catalog.sum(r.bytes), 0))
             from rows r where r.team),
    'settings', (select pg_catalog.jsonb_build_object('cpm_cents', s.cpm_cents, 'fill', s.fill_percent, 'creator', s.creator_percent, 'watch', s.watch_percent,
                          'usd_per_gb', s.usd_per_gb, 'cad_per_usd', s.cad_per_usd, 'rate_date', s.rate_date)
                 from ops.video_lab_setting() s));
$$;
comment on function ops.video_lab_report(integer) is 'Monetization Lab (20270202000000): totals per video length over the last days, Splitpost''s own plays apart. Server only; read by public.app_founder_video_lab.';
revoke all on function ops.video_lab_report(integer) from public, anon, authenticated, service_role;

create function public.app_founder_video_lab(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.video_lab_report(p_days) || pg_catalog.jsonb_build_object('on', ops.feature_on('video_measurement'));
end;
$$;
comment on function public.app_founder_video_lab(integer) is 'Founder only: watch time, estimated delivery and simulated ad chances per video length, in totals, with the assumptions (20270202000000). Readable while the switch is off.';
revoke all on function public.app_founder_video_lab(integer) from public, anon;
grant execute on function public.app_founder_video_lab(integer) to authenticated;

create function public.app_founder_video_lab_save(p_cpm_cents integer, p_fill integer, p_creator integer, p_watch integer, p_usd_per_gb numeric, p_cad_per_usd numeric, p_rate_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_now ops.video_lab_settings;
begin
  if p_cpm_cents is null or p_fill is null or p_creator is null or p_watch is null or p_usd_per_gb is null or p_cad_per_usd is null or p_rate_date is null
     or p_cpm_cents not between 0 and 100000 or p_fill not between 0 and 100 or p_creator not between 0 and 100 or p_watch not between 1 and 100
     or not (p_usd_per_gb between 0 and 10) or not (p_cad_per_usd between 0.5 and 3)
     or p_rate_date not between date '2026-01-01' and (pg_catalog.now() at time zone 'America/Toronto')::date + 1 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  lock table ops.video_lab_settings in share row exclusive mode;
  v_now := ops.video_lab_setting();
  if (v_now.cpm_cents, v_now.fill_percent, v_now.creator_percent, v_now.watch_percent, v_now.usd_per_gb, v_now.cad_per_usd, v_now.rate_date)
     = (p_cpm_cents, p_fill, p_creator, p_watch, pg_catalog.round(p_usd_per_gb, 4), pg_catalog.round(p_cad_per_usd, 4), p_rate_date) then
    return;
  end if;
  insert into ops.video_lab_settings (cpm_cents, fill_percent, creator_percent, watch_percent, usd_per_gb, cad_per_usd, rate_date)
  values (p_cpm_cents, p_fill, p_creator, p_watch, p_usd_per_gb, p_cad_per_usd, p_rate_date);
end;
$$;
comment on function public.app_founder_video_lab_save(integer, integer, integer, integer, numeric, numeric, date) is 'Founder only: the assumptions of the Monetization Lab, each change kept (20270202000000). Turns nothing on; pays and charges nothing.';
revoke all on function public.app_founder_video_lab_save(integer, integer, integer, integer, numeric, numeric, date) from public, anon;
grant execute on function public.app_founder_video_lab_save(integer, integer, integer, integer, numeric, numeric, date) to authenticated;
