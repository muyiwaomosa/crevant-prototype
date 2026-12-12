-- Staging only: undoes 20270126900000 (SP-PRODUCT-003 v3.1 Package A: the earning rules read, membership interest
-- amounts and repost mutes). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-pkga-my-split-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pkga-my-split.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE A' -f ...
--
-- Puts back public.app_features as 20270126000000 left it, public.app_home_feed_page as 20261231700000 left it and
-- public.app_record_support_intent with the Support Intent choice check as 20261201000000 left them; drops the earning
-- rules read, the interest dialog step, the founder's interest counts, the repost mute functions and tables, the three
-- switches and the migration record. Every Support Intent, event, post, follow and repost is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, a Package A switch
-- was ever changed (its history is kept), any Support Intent uses an amount the earlier options did not allow (those
-- rows are members' own choices and are kept), any repost mute was ever recorded (members' own choices), or another
-- function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING PACKAGE A' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING PACKAGE A';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126900000')
     or to_regprocedure('public.app_earning_rules()') is null
     or to_regclass('social.repost_mutes') is null or to_regclass('social.repost_mute_events') is null
     or to_regprocedure('intent.support_amount(text)') is null
     or (select count(*) from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes')) <> 3 then
    raise exception 'refused: expected objects are missing (20270126900000 Package A), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126900000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes') and enabled)
     or exists (select 1 from ops.feature_switch_events where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes')) then
    raise exception 'refused, nothing changed: a Package A switch was changed (its history is kept)';
  end if;
  if exists (select 1 from intent.support_intents where choice not in ('usd_3', 'usd_5', 'usd_10', 'not_sure', 'withdrawn')) then
    raise exception 'refused, nothing changed: a Support Intent uses an amount the earlier options did not allow (members'' own choices are kept)';
  end if;
  if exists (select 1 from social.repost_mute_events) then
    raise exception 'refused, nothing changed: a repost mute was recorded (members'' own choices are kept)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_earning_rules()'::regprocedure, 'public.app_record_support_interest_step(uuid, text)'::regprocedure,
                        'public.app_founder_membership_interest()'::regprocedure, 'public.app_mute_reposts(uuid)'::regprocedure,
                        'public.app_unmute_reposts(uuid)'::regprocedure, 'public.app_reposts_muted(uuid)'::regprocedure,
                        'ops.support_interest_record(uuid, uuid, text)'::regprocedure, 'ops.membership_interest_report()'::regprocedure,
                        'ops.repost_mute_record(uuid, uuid, text)'::regprocedure, 'sim.referral_points()'::regprocedure,
                        'intent.support_amount(text)'::regprocedure, 'public.app_record_support_intent(uuid, text)'::regprocedure,
                        'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)'::regprocedure,
                        'public.app_features()'::regprocedure)
      and (p.prosrc ~ '\m(app_earning_rules|app_record_support_interest_step|app_founder_membership_interest|app_mute_reposts|app_unmute_reposts|app_reposts_muted)\M'
           or p.prosrc ~ '\m(ops\.(support_interest_record|membership_interest_report|repost_mute_record)|sim\.referral_points|intent\.support_amount|social\.repost_mutes|social\.repost_mute_events)\M'
           or p.prosrc ~ '''(my_split_tabs|membership_interest|repost_mutes)''')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270126900000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

-- Switches, exactly as 20270126000000 left app_features.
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
    'community_champions', ops.feature_on('community_champions'));
end;
$$;

