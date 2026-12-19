-- Staging only: undoes 20270129800000 (SP-PRODUCT-005 B3.5: @mentions in the lines of text of sequenced reactions).
-- Never run it against a Production project. Tested locally by scripts/db/rollback-sp005-sequenced-mentions-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-sequenced-mentions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 SEQUENCED MENTIONS' -f ...
--
-- The everyday way back is the switch: off, a reaction's lines of text are not read and the next edit of its caption
-- records the caption only, as before. This removes the migration: drops the take_segments mentions trigger and its
-- function, puts back ops.record_mentions exactly as 20270128900000 wrote it (source, comment and grants), drops
-- ops.mention_text, puts back public.app_features exactly as 20270129200000 wrote it, removes the switch and the
-- migration record. Every member, post, reaction, piece, comment, mention row, acceptance, ledger and other switch is
-- kept (rows recorded from lines stay until their reaction is next edited, deleted or restored).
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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 SEQUENCED MENTIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 SEQUENCED MENTIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129800000')
     or not exists (select 1 from ops.feature_switches where feature = 'sequenced_mentions')
     or position('sequenced_mentions' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0
     or to_regprocedure('ops.mention_text(text, uuid, text)') is null
     or to_regprocedure('ops.mentions_from_take_segment()') is null
     or to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is null
     or position('ops.mention_text(' in (select prosrc from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure)) = 0
     or not exists (select 1 from pg_trigger where tgrelid = 'social.take_segments'::regclass and tgname = 'mentions_record') then
    raise exception 'refused: expected objects are missing (20270129800000 SP-PRODUCT-005 sequenced mentions), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129800000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switch_events where feature = 'sequenced_mentions') then
    raise exception 'refused, nothing changed: the sequenced_mentions switch was changed (its history is kept)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_features()'::regprocedure,
                        'ops.record_mentions(text, uuid, uuid, text)'::regprocedure,
                        'ops.mention_text(text, uuid, text)'::regprocedure,
                        'ops.mentions_from_take_segment()'::regprocedure)
      and (p.prosrc ~ '''sequenced_mentions'''
           or p.prosrc ~ 'ops\.(mention_text|mentions_from_take_segment)\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270129800000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop trigger mentions_record on social.take_segments;
drop function ops.mentions_from_take_segment();

-- Recording, exactly as 20270128900000 left it.
create or replace function ops.record_mentions(p_kind text, p_item uuid, p_author uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select coalesce(pg_catalog.array_agg(r.id order by r.ord), '{}'::uuid[]) into v_ids
  from (
    select p.id, h.ord
    from unnest(ops.mention_handles(p_body)) with ordinality as h(handle, ord)
    join public.profiles p on p.username = h.handle
    where p.id <> p_author
      -- someone members can see: complete profile, active membership (or the official account or an active sample
      -- creator), not suspended ...
      and exists (select 1 from social.visible_members v where v.id = p.id)
      -- ... and no block either way with the author (checked by id, whoever is signed in).
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_author and b.blocked_id = p.id)
                         or (b.blocker_id = p.id and b.blocked_id = p_author))
      -- 20270128900000: and who accepted a Member Privacy Notice that discloses mentions (1.4 or later), whatever is
      -- required now.
      and exists (select 1 from ops.policy_acceptances a
                  cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
                  where a.user_id = p.id and a.document = 'privacy'
                    and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 4)))
    order by h.ord
    limit 10
  ) r;

  delete from social.mentions m
  where m.item_kind = p_kind and m.item_id = p_item and not (m.mentioned_id = any (v_ids));

  insert into social.mentions (item_kind, item_id, mentioned_id, author_id)
  select p_kind, p_item, x.id, p_author from unnest(v_ids) as x(id)
  on conflict (item_kind, item_id, mentioned_id) do nothing;
end;
$$;
comment on function ops.record_mentions(text, uuid, uuid, text) is 'SP-PRODUCT-004 B1 (20270127900000), SP-PRODUCT-004A (20270128900000): records who a post or comment mentions (at most 10 members the author can see, never the author, only members who accepted Member Privacy Notice 1.4 or later) and drops members an edit no longer names. Called only by the mentions triggers and the restore of a deleted item.';
revoke all on function ops.record_mentions(text, uuid, uuid, text) from public, anon, authenticated;

drop function ops.mention_text(text, uuid, text);

-- Switches, exactly as 20270129200000 (the newest definition before this migration) left app_features.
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
    'founder_intelligence', ops.feature_on('founder_intelligence'));
end;
$$;

-- The switch, and the switch list without it (every other switch kept, in order).
delete from ops.feature_switches where feature = 'sequenced_mentions';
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'sequenced_mentions' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270129800000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the sequenced_mentions switch, ops.mention_text and the take_segments mentions trigger are removed; ops.record_mentions and app_features are as before them; every member, post, reaction, piece, comment, mention row and ledger was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
