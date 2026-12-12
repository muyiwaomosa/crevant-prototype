-- SP-PRODUCT-003 v3.1 Package C (Staging): reposts and reactions. Founder authorization of Dec 12, 2026 (standing
-- execution authorization for the approved development scope). Held from member Production
-- (supabase/members-held-migrations.txt) until a separate release approval.
--
-- A reaction ("Add your take") is the member's own post, published through the same function as every post
-- (public.app_create_post: the same text, photo and video rules, limits and request ids), with the post it reacts to
-- embedded by reference. Nothing of the original is copied: its text and media stay the original's own, shown from
-- the original while it is live and visible. Reposting is unchanged and still earns nothing.
--
-- Nothing here changes an earning rule, a balance, a ledger row or a reward. Reactions earn nothing in the live
-- economy. The 50/50 attribution is for the pilot simulation only: each reaction's attribution is copied, once, into
-- sim.shadow_reaction_links (Package B), where the shadow engine splits the creator side of a qualified view of the
-- reaction between the original creator and the reaction contributor, for the reaction's whole eligible lifetime.
--
--   1. One switch, created off: reactions ("Add your take" in the repost menu, the Create page with the original
--      embedded, and the "Takes" list). Off: nobody can add a take, and the app is as before. Takes already made
--      still show their original (or say it is gone), so a member never sees a broken card.
--   2. social.reactions: one row per reaction post: who reacted, the original post and its creator. Persistent:
--      never updated or deleted on its own; the original post id becomes null if that post is ever erased, and the
--      original creator stays recorded (attribution outlives the original post). Removed with the reaction post or
--      either account.
--   3. Creator permissions: social.reaction_settings (everyone, followers or nobody; everyone when not set),
--      app_reaction_setting and app_set_reaction_setting (always available, so a creator can always say no).
--   4. public.app_create_reaction: while reactions is on, a take on a live post by a visible member, not one's own,
--      not a take on a take (one level, so attribution is never divided twice), allowed by its creator's setting, and
--      one take per member per original (duplicate reward prevention). Idempotent per request id, as posts are.
--   5. public.app_post_reactions(uuid[]): for the cards on screen, at most 100 at a time: each reaction's original
--      (state available, removed or unavailable: deleted, hidden, blocked or suspended content is never shown) and its
--      creator; each post's live take count; whether the member may add a take now.
--   6. public.app_post_takes: the takes on a post, newest first, 20 a page, in the shape of public.app_post.
--   7. sim.shadow_link_reaction: the trigger that records each reaction's attribution in sim.shadow_reaction_links.
--
-- Rollback: scripts/db/staging-rollback-pkgc-reactions.sql (tested by scripts/db/rollback-pkgc-reactions-test.sh).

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
  if not ('reactions' = any (v_list)) then
    v_list := v_list || 'reactions'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('reactions', false) on conflict (feature) do nothing;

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

-- ---------------------------------------------------------------------------
-- 2. Reactions.

create table social.reactions (
  post_id             uuid primary key references social.posts (id) on delete cascade,
  reactor_id          uuid not null references auth.users (id) on delete cascade,
  original_post_id    uuid references social.posts (id) on delete set null,
  original_creator_id uuid not null references auth.users (id) on delete cascade,
  created_at          timestamptz not null default pg_catalog.now(),
  constraint reactions_not_own check (reactor_id <> original_creator_id),
  constraint reactions_not_itself check (original_post_id is distinct from post_id)
);
comment on table social.reactions is 'Package C (20270127100000): reaction posts ("Add your take"): the reacting member''s own post, with the original post and its creator. Persistent attribution: never changed or removed on its own; the original post id becomes null only if that post is erased, the original creator stays.';
create unique index reactions_one_per_member on social.reactions (reactor_id, original_post_id) where original_post_id is not null;
create index reactions_by_original on social.reactions (original_post_id, created_at desc);
create index reactions_by_original_creator on social.reactions (original_creator_id);
alter table social.reactions enable row level security;
revoke all on table social.reactions from public, anon, authenticated;

-- Persistent: no update but the erased original's id becoming null; no delete but with the reaction post or an account.
create function social.reactions_persistent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if pg_catalog.pg_trigger_depth() > 1 then
      return old;
    end if;
    raise exception 'reactions are removed only with their post or an account' using errcode = 'P0001';
  end if;
  if pg_catalog.pg_trigger_depth() > 1 and new.post_id = old.post_id and new.reactor_id = old.reactor_id and new.original_creator_id = old.original_creator_id
     and new.created_at = old.created_at and new.original_post_id is null and old.original_post_id is not null then
    return new;
  end if;
  raise exception 'a reaction''s attribution never changes' using errcode = 'P0001';
