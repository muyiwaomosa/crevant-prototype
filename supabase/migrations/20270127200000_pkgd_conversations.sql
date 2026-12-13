-- SP-PRODUCT-003 v3.1 Package D (Staging): enhanced conversations. Founder authorization of Dec 12, 2026 (standing
-- execution authorization for the approved development scope). Held from member Production
-- (supabase/members-held-migrations.txt) until a separate release approval.
--
-- Comments stay where they are (social.comments, written through public.app_add_comment: the same text rules, rate
-- limit and request ids). This adds, beside them and behind one switch created off:
--
--   1. The switch, conversations. Off: nothing below can be written and the post page shows comments as before.
--   2. Threads and direct replies: social.comment_replies links a reply to the comment it answers and to its thread's
--      first comment. A thread is two levels on screen: a comment and its replies, each reply naming who it answers.
--   3. Follow and mute: social.conversation_prefs (following, muted or none). With no choice made, a member follows
--      the conversations on their own posts and those they have commented in.
--   4. Unread replies: social.conversation_reads (when the member last read a conversation); public.app_conversation
--      and public.app_my_conversations count what others wrote since.
--   5. Pinned comments and creator moderation: the post's creator may pin one comment (social.comment_pins) and hide
--      comments on their post (social.comment_moderation: hidden from everyone but the creator, who can show them
--      again, and the comment's author, who is told). Hiding a comment hides its replies. Reversible; governance
--      removal (deleted_at) is untouched.
--   6. Share a comment as a take: social.comment_shares records the comment a take quotes. The take itself is a
--      Package C reaction to the comment's post (public.app_create_reaction: the same rules, the one take per member
--      per post, and the same attribution, to the post's creator). The comment's author is credited on the card.
--   7. Comment deep links (/app/post/:id?comment=<id>) are frontend only.
--
-- Nothing here changes an earning rule, a balance, a ledger row or a reward; no comment, post or reaction is changed.
--
-- Rollback: scripts/db/staging-rollback-pkgd-conversations.sql (tested by scripts/db/rollback-pkgd-conversations-test.sh).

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
  if not ('conversations' = any (v_list)) then
    v_list := v_list || 'conversations'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('conversations', false) on conflict (feature) do nothing;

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
    'conversations', ops.feature_on('conversations'));
end;
$$;
-- ---------------------------------------------------------------------------
-- 2. Threads and direct replies.

