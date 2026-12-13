-- SP-PRODUCT-004 v1.1, backend addition B1 (Staging): recorded @mentions. Founder development authorization of Dec 13,
-- 2026; design in docs/sp-product-004/MENTIONS.md. Held from member Production (supabase/members-held-migrations.txt)
-- until a separate release approval.
--
--   1. The mentions switch, created off.
--   2. social.mentions: one row per member mentioned in one post or comment, keyed by member id (never a handle).
--   3. Recording (owner-run ops functions, like ops.standing_guard): triggers on social.posts and social.comments (insert, and an edit of the text) read the handles with
--      the rule Notifications already uses, resolve each to a member id at that moment, and keep at most 10 per item.
--      Never the author, never a member the author cannot see (blocked either way, suspended, no active membership).
--      An edit adds newly named members and removes members no longer named; a member still named keeps their row.
--      Recording starts when this is applied and runs whatever the switch says. There is no backfill.
--   4. social.activity_items: with the switch on, the two mention branches read social.mentions and check again that
--      the item is live, not hidden, not in a muted conversation, and that the author is still visible to the member.
--      Off, Notifications works exactly as before.
--   5. public.app_mention_suggestions: people to offer while writing @, connected people first. Reads only.
--   6. public.app_features: names the switch.
--
-- Nothing here reads or writes points, rewards, views, balances, awards or ledgers. Mentions earn nothing. No publish,
-- comment or edit function changes (recording is done by triggers, the pattern the classification queue uses), so the
-- app works unchanged against a database without this migration.
--
-- Rollback: turn the switch off (Notifications then reads the text, as before). Full removal:
-- scripts/db/staging-rollback-sp004-mentions.sql.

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
  if not ('mentions' = any (v_list)) then
    v_list := v_list || 'mentions'::text;
    alter table ops.feature_switches drop constraint feature_switches_feature_check;
    execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                              (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
  end if;
end $$;
insert into ops.feature_switches (feature, enabled) values ('mentions', false) on conflict (feature) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The table.

create table social.mentions (
  item_kind    text not null check (item_kind in ('post', 'comment')),
  item_id      uuid not null,
  mentioned_id uuid not null references public.profiles (id) on delete cascade,
  author_id    uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default pg_catalog.now(),
  primary key (item_kind, item_id, mentioned_id),
  constraint mentions_not_self check (mentioned_id <> author_id)
);
create index mentions_member on social.mentions (mentioned_id, created_at desc);
comment on table social.mentions is 'SP-PRODUCT-004 B1 (20270127900000): who was @mentioned in which post or comment, resolved to a member id when the text was written (so a later rename or reuse of a handle never moves a mention). At most one row per member per item and at most 10 members per item. Written only by the social.posts and social.comments triggers; read only by social.activity_items. Earns nothing.';
alter table social.mentions enable row level security;
revoke all on table social.mentions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Recording.

-- The distinct handles in a text, in the order they first appear: @handle at the start or after a character that is
-- not a letter, digit or underscore (so name@example.com is not a mention), and not running on into more handle
-- characters. The same rule Notifications reads text with.
create function ops.mention_handles(p_body text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(h.handle order by h.first_at), '{}'::text[])
  from (
    select m.match[1] as handle, min(m.ord) as first_at
    from pg_catalog.regexp_matches(pg_catalog.lower(coalesce(p_body, '')),
                                   '(?:^|[^a-z0-9_])@([a-z0-9_]{3,30})(?![a-z0-9_])', 'g') with ordinality as m(match, ord)
    group by m.match[1]
  ) h
$$;
comment on function ops.mention_handles(text) is 'SP-PRODUCT-004 B1 (20270127900000): the distinct @handles in a text, in the order they first appear, read with the rule Notifications uses.';
revoke all on function ops.mention_handles(text) from public, anon, authenticated;

-- Brings the recorded mentions of one item in line with its text.
create function ops.record_mentions(p_kind text, p_item uuid, p_author uuid, p_body text)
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
comment on function ops.record_mentions(text, uuid, uuid, text) is 'SP-PRODUCT-004 B1 (20270127900000): records who a post or comment mentions (at most 10 members the author can see, never the author) and drops members an edit no longer names. Called only by the mentions triggers.';
revoke all on function ops.record_mentions(text, uuid, uuid, text) from public, anon, authenticated;

create function ops.mentions_from_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ops.record_mentions('post', new.id, new.author_id, new.body);
  return null;
end;
$$;
revoke all on function ops.mentions_from_post() from public, anon, authenticated;

create function ops.mentions_from_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ops.record_mentions('comment', new.id, new.author_id, new.body);
  return null;
end;
$$;
revoke all on function ops.mentions_from_comment() from public, anon, authenticated;

create trigger mentions_record after insert or update of body on social.posts
  for each row execute function ops.mentions_from_post();
create trigger mentions_record after insert or update of body on social.comments
  for each row execute function ops.mentions_from_comment();

-- ---------------------------------------------------------------------------
-- 4. Notifications: the mention branches follow the switch.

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
    -- Mentions read from the text (as before) while the mentions switch is off ...
    select 'mention', c.created_at, c.author_id, c.post_id, c.id, c.body
    from live_comments c, me
    where not ops.feature_on('mentions')
      and c.post_id not in (select id from mine) and c.id not in (select r.comment_id from replies r)
      and c.body ~* ('(^|[^a-z0-9_])@' || me.username || '([^a-z0-9_]|$)')
    union all
    select 'mention', s.created_at, s.author_id, s.id, null::uuid, s.body
    from social.posts s, me
    where not ops.feature_on('mentions')
      and s.deleted_at is null and s.author_id <> p_member
      and s.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or s.created_at < p_before)
      and s.body ~* ('(^|[^a-z0-9_])@' || me.username || '([^a-z0-9_]|$)')
    union all
    -- ... and from social.mentions (20270127900000) while it is on, with every rule checked again now: the comment is
    -- live, not hidden, not in a muted conversation (live_comments), and not already counted as a comment or reply.
    select 'mention', m.created_at, c.author_id, c.post_id, c.id, c.body
    from social.mentions m
    join social.comments c on c.id = m.item_id
    where ops.feature_on('mentions') and m.item_kind = 'comment' and m.mentioned_id = p_member
      and m.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or m.created_at < p_before)
      and c.deleted_at is null and c.author_id <> p_member
      and not social.comment_hidden(c.id)
      and social.conversation_state(p_member, c.post_id) <> 'muted'
      and c.post_id not in (select id from mine)
      and not exists (select 1 from social.comment_replies r join social.comments pc on pc.id = r.parent_id
                      where r.comment_id = c.id and pc.author_id = p_member and pc.deleted_at is null)
    union all
    select 'mention', m.created_at, s.author_id, s.id, null::uuid, s.body
    from social.mentions m
    join social.posts s on s.id = m.item_id
    where ops.feature_on('mentions') and m.item_kind = 'post' and m.mentioned_id = p_member
      and s.deleted_at is null and s.hidden_at is null and s.author_id <> p_member
      and m.created_at > pg_catalog.now() - interval '90 days' and (p_before is null or m.created_at < p_before)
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
comment on function social.activity_items(uuid, timestamptz, integer) is 'Package E (20270127300000), SP-PRODUCT-004 B1 (20270127900000): what others did that concerns the member in the last 90 days, newest first: likes, comments and reposts of their posts, replies to their comments, takes on their posts, follows and @mentions (recorded mentions while mentions is on, read from the text while it is off). Never the member''s own activity, blocked or suspended members, deleted or hidden content, or muted conversations.';
revoke all on function social.activity_items(uuid, timestamptz, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Who to offer while writing @.

create function public.app_mention_suggestions(p_query text default '', p_limit integer default 8)
returns table (user_id uuid, username text, display_name text, connected boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := pg_catalog.ltrim(pg_catalog.lower(pg_catalog.btrim(coalesce(p_query, ''))), '@');
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 8);
begin
  if not ops.feature_on('mentions') or v_q !~ '^[a-z0-9_ ]{0,30}$' then
    return;
  end if;
  return query
  with ranked as (
    select v.id, v.username, v.display_name,
           case when exists (select 1 from social.clique_members c
                             where c.removed_at is null
                               and ((c.fan_id = v_uid and c.creator_id = v.id) or (c.creator_id = v_uid and c.fan_id = v.id))) then 1
                when exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = v.id) then 2
                when exists (select 1 from social.follows f where f.creator_id = v_uid and f.follower_id = v.id) then 3
                else 4 end as rank
    from social.visible_members v
    where v.id <> v_uid
      and (v_q = '' or v.username like v_q || '%' or pg_catalog.lower(v.display_name) like v_q || '%'
           or pg_catalog.lower(v.display_name) like '% ' || v_q || '%')
  )
  select r.id, r.username, r.display_name, r.rank < 4
  from ranked r
  where v_q <> '' or r.rank < 4
  order by r.rank, r.username
  limit v_limit;
end;
$$;
comment on function public.app_mention_suggestions(text, integer) is 'SP-PRODUCT-004 B1 (20270127900000): up to 8 members to offer while writing @, matched on handle or name: the member''s Clique first, then people they follow, then their followers, then other visible members (only once something is typed). Only members the caller can see. Reads only; empty while mentions is off.';
revoke all on function public.app_mention_suggestions(text, integer) from public, anon;
grant execute on function public.app_mention_suggestions(text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The app's switch list.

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
    'mentions', ops.feature_on('mentions'));
end;
$$;
