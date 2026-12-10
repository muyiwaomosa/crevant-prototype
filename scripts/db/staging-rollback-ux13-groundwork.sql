-- Staging only: undoes 20270126000000 (SP-UX-002 v1.3 — Engagement & Experience
-- Update, S1 groundwork part 1). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-ux13-groundwork-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-groundwork.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 GROUNDWORK' -f scripts/db/staging-rollback-ux13-groundwork.sql
--
-- Removes the ten SP-UX-002 v1.3 switches (their names leave the switch list,
-- the rest kept in order), public.app_post_topics, public.app_my_feedback,
-- public.app_founder_feedback_link, social.member_interest_nodes (its rows are
-- only copies of legacy topics, which stay in social.member_topics) and its copy
-- function, sim.recognition_awards, ops.feedback.duplicate_of and the wider type
-- and status lists; restores public.app_features, public.app_feedback_submit and
-- public.app_founder_feedback_set_status exactly as before 20270126000000, with
-- their comments and grants; removes the migration record. Every member,
-- feedback entry, legacy topic, post, label and other switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- the migration has acted: a switch was ever changed, feedback uses a new type
-- or status, a member saved an interest of their own, or a recognition award is
-- recorded (those records are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array['public.app_post_topics(uuid[])', 'public.app_my_feedback(integer)',
    'public.app_founder_feedback_link(uuid, uuid)', 'social.member_interests_copy_legacy(bigint)'];
  sw constant text[] := array['ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover', 'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 GROUNDWORK' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 GROUNDWORK';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126000000')
     or (select count(*) from ops.feature_switches where feature = any (sw)) <> 10
     or to_regclass('social.member_interest_nodes') is null or to_regclass('sim.recognition_awards') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'feedback' and column_name = 'duplicate_of')
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270126000000 ux13 groundwork), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = any (sw) and enabled)
     or exists (select 1 from ops.feature_switch_events where feature = any (sw)) then
    raise exception 'refused, nothing changed: an SP-UX-002 v1.3 switch was changed (its history is kept)';
  end if;
  if exists (select 1 from ops.feedback where category in ('feature', 'experience', 'bug', 'general')
                or status in ('accepted', 'building', 'verified', 'recognised', 'linked') or duplicate_of is not null)
     or exists (select 1 from social.member_interest_nodes where source <> 'legacy_copy')
     or exists (select 1 from sim.recognition_awards) then
    raise exception 'refused, nothing changed: feedback uses a new type or status, a member saved their own interests or a recognition award is recorded, and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.oid <> 'public.app_features()'::regprocedure
               and p.oid <> 'public.app_feedback_submit(text, text, text, uuid)'::regprocedure
               and p.oid <> 'public.app_founder_feedback_set_status(uuid, text)'::regprocedure
               and p.prosrc ~ '(app_post_topics|app_my_feedback|app_founder_feedback_link|member_interest_nodes|member_interests_copy_legacy|recognition_awards|duplicate_of|ux13_|feedback_recognition|community_champions)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table ops.feedback in share row exclusive mode;

drop function public.app_post_topics(uuid[]);
drop function public.app_my_feedback(integer);
drop function public.app_founder_feedback_link(uuid, uuid);
drop function social.member_interests_copy_legacy(bigint);
drop table social.member_interest_nodes;
drop table sim.recognition_awards;

-- The three functions exactly as before 20270126000000 (comments and grants are unchanged by create or replace).
create or replace function public.app_features()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$function$;

create or replace function public.app_feedback_submit(p_category text, p_feature text, p_body text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_member();
  v_body text := pg_catalog.regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
  v_id uuid;
begin
  if p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_category is null or p_category not in ('problem', 'improvement', 'praise') then
    raise exception 'invalid_category' using errcode = 'P0001', detail = 'Choose what kind of feedback this is.';
  end if;
  if p_feature is null or p_feature not in ('home', 'discover', 'profile', 'clique', 'post', 'create', 'catch_up', 'other') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 10 then
    raise exception 'feedback_too_short' using errcode = 'P0001', detail = 'Please write at least 10 characters.';
  end if;
  if char_length(v_body) > 1000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_body ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;

  -- One send at a time per member, so the checks below can't race.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('feedback:' || v_uid::text, 0));

  -- A retried or double-tapped send: the entry it already made.
  select f.id into v_id from ops.feedback f where f.submitter_id = v_uid and f.client_request_id = p_request_id;
  if v_id is not null then
    return v_id;
  end if;
  -- The same text sent again within 10 minutes: the first entry.
  select f.id into v_id from ops.feedback f
  where f.submitter_id = v_uid and f.body = v_body and f.created_at > pg_catalog.now() - interval '10 minutes'
  order by f.created_at desc limit 1;
  if v_id is not null then
    return v_id;
  end if;

  if (select count(*) from ops.feedback f where f.submitter_id = v_uid and f.created_at > pg_catalog.now() - interval '10 minutes') >= 3
     or (select count(*) from ops.feedback f where f.submitter_id = v_uid and f.created_at > pg_catalog.now() - interval '1 day') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  insert into ops.feedback (submitter_id, category, feature, body, cohort, client_request_id)
  values (v_uid, p_category, p_feature, v_body,
          (select a.cohort from ops.member_access a where a.user_id = v_uid), p_request_id)
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.app_founder_feedback_set_status(p_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_founder();
  v_from text;
begin
  if p_status is null or p_status not in ('new', 'reviewing', 'planned', 'resolved', 'closed') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select f.status into v_from from ops.feedback f where f.id = p_id for update;
  if v_from is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_from = p_status then
    return;
  end if;
  update ops.feedback set status = p_status, updated_at = pg_catalog.now() where id = p_id;
  insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status)
  values (p_id, v_uid, 'founder', 'status_changed', v_from, p_status);
end;
$function$;

alter table ops.feedback drop constraint feedback_not_own_duplicate;
alter table ops.feedback drop constraint feedback_linked_check;
alter table ops.feedback drop column duplicate_of;
alter table ops.feedback drop constraint feedback_status_check;
alter table ops.feedback add constraint feedback_status_check
  check (status in ('new', 'reviewing', 'planned', 'resolved', 'closed'));
alter table ops.feedback drop constraint feedback_category_check;
alter table ops.feedback add constraint feedback_category_check
  check (category in ('problem', 'improvement', 'praise'));

-- The switches, and their names in the switch list (the rest kept in order).
delete from ops.feature_switches where feature = any (array['ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover', 'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions']);
do $$
declare
  v_list text[];
  x text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 11 or not ('ux13_navigation' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  foreach x in array array['ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover', 'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions'] loop
    v_list := pg_catalog.array_remove(v_list, x);
  end loop;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270126000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-UX-002 v1.3 groundwork (ten switches, post topics, my feedback, duplicate link, member interests copy, recognition record) is removed; app_features, feedback submit and status are as before; every member, feedback entry, legacy topic, post, label and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
