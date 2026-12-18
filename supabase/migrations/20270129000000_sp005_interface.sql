-- SP-PRODUCT-005 (Staging): interface foundations for 005B and 005F. Founder decisions of Dec 18, 2026 (begin
-- independent implementation of the reaction visual identity, profile improvements and Activity simplification; no
-- Production activation). Held from member Production until a separate release approval.
--
--   1. Three switches, created OFF, changed only by the founder in Operational switches, with a reason:
--        reaction_identity  the Splitpost reaction icon and the "X reacted to Y" identity on reactions (app only);
--        profile_reactions  a profile's Posts and Reactions tabs list originals and reactions separately;
--        activity_feed      one chronological Activity feed with per-item unread state and Mark all as read.
--      public.app_features names them, keeping every switch it named before.
--   2. public.app_member_posts_kind_page: a member's originals or reactions, newest first, with exactly the columns,
--      visibility (blocks, suspensions, deleted and hidden posts) and paging of app_member_posts_page.
--      public.app_member_post_counts: how many originals, reactions and reposts of theirs a viewer can see.
--   3. social.activity_read and social.activity_item_reads: the member's read state for Activity items (a "read
--      through" time from Mark all as read, and single items opened since). public.app_activity_feed lists the same
--      items as app_activity, each with a stable key, unread and the post's media; app_mark_activity_read and
--      app_mark_all_activity_read write the read state. The bell (app_activity_summary, app_mark_activity_seen) is
--      unchanged.
--
-- Nothing here reads or writes points, rewards, sessions, views, awards, balances or ledgers, and nothing earns.
-- Saving, reposting and reading Activity still earn nothing new.
--
-- Rollback: turn the switches off. Full removal: scripts/db/staging-rollback-sp005-interface.sql.

-- ---------------------------------------------------------------------------
-- 1. The switches.

do $$
declare
  v_list text[];
  v_new text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  foreach v_new in array array['reaction_identity', 'profile_reactions', 'activity_feed'] loop
    if not (v_new = any (v_list)) then
      v_list := v_list || v_new;
    end if;
  end loop;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled)
values ('reaction_identity', false), ('profile_reactions', false), ('activity_feed', false)
on conflict (feature) do nothing;