create table social.comment_replies (
  comment_id uuid primary key references social.comments (id) on delete cascade,
  parent_id  uuid not null references social.comments (id) on delete cascade,
  root_id    uuid not null references social.comments (id) on delete cascade,
  post_id    uuid not null references social.posts (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  constraint comment_replies_not_itself check (comment_id <> parent_id and comment_id <> root_id)
);
comment on table social.comment_replies is 'Package D (20270127200000): a reply''s place in its thread: the comment it answers (parent) and the thread''s first comment (root), on the same post.';
create index comment_replies_by_root on social.comment_replies (root_id);
create index comment_replies_by_parent on social.comment_replies (parent_id);
create index comment_replies_by_post on social.comment_replies (post_id);
alter table social.comment_replies enable row level security;
revoke all on table social.comment_replies from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3 and 4. Follow, mute and unread replies.

create table social.conversation_prefs (
  member_id  uuid not null references auth.users (id) on delete cascade,
  post_id    uuid not null references social.posts (id) on delete cascade,
  state      text not null check (state in ('following', 'muted', 'none')),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (member_id, post_id)
);
comment on table social.conversation_prefs is 'Package D (20270127200000): a member''s choice for a post''s conversation: following, muted or none. With no row, a member follows the conversations on their own posts and those they have commented in.';
create index conversation_prefs_by_post on social.conversation_prefs (post_id);
alter table social.conversation_prefs enable row level security;
revoke all on table social.conversation_prefs from public, anon, authenticated;

create table social.conversation_reads (
  member_id uuid not null references auth.users (id) on delete cascade,
  post_id   uuid not null references social.posts (id) on delete cascade,
  read_at   timestamptz not null default pg_catalog.now(),
  primary key (member_id, post_id)
);
comment on table social.conversation_reads is 'Package D (20270127200000): when a member last read a post''s conversation, for unread replies.';
create index conversation_reads_by_post on social.conversation_reads (post_id);
alter table social.conversation_reads enable row level security;
revoke all on table social.conversation_reads from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Pinned comments and creator moderation.

create table social.comment_pins (
  post_id    uuid primary key references social.posts (id) on delete cascade,
  comment_id uuid not null unique references social.comments (id) on delete cascade,
  pinned_at  timestamptz not null default pg_catalog.now()
);
comment on table social.comment_pins is 'Package D (20270127200000): the one comment a post''s creator pinned to the top of its conversation.';
alter table social.comment_pins enable row level security;
revoke all on table social.comment_pins from public, anon, authenticated;

create table social.comment_moderation (
  comment_id uuid primary key references social.comments (id) on delete cascade,
  post_id    uuid not null references social.posts (id) on delete cascade,
  hidden_by  uuid not null references auth.users (id) on delete cascade,
  hidden_at  timestamptz not null default pg_catalog.now()
);
comment on table social.comment_moderation is 'Package D (20270127200000): comments a post''s creator hid on their post, with their replies: shown only to the creator (who can show them again) and to the comment''s author, who is told. Governance removal (social.comments.deleted_at) is separate and untouched.';
create index comment_moderation_by_post on social.comment_moderation (post_id);
alter table social.comment_moderation enable row level security;
revoke all on table social.comment_moderation from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. A comment shared as a take.

create table social.comment_shares (
  take_post_id      uuid primary key references social.reactions (post_id) on delete cascade,
  comment_id        uuid references social.comments (id) on delete set null,
  comment_author_id uuid not null references auth.users (id) on delete cascade,
  created_at        timestamptz not null default pg_catalog.now()
);
comment on table social.comment_shares is 'Package D (20270127200000): the comment a take quotes. The take is a Package C reaction to the comment''s post, with that post''s attribution; the comment''s author is credited on the card.';
create index comment_shares_by_comment on social.comment_shares (comment_id);
alter table social.comment_shares enable row level security;
revoke all on table social.comment_shares from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers (run with the caller's privileges; members cannot call them).

-- Whether the post's creator hid this comment or its thread's first comment.
create function social.comment_hidden(p_comment uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (select 1 from social.comment_moderation m
                 where m.comment_id = p_comment
                    or m.comment_id = (select r.root_id from social.comment_replies r where r.comment_id = p_comment));
$$;
comment on function social.comment_hidden(uuid) is 'Package D (20270127200000): whether the post''s creator hid this comment or the first comment of its thread.';
revoke all on function social.comment_hidden(uuid) from public, anon, authenticated;

-- following, muted or none: the member's choice, or by default following on their own posts and where they commented.
create function social.conversation_state(p_member uuid, p_post uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select c.state from social.conversation_prefs c where c.member_id = p_member and c.post_id = p_post),
    case when exists (select 1 from social.posts s where s.id = p_post and s.author_id = p_member)
           or exists (select 1 from social.comments c where c.post_id = p_post and c.author_id = p_member and c.deleted_at is null)
         then 'following' else 'none' end);
$$;
comment on function social.conversation_state(uuid, uuid) is 'Package D (20270127200000): following, muted or none for this member and post''s conversation (by default following on their own posts and where they commented).';
revoke all on function social.conversation_state(uuid, uuid) from public, anon, authenticated;

-- What others wrote in a followed conversation since the member last read it (or began following it). Zero when
-- the member does not follow it. Counts only what the member could see.
create function social.conversation_unread(p_member uuid, p_post uuid)
returns bigint
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_since timestamptz;
begin
  if social.conversation_state(p_member, p_post) <> 'following' then
    return 0;
  end if;
  v_since := greatest(
    coalesce((select r.read_at from social.conversation_reads r where r.member_id = p_member and r.post_id = p_post), '-infinity'::timestamptz),
    coalesce((select c.updated_at from social.conversation_prefs c where c.member_id = p_member and c.post_id = p_post),
             (select s.created_at from social.posts s where s.id = p_post and s.author_id = p_member),
             (select pg_catalog.min(c.created_at) from social.comments c where c.post_id = p_post and c.author_id = p_member and c.deleted_at is null),
             '-infinity'::timestamptz));
  return (select count(*) from social.comments c
          join social.visible_members a on a.id = c.author_id
          left join social.comment_replies r on r.comment_id = c.id
          left join social.comments rc on rc.id = r.root_id
          where c.post_id = p_post and c.deleted_at is null and c.author_id <> p_member and c.created_at > v_since
            and (r.root_id is null or rc.deleted_at is null)
            and not social.comment_hidden(c.id));
end;
$$;
comment on function social.conversation_unread(uuid, uuid) is 'Package D (20270127200000): comments by others in a conversation the member follows, since they last read it or began following it; 0 when not following.';
revoke all on function social.conversation_unread(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reading a conversation.

create function public.app_conversation(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_creator uuid;
begin
  select s.author_id into v_creator from social.posts s join social.visible_members p on p.id = s.author_id
  where s.id = p_post and s.deleted_at is null;
  if v_creator is null then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'post_id', p_post,
    'enabled', ops.feature_on('conversations'),
    'is_creator', v_creator = v_uid,
    'state', social.conversation_state(v_uid, p_post),
    'read_at', (select r.read_at from social.conversation_reads r where r.member_id = v_uid and r.post_id = p_post),
    'unread', social.conversation_unread(v_uid, p_post),
    'pinned_id', (select pn.comment_id from social.comment_pins pn where pn.post_id = p_post),
    'comments', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', x.id, 'parent_id', x.parent_id, 'root_id', x.root_id,
               'author', pg_catalog.jsonb_build_object('id', x.author_id, 'username', x.username, 'display_name', x.display_name),
               'reply_to', x.reply_to,
               'body', x.body, 'created_at', x.created_at, 'is_mine', x.author_id = v_uid,
               'hidden', x.hidden) order by x.created_at, x.id)
      from (
        select c.id, r.parent_id, r.root_id, c.author_id, a.username, a.display_name, c.body, c.created_at,
               social.comment_hidden(c.id) as hidden,
               (select pg_catalog.jsonb_build_object('id', pa.id, 'username', pa.username, 'display_name', pa.display_name)
                from social.comments pc join social.visible_members pa on pa.id = pc.author_id
                where pc.id = r.parent_id) as reply_to
        from social.comments c
        join social.visible_members a on a.id = c.author_id
        left join social.comment_replies r on r.comment_id = c.id
        where c.post_id = p_post and c.deleted_at is null
          -- A reply shows only under a live, visible first comment.
          and (r.root_id is null or exists (select 1 from social.comments rc join social.visible_members ra on ra.id = rc.author_id
                                            where rc.id = r.root_id and rc.deleted_at is null))
          -- Hidden by the creator: shown to the creator, and to the author of the comment that was hidden.
          and (v_creator = v_uid
               or not social.comment_hidden(c.id)
               or (c.author_id = v_uid and exists (select 1 from social.comment_moderation m where m.comment_id = c.id)
                   and (r.root_id is null or not social.comment_hidden(r.root_id))))
        order by c.created_at, c.id
        limit 500) x), '[]'::jsonb));
