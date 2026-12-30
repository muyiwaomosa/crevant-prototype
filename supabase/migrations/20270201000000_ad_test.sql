-- Test ads in the feed (founder, Dec 30, 2026: "we can create placeholders and track the CTR and impressions"; "Build
-- feed ads first"). Additive only; behind one new switch, ad_test, created OFF. It stays off until the Member Privacy
-- Notice that covers test ads (1.8 or later) is published and required; turning it on is the founder's separate step.
--
--   1. The switch ad_test (off), named by public.app_features (20270131990000's body plus the new name).
--   2. ops.ad_test_settings: what the founder set (one ad after how many posts, the ad free group, the assumed prices and
--      split of the simulation). Every change is a new row.
--   3. ops.ad_test_views: one row per test ad that came on screen (an impression), and whether it was viewable (half of it
--      on screen for a second), tapped, scrolled past, left some other way, or hidden.
--      ops.ad_test_members: who was drawn into the ad free or the ad group, by chance, for each comparison.
--      ops.ad_test_visits: visits to Splitpost while the test is on: when, how many seconds it was open and in which group.
--      All closed to members and deleted with the account.
--   4. public.app_ad_test, app_ad_test_shown, app_ad_test_mark, app_ad_test_visit: the member's side.
--   5. public.app_founder_ad_test and app_founder_ad_test_save: the founder's totals and settings. Never a member; per ad
--      and per group only from 10 members.
--
-- A test ad is a made up advertiser drawn by the app itself, always labelled "Test ad": no advertiser, no money, no link
-- out of Splitpost, and the same for everyone (nothing about the member chooses it). This is apart from the ads schema
-- (real, managed advertisers, switch ads), which it neither reads nor changes.
--
-- Points, rewards, views and ledgers: seeing, tapping or hiding a test ad earns nothing, and nothing here writes them. The
-- founder's totals count the first views the app already records (social.post_views), to say how many ads go with 1,000. The
-- prices and the split are assumptions for a simulation: they pay, charge and change nothing.
--
-- Rollback: first, switch ad_test off (no test ad is shown or counted). Full removal:
-- scripts/db/staging-rollback-ad-test.sql.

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
  if not ('ad_test' = any (v_list)) then
    v_list := v_list || 'ad_test'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('ad_test', false) on conflict (feature) do nothing;

-- The app's switch list: 20270131990000's body, plus ad_test.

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
    'ad_test', ops.feature_on('ad_test'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. What the founder set. The newest row counts.

create table ops.ad_test_settings (
  id               bigint generated always as identity primary key,
  set_at           timestamptz not null default pg_catalog.now(),
  posts_per_ad     integer not null check (posts_per_ad between 3 and 30),
  control_percent  integer not null check (control_percent between 0 and 50),
  -- The comparison this belongs to: it starts afresh whenever control_percent changes.
  round            integer not null,
  cpm_cents        integer not null check (cpm_cents between 0 and 100000),
  cpc_cents        integer not null check (cpc_cents between 0 and 10000),
  creator_percent  integer not null check (creator_percent between 0 and 100),
  fan_pool_percent integer not null check (fan_pool_percent between 0 and 100),
  check (creator_percent + fan_pool_percent <= 100)
);
comment on table ops.ad_test_settings is 'Test ads (20270201000000): the founder''s settings, one row per change, the newest counts. cpm_cents, cpc_cents and the percents are assumptions of a simulation; nothing is paid or charged from them.';
alter table ops.ad_test_settings enable row level security;
revoke all on table ops.ad_test_settings from public, anon, authenticated, service_role;
insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent)
values (5, 0, 1, 600, 50, 50, 0);

-- ---------------------------------------------------------------------------
-- 3. What happened.

create table ops.ad_test_views (
  id         uuid primary key,
  member_id  uuid not null references auth.users (id) on delete cascade,
  ad         text not null check (ad ~ '^[a-z][a-z0-9_]{1,39}$'),
  slot       integer not null check (slot between 1 and 500),
  shown_at   timestamptz not null default pg_catalog.now(),
  viewed_at  timestamptz,
  clicked_at timestamptz,
  passed_at  timestamptz,
  stayed_at  timestamptz,
  hidden_at  timestamptz
);
create index ad_test_views_by_member on ops.ad_test_views (member_id, shown_at);
create index ad_test_views_by_time on ops.ad_test_views (shown_at);
comment on table ops.ad_test_views is 'Test ads in the feed (20270201000000): one row per test ad that came on screen for a member, and what they did. The id comes from the app, so a repeated call counts once. No money, no points; deleted with the account.';
comment on column ops.ad_test_views.ad is 'Which made up ad (named in the app, src/app/testAds.ts).';
comment on column ops.ad_test_views.slot is 'Its place in that Home visit: 1 for the first test ad, 2 for the next.';
comment on column ops.ad_test_views.shown_at is 'An impression: some of it came on screen.';
comment on column ops.ad_test_views.viewed_at is 'A viewable impression: at least half of it was on screen for a second.';
comment on column ops.ad_test_views.passed_at is 'They scrolled on past it.';
comment on column ops.ad_test_views.stayed_at is 'They carried on some other way (scrolled back up, or went to another screen).';
alter table ops.ad_test_views enable row level security;
revoke all on table ops.ad_test_views from public, anon, authenticated, service_role;

create table ops.ad_test_members (
  round       integer not null,
  member_id   uuid not null references auth.users (id) on delete cascade,
  grp         text not null check (grp in ('ads', 'control')),
  assigned_at timestamptz not null default pg_catalog.now(),
  primary key (round, member_id)
);
create index ad_test_members_by_member on ops.ad_test_members (member_id);
comment on table ops.ad_test_members is 'Test ads (20270201000000): the group each member was drawn into, by chance, on their first visit of a comparison (round). control: shown no test ads. Kept for the whole comparison; deleted with the account.';
alter table ops.ad_test_members enable row level security;
revoke all on table ops.ad_test_members from public, anon, authenticated, service_role;

create table ops.ad_test_visits (
  id         uuid primary key,
  member_id  uuid not null references auth.users (id) on delete cascade,
  round      integer not null,
  grp        text not null check (grp in ('ads', 'control')),
  started_at timestamptz not null default pg_catalog.now(),
  last_at    timestamptz not null default pg_catalog.now(),
  seconds    integer not null default 0 check (seconds between 0 and 86400)
);
create index ad_test_visits_by_member on ops.ad_test_visits (member_id, started_at);
create index ad_test_visits_by_time on ops.ad_test_visits (started_at);
comment on table ops.ad_test_visits is 'Test ads (20270201000000): visits to Splitpost while the test is on, with how many seconds it was open on screen. Never what was looked at. Deleted with the account.';
alter table ops.ad_test_visits enable row level security;
revoke all on table ops.ad_test_visits from public, anon, authenticated, service_role;

-- Whether a member accepted a Member Privacy Notice that covers test ads (1.8 or later), whatever is required now.
create function ops.ad_test_notice_accepted(p_member uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from ops.policy_acceptances a
    cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
    where a.user_id = p_member and a.document = 'privacy'
      and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 8)));
