-- Undoes 20270205000000 (test ads in videos). Tested locally by scripts/db/rollback-video-ads-test.sh.
-- Written for Staging; on member Production only by the founder's decision, after a fresh backup.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-video-ads.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE VIDEO ADS' -f ...
--
-- The everyday way back needs no database change: switch ad_test_video off in Control Center. None is shown or counted then,
-- and the totals so far stay readable.
--
-- What was counted for ads in videos and their settings are deleted: copy the figures first. An ad hidden only in a video shows in
-- the feed again. public.app_features (20270202000000's), public.app_ad_test (20270204000000's) and ops.video_lab_report
-- (20270202000000's) are exactly as before; the ad_test_video switch (its change history is kept) and the migration record go.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, ad_test_video is on
-- (switch it off first), or another function uses one of its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE VIDEO ADS' then
    raise exception 'apply needs the confirmation phrase: REMOVE VIDEO ADS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270205000000')
     or not exists (select 1 from ops.feature_switches where feature = 'ad_test_video')
     or to_regclass('ops.ad_video_views') is null
     or to_regclass('ops.ad_video_settings') is null
     or to_regprocedure('public.app_ad_video(uuid, boolean)') is null
     or to_regprocedure('public.app_ad_video_shown(uuid, uuid, text, integer)') is null
     or to_regprocedure('public.app_ad_video_mark(uuid, text, integer)') is null
     or to_regprocedure('public.app_founder_ad_video(integer)') is null
     or to_regprocedure('public.app_founder_ad_video_save(integer, integer)') is null
     or to_regprocedure('ops.ad_video_minutes(uuid, uuid, boolean)') is null
     or to_regprocedure('ops.ad_hidden(uuid)') is null
     or to_regprocedure('ops.ad_file_bytes(text)') is null
     or to_regprocedure('ops.ad_video_setting()') is null
     or to_regprocedure('ops.ad_video_spots(integer, integer)') is null
     or position('ad_test_video' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270205000000 video ads), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270205000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('ad_test_video') then
    raise exception 'refused, nothing changed: ad_test_video is on; switch it off in Control Center first';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_ad_video(uuid, boolean)'::regprocedure,
                        'public.app_ad_video_shown(uuid, uuid, text, integer)'::regprocedure,
                        'public.app_ad_video_mark(uuid, text, integer)'::regprocedure,
                        'public.app_founder_ad_video(integer)'::regprocedure,
                        'public.app_founder_ad_video_save(integer, integer)'::regprocedure,
                        'ops.ad_video_minutes(uuid, uuid, boolean)'::regprocedure,
                        'ops.ad_hidden(uuid)'::regprocedure,
                        'ops.ad_file_bytes(text)'::regprocedure,
                        'ops.ad_video_setting()'::regprocedure,
                        'ops.ad_video_spots(integer, integer)'::regprocedure,
                        'public.app_features()'::regprocedure,
                        'public.app_ad_test()'::regprocedure,
                        'ops.video_lab_report(integer)'::regprocedure)
      and p.prosrc ~ '(ops\.ad_video_|ops\.ad_hidden|ops\.ad_file_bytes|app_ad_video|app_founder_ad_video)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270205000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

-- As they were (their grants are kept by create or replace).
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
    'hidden', coalesce((select pg_catalog.jsonb_agg(distinct v.ad) from ops.ad_test_views v
                        where v.member_id = v_uid and v.hidden_at is not null), '[]'::jsonb),
    'discover', (ops.ad_test_setting()).discover and ops.ad_test_real_notice_accepted(v_uid),
    'ads', coalesce((select pg_catalog.jsonb_agg(ops.ad_test_card(c) order by c.created_at, c.ad) from ops.ad_test_ads_for(v_uid) c), '[]'::jsonb));
end;
$$;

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

drop function public.app_ad_video(uuid, boolean);
drop function public.app_ad_video_shown(uuid, uuid, text, integer);
drop function public.app_ad_video_mark(uuid, text, integer);
drop function public.app_founder_ad_video(integer);
drop function public.app_founder_ad_video_save(integer, integer);
drop function ops.ad_video_minutes(uuid, uuid, boolean);
drop function ops.ad_hidden(uuid);
drop function ops.ad_file_bytes(text);
drop function ops.ad_video_setting();
drop function ops.ad_video_spots(integer, integer);
drop table ops.ad_video_views;
drop table ops.ad_video_settings;

-- The switch, and the switch list without it (every other switch kept, in order; its history is kept).
delete from ops.feature_switches where feature = 'ad_test_video';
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'ad_test_video' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270205000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: test ads in videos are removed (what was counted for them and their settings deleted); app_features, app_ad_test and the lab are as before; every member, post, video, feed ad, campaign, ledger row and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