end;
$$;
comment on function public.app_conversation(uuid) is 'Package D (20270127200000): a post''s conversation for the signed-in member: comments with their thread (parent, first comment, who a reply answers), the pinned comment, hidden comments for the creator (and their own for each author), the member''s follow state, when they last read it and how many replies are unread. Null for a post the member cannot see.';
revoke all on function public.app_conversation(uuid) from public, anon;
grant execute on function public.app_conversation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Writing: every function below refuses while conversations is off.

create function public.app_add_conversation_comment(p_post uuid, p_body text, p_request_id uuid, p_parent uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_id uuid;
  v_parent uuid;
  v_root uuid;
begin
  if not ops.feature_on('conversations') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.comment:' || v_uid::text, 0));
  -- A repeat of a request already stored: the same comment in the same place, or request_reused.
  select c.id into v_id from social.comments c where c.author_id = v_uid and c.client_request_id = p_request_id;
  if v_id is not null then
    select r.parent_id into v_parent from social.comment_replies r where r.comment_id = v_id;
    if v_parent is distinct from p_parent then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return public.app_add_comment(p_post, p_body, p_request_id);
  end if;
  if p_parent is not null then
    if not exists (select 1 from social.comments c join social.visible_members a on a.id = c.author_id
                   where c.id = p_parent and c.post_id = p_post and c.deleted_at is null)
       or (social.comment_hidden(p_parent)
           and not exists (select 1 from social.posts s where s.id = p_post and s.author_id = v_uid)) then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    v_root := coalesce((select r.root_id from social.comment_replies r where r.comment_id = p_parent), p_parent);
  end if;
  -- The comment itself: the same text rules, rate limit and request id as every comment.
  v_id := public.app_add_comment(p_post, p_body, p_request_id);
  if p_parent is not null then
    insert into social.comment_replies (comment_id, parent_id, root_id, post_id) values (v_id, p_parent, v_root, p_post);
  end if;
  -- What the member just answered counts as read.
  insert into social.conversation_reads (member_id, post_id, read_at) values (v_uid, p_post, pg_catalog.now())
  on conflict (member_id, post_id) do update set read_at = greatest(social.conversation_reads.read_at, excluded.read_at);
  return v_id;
end;
$$;
comment on function public.app_add_conversation_comment(uuid, text, uuid, uuid) is 'Package D (20270127200000): adds a comment (through app_add_comment: the same rules, rate limit and request id), as a direct reply to another live, visible comment on the same post when p_parent is given. Marks the conversation read. Only while conversations is on.';
revoke all on function public.app_add_conversation_comment(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.app_add_conversation_comment(uuid, text, uuid, uuid) to authenticated;

create function public.app_set_conversation_state(p_post uuid, p_state text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('conversations') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_state is null or p_state not in ('following', 'muted', 'none') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.posts s join social.visible_members p on p.id = s.author_id where s.id = p_post and s.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into social.conversation_prefs (member_id, post_id, state) values (v_uid, p_post, p_state)
  on conflict (member_id, post_id) do update set state = excluded.state, updated_at = pg_catalog.now()
  where social.conversation_prefs.state is distinct from excluded.state;
  return p_state;
end;
$$;
comment on function public.app_set_conversation_state(uuid, text) is 'Package D (20270127200000): follow, mute or leave (none) a post''s conversation. Only while conversations is on.';
revoke all on function public.app_set_conversation_state(uuid, text) from public, anon;
grant execute on function public.app_set_conversation_state(uuid, text) to authenticated;

create function public.app_mark_conversation_read(p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('conversations') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.posts s join social.visible_members p on p.id = s.author_id where s.id = p_post and s.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into social.conversation_reads (member_id, post_id, read_at) values (v_uid, p_post, pg_catalog.now())
  on conflict (member_id, post_id) do update set read_at = greatest(social.conversation_reads.read_at, excluded.read_at);
end;
$$;
comment on function public.app_mark_conversation_read(uuid) is 'Package D (20270127200000): records that the member has read a post''s conversation up to now. Only while conversations is on.';
revoke all on function public.app_mark_conversation_read(uuid) from public, anon;
grant execute on function public.app_mark_conversation_read(uuid) to authenticated;

-- The post's creator only: pin one first comment (a new pin replaces the old one), or unpin it.
create function public.app_pin_comment(p_comment uuid, p_pinned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_post uuid;
begin
  if not ops.feature_on('conversations') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_comment is null or p_pinned is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select c.post_id into v_post from social.comments c
  join social.posts s on s.id = c.post_id and s.deleted_at is null
  join social.visible_members a on a.id = c.author_id
  where c.id = p_comment and c.deleted_at is null;
  if v_post is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.posts s where s.id = v_post and s.author_id = v_uid) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if not p_pinned then
    delete from social.comment_pins where post_id = v_post and comment_id = p_comment;
    return;
  end if;
  if exists (select 1 from social.comment_replies r where r.comment_id = p_comment) or social.comment_hidden(p_comment) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.comment_pins (post_id, comment_id) values (v_post, p_comment)
  on conflict (post_id) do update set comment_id = excluded.comment_id, pinned_at = pg_catalog.now()
  where social.comment_pins.comment_id is distinct from excluded.comment_id;
end;
$$;
comment on function public.app_pin_comment(uuid, boolean) is 'Package D (20270127200000): the post''s creator pins one first comment (not a reply, not a hidden one) to the top of the conversation, replacing any earlier pin, or unpins it. Only while conversations is on.';
revoke all on function public.app_pin_comment(uuid, boolean) from public, anon;
grant execute on function public.app_pin_comment(uuid, boolean) to authenticated;

-- The post's creator only: hide someone else's comment on their post (and its replies), or show it again.
create function public.app_hide_comment(p_comment uuid, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_post uuid;
  v_author uuid;
begin
  if not ops.feature_on('conversations') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_comment is null or p_hidden is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select c.post_id, c.author_id into v_post, v_author from social.comments c
  join social.posts s on s.id = c.post_id and s.deleted_at is null
  where c.id = p_comment and c.deleted_at is null;
  if v_post is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.posts s where s.id = v_post and s.author_id = v_uid) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if v_author = v_uid then
    raise exception 'cannot_hide_own' using errcode = 'P0001';
  end if;
  if p_hidden then
    insert into social.comment_moderation (comment_id, post_id, hidden_by) values (p_comment, v_post, v_uid)
    on conflict (comment_id) do nothing;
    delete from social.comment_pins where comment_id = p_comment;
  else
    delete from social.comment_moderation where comment_id = p_comment;
  end if;
end;
$$;
comment on function public.app_hide_comment(uuid, boolean) is 'Package D (20270127200000): the post''s creator hides someone else''s comment on their post (with its replies, and unpinned), or shows it again. Reversible; governance removal is separate. Only while conversations is on.';
revoke all on function public.app_hide_comment(uuid, boolean) from public, anon;
grant execute on function public.app_hide_comment(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The member's conversations (for the Activity Centre, Package E).

create function public.app_my_conversations(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'post_id', y.id,
             'author', pg_catalog.jsonb_build_object('id', y.author_id, 'username', y.username, 'display_name', y.display_name),
             'excerpt', pg_catalog.left(y.body, 140),
             'last_activity', y.last_activity,
             'unread', social.conversation_unread(v_uid, y.id)) order by y.last_activity desc, y.id)
    from (
      select s.id, s.author_id, p.username, p.display_name, s.body,
             (select pg_catalog.max(c.created_at) from social.comments c where c.post_id = s.id and c.deleted_at is null) as last_activity
      from social.posts s
      join social.visible_members p on p.id = s.author_id
      where s.deleted_at is null
        and s.id in (select c.post_id from social.conversation_prefs c where c.member_id = v_uid and c.state = 'following'
                     union select s2.id from social.posts s2 where s2.author_id = v_uid
                     union select c.post_id from social.comments c where c.author_id = v_uid and c.deleted_at is null)
        and social.conversation_state(v_uid, s.id) = 'following'
        and exists (select 1 from social.comments c where c.post_id = s.id and c.deleted_at is null)
      order by last_activity desc, s.id
      limit p_limit) y), '[]'::jsonb);
end;
$$;
comment on function public.app_my_conversations(integer) is 'Package D (20270127200000): the conversations the member follows that have comments, latest activity first (at most 50): the post, its creator, an excerpt and the unread count.';
revoke all on function public.app_my_conversations(integer) from public, anon;
grant execute on function public.app_my_conversations(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Sharing a comment as a take.

create function public.app_create_comment_reaction(p_comment uuid, p_body text, p_request_id uuid, p_media uuid default null,
                                                   p_media_description text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_id uuid;
  v_post uuid;
  v_author uuid;
begin
  if not ops.feature_on('conversations') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_comment is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- The same lock as app_create_reaction, so a request is decided once.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.reaction:' || v_uid::text, 0));
  select s.id into v_id from social.posts s where s.author_id = v_uid and s.client_request_id = p_request_id;
  if v_id is not null then
    if exists (select 1 from social.comment_shares x where x.take_post_id = v_id and x.comment_id = p_comment) then
      return v_id;
    end if;
    raise exception 'request_reused' using errcode = 'P0001';
  end if;
  select c.post_id, c.author_id into v_post, v_author from social.comments c
  join social.visible_members a on a.id = c.author_id
  where c.id = p_comment and c.deleted_at is null;
  if v_post is null or social.comment_hidden(p_comment) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- The take is a reaction to the comment's post: every Package C rule and its attribution apply unchanged.
  v_id := public.app_create_reaction(v_post, p_body, p_request_id, p_media, p_media_description);
  insert into social.comment_shares (take_post_id, comment_id, comment_author_id) values (v_id, p_comment, v_author);
  return v_id;
end;
$$;
comment on function public.app_create_comment_reaction(uuid, text, uuid, uuid, text) is 'Package D (20270127200000): shares a live, visible comment as the member''s take: a Package C reaction to the comment''s post (the same rules, one take per member per post, and the post creator''s attribution) quoting the comment and crediting its author. Only while conversations and reactions are on.';
revoke all on function public.app_create_comment_reaction(uuid, text, uuid, uuid, text) from public, anon;
grant execute on function public.app_create_comment_reaction(uuid, text, uuid, uuid, text) to authenticated;

create function public.app_take_comments(p_posts uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_posts is null or pg_catalog.cardinality(p_posts) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(x.take_post_id::text, pg_catalog.jsonb_build_object(
             'state', case when c.id is null then 'removed'
                           when a.id is null or social.comment_hidden(c.id) then 'unavailable'
                           else 'available' end,
             'author', (select pg_catalog.jsonb_build_object('id', m.id, 'username', m.username, 'display_name', m.display_name)
                        from social.visible_members m where m.id = x.comment_author_id),
             'comment', case when c.id is not null and a.id is not null and not social.comment_hidden(c.id) then
                          pg_catalog.jsonb_build_object('id', c.id, 'post_id', c.post_id, 'body', pg_catalog.left(c.body, 500), 'created_at', c.created_at) end))
    from social.comment_shares x
    join social.posts t on t.id = x.take_post_id and t.deleted_at is null
    join social.visible_members tm on tm.id = t.author_id
    left join social.comments c on c.id = x.comment_id and c.deleted_at is null
    left join social.visible_members a on a.id = c.author_id
    where x.take_post_id = any (p_posts)), '{}'::jsonb);
end;
$$;
comment on function public.app_take_comments(uuid[]) is 'Package D (20270127200000): for up to 100 live, visible takes, the comment each quotes (state available, removed or unavailable: deleted, hidden or blocked content is never shown) and its author.';
revoke all on function public.app_take_comments(uuid[]) from public, anon;
grant execute on function public.app_take_comments(uuid[]) to authenticated;