end;
$$;
revoke all on function social.reactions_persistent() from public, anon, authenticated;
create trigger reactions_persistent before update or delete on social.reactions
  for each row execute function social.reactions_persistent();

-- ---------------------------------------------------------------------------
-- 3. Creator permissions.

create table social.reaction_settings (
  member_id  uuid primary key references auth.users (id) on delete cascade,
  allow      text not null check (allow in ('everyone', 'followers', 'nobody')),
  updated_at timestamptz not null default pg_catalog.now()
);
comment on table social.reaction_settings is 'Package C (20270127100000): who may add their take on a member''s posts: everyone (also when no row), people who follow them, or nobody. Takes already made stay.';
alter table social.reaction_settings enable row level security;
revoke all on table social.reaction_settings from public, anon, authenticated;

create function social.reaction_allowed(p_creator uuid, p_member uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select case coalesce((select s.allow from social.reaction_settings s where s.member_id = p_creator), 'everyone')
           when 'everyone' then true
           when 'followers' then exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = p_creator)
           else false end;
$$;
comment on function social.reaction_allowed(uuid, uuid) is 'Package C (20270127100000): whether the creator''s setting lets this member add a take on their posts.';
revoke all on function social.reaction_allowed(uuid, uuid) from public, anon, authenticated;

create function public.app_reaction_setting()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.allow from social.reaction_settings s where s.member_id = social.current_member()), 'everyone');
$$;
comment on function public.app_reaction_setting() is 'Package C (20270127100000): who may add their take on the signed-in member''s posts.';
revoke all on function public.app_reaction_setting() from public, anon;
grant execute on function public.app_reaction_setting() to authenticated;

