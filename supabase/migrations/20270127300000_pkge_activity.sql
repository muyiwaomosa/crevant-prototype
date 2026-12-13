-- SP-PRODUCT-003 v3.1 Package E (Staging): the Activity Centre. Founder authorization of Dec 12, 2026 (standing
-- execution authorization for the approved development scope). Held from member Production
-- (supabase/members-held-migrations.txt) until a separate release approval.
--
-- The Activity Centre opens from a bell in the header, with three tabs: Notifications, Conversations and My Activity.
-- Everything is read from records that already exist (likes, comments and replies, takes, follows, reposts, saves);
-- the only new record is when the member last looked at their notifications. No notification is sent anywhere: no
-- email, push or paid service. The app reads the bell's count with the existing 60 second background refresh.
--
--   1. The switch, activity_centre, created off. Off: every function below answers not_available.
--   2. social.activity_seen: when the member last opened Notifications (the bell's count is what came after).
--   3. social.activity_items: what others did that concerns the member (security invoker, read by the functions
--      below): likes, comments, replies to the member's comments, takes, follows, reposts and @mentions. Blocked and
--      suspended members are left out (social.visible_members), and so is the member's own activity, deleted content,
--      comments the post's creator hid, and comments in conversations the member muted (Package D).
--   4. public.app_activity, app_activity_summary, app_mark_activity_seen: Notifications and the bell.
--   5. public.app_my_activity: the member's own interaction history (comments, takes, reposts, likes and saves).
--   Conversations use Package D's public.app_my_conversations unchanged. Reward summaries are read in the app from the
--   member's existing points activity: nothing here reads or changes a ledger.
--
-- Nothing here changes an earning rule, a balance, a ledger row or a reward, and nothing is written to any table but
-- social.activity_seen.
--
-- Rollback: scripts/db/staging-rollback-pkge-activity.sql (tested by scripts/db/rollback-pkge-activity-test.sh).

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
  if not ('activity_centre' = any (v_list)) then
    v_list := v_list || 'activity_centre'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('activity_centre', false) on conflict (feature) do nothing;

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
    'activity_centre', ops.feature_on('activity_centre'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. When the member last opened Notifications.

create table social.activity_seen (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  seen_at timestamptz not null default pg_catalog.now()
);
comment on table social.activity_seen is 'Package E (20270127300000): when each member last opened Notifications in the Activity Centre. The bell counts what others did after it. Written only by public.app_mark_activity_seen.';
alter table social.activity_seen enable row level security;
revoke all on table social.activity_seen from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. What others did that concerns a member (the last 90 days, newest first).

create function social.activity_items(p_member uuid, p_before timestamptz, p_limit integer)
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

-- ---------------------------------------------------------------------------
-- 4. Notifications and the bell.

create function public.app_activity(p_before timestamptz default null, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'seen_at', v_seen,
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'kind', i.kind,
               'at', i.at,
               'actor', pg_catalog.jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name),
               'post_id', i.post_id,
               'comment_id', i.comment_id,
               'excerpt', pg_catalog.left(i.excerpt, 140),
               'new', v_seen is null or i.at > v_seen) order by i.at desc, i.kind, i.actor_id)
      from social.activity_items(v_uid, p_before, p_limit) i
      join social.visible_members a on a.id = i.actor_id), '[]'::jsonb));
end;
$$;
comment on function public.app_activity(timestamptz, integer) is 'Package E (20270127300000): the member''s notifications (at most 50 a page, newest first, before p_before), each marked new when it came after they last opened Notifications. Only while activity_centre is on.';
revoke all on function public.app_activity(timestamptz, integer) from public, anon;
grant execute on function public.app_activity(timestamptz, integer) to authenticated;

create function public.app_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    -- At most 100 are counted: the bell shows 99+ beyond that.
    'new', (select pg_catalog.count(*) from social.activity_items(v_uid, null, 100) i where v_seen is null or i.at > v_seen),
    'unread_replies', case when ops.feature_on('conversations') then coalesce((
       select pg_catalog.sum((c ->> 'unread')::integer) from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c), 0)
       else 0 end);
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000): the bell''s counts: notifications since the member last opened Notifications (at most 100 counted) and unread replies in followed conversations (while conversations is on). Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;

create function public.app_mark_activity_seen()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_at timestamptz := pg_catalog.now();
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  insert into social.activity_seen (member_id, seen_at) values (v_uid, v_at)
  on conflict (member_id) do update set seen_at = greatest(social.activity_seen.seen_at, excluded.seen_at);
  return v_at;
end;
$$;
comment on function public.app_mark_activity_seen() is 'Package E (20270127300000): records that the member opened Notifications now (the bell''s count starts again). Only while activity_centre is on.';
revoke all on function public.app_mark_activity_seen() from public, anon;
grant execute on function public.app_mark_activity_seen() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The member's own interaction history.

create function public.app_my_activity(p_before timestamptz default null, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'kind', y.kind,
             'at', y.at,
             'post_id', y.post_id,
             'comment_id', y.comment_id,
             'excerpt', pg_catalog.left(y.excerpt, 140),
             'author', pg_catalog.jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name),
             'post_excerpt', pg_catalog.left(s.body, 140)) order by y.at desc, y.kind, y.post_id)
    from (
      select x.* from (
        select 'comment'::text as kind, c.created_at as at, c.post_id, c.id as comment_id, c.body as excerpt
        from social.comments c where c.author_id = v_uid and c.deleted_at is null
        union all
        select 'take', r.created_at, r.original_post_id, null::uuid, t.body
        from social.reactions r join social.posts t on t.id = r.post_id and t.deleted_at is null
        where r.reactor_id = v_uid and r.original_post_id is not null
        union all
        select 'repost', r.created_at, r.post_id, null::uuid, null::text from social.reposts r where r.reposter_id = v_uid
        union all
        select 'like', l.created_at, l.post_id, null::uuid, null::text from social.likes l where l.user_id = v_uid
        union all
        select 'save', v.saved_at, v.post_id, null::uuid, null::text from social.saves v where v.member_id = v_uid
      ) x
      where p_before is null or x.at < p_before
      order by x.at desc, x.kind, x.post_id
      limit p_limit) y
    join social.posts s on s.id = y.post_id and s.deleted_at is null
    join social.visible_members a on a.id = s.author_id), '[]'::jsonb);
end;
$$;
comment on function public.app_my_activity(timestamptz, integer) is 'Package E (20270127300000): the member''s own history, newest first (at most 50 a page, before p_before): comments, takes, reposts, likes and saves, each with the post it was on. Posts that are gone, or whose creator is blocked or suspended, are left out. Only while activity_centre is on.';
revoke all on function public.app_my_activity(timestamptz, integer) from public, anon;
grant execute on function public.app_my_activity(timestamptz, integer) to authenticated;
