-- Staging only: undoes 20270128300000 (SP-PRODUCT-004 v1.1 3.3: sequenced takes). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp004-take-sequence-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp004-take-sequence.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 TAKE SEQUENCE' -f ...
--
-- The everyday way back is the switch: with take_sequencing off, takes show as ordinary takes. This removes the
-- migration: puts back public.app_features as 20270128200000 left it and ops.queue_hidden_media as 20261213000000
-- wrote it, and drops the three functions, the delete trigger, the table, the switch and the migration record. The
-- table can only hold rows if the switch was ever turned on, which this refuses, so every member, post, take and
-- upload is kept as it is.
--
-- Refuses, changing nothing, if the record or the switch is missing, a later migration is recorded, the switch was
-- ever changed (its history is kept; turn it off instead), pieces were stored, or another function uses an object.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP004 TAKE SEQUENCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP004 TAKE SEQUENCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270128300000')
     or not exists (select 1 from ops.feature_switches where feature = 'take_sequencing')
     or to_regclass('social.take_segments') is null
     or to_regprocedure('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)') is null
     or to_regprocedure('public.app_take_segments(uuid[])') is null
     or to_regprocedure('public.app_take_segment_videos(uuid[])') is null
     or to_regprocedure('ops.take_segments_on_delete()') is null
     or not exists (select 1 from pg_trigger where tgname = 'take_segments_on_delete' and tgrelid = 'social.posts'::regclass)
     or position('take_segments' in pg_get_functiondef('ops.queue_hidden_media(text, text)'::regprocedure)) = 0
     or position('take_sequencing' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270128300000 sequenced takes), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270128300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'take_sequencing' and enabled)
     or exists (select 1 from ops.feature_switch_events where feature = 'take_sequencing')
     or exists (select 1 from social.take_segments) then
    raise exception 'refused, nothing changed: the take_sequencing switch was changed or pieces were stored (they are kept)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_features()'::regprocedure, 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure,
                        'public.app_take_segments(uuid[])'::regprocedure, 'public.app_take_segment_videos(uuid[])'::regprocedure,
                        'ops.take_segments_on_delete()'::regprocedure, 'ops.queue_hidden_media(text, text)'::regprocedure)
      and (p.prosrc ~ '''take_sequencing''' or p.prosrc ~ 'take_segments|app_create_sequenced_reaction|app_take_segment')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270128300000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop trigger take_segments_on_delete on social.posts;
drop function ops.take_segments_on_delete();
drop function public.app_take_segment_videos(uuid[]);
drop function public.app_take_segments(uuid[]);
drop function public.app_create_sequenced_reaction(uuid, text, uuid, jsonb);
drop table social.take_segments;

-- Pilot close, exactly as 20261213000000 wrote it.
create or replace function ops.queue_hidden_media(p_actor text, p_confirm text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
  u record;
begin
  if p_actor is null or char_length(p_actor) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'refused: give an actor label (not an email address)';
  end if;
  if p_confirm is distinct from 'DELETE HIDDEN PILOT PHOTOS' then
    raise exception 'refused: confirm with the exact phrase DELETE HIDDEN PILOT PHOTOS';
  end if;
  for u in select x.full_path, x.feed_path, x.kind from social.posts s
           join social.post_media m on m.post_id = s.id join social.media_uploads x on x.id = m.upload_id
           where s.hidden_at is not null loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'pilot close: hidden post');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'pilot close: hidden post');
    n := n + 1;
  end loop;
  insert into ops.media_admin_events (actor, action, detail)
  values (p_actor, 'hidden_media_queued', pg_catalog.format('%s hidden photo or video post(s) queued for deletion', n));
  return n;
end;
$$;

-- Switches, exactly as 20270128200000 left app_features.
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
    'creator_styling', ops.feature_on('creator_styling'));
end;
$$;

delete from ops.feature_switches where feature = 'take_sequencing';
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'take_sequencing' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270128300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: sequenced takes are removed (app_features and pilot close are as before them); every member, post, take and upload was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
