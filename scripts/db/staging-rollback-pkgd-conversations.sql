-- Staging only: undoes 20270127200000 (SP-PRODUCT-003 v3.1 Package D: enhanced conversations). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-pkgd-conversations-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pkgd-conversations.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE D' -f ...
--
-- Puts back public.app_features as 20270127100000 left it; drops the conversation functions and helpers, the six
-- conversation tables, the conversations switch and the migration record. Every member, post, comment and reaction is
-- kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, the conversations
-- switch was ever changed (its history is kept), any reply, follow choice, read mark, pin, hidden comment or shared
-- comment was recorded (members' own content and choices), or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING PACKAGE D' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING PACKAGE D';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270127200000')
     or to_regclass('social.comment_shares') is null
     or to_regclass('social.comment_moderation') is null
     or to_regclass('social.comment_pins') is null
     or to_regclass('social.conversation_reads') is null
     or to_regclass('social.conversation_prefs') is null
     or to_regclass('social.comment_replies') is null
     or to_regprocedure('public.app_conversation(uuid)') is null
     or to_regprocedure('public.app_add_conversation_comment(uuid, text, uuid, uuid)') is null
     or to_regprocedure('public.app_set_conversation_state(uuid, text)') is null
     or to_regprocedure('public.app_mark_conversation_read(uuid)') is null
     or to_regprocedure('public.app_pin_comment(uuid, boolean)') is null
     or to_regprocedure('public.app_hide_comment(uuid, boolean)') is null
     or to_regprocedure('public.app_my_conversations(integer)') is null
     or to_regprocedure('public.app_create_comment_reaction(uuid, text, uuid, uuid, text)') is null
     or to_regprocedure('public.app_take_comments(uuid[])') is null
     or to_regprocedure('social.conversation_unread(uuid, uuid)') is null
     or to_regprocedure('social.conversation_state(uuid, uuid)') is null
     or to_regprocedure('social.comment_hidden(uuid)') is null
     or not exists (select 1 from ops.feature_switches where feature = 'conversations') then
    raise exception 'refused: expected objects are missing (20270127200000 Package D), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270127200000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'conversations' and enabled)
     or exists (select 1 from ops.feature_switch_events where feature = 'conversations') then
    raise exception 'refused, nothing changed: the conversations switch was changed (its history is kept)';
  end if;
  if exists (select 1 from social.comment_shares) or exists (select 1 from social.comment_moderation) or exists (select 1 from social.comment_pins) or exists (select 1 from social.conversation_reads) or exists (select 1 from social.conversation_prefs) or exists (select 1 from social.comment_replies) then
    raise exception 'refused, nothing changed: a reply, follow choice, read mark, pin, hidden comment or shared comment was recorded (members'' own content and choices are kept)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_conversation(uuid)'::regprocedure,
                        'public.app_add_conversation_comment(uuid, text, uuid, uuid)'::regprocedure,
                        'public.app_set_conversation_state(uuid, text)'::regprocedure,
                        'public.app_mark_conversation_read(uuid)'::regprocedure,
                        'public.app_pin_comment(uuid, boolean)'::regprocedure,
                        'public.app_hide_comment(uuid, boolean)'::regprocedure,
                        'public.app_my_conversations(integer)'::regprocedure,
                        'public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure,
                        'public.app_take_comments(uuid[])'::regprocedure,
                        'social.conversation_unread(uuid, uuid)'::regprocedure,
                        'social.conversation_state(uuid, uuid)'::regprocedure,
                        'social.comment_hidden(uuid)'::regprocedure,
                        'public.app_features()'::regprocedure)
      and (p.prosrc ~ '\m(app_conversation|app_add_conversation_comment|app_set_conversation_state|app_mark_conversation_read|app_pin_comment|app_hide_comment|app_my_conversations|app_create_comment_reaction|app_take_comments)\M'
           or p.prosrc ~ '\msocial\.(comment_replies|conversation_prefs|conversation_reads|comment_pins|comment_moderation|comment_shares|comment_hidden|conversation_state|conversation_unread)\M'
           or p.prosrc ~ '''conversations''')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270127200000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

-- Switches, exactly as 20270127100000 left app_features.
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
    'reactions', ops.feature_on('reactions'));
end;
$$;

drop function public.app_conversation(uuid);
drop function public.app_add_conversation_comment(uuid, text, uuid, uuid);
drop function public.app_set_conversation_state(uuid, text);
drop function public.app_mark_conversation_read(uuid);
drop function public.app_pin_comment(uuid, boolean);
drop function public.app_hide_comment(uuid, boolean);
drop function public.app_my_conversations(integer);
drop function public.app_create_comment_reaction(uuid, text, uuid, uuid, text);
drop function public.app_take_comments(uuid[]);
drop function social.conversation_unread(uuid, uuid);
drop function social.conversation_state(uuid, uuid);
drop function social.comment_hidden(uuid);
drop table social.comment_shares;
drop table social.comment_moderation;
drop table social.comment_pins;
drop table social.conversation_reads;
drop table social.conversation_prefs;
drop table social.comment_replies;


-- The switch, and the switch list without it (every other switch kept, in order).
delete from ops.feature_switches where feature = 'conversations';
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'conversations' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270127200000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: Package D is removed (app_features is as Package C left it; the conversation tables, functions and switch are gone); every member, post, comment and reaction was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
