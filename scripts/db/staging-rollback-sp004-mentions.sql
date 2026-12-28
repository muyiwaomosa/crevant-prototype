-- Staging only: undoes 20270127900000 (SP-PRODUCT-004 v1.1 B1: recorded @mentions). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-sp004-mentions-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp004-mentions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 MENTIONS' -f ...
--
-- The everyday way back is the switch: with mentions off, Notifications reads mentions from the text exactly as
-- before. This removes the migration: puts back social.activity_items as 20270127300000 wrote it and
-- public.app_features as 20270127800000 left it, drops the triggers, the recording functions, the suggestions
-- function, social.mentions, the switch and the migration record. The recorded mentions are dropped with their table;
-- they are only derived from post and comment text, which is all kept, so every member, post and comment stays as is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, the switch was ever
-- changed (its history is kept; turn it off instead), or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP004 MENTIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP004 MENTIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270127900000')
     or to_regclass('social.mentions') is null
     or to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is null
     or to_regprocedure('public.app_mention_suggestions(text, integer)') is null
     or not exists (select 1 from ops.feature_switches where feature = 'mentions')
     or (select count(*) from pg_trigger where tgname = 'mentions_record' and not tgisinternal
           and tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) <> 2 then
    raise exception 'refused: expected objects are missing (20270127900000 mentions), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270127900000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'mentions' and enabled)
     or exists (select 1 from ops.feature_switch_events where feature = 'mentions') then
    raise exception 'refused, nothing changed: the mentions switch was changed (its history is kept)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_features()'::regprocedure, 'social.activity_items(uuid, timestamptz, integer)'::regprocedure,
                        'ops.mention_handles(text)'::regprocedure, 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure,
                        'ops.mentions_from_post()'::regprocedure, 'ops.mentions_from_comment()'::regprocedure,
                        'public.app_mention_suggestions(text, integer)'::regprocedure)
      and (p.prosrc ~ '''mentions''' or p.prosrc ~ 'social\.mentions\M' or p.prosrc ~ 'ops\.(mention_handles|record_mentions|mentions_from_)')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270127900000';
  end if;
end $$;

lock table ops.feature_switches, social.posts, social.comments in share row exclusive mode;

select count(*) as recorded_mentions_dropped from social.mentions;

-- Recording stops first.
drop trigger mentions_record on social.posts;
drop trigger mentions_record on social.comments;
drop function ops.mentions_from_post();
drop function ops.mentions_from_comment();
drop function ops.record_mentions(text, uuid, uuid, text);
drop function ops.mention_handles(text);
drop function public.app_mention_suggestions(text, integer);

-- Notifications, exactly as 20270127300000 wrote it (mentions read from the text).
create or replace function social.activity_items(p_member uuid, p_before timestamptz, p_limit integer)
returns table (kind text, at timestamptz, actor_id uuid, post_id uuid, comment_id uuid, excerpt text)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select p.username from public.profiles p where p.id = p_member
  ), mine as (
    select s.id from social.posts s where s.author_id = p_member and s.deleted_at is null
  ), live_comments as (
    select c.id, c.post_id, c.author_id, c.body, c.created_at
    from social.comments c
    where c.deleted_at is null and c.author_id <> p_member
      and c.created_at > pg_catalog.now() - interval '90 days'
      and (p_before is null or c.created_at < p_before)
      and not social.comment_hidden(c.id)
      and social.conversation_state(p_member, c.post_id) <> 'muted'
  ), replies as (
    select 'reply'::text as kind, c.created_at as at, c.author_id as actor_id, c.post_id, c.id as comment_id, c.body as excerpt
    from live_comments c
    join social.comment_replies r on r.comment_id = c.id
    join social.comments pc on pc.id = r.parent_id and pc.author_id = p_member and pc.deleted_at is null
  ), items as (
    select 'like'::text, l.created_at, l.user_id, l.post_id, null::uuid, null::text
    from social.likes l
    where l.post_id in (select id from mine) and l.user_id <> p_member
      and l.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or l.created_at < p_before)
    union all
    select * from replies
    union all
    select 'comment', c.created_at, c.author_id, c.post_id, c.id, c.body
    from live_comments c
    where c.post_id in (select id from mine) and c.id not in (select r.comment_id from replies r)
    union all
    select 'mention', c.created_at, c.author_id, c.post_id, c.id, c.body
    from live_comments c, me
    where c.post_id not in (select id from mine) and c.id not in (select r.comment_id from replies r)
      and c.body ~* ('(^|[^a-z0-9_])@' || me.username || '([^a-z0-9_]|$)')
    union all
    select 'mention', s.created_at, s.author_id, s.id, null::uuid, s.body
    from social.posts s, me
    where s.deleted_at is null and s.author_id <> p_member
      and s.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or s.created_at < p_before)
      and s.body ~* ('(^|[^a-z0-9_])@' || me.username || '([^a-z0-9_]|$)')
    union all
    select 'take', x.created_at, x.reactor_id, x.post_id, null::uuid, t.body
    from social.reactions x
    join social.posts t on t.id = x.post_id and t.deleted_at is null
    where x.original_post_id in (select id from mine) and x.reactor_id <> p_member
      and x.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or x.created_at < p_before)
    union all
    select 'follow', f.followed_at, f.follower_id, null::uuid, null::uuid, null::text
    from social.follows f
    where f.creator_id = p_member and f.follower_id <> p_member
      and f.followed_at > pg_catalog.now() - interval '90 days' and (p_before is null or f.followed_at < p_before)
    union all
    select 'repost', r.created_at, r.reposter_id, r.post_id, null::uuid, null::text
    from social.reposts r
    where r.post_id in (select id from mine) and r.reposter_id <> p_member
      and r.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or r.created_at < p_before)
  )
  select i.* from items i (kind, at, actor_id, post_id, comment_id, excerpt)
  join social.visible_members a on a.id = i.actor_id
  order by i.at desc, i.kind, i.actor_id
  limit p_limit
$$;
comment on function social.activity_items(uuid, timestamptz, integer) is 'Package E (20270127300000): what others did that concerns the member in the last 90 days, newest first: likes, comments and reposts of their posts, replies to their comments, takes on their posts, follows and @mentions. Never the member''s own activity, blocked or suspended members, deleted or hidden content, or muted conversations.';
revoke all on function social.activity_items(uuid, timestamptz, integer) from public, anon, authenticated;

drop table social.mentions;

-- Switches, exactly as 20270127800000 left app_features.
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
    'composer_v2', ops.feature_on('composer_v2'));
end;
$$;

-- The switch, and the switch list without it (every other switch kept, in order).
delete from ops.feature_switches where feature in ('mentions');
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x not in ('mentions') order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270127900000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: recorded mentions are removed (Notifications reads mentions from the text, app_features is as before, the mentions switch is gone); every member, post and comment was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