create function public.app_set_reaction_setting(p_allow text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_allow is null or p_allow not in ('everyone', 'followers', 'nobody') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.reaction_settings (member_id, allow) values (v_uid, p_allow)
  on conflict (member_id) do update set allow = excluded.allow, updated_at = pg_catalog.now()
  where social.reaction_settings.allow is distinct from excluded.allow;
end;
$$;
comment on function public.app_set_reaction_setting(text) is 'Package C (20270127100000): sets who may add their take on the member''s posts (everyone, followers or nobody). Always available, whatever the switch says.';
revoke all on function public.app_set_reaction_setting(text) from public, anon;
grant execute on function public.app_set_reaction_setting(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Adding a take.

-- Why the member may not add a take on this post now, or null when they may. Shared by the composer's check and the
-- create function, so the two never disagree.
create function social.reaction_refusal(p_member uuid, p_original uuid)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_author uuid;
begin
  if not ops.feature_on('reactions') then
    return 'not_available';
  end if;
  select s.author_id into v_author from social.posts s join social.visible_members p on p.id = s.author_id
  where s.id = p_original and s.deleted_at is null;
  if v_author is null then
    return 'not_found';
  end if;
  if v_author = p_member then
    return 'cannot_react_own';
  end if;
  if exists (select 1 from social.reactions r where r.post_id = p_original) then
    return 'reaction_of_reaction';
  end if;
  if not social.reaction_allowed(v_author, p_member) then
    return 'reactions_not_allowed';
  end if;
  if exists (select 1 from social.reactions r where r.reactor_id = p_member and r.original_post_id = p_original) then
    return 'already_reacted';
  end if;
  return null;
end;
$$;
comment on function social.reaction_refusal(uuid, uuid) is 'Package C (20270127100000): null when the member may add a take on the post; otherwise the reason (not_available, not_found, cannot_react_own, reaction_of_reaction, reactions_not_allowed, already_reacted).';
revoke all on function social.reaction_refusal(uuid, uuid) from public, anon, authenticated;

create function public.app_create_reaction(p_original uuid, p_body text, p_request_id uuid, p_media uuid default null,
                                           p_media_description text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_id uuid;
  v_author uuid;
  v_refusal text;
begin
  if p_original is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.reaction:' || v_uid::text, 0));
  -- A repeat of a request already stored: the same take, whatever has changed since.
  select s.id into v_id from social.posts s where s.author_id = v_uid and s.client_request_id = p_request_id;
  if v_id is not null then
    if exists (select 1 from social.reactions r where r.post_id = v_id and r.original_post_id = p_original) then
      return v_id;
    end if;
    raise exception 'request_reused' using errcode = 'P0001';
  end if;
  v_refusal := social.reaction_refusal(v_uid, p_original);
  if v_refusal is not null then
    raise exception '%', v_refusal using errcode = 'P0001';
  end if;
  select s.author_id into v_author from social.posts s where s.id = p_original;
  -- The take itself is an ordinary post: the same rules, limits and request id as every post.
  v_id := public.app_create_post(p_body, p_request_id, p_media, p_media_description);
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  values (v_id, v_uid, p_original, v_author);
  return v_id;
end;
$$;
comment on function public.app_create_reaction(uuid, text, uuid, uuid, text) is 'Package C (20270127100000): publishes the member''s take on a post (text, or a photo or video with an optional caption, as app_create_post), with the original embedded by reference and its creator attributed, while reactions is on. One take per member per post; never on one''s own post or on a take; only as the creator allows. Earns nothing in the live economy.';
revoke all on function public.app_create_reaction(uuid, text, uuid, uuid, text) from public, anon;
grant execute on function public.app_create_reaction(uuid, text, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. What the cards on screen need.

create function public.app_post_reactions(p_posts uuid[])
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
    select pg_catalog.jsonb_object_agg(s.id::text, pg_catalog.jsonb_build_object(
             'takes', (select count(*) from social.reactions r join social.posts t on t.id = r.post_id and t.deleted_at is null
                       join social.visible_members tm on tm.id = t.author_id
                       where r.original_post_id = s.id),
             'take_allowed', social.reaction_refusal(v_uid, s.id) is null,
             'reaction', (
               select pg_catalog.jsonb_build_object(
                        'state', case when o.id is null then 'removed'
                                      when om.id is null then 'unavailable'
                                      else 'available' end,
                        'original_creator', (select pg_catalog.jsonb_build_object('id', c.id, 'username', c.username, 'display_name', c.display_name)
                                             from social.visible_members c where c.id = r.original_creator_id),
                        'original', case when o.id is not null and om.id is not null then pg_catalog.jsonb_build_object(
                                      'id', o.id, 'author_id', o.author_id, 'author_username', om.username,
                                      'author_display_name', om.display_name, 'body', pg_catalog.left(o.body, 500),
                                      'created_at', o.created_at, 'media', social.post_media_json(o.id)) end)
               from social.reactions r
               left join social.posts o on o.id = r.original_post_id and o.deleted_at is null
               left join social.visible_members om on om.id = o.author_id
               where r.post_id = s.id)))
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    where s.id = any (p_posts) and s.deleted_at is null), '{}'::jsonb);
end;
$$;
comment on function public.app_post_reactions(uuid[]) is 'Package C (20270127100000): for up to 100 live, visible posts: the number of live takes on each, whether the member may add one now, and for a take its original (state available, removed or unavailable; deleted, hidden, blocked or suspended content is never shown) and the original creator.';
revoke all on function public.app_post_reactions(uuid[]) from public, anon;
grant execute on function public.app_post_reactions(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The takes on a post.

create function public.app_post_takes(p_post uuid, p_before_at timestamptz default null, p_before_id uuid default null)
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
  -- Only for a post the member can see.
  if not exists (select 1 from social.posts s join social.visible_members p on p.id = s.author_id
                 where s.id = p_post and s.deleted_at is null) then
    return;
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id)
  from social.reactions r
  join social.posts s on s.id = r.post_id and s.deleted_at is null
  join social.visible_members p on p.id = s.author_id
  where r.original_post_id = p_post
    and (p_before_at is null or (s.created_at, s.id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by s.created_at desc, s.id desc
  limit 20;
end;
$$;
comment on function public.app_post_takes(uuid, timestamptz, uuid) is 'Package C (20270127100000): the live takes on a post the member can see, newest first, 20 a page, in the shape of app_post. Nothing for a post the member cannot see.';
revoke all on function public.app_post_takes(uuid, timestamptz, uuid) from public, anon;
grant execute on function public.app_post_takes(uuid, timestamptz, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The pilot simulation's attribution (Package B): each reaction, once, into sim.shadow_reaction_links.

create function sim.shadow_link_reaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into sim.shadow_reaction_links (reaction_post_id, original_post_id, original_creator_id)
  values (new.post_id, new.original_post_id, new.original_creator_id)
  on conflict (reaction_post_id) do nothing;
  return null;
end;
$$;
comment on function sim.shadow_link_reaction() is 'Package C (20270127100000): records each new reaction''s attribution for the pilot simulation (sim.shadow_reaction_links). Writes nothing else; the live economy never reads it.';
revoke all on function sim.shadow_link_reaction() from public, anon, authenticated;
create trigger reactions_shadow_link after insert on social.reactions
  for each row execute function sim.shadow_link_reaction();
