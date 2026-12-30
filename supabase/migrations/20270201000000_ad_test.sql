-- Test ads in the feed (founder, Dec 30, 2026: "we can create placeholders and track the CTR and impressions"; "Build
-- feed ads first"). Additive only; behind one new switch, ad_test, created OFF. It stays off until the Member Privacy
-- Notice that covers test ads (1.8 or later) is published and required; turning it on is the founder's separate step.
--
--   1. The switch ad_test (off), named by public.app_features (20270131990000's body plus the new name).
--   2. ops.ad_test_views: one row each time a member saw a test ad (half of it on screen for a second), and whether they
--      tapped it, scrolled on past it or hid it. Closed to members. Deleted with the account.
--   3. public.app_ad_test (is it on for the caller, and the ads they hid), app_ad_test_seen and app_ad_test_mark.
--   4. public.app_founder_ad_test: the founder's totals. Never a member; per ad only from 10 members.
--
-- A test ad is a made up advertiser drawn by the app itself, always labelled "Test ad": no advertiser, no money, no link
-- out of Splitpost, and the same for everyone (nothing about the member chooses it). This is apart from the ads schema
-- (real, managed advertisers, switch ads), which it neither reads nor changes.
--
-- Points, rewards, views and ledgers: seeing, tapping or hiding a test ad earns nothing, and nothing here writes them. The
-- founder's totals count the first views the app already records (social.post_views), to say how many ads go with 1,000.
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
-- 2. What happened to each test ad.

create table ops.ad_test_views (
  id         uuid primary key,
  member_id  uuid not null references auth.users (id) on delete cascade,
  ad         text not null check (ad ~ '^[a-z][a-z0-9_]{1,39}$'),
  slot       integer not null check (slot between 1 and 500),
  seen_at    timestamptz not null default pg_catalog.now(),
  clicked_at timestamptz,
  passed_at  timestamptz,
  hidden_at  timestamptz
);
create index ad_test_views_by_member on ops.ad_test_views (member_id, seen_at);
create index ad_test_views_by_time on ops.ad_test_views (seen_at);
comment on table ops.ad_test_views is 'Test ads in the feed (20270201000000): one row each time a member saw one, with whether they tapped it, scrolled on or hid it. The id comes from the app, so a repeated call counts once. No money, no points; deleted with the account.';
comment on column ops.ad_test_views.ad is 'Which made up ad (named in the app, src/app/testAds.ts).';
comment on column ops.ad_test_views.slot is 'Its place in that Home visit: 1 for the first test ad, 2 for the next.';
alter table ops.ad_test_views enable row level security;
revoke all on table ops.ad_test_views from public, anon, authenticated, service_role;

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

-- ---------------------------------------------------------------------------
-- 3. The member's side.

create function public.app_ad_test()
returns jsonb
language plpgsql
stable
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
    'hidden', coalesce((select pg_catalog.jsonb_agg(distinct v.ad) from ops.ad_test_views v
                        where v.member_id = v_uid and v.hidden_at is not null), '[]'::jsonb));
end;
$$;
comment on function public.app_ad_test() is 'Test ads in the feed (20270201000000): whether they are on for the caller (the switch, and a privacy notice that covers them accepted), and the ones the caller hid.';
revoke all on function public.app_ad_test() from public, anon;
grant execute on function public.app_ad_test() to authenticated;

create function public.app_ad_test_seen(p_id uuid, p_ad text, p_slot integer)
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
  if not ops.feature_on('ad_test') or not ops.ad_test_notice_accepted(v_uid) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- Nobody sees 200 ads in a day by scrolling: past that, nothing more is counted.
  if (select pg_catalog.count(*) from ops.ad_test_views v where v.member_id = v_uid and v.seen_at > pg_catalog.now() - interval '24 hours') >= 200 then
    return;
  end if;
  insert into ops.ad_test_views (id, member_id, ad, slot) values (p_id, v_uid, p_ad, p_slot) on conflict (id) do nothing;
end;
$$;
comment on function public.app_ad_test_seen(uuid, text, integer) is 'Test ads in the feed (20270201000000): the caller saw one (half of it on screen for a second). The app''s id counts it once. Earns nothing.';
revoke all on function public.app_ad_test_seen(uuid, text, integer) from public, anon;
grant execute on function public.app_ad_test_seen(uuid, text, integer) to authenticated;

create function public.app_ad_test_mark(p_id uuid, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_id is null or p_what is null or p_what not in ('click', 'pass', 'hide') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- Only the caller's own, only after it was seen, each once.
  update ops.ad_test_views v
  set clicked_at = case when p_what = 'click' then coalesce(v.clicked_at, pg_catalog.now()) else v.clicked_at end,
      passed_at  = case when p_what = 'pass'  then coalesce(v.passed_at, pg_catalog.now())  else v.passed_at end,
      hidden_at  = case when p_what = 'hide'  then coalesce(v.hidden_at, pg_catalog.now())  else v.hidden_at end
  where v.id = p_id and v.member_id = v_uid;
end;
$$;
comment on function public.app_ad_test_mark(uuid, text) is 'Test ads in the feed (20270201000000): the caller tapped (click), scrolled on past (pass) or hid (hide) a test ad they saw. Each counts once. Earns nothing.';
revoke all on function public.app_ad_test_mark(uuid, text) from public, anon;
grant execute on function public.app_ad_test_mark(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The founder's totals.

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

create function ops.ad_test_report(p_days integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with rows as materialized (
    select v.* from ops.ad_test_views v
    where v.seen_at > pg_catalog.now() - pg_catalog.make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
      and v.member_id in (select m.member_id from (select distinct x.member_id from ops.ad_test_views x) m where ops.ad_test_counted(m.member_id))
  ),
  t as (
    select pg_catalog.count(*) as seen, pg_catalog.count(r.clicked_at) as clicks, pg_catalog.count(r.passed_at) as passed,
           pg_catalog.count(r.hidden_at) as hidden, pg_catalog.count(distinct r.member_id) as members, pg_catalog.min(r.seen_at) as since
    from rows r
  ),
  -- First views of posts since the first test ad, by the members who can be shown one.
  views as (
    select pg_catalog.count(*) as n
    from t join social.post_views p on p.viewed_at >= t.since
    where p.viewer_id in (select m.user_id from (select distinct a.user_id from ops.policy_acceptances a where a.document = 'privacy') m
                          where ops.ad_test_notice_accepted(m.user_id) and ops.ad_test_counted(m.user_id))
  )
  select pg_catalog.jsonb_build_object(
    'since', t.since, 'members', t.members, 'seen', t.seen, 'clicks', t.clicks, 'passed', t.passed, 'hidden', t.hidden,
    'post_views', (select n from views),
    'by_ad', case when t.members >= 10 then
               (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ad', b.ad, 'seen', b.seen, 'clicks', b.clicks, 'hidden', b.hidden) order by b.seen desc, b.ad)
                from (select r.ad, pg_catalog.count(*) as seen, pg_catalog.count(r.clicked_at) as clicks, pg_catalog.count(r.hidden_at) as hidden
                      from rows r group by r.ad) b)
             end)
  from t;
$$;
comment on function ops.ad_test_report(integer) is 'Test ads in the feed (20270201000000): totals over the last days, genuine members only, per ad only from 10 members. Server only; read by public.app_founder_ad_test.';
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
comment on function public.app_founder_ad_test(integer) is 'Founder only: what happened to the test ads, in totals (never a member), with the post views they went with (20270201000000). Readable while the switch is off.';
revoke all on function public.app_founder_ad_test(integer) from public, anon;
grant execute on function public.app_founder_ad_test(integer) to authenticated;