$$;
revoke all on function ops.ad_test_notice_accepted(uuid) from public, anon, authenticated, service_role;

-- Genuine members only: never the founder, a tester, a sample or synthetic account, or the official one.
create function ops.ad_test_counted(p_member uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select analytics.reporting_class(p_member, null) = 1
     and not exists (select 1 from ops.member_access a where a.user_id = p_member and a.cohort = 'founder');
$$;
revoke all on function ops.ad_test_counted(uuid) from public, anon, authenticated, service_role;

create function ops.ad_test_setting()
returns ops.ad_test_settings
language sql
stable
set search_path = ''
as $$
  select s from ops.ad_test_settings s order by s.id desc limit 1;
$$;
revoke all on function ops.ad_test_setting() from public, anon, authenticated, service_role;

-- The caller's group now. Without an ad free group everyone is shown ads. With one, each member is drawn once per
-- comparison, by chance alone. The founder and testers are never drawn: they see the ads and are never counted.
create function ops.ad_test_group(p_member uuid)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_set ops.ad_test_settings := ops.ad_test_setting();
begin
  if v_set.control_percent = 0 or not ops.ad_test_counted(p_member) then
    return 'ads';
  end if;
  insert into ops.ad_test_members (round, member_id, grp)
  values (v_set.round, p_member, case when pg_catalog.random() * 100 < v_set.control_percent then 'control' else 'ads' end)
  on conflict (round, member_id) do nothing;
  return (select m.grp from ops.ad_test_members m where m.round = v_set.round and m.member_id = p_member);
end;
$$;
revoke all on function ops.ad_test_group(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The member's side.

create function public.app_ad_test()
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
    'hidden', coalesce((select pg_catalog.jsonb_agg(distinct v.ad) from ops.ad_test_views v
                        where v.member_id = v_uid and v.hidden_at is not null), '[]'::jsonb));
end;
$$;
comment on function public.app_ad_test() is 'Test ads in the feed (20270201000000): whether the test is on for the caller (the switch, and a privacy notice that covers it accepted), whether they are shown ads, after how many posts, and the ones they hid.';
revoke all on function public.app_ad_test() from public, anon;
grant execute on function public.app_ad_test() to authenticated;

create function public.app_ad_test_shown(p_id uuid, p_ad text, p_slot integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_id is null or p_ad is null or p_ad !~ '^[a-z][a-z0-9_]{1,39}$' or p_slot is null or p_slot not between 1 and 500 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test') or not ops.ad_test_notice_accepted(v_uid) or ops.ad_test_group(v_uid) <> 'ads' then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- Nobody is shown 200 ads in a day by scrolling: past that, nothing more is counted.
  if (select pg_catalog.count(*) from ops.ad_test_views v where v.member_id = v_uid and v.shown_at > pg_catalog.now() - interval '24 hours') >= 200 then
    return;
  end if;
  insert into ops.ad_test_views (id, member_id, ad, slot) values (p_id, v_uid, p_ad, p_slot) on conflict (id) do nothing;
end;
$$;
comment on function public.app_ad_test_shown(uuid, text, integer) is 'Test ads in the feed (20270201000000): one came on screen for the caller (an impression). The app''s id counts it once. Earns nothing.';
revoke all on function public.app_ad_test_shown(uuid, text, integer) from public, anon;
grant execute on function public.app_ad_test_shown(uuid, text, integer) to authenticated;

create function public.app_ad_test_mark(p_id uuid, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_id is null or p_what is null or p_what not in ('view', 'click', 'pass', 'stay', 'hide') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- Only the caller's own, each once. A tap or a hide means it was seen; passing or leaving counts only once it was.
  update ops.ad_test_views v
  set viewed_at  = case when p_what in ('view', 'click', 'hide') then coalesce(v.viewed_at, pg_catalog.now()) else v.viewed_at end,
      clicked_at = case when p_what = 'click' then coalesce(v.clicked_at, pg_catalog.now()) else v.clicked_at end,
      passed_at  = case when p_what = 'pass'  then coalesce(v.passed_at, pg_catalog.now())  else v.passed_at end,
      stayed_at  = case when p_what = 'stay'  then coalesce(v.stayed_at, pg_catalog.now())  else v.stayed_at end,
      hidden_at  = case when p_what = 'hide'  then coalesce(v.hidden_at, pg_catalog.now())  else v.hidden_at end
  where v.id = p_id and v.member_id = v_uid and (v.viewed_at is not null or p_what in ('view', 'click', 'hide'));
end;
$$;
comment on function public.app_ad_test_mark(uuid, text) is 'Test ads in the feed (20270201000000): the caller had one in view (view), tapped it (click), scrolled on past it (pass), carried on another way (stay) or hid it (hide). Each counts once. Earns nothing.';
revoke all on function public.app_ad_test_mark(uuid, text) from public, anon;
grant execute on function public.app_ad_test_mark(uuid, text) to authenticated;

create function public.app_ad_test_visit(p_id uuid, p_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_id is null or p_seconds is null or p_seconds not between 0 and 86400 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test') or not ops.ad_test_notice_accepted(v_uid) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- Never more seconds than have really passed since the visit began.
  update ops.ad_test_visits v
  set last_at = pg_catalog.now(),
      seconds = greatest(v.seconds, least(p_seconds, pg_catalog.ceil(extract(epoch from pg_catalog.now() - v.started_at))::integer, 86400))
  where v.id = p_id and v.member_id = v_uid;
  if found then
    return;
  end if;
  if (select pg_catalog.count(*) from ops.ad_test_visits v where v.member_id = v_uid and v.started_at > pg_catalog.now() - interval '24 hours') >= 100 then
    return;
  end if;
  insert into ops.ad_test_visits (id, member_id, round, grp)
  values (p_id, v_uid, (ops.ad_test_setting()).round, ops.ad_test_group(v_uid)) on conflict (id) do nothing;
end;
$$;
comment on function public.app_ad_test_visit(uuid, integer) is 'Test ads (20270201000000): the caller has Splitpost open, and for how many seconds of this visit so far. Recorded for both groups, only while the test is on. Earns nothing.';
revoke all on function public.app_ad_test_visit(uuid, integer) from public, anon;
grant execute on function public.app_ad_test_visit(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The founder's totals and settings.

create function ops.ad_test_report(p_days integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with cut as (
    select pg_catalog.now() - pg_catalog.make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365)) as at
  ),
  genuine as materialized (
    select x.member_id from (select v.member_id from ops.ad_test_views v union select v.member_id from ops.ad_test_visits v) x
    where ops.ad_test_counted(x.member_id)
  ),
  rows as materialized (
    select v.*,
           -- Seen, and nothing after it for 30 minutes: they left Splitpost at the ad.
           v.viewed_at < pg_catalog.now() - interval '30 minutes' as settled,
           coalesce(least(v.clicked_at, v.passed_at, v.stayed_at, v.hidden_at) <= v.viewed_at + interval '30 minutes', false) as went_on
    from ops.ad_test_views v, cut
    where v.shown_at > cut.at and v.member_id in (select g.member_id from genuine g)
  ),
  t as (
    select pg_catalog.count(*) as shown, pg_catalog.count(r.viewed_at) as viewed, pg_catalog.count(r.clicked_at) as clicks,
           pg_catalog.count(r.passed_at) as passed, pg_catalog.count(r.hidden_at) as hidden,
           pg_catalog.count(*) filter (where r.settled) as settled,
           pg_catalog.count(*) filter (where r.settled and not r.went_on) as abandoned,
           pg_catalog.count(distinct r.member_id) filter (where r.viewed_at is not null) as members, pg_catalog.min(r.shown_at) as since
    from rows r
  ),
  visits as materialized (
    select v.* from ops.ad_test_visits v, cut
    where v.started_at > cut.at and v.member_id in (select g.member_id from genuine g)
  ),
  -- Valid content views: the first time a member saw a post by someone else, during a visit counted here.
  views as (
    select o.grp, o.round, pg_catalog.count(*) as n
    from social.post_views p
    cross join lateral (select v.grp, v.round from visits v
                        where v.member_id = p.viewer_id and p.viewed_at between v.started_at - interval '1 minute' and v.last_at + interval '1 minute'
                        order by v.started_at desc limit 1) o
    group by o.grp, o.round
  ),
  cfg as (select (ops.ad_test_setting()).*),
  -- The comparison that is running: everyone drawn into it.
  drawn as materialized (
    select m.member_id, m.grp, m.assigned_at from ops.ad_test_members m, cfg
    where cfg.control_percent > 0 and m.round = cfg.round and ops.ad_test_counted(m.member_id)
  ),
  acts as (
    select a.member_id from (
      select l.user_id as member_id, l.created_at from social.likes l
      union all select c.author_id, c.created_at from social.comments c
      union all select r.reposter_id, r.created_at from social.reposts r
      union all select s.member_id, s.saved_at from social.saves s) a
    join drawn d on d.member_id = a.member_id
    where a.created_at >= greatest(d.assigned_at, (select cut.at from cut))
  ),
  per as (
    select d.grp, pg_catalog.count(*) as members,
           pg_catalog.sum((select pg_catalog.count(*) from visits v, cfg where v.member_id = d.member_id and v.round = cfg.round)) as visits,
           pg_catalog.sum((select coalesce(pg_catalog.sum(v.seconds), 0) from visits v, cfg where v.member_id = d.member_id and v.round = cfg.round)) as seconds,
           pg_catalog.sum((select pg_catalog.count(*) from acts a where a.member_id = d.member_id)) as actions,
           pg_catalog.count(*) filter (where d.assigned_at < pg_catalog.now() - interval '2 days') as day1_due,
           pg_catalog.count(*) filter (where d.assigned_at < pg_catalog.now() - interval '2 days' and b.day1) as day1_back,
           pg_catalog.count(*) filter (where d.assigned_at < pg_catalog.now() - interval '14 days') as day7_due,
           pg_catalog.count(*) filter (where d.assigned_at < pg_catalog.now() - interval '14 days' and b.day7) as day7_back
    from drawn d
    cross join lateral (
      -- Back the day after they joined the comparison; back in their second week.
      select coalesce(pg_catalog.bool_or(v.last_at >= d.assigned_at + interval '1 day' and v.started_at < d.assigned_at + interval '2 days'), false) as day1,
             coalesce(pg_catalog.bool_or(v.last_at >= d.assigned_at + interval '7 days' and v.started_at < d.assigned_at + interval '14 days'), false) as day7
      from ops.ad_test_visits v where v.member_id = d.member_id) b
    group by d.grp
  )
  select pg_catalog.jsonb_build_object(
    'since', t.since, 'members', t.members, 'shown', t.shown, 'viewed', t.viewed, 'clicks', t.clicks, 'passed', t.passed,
    'hidden', t.hidden, 'settled', t.settled, 'abandoned', t.abandoned,
    'content_views', (select coalesce(pg_catalog.sum(v.n), 0) from views v),
    'content_views_ads', (select coalesce(pg_catalog.sum(v.n), 0) from views v where v.grp = 'ads'),
    'by_ad', case when t.members >= 10 then
               (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ad', b.ad, 'shown', b.shown, 'viewed', b.viewed, 'clicks', b.clicks, 'hidden', b.hidden) order by b.viewed desc, b.ad)
                from (select r.ad, pg_catalog.count(*) as shown, pg_catalog.count(r.viewed_at) as viewed, pg_catalog.count(r.clicked_at) as clicks, pg_catalog.count(r.hidden_at) as hidden
                      from rows r group by r.ad) b)
             end,
    'groups', case when (select pg_catalog.count(*) from per where per.members >= 10) = 2 then
                (select pg_catalog.jsonb_object_agg(p.grp, pg_catalog.jsonb_build_object(
                          'members', p.members, 'visits', p.visits, 'seconds', p.seconds, 'actions', p.actions,
                          'views', (select coalesce(pg_catalog.sum(v.n), 0) from views v, cfg where v.grp = p.grp and v.round = cfg.round),
                          'day1_due', p.day1_due, 'day1_back', p.day1_back, 'day7_due', p.day7_due, 'day7_back', p.day7_back)) from per p)
              end,
    'settings', (select pg_catalog.jsonb_build_object('every', c.posts_per_ad, 'control', c.control_percent, 'cpm_cents', c.cpm_cents, 'cpc_cents', c.cpc_cents,
                          'creator', c.creator_percent, 'fan_pool', c.fan_pool_percent) from cfg c),
    'every_since', (select pg_catalog.min(s.set_at) from ops.ad_test_settings s, cfg
                    where s.id > coalesce((select pg_catalog.max(o.id) from ops.ad_test_settings o where o.posts_per_ad <> cfg.posts_per_ad), 0)),
    'control_since', (select pg_catalog.min(s.set_at) from ops.ad_test_settings s, cfg where s.round = cfg.round and cfg.control_percent > 0))
  from t;
$$;
comment on function ops.ad_test_report(integer) is 'Test ads in the feed (20270201000000): totals over the last days, genuine members only, per ad and per group only from 10 members. Server only; read by public.app_founder_ad_test.';
revoke all on function ops.ad_test_report(integer) from public, anon, authenticated, service_role;

create function public.app_founder_ad_test(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.ad_test_report(p_days) || pg_catalog.jsonb_build_object('on', ops.feature_on('ad_test'));
end;
$$;
comment on function public.app_founder_ad_test(integer) is 'Founder only: what happened to the test ads, in totals (never a member), with the content views they went with and the settings (20270201000000). Readable while the switch is off.';
revoke all on function public.app_founder_ad_test(integer) from public, anon;
grant execute on function public.app_founder_ad_test(integer) to authenticated;

create function public.app_founder_ad_test_save(p_every integer, p_control integer, p_cpm_cents integer, p_cpc_cents integer, p_creator integer, p_fan_pool integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_now ops.ad_test_settings;
begin
  if p_every is null or p_control is null or p_cpm_cents is null or p_cpc_cents is null or p_creator is null or p_fan_pool is null
     or p_every not between 3 and 30 or p_control not between 0 and 50 or p_cpm_cents not between 0 and 100000 or p_cpc_cents not between 0 and 10000
     or p_creator not between 0 and 100 or p_fan_pool not between 0 and 100 or p_creator + p_fan_pool > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  lock table ops.ad_test_settings in share row exclusive mode;
  v_now := ops.ad_test_setting();
  if (v_now.posts_per_ad, v_now.control_percent, v_now.cpm_cents, v_now.cpc_cents, v_now.creator_percent, v_now.fan_pool_percent)
     = (p_every, p_control, p_cpm_cents, p_cpc_cents, p_creator, p_fan_pool) then
    return;
  end if;
  insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent)
  values (p_every, p_control, v_now.round + case when p_control <> v_now.control_percent then 1 else 0 end, p_cpm_cents, p_cpc_cents, p_creator, p_fan_pool);
end;
$$;
comment on function public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer) is 'Founder only: how often a test ad shows, the ad free group (changing it draws the groups afresh) and the assumptions of the simulation (20270201000000). Turns nothing on; pays and charges nothing.';
revoke all on function public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer) to authenticated;