-- Home, exactly as 20261231700000 wrote it.
create or replace function public.app_home_feed_page(
  p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  activity_at timestamptz, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text,
  reposters jsonb, reposter_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_filter text := coalesce(p_filter, 'all');
  v_official uuid;
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if v_filter not in ('all', 'following', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  -- The official account (held 20261225000000) exists only where that migration is applied; Home leaves its
  -- posts out (they have their own slot). Read dynamically, so nothing here depends on the held migration.
  if pg_catalog.to_regclass('social.' || 'official_account') is not null then
    execute 'select o.user_id from social.' || 'official_account o' into v_official;
  end if;
  return query
  with sharers as (
    -- People the member follows whose reposts may introduce a post: visible to the member (no block either
    -- way, not suspended), profile not hidden by moderation, not muted. in_clique: in the member's Clique.
    select f.creator_id as reposter_id,
           exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null) as in_clique
    from social.follows f
    join social.visible_members vm on vm.id = f.creator_id
    where f.follower_id = v_uid
      and f.creator_id <> v_uid  -- UX-43: the member's own reposts are never a source
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
      and not exists (select 1 from social.profile_details d where d.user_id = f.creator_id and d.hidden_at is not null)
  ),
  introduced as (
    -- Each post's introduction for this member: the earliest first-ever repost (append-only, undone ones
    -- included) among eligible reposters. It never moves while one of them still reposts the post.
    select rf.post_id, pg_catalog.min(rf.first_at) as at,
           pg_catalog.bool_or(r.post_id is not null) as active,
           pg_catalog.bool_or(r.post_id is not null and sh.in_clique) as active_clique
    from sharers sh
    join social.repost_firsts rf on rf.reposter_id = sh.reposter_id
    left join social.reposts r on r.reposter_id = rf.reposter_id and r.post_id = rf.post_id
    group by rf.post_id
  ),
  items as (
    -- Originals: followed (or the Clique's) posts at their publishing time, never moved by reposts. Never the
    -- member's own (UX-43).
    select s.id as post_id, s.created_at as at, false as via_repost
    from social.posts s
    where s.deleted_at is null
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and case when v_filter = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    union all
    -- Reposted: creators the member does not follow (never the member's own posts, UX-43), at the introduction time.
    select i.post_id, i.at, true
    from introduced i
    join social.posts s on s.id = i.post_id
    where i.active
      and (v_filter <> 'clique' or i.active_clique)
      and s.deleted_at is null
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  page as (
    select i.post_id, i.at, i.via_repost
    from items i
    join social.posts s on s.id = i.post_id
    join social.visible_members p on p.id = s.author_id
    where (p_before_at is null or (i.at, i.post_id) < (p_before_at, p_before_id))
    order by i.at desc, i.post_id desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ),
  attribution as (
    -- Eligible reposters with an active repost, for the reposted entries on this page only; the same names
    -- and count in every filter.
    select pg.post_id, vm.id as reposter_id, vm.username, vm.display_name,
           pg_catalog.row_number() over (partition by pg.post_id
             order by coalesce(rf.first_at, r.created_at), vm.id) as n,
           pg_catalog.count(*) over (partition by pg.post_id) as total
    from page pg
    join social.reposts r on r.post_id = pg.post_id
    join sharers sh on sh.reposter_id = r.reposter_id
    join social.visible_members vm on vm.id = r.reposter_id
    left join social.repost_firsts rf on rf.reposter_id = r.reposter_id and rf.post_id = r.post_id
    where pg.via_repost
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select pg_catalog.count(*) from social.likes l where l.post_id = s.id),
         (select pg_catalog.count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         pg.at,
         a1.reposter_id, a1.username, a1.display_name,
         case when pg.via_repost then
           coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.reposter_id, 'username', a.username, 'display_name', a.display_name) order by a.n)
                     from attribution a where a.post_id = pg.post_id and a.n <= 2), '[]'::jsonb)
         else '[]'::jsonb end,
         coalesce(a1.total, 0)::integer
  from page pg
  join social.posts s on s.id = pg.post_id
  join social.visible_members p on p.id = s.author_id
  left join attribution a1 on a1.post_id = pg.post_id and a1.n = 1
  order by pg.at desc, pg.post_id desc;
end;
$$;
comment on function public.app_home_feed_page(text, timestamptz, uuid, integer) is 'Home (SP-UX-002 M4, 20261231700000): one row per original post, newest first, paged on (activity_at, id). Never the member''s own posts or reposts (UX-43). Followed (or, with ''clique'', the Clique''s) posts at their publishing time, never moved by reposts; posts by creators the member does not follow, introduced by reposts of people the member follows (or the Clique) at the earliest first-ever repost among them, never moved again; up to two reposter names the member may see and the reposter count. No muted, blocked, suspended, hidden, deleted or official posts.';

-- Support Intent, exactly as 20261201000000 wrote it.
create or replace function public.app_record_support_intent(p_creator uuid, p_choice text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_current text;
begin
  if p_creator is null or p_creator = v_uid then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_choice is null or p_choice not in ('usd_3', 'usd_5', 'usd_10', 'not_sure', 'withdrawn') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not social.is_member(p_creator) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:support_intent:' || v_uid::text, 0));
  select i.choice into v_current from intent.support_intents i
  where i.member_id = v_uid and i.creator_id = p_creator
  order by i.recorded_at desc, i.id desc limit 1;
  if v_current is not distinct from p_choice or (v_current is null and p_choice = 'withdrawn') then
    return; -- nothing changes, nothing is recorded twice
  end if;
  if (select count(*) from intent.support_intents i where i.member_id = v_uid and i.recorded_at > pg_catalog.now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into intent.support_intents (member_id, creator_id, choice) values (v_uid, p_creator, p_choice);
end;
$$;
comment on function public.app_record_support_intent(uuid, text) is 'Records a non-binding Support Intent ($3, $5 or $10 a month, not sure yet, or withdrawn). Never a payment or pledge; nothing is charged.';
alter table intent.support_intents drop constraint support_intents_choice_check;
alter table intent.support_intents add constraint support_intents_choice_check
  check (choice in ('usd_3', 'usd_5', 'usd_10', 'not_sure', 'withdrawn'));
comment on column intent.support_intents.choice is null;

drop function public.app_earning_rules();
drop function public.app_record_support_interest_step(uuid, text);
drop function public.app_founder_membership_interest();
drop function public.app_mute_reposts(uuid);
drop function public.app_unmute_reposts(uuid);
drop function public.app_reposts_muted(uuid);
drop function ops.support_interest_record(uuid, uuid, text);
drop function ops.membership_interest_report();
drop function ops.repost_mute_record(uuid, uuid, text);
drop function sim.referral_points();
drop function intent.support_amount(text);
drop table social.repost_mute_events;
drop table social.repost_mutes;

-- The switches, and the switch list without them (every other switch kept, in order).
delete from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes');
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
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o)
                  where l.x not in ('my_split_tabs', 'membership_interest', 'repost_mutes') order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270126900000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: Package A is removed (app_features, Home and the Support Intent recorder are as before it; the earning rules read, interest steps, founder counts, repost mutes and the three switches are gone); every Support Intent, event, post, follow and repost was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