-- 1b. The app's switch list.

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
    'activity_feed', ops.feature_on('activity_feed'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. A profile's originals and reactions.

create function public.app_member_posts_kind_page(
  p_member uuid, p_kind text, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('profile_reactions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('originals', 'reactions') or p_member is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.deleted_at is null
    and s.author_id = p_member
    and (exists (select 1 from social.reactions x where x.post_id = s.id)) = (p_kind = 'reactions')
    and (p_before_at is null or (s.created_at, s.id) < (p_before_at, p_before_id))
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer) is 'SP-PRODUCT-005 (20270129000000): a member''s live originals (p_kind originals) or reactions (p_kind reactions), newest first, with the columns, visibility and paging of app_member_posts_page, so a profile''s Posts and Reactions tabs never list the same post twice. Only while profile_reactions is on.';
revoke all on function public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer) to authenticated;

create function public.app_member_post_counts(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('profile_reactions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if v_uid is null or p_member is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.visible_members v where v.id = p_member) then
    return pg_catalog.jsonb_build_object('originals', 0, 'reactions', 0, 'reposts', 0);
  end if;
  return pg_catalog.jsonb_build_object(
    'originals', (select pg_catalog.count(*) from social.posts s
                  where s.author_id = p_member and s.deleted_at is null
                    and not exists (select 1 from social.reactions x where x.post_id = s.id)),
    'reactions', (select pg_catalog.count(*) from social.posts s
                  join social.reactions x on x.post_id = s.id
                  where s.author_id = p_member and s.deleted_at is null),
    'reposts', (select pg_catalog.count(*) from social.reposts r
                join social.posts s on s.id = r.post_id and s.deleted_at is null
                join social.visible_members a on a.id = s.author_id
                where r.reposter_id = p_member));
end;
$$;
comment on function public.app_member_post_counts(uuid) is 'SP-PRODUCT-005 (20270129000000): how many of a member''s live originals, reactions and reposts the viewer can see (reposts of hidden, deleted, blocked or suspended members'' posts are not counted). Zero for a member the viewer cannot see. Only while profile_reactions is on.';
revoke all on function public.app_member_post_counts(uuid) from public, anon;
grant execute on function public.app_member_post_counts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Activity read state.

create table social.activity_read (
  member_id    uuid primary key references auth.users (id) on delete cascade,
  read_through timestamptz not null
);
comment on table social.activity_read is 'SP-PRODUCT-005 (20270129000000): when each member last chose Mark all as read in Activity: every item up to then is read. Written only by public.app_mark_all_activity_read.';
alter table social.activity_read enable row level security;
revoke all on table social.activity_read from public, anon, authenticated;

create table social.activity_item_reads (
  member_id uuid not null references auth.users (id) on delete cascade,
  item_key  text not null check (item_key ~ '^[0-9a-f]{32}$'),
  read_at   timestamptz not null default pg_catalog.now(),
  primary key (member_id, item_key)
);
comment on table social.activity_item_reads is 'SP-PRODUCT-005 (20270129000000): Activity items a member opened (by key, see social.activity_item_key) after their last Mark all as read. Written only by public.app_mark_activity_read; cleared up to read_through by public.app_mark_all_activity_read.';
alter table social.activity_item_reads enable row level security;
revoke all on table social.activity_item_reads from public, anon, authenticated;

create function social.activity_item_key(p_kind text, p_at timestamptz, p_actor uuid, p_post uuid, p_comment uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.md5(pg_catalog.concat_ws('|', p_kind, p_actor::text, coalesce(p_post::text, ''), coalesce(p_comment::text, ''),
                                             pg_catalog.to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')))
$$;
comment on function social.activity_item_key(text, timestamptz, uuid, uuid, uuid) is 'SP-PRODUCT-005 (20270129000000): the stable key of an Activity item (what happened, who, on which post or comment, and when).';
revoke all on function social.activity_item_key(text, timestamptz, uuid, uuid, uuid) from public, anon, authenticated;

create function public.app_activity_feed(p_before timestamptz default null, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_through timestamptz;
begin
  if not (ops.feature_on('activity_centre') and ops.feature_on('activity_feed')) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select r.read_through into v_through from social.activity_read r where r.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'read_through', v_through,
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'key', k.key,
               'kind', i.kind,
               'at', i.at,
               'actor', pg_catalog.jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name),
               'post_id', i.post_id,
               'comment_id', i.comment_id,
               'excerpt', pg_catalog.left(i.excerpt, 140),
               'media', case when i.post_id is null then null else social.post_media_json(i.post_id) end,
               'unread', (v_through is null or i.at > v_through)
                         and not exists (select 1 from social.activity_item_reads x where x.member_id = v_uid and x.item_key = k.key))
             order by i.at desc, i.kind, i.actor_id)
      from social.activity_items(v_uid, p_before, p_limit) i
      join social.visible_members a on a.id = i.actor_id
      cross join lateral (select social.activity_item_key(i.kind, i.at, i.actor_id, i.post_id, i.comment_id) as key) k), '[]'::jsonb));
end;
$$;
comment on function public.app_activity_feed(timestamptz, integer) is 'SP-PRODUCT-005 (20270129000000): the member''s Activity as one chronological feed (the items of app_activity, at most 50 a page, newest first, before p_before), each with a stable key, the post''s media and whether it is unread (after the last Mark all as read and not opened since). Only while activity_centre and activity_feed are on.';
revoke all on function public.app_activity_feed(timestamptz, integer) from public, anon;
grant execute on function public.app_activity_feed(timestamptz, integer) to authenticated;

create function public.app_mark_activity_read(p_keys text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_count integer;
begin
  if not (ops.feature_on('activity_centre') and ops.feature_on('activity_feed')) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_keys is null or pg_catalog.cardinality(p_keys) < 1 or pg_catalog.cardinality(p_keys) > 50
     or exists (select 1 from unnest(p_keys) k where k is null or k !~ '^[0-9a-f]{32}$') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.activity_item_reads (member_id, item_key)
  select distinct v_uid, k from unnest(p_keys) k
  on conflict (member_id, item_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function public.app_mark_activity_read(text[]) is 'SP-PRODUCT-005 (20270129000000): records that the member opened these Activity items (at most 50 keys). A key only ever marks the member''s own copy of an item. Only while activity_centre and activity_feed are on.';
revoke all on function public.app_mark_activity_read(text[]) from public, anon;
grant execute on function public.app_mark_activity_read(text[]) to authenticated;

create function public.app_mark_all_activity_read()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_at timestamptz := pg_catalog.now();
begin
  if not (ops.feature_on('activity_centre') and ops.feature_on('activity_feed')) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  insert into social.activity_read (member_id, read_through) values (v_uid, v_at)
  on conflict (member_id) do update set read_through = greatest(social.activity_read.read_through, excluded.read_through);
  delete from social.activity_item_reads x where x.member_id = v_uid and x.read_at <= v_at;
  return v_at;
end;
$$;
comment on function public.app_mark_all_activity_read() is 'SP-PRODUCT-005 (20270129000000): Mark all as read: every Activity item up to now is read (single-item records up to now are no longer needed and are cleared). Only while activity_centre and activity_feed are on.';
revoke all on function public.app_mark_all_activity_read() from public, anon;
grant execute on function public.app_mark_all_activity_read() to authenticated;
