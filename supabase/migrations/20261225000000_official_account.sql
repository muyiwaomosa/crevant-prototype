-- The official Splitpost account and official platform distribution
-- (UX-004-05). STAGING ONLY: held from member Production
-- (supabase/members-held-migrations.txt). Review guide:
-- docs/design/ux-004/UX-004-05-official.md.
--
-- Three distribution types, kept apart:
--   * organic: Home stays the member's own and followed creators' posts,
--     newest first, with unseen Clique posts first. Official posts are not in
--     it (app_feed_items_page leaves the official account out).
--   * official: announcements from the one official account reach members
--     only through their own labelled "From Splitpost" slot
--     (app_official_feed), newest delivery first, never ranked by popularity.
--   * sponsored: advertising, unchanged here (ads.* is not touched).
--
-- 1. The account. No auth user is created here. On staging the founder makes
--    an account for Splitpost only (Supabase dashboard, auto-confirmed) and
--    runs ops.setup_official_account(<id>, 'founder') in the SQL Editor:
--    owner only (no role can call it), recorded, refused for an account
--    that is a pilot member or has any activity. It names the account
--    @splitpost / "Splitpost", disables its sign-in where Supabase Auth's
--    column exists, and publishes the welcome post once. Until then nothing
--    here does anything: no account, no follows, no slot.
-- 2. The designation can't be obtained by members: the record is a
--    singleton no member function writes; the official account is never a
--    pilot member (refused on ops.member_access), so it can't sign in to the
--    app either; usernames and display names that read as "splitpost" (with
--    common look-alike characters) are refused for everyone else.
-- 3. Founder-only publishing as the official account (text, photo or video,
--    with the founder's own stored upload from the existing pipeline), to
--    all eligible members or an audience chosen only by cohort, membership
--    age or whether onboarding is complete. Edit, withdraw, and counts of who
--    it reached. Every action is recorded in ops.official_actions
--    (append-only).
-- 4. Onboarding: when a member finishes (or skips) first-time setup, they
--    follow the official account (disclosed on screen; unfollowing works as
--    for anyone) and receive the welcome post. The welcome rule: it stays at
--    the top of Home until the member dismisses it or 14 days pass, like
--    every official item; after that it is on the official profile only.
-- 5. Exclusions: automatic follows and interactions with the official account
--    never award Connection Points (sim.points_ledger), never qualify a
--    referral, never count towards qualification (sim.goal_values reads the
--    ledger, Cliques and eligible members, and the official account is in
--    none of them), and are left out of the North Star (ops.connections),
--    the founder overview and activation.

-- ---------------------------------------------------------------------------
-- 1. The official account record (one row at most).

create table social.official_account (
  id         boolean primary key default true check (id),
  user_id    uuid not null unique references auth.users (id) on delete cascade,
  username   text not null default 'splitpost' check (username = 'splitpost'),
  set_up_at  timestamptz not null default pg_catalog.now(),
  -- Who ran the setup: a label such as 'founder', never an email.
  set_up_by  text not null check (char_length(set_up_by) between 1 and 100 and strpos(set_up_by, '@') = 0)
);
comment on table social.official_account is 'The one official Splitpost account (UX-004-05). Written only by ops.setup_official_account (owner only). Never a pilot member.';
alter table social.official_account enable row level security;
revoke all on table social.official_account from public, anon, authenticated;

create function social.official_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select o.user_id from social.official_account o where o.id;
$$;
revoke all on function social.official_id() from public, anon, authenticated;

create function social.is_official(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_user is not null and exists (select 1 from social.official_account o where o.user_id = p_user);
$$;
revoke all on function social.is_official(uuid) from public, anon, authenticated;

-- Reads as "splitpost" once lower-cased, look-alike digits and symbols mapped
-- to letters, and everything but letters removed (splitpost_official,
-- Spl1t Post, SPLITP0ST, official.splitpost ...).
create function social.impersonates_official(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name is not null
     and pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.translate(pg_catalog.lower(p_name), '013457$@!|', 'oieastsaii'), '[^a-z]', '', 'g'), 'splitpost') > 0;
$$;
revoke all on function social.impersonates_official(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The designation can't be obtained.

-- Names: nobody but the official account may take a name that reads as
-- "splitpost". Checked when the name is set or changed, so an existing name
-- never blocks other edits.
create function ops.official_names_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if social.is_official(new.id) then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.username is distinct from old.username) and social.impersonates_official(new.username) then
    raise exception 'username_reserved' using errcode = 'P0001', detail = 'That username is reserved for Splitpost.';
  end if;
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name) and social.impersonates_official(new.display_name) then
    raise exception 'display_name_reserved' using errcode = 'P0001', detail = 'That name is reserved for Splitpost.';
  end if;
  return new;
end;
$$;
revoke all on function ops.official_names_guard() from public, anon, authenticated;
create trigger profiles_official_names
before insert or update of username, display_name on public.profiles
for each row execute function ops.official_names_guard();

-- The official account is never a pilot member: it can't sign in to the app,
-- can't be granted a cohort, and is never counted as a member.
create function ops.official_not_a_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if social.is_official(new.user_id) then
    raise exception 'refused: the official Splitpost account is never a pilot member';
  end if;
  return new;
end;
$$;
revoke all on function ops.official_not_a_member() from public, anon, authenticated;
create trigger member_access_not_official
before insert or update on ops.member_access
for each row execute function ops.official_not_a_member();

-- No Clique, no Support Intent: the official account is not a creator.
create function ops.official_not_a_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if social.is_official(new.creator_id) then
    raise exception 'official_not_a_creator' using errcode = 'P0001', detail = 'Splitpost''s official account can''t be added to a Clique or supported.';
  end if;
  return new;
end;
$$;
revoke all on function ops.official_not_a_creator() from public, anon, authenticated;
create trigger clique_members_not_official
before insert on social.clique_members
for each row execute function ops.official_not_a_creator();
create trigger support_intents_not_official
before insert on intent.support_intents
for each row execute function ops.official_not_a_creator();

-- ---------------------------------------------------------------------------
-- 3. Members see the official account like a member (profile, posts,
--    comments, follows, reports, blocks), though it holds no membership.
--    Each view is its 20261206000000 definition, unchanged, with the official
--    account added as a second, separate branch.

create or replace view social.listed_members as
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.member_access a on a.user_id = p.id
  where p.username is not null and p.display_name is not null
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
  union all
  select p.id, p.username, p.display_name
  from public.profiles p
  join social.official_account o on o.user_id = p.id
  where p.username is not null and p.display_name is not null;
comment on view social.listed_members is 'Members with a complete profile and active, unexpired pilot membership, and the official Splitpost account, before blocks and suspensions. Only for reporting and moderation.';

create or replace view social.visible_members as
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.member_access a on a.user_id = p.id
  where p.username is not null and p.display_name is not null
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                       or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
    and (p.id = auth.uid()
         or not exists (select 1 from ops.enforcements e
                        where e.member_id = p.id and e.level = 'suspension'
                          and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                          and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id)))
  union all
  -- The official account: the same block and suspension rules, no membership.
  select p.id, p.username, p.display_name
  from public.profiles p
  join social.official_account o on o.user_id = p.id
  where p.username is not null and p.display_name is not null
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                       or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
    and not exists (select 1 from ops.enforcements e
                    where e.member_id = p.id and e.level = 'suspension'
                      and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                      and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id));
comment on view social.visible_members is 'Members others may see or interact with: a complete profile, active pilot membership (or the official Splitpost account), no block either way with the signed-in member, and not suspended.';

-- ---------------------------------------------------------------------------
-- 4. Official posts, deliveries and the record of every official action.

create table social.official_posts (
  post_id       uuid primary key references social.posts (id) on delete cascade,
  kind          text not null check (kind in ('welcome', 'announcement')),
  -- The approved, non-sensitive criteria only (social.official_audience_valid).
  audience      jsonb not null default '{}'::jsonb,
  published_by  uuid,
  published_at  timestamptz not null default pg_catalog.now(),
  edited_at     timestamptz,
  withdrawn_at  timestamptz,
  recipients    integer not null default 0 check (recipients >= 0)
);
comment on table social.official_posts is 'Posts by the official Splitpost account: the welcome post (delivered at onboarding) and announcements (delivered at publishing to the chosen audience). Written only by founder functions and the setup.';
create unique index official_posts_one_welcome on social.official_posts (kind) where kind = 'welcome' and withdrawn_at is null;
alter table social.official_posts enable row level security;
revoke all on table social.official_posts from public, anon, authenticated;

create table social.official_deliveries (
  post_id       uuid not null references social.official_posts (post_id) on delete cascade,
  member_id     uuid not null references auth.users (id) on delete cascade,
  delivered_at  timestamptz not null default pg_catalog.now(),
  dismissed_at  timestamptz,
  primary key (post_id, member_id)
);
create index official_deliveries_by_member on social.official_deliveries (member_id, delivered_at desc);
comment on table social.official_deliveries is 'Which members an official post was delivered to, and whether they dismissed it. Reported to the founder as counts only.';
alter table social.official_deliveries enable row level security;
revoke all on table social.official_deliveries from public, anon, authenticated;

-- Automatic follows made at onboarding, so they can be told apart from
-- intentional ones (follow_events keeps its sources unchanged).
create table social.official_auto_follows (
  member_id    uuid primary key references auth.users (id) on delete cascade,
  followed_at  timestamptz not null default pg_catalog.now()
);
comment on table social.official_auto_follows is 'Members who followed the official account automatically when they finished first-time setup (disclosed on screen). Never counted as an intentional follow.';
alter table social.official_auto_follows enable row level security;
revoke all on table social.official_auto_follows from public, anon, authenticated;

create table ops.official_actions (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default pg_catalog.now(),
  action      text not null check (action in ('account_set_up', 'account_refreshed', 'published', 'edited', 'withdrawn')),
  -- The founder's account for Control Center actions; null for the setup.
  actor_id    uuid,
  -- A label such as 'founder', never an email.
  actor       text not null check (char_length(actor) between 1 and 100 and strpos(actor, '@') = 0),
  post_id     uuid,
  kind        text check (kind is null or kind in ('welcome', 'announcement')),
  media_kind  text check (media_kind is null or media_kind in ('photo', 'video')),
  audience    jsonb,
  recipients  integer check (recipients is null or recipients >= 0),
  reason      text check (reason is null or (char_length(reason) <= 500 and strpos(reason, '@') = 0))
);
comment on table ops.official_actions is 'Every action as or about the official Splitpost account: setup, publishing, edits and withdrawals, with the audience and recipient count. Append-only.';
alter table ops.official_actions enable row level security;
revoke all on table ops.official_actions from public, anon, authenticated;
create trigger official_actions_no_update
before update or delete on ops.official_actions
for each row execute function ops.history_append_only();
create trigger official_actions_no_truncate
before truncate on ops.official_actions
for each statement execute function ops.history_append_only();

-- ---------------------------------------------------------------------------
-- 5. Audiences: the approved, non-sensitive criteria only.
--
--   {}                                  every eligible member
--   {"cohorts": ["creator", "fan"]}     pilot cohort (founder, creator, fan, tester)
--   {"min_member_days": 7}              members for at least 7 days
--   {"max_member_days": 30}             members for at most 30 days
--   {"onboarding": "complete"}          first-time setup complete or "incomplete"
--
-- Any other key (interests, topics, identity, activity, location ...) is
-- refused. Eligible: active, unexpired membership, not suspended, and
-- following the official account (unfollowing opts out of official items).

create function social.official_audience_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null and pg_catalog.jsonb_typeof(p) = 'object'
     and not exists (select 1 from pg_catalog.jsonb_object_keys(p) k
                     where k not in ('cohorts', 'min_member_days', 'max_member_days', 'onboarding'))
     and (not p ? 'cohorts' or (
           pg_catalog.jsonb_typeof(p -> 'cohorts') = 'array' and pg_catalog.jsonb_array_length(p -> 'cohorts') between 1 and 4
           and not exists (select 1 from pg_catalog.jsonb_array_elements(p -> 'cohorts') c
                           where pg_catalog.jsonb_typeof(c) <> 'string' or (c #>> '{}') not in ('founder', 'creator', 'fan', 'tester'))))
     and (not p ? 'min_member_days' or (pg_catalog.jsonb_typeof(p -> 'min_member_days') = 'number'
           and (p ->> 'min_member_days') ~ '^[0-9]{1,4}$' and (p ->> 'min_member_days')::integer <= 3650))
     and (not p ? 'max_member_days' or (pg_catalog.jsonb_typeof(p -> 'max_member_days') = 'number'
           and (p ->> 'max_member_days') ~ '^[0-9]{1,4}$' and (p ->> 'max_member_days')::integer between 1 and 3650))
     and (not (p ? 'min_member_days' and p ? 'max_member_days') or (p ->> 'min_member_days')::integer < (p ->> 'max_member_days')::integer)
     and (not p ? 'onboarding' or (p -> 'onboarding') in ('"complete"'::jsonb, '"incomplete"'::jsonb));
$$;
revoke all on function social.official_audience_valid(jsonb) from public, anon, authenticated;

create function social.official_audience(p jsonb)
returns table (member_id uuid)
language sql
stable
set search_path = ''
as $$
  select a.user_id
  from ops.member_access a
  where social.official_audience_valid(p)
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
    and exists (select 1 from social.follows f join social.official_account o on o.user_id = f.creator_id where f.follower_id = a.user_id)
    and ops.member_standing(a.user_id) is distinct from 'suspended'
    and (not p ? 'cohorts' or a.cohort in (select c from pg_catalog.jsonb_array_elements_text(p -> 'cohorts') c))
    and (not p ? 'min_member_days' or a.granted_at <= pg_catalog.now() - pg_catalog.make_interval(days => (p ->> 'min_member_days')::integer))
    and (not p ? 'max_member_days' or a.granted_at > pg_catalog.now() - pg_catalog.make_interval(days => (p ->> 'max_member_days')::integer))
    and (not p ? 'onboarding'
         or ((p ->> 'onboarding') = 'complete') = exists (select 1 from social.profile_details d where d.user_id = a.user_id and d.onboarded_at is not null));
$$;
revoke all on function social.official_audience(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Setup (owner only: the founder, in the SQL Editor). Recorded.

create function ops.setup_official_account(p_user uuid, p_actor text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing uuid;
  v_post uuid;
begin
  if p_actor is null or char_length(p_actor) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'setup refused: give a label for who is running it (no email address)';
  end if;
  select o.user_id into v_existing from social.official_account o where o.id;
  if v_existing is not null and v_existing is distinct from p_user then
    raise exception 'setup refused: a different account is already the official account';
  end if;
  if v_existing is null then
    if p_user is null or not exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) then
      raise exception 'setup refused: no confirmed account with that id';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_user) then
      raise exception 'setup refused: the account has no profile yet';
    end if;
    if exists (select 1 from ops.member_access a where a.user_id = p_user) then
      raise exception 'setup refused: that account is or was a pilot member; create an account used only for Splitpost';
    end if;
    if exists (select 1 from social.posts s where s.author_id = p_user)
       or exists (select 1 from social.comments c where c.author_id = p_user)
       or exists (select 1 from social.follows f where p_user in (f.follower_id, f.creator_id))
       or exists (select 1 from social.follow_events e where p_user in (e.follower_id, e.creator_id))
       or exists (select 1 from social.clique_members c where p_user in (c.fan_id, c.creator_id))
       or exists (select 1 from sim.points_ledger l where p_user in (l.member_id, l.creator_id))
       or exists (select 1 from ops.registrations r where r.user_id = p_user or r.referrer_id = p_user) then
      raise exception 'setup refused: that account already has activity; create an account used only for Splitpost';
    end if;
    if exists (select 1 from public.profiles p where p.username = 'splitpost' and p.id <> p_user) then
      raise exception 'setup refused: the username splitpost is taken by another account';
    end if;
    insert into social.official_account (user_id, set_up_by) values (p_user, p_actor);
  end if;

  update public.profiles set username = 'splitpost', display_name = 'Splitpost' where id = p_user;

  -- Nobody signs in as the official account (where Supabase Auth's column exists).
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute 'update auth.users set banned_until = $2 where id = $1' using p_user, '2999-12-31 00:00:00+00'::timestamptz;
  end if;

  -- The welcome post, once (the founder-approved principles).
  select o.post_id into v_post from social.official_posts o where o.kind = 'welcome' and o.withdrawn_at is null;
  if v_post is null then
    insert into social.posts (author_id, body)
    values (p_user, e'Welcome to Splitpost. Here is how it works:\n\n'
                 || e'Discover: Find valuable content and people who share your interests.\n'
                 || e'Connect: Build meaningful relationships through following and your Clique.\n'
                 || e'Create: Share your knowledge, creativity and experiences.\n'
                 || e'Contribute: Help others grow through meaningful engagement, sharing and genuine referrals.\n'
                 || e'Earn: Understand how eligible contributions, qualification, review and rewards allocation work together.\n\n'
                 || 'You follow Splitpost for updates. You can unfollow any time.')
    returning id into v_post;
    insert into social.official_posts (post_id, kind, audience) values (v_post, 'welcome', '{}'::jsonb);
    insert into ops.official_actions (action, actor, post_id, kind, recipients) values ('published', p_actor, v_post, 'welcome', 0);
  end if;
  insert into ops.official_actions (action, actor) values (case when v_existing is null then 'account_set_up' else 'account_refreshed' end, p_actor);
  return v_post;
end;
$$;
comment on function ops.setup_official_account(uuid, text) is 'Owner only (the founder, SQL Editor): makes a new, unused, confirmed account the official Splitpost account (@splitpost, "Splitpost"), disables its sign-in and publishes the welcome post once. Rerunning it for the same account refreshes the name. Recorded in ops.official_actions.';
revoke all on function ops.setup_official_account(uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Onboarding: the automatic follow and the welcome post. Delivered by
--    app_set_profile_details (section 12b), never by a trigger on the
--    profile details.

-- Called by app_set_profile_details (below) the first time a member finishes
-- or skips first-time setup. Runs as that function's owner.
create function social.official_onboarding_follow(p_member uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_official uuid := social.official_id();
  v_welcome uuid;
begin
  if v_official is null or p_member is null or p_member = v_official then
    return;
  end if;
  if not ops.member_access_active(p_member) or ops.member_standing(p_member) is not distinct from 'suspended'
     or exists (select 1 from social.blocks b where (b.blocker_id = p_member and b.blocked_id = v_official)
                                                or (b.blocker_id = v_official and b.blocked_id = p_member)) then
    return;
  end if;
  insert into social.follows (follower_id, creator_id) values (p_member, v_official) on conflict do nothing;
  if found then
    insert into social.follow_events (follower_id, creator_id, action) values (p_member, v_official, 'followed');
    insert into social.official_auto_follows (member_id) values (p_member) on conflict do nothing;
  end if;
  select o.post_id into v_welcome from social.official_posts o join social.posts s on s.id = o.post_id
  where o.kind = 'welcome' and o.withdrawn_at is null and s.deleted_at is null and s.hidden_at is null;
  if v_welcome is not null then
    insert into social.official_deliveries (post_id, member_id) values (v_welcome, p_member) on conflict do nothing;
    if found then
      update social.official_posts set recipients = recipients + 1 where post_id = v_welcome;
    end if;
  end if;
end;
$$;
revoke all on function social.official_onboarding_follow(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. No Connection Points, referrals or qualification from the official account.
--
-- An award (never a reversal) to or about the official account is not
-- written. That covers saves, reposts, shares and comments on official posts,
-- and the referral a referred member's automatic first follow would qualify:
-- the referral waits for their first genuine follow, as before. Qualification
-- (sim.goal_values) reads this ledger, Cliques (the official account can't be
-- in one) and eligible members (it is never one), so it can't move either.

create function sim.official_award_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reverses is null and (social.is_official(new.member_id) or social.is_official(new.creator_id)) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function sim.official_award_guard() from public, anon, authenticated;
create trigger points_ledger_not_official
before insert on sim.points_ledger
for each row execute function sim.official_award_guard();


-- ---------------------------------------------------------------------------
-- 9. The North Star: the official account is never part of a connection.
--    Its 20261210000000 definition with that one condition.

-- Qualifying meaningful activity pairs in [p_from, p_to).
create or replace function ops.connections(p_from timestamptz, p_to timestamptz)
returns table (consumer uuid, creator uuid, test boolean, founder_dependent boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with acts as (
    select c.author_id as consumer, s.author_id as creator, c.created_at as at
    from social.comments c join social.posts s on s.id = c.post_id
    where c.created_at >= p_from and c.created_at < p_to and c.deleted_at is null and social.meaningful_comment(c.body)
    union all
    select v.member_id, s.author_id, v.saved_at from social.saves v join social.posts s on s.id = v.post_id
    where v.saved_at >= p_from and v.saved_at < p_to
    union all
    select r.reposter_id, s.author_id, r.created_at from social.reposts r join social.posts s on s.id = r.post_id
    where r.created_at >= p_from and r.created_at < p_to
    union all
    select h.member_id, s.author_id, h.created_at from social.shares h join social.posts s on s.id = h.post_id
    where h.created_at >= p_from and h.created_at < p_to
    union all
    select o.viewer_id, s.author_id, o.opened_at from social.post_opens o join social.posts s on s.id = o.post_id
    where o.opened_at >= p_from and o.opened_at < p_to
  ),
  pairs as (
    select distinct a.consumer, a.creator
    from acts a
    where a.consumer <> a.creator
      -- The official account (20261225000000) is never a consumer or a creator here.
      and not social.is_official(a.consumer) and not social.is_official(a.creator)
      and exists (select 1 from social.follows f where f.follower_id = a.consumer and f.creator_id = a.creator and f.followed_at <= a.at)
      and not exists (select 1 from social.blocks b where (b.blocker_id = a.consumer and b.blocked_id = a.creator)
                                                      or (b.blocker_id = a.creator and b.blocked_id = a.consumer))
  )
  select p.consumer, p.creator,
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester'),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder')
  from pairs p;
$$;
revoke all on function ops.connections(timestamptz, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Home stays organic: its 20261202000000 definition without official posts.

create or replace function public.app_feed_items_page(
  p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20, p_filter text default 'all'
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  activity_at timestamptz, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if coalesce(p_filter, 'all') not in ('all', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  return query
  with own_and_followed as (
    select s.id as post_id, s.created_at as at, null::uuid as by_id
    from social.posts s
    where s.deleted_at is null
      -- Official posts (20261225000000) have their own labelled slot, never the organic feed.
      and not social.is_official(s.author_id)
      and case when coalesce(p_filter, 'all') = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else (s.author_id = v_uid or exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id))
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  reposted as (
    select distinct on (r.post_id) r.post_id, r.created_at as at, r.reposter_id as by_id
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
    join social.posts s on s.id = r.post_id
    where coalesce(p_filter, 'all') = 'all'
      and s.deleted_at is null and s.author_id <> v_uid and not social.is_official(s.author_id)
      and not exists (select 1 from social.follows f2 where f2.follower_id = v_uid and f2.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, r.reposter_id))
    order by r.post_id, r.created_at, r.reposter_id
  ),
  items as (
    select * from own_and_followed
    union all
    select * from reposted
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         i.at, i.by_id, rp.username, rp.display_name
  from items i
  join social.posts s on s.id = i.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.visible_members rp on rp.id = i.by_id
  where (i.by_id is null or rp.id is not null)
    and (p_before_at is null or (i.at, s.id) < (p_before_at, p_before_id))
  order by i.at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_feed_items_page(timestamptz, uuid, integer, text) is 'Home with reposts: every followed and own post, plus posts reposted by people the member follows (creator not followed), each once, newest activity first, paged on (activity time, post id). Official posts are not in it (their own slot, app_official_feed).';
revoke all on function public.app_feed_items_page(timestamptz, uuid, integer, text) from public, anon;
grant execute on function public.app_feed_items_page(timestamptz, uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. The founder overview: its 20261210000000 definition with the official
--     account left out of every organic figure and reported apart.

create or replace function public.app_founder_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_week timestamptz := ops.week_start(pg_catalog.now());
begin
  return pg_catalog.jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'week_start', v_week,
    'north_star', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'definition', 'Unique (consumer, creator) pairs; the consumer follows the creator and makes a meaningful comment, save, repost, share or post open on their content in the Monday to Sunday week (Toronto). Test accounts and the official Splitpost account excluded; 8-second in-feed dwell not yet measured (undercounts).',
      'weeks', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'week_start', ops.week_start(pg_catalog.now(), -w),
                  'connections', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where not c.test),
                  'founder_dependent', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where not c.test and c.founder_dependent),
                  'test', (select count(*) from ops.connections(ops.week_start(pg_catalog.now(), -w), least(ops.week_start(pg_catalog.now(), 1 - w), pg_catalog.now())) c where c.test))
                order by w desc) from pg_catalog.generate_series(0, 7) w)),
    'members', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'active_members', (select count(*) from ops.member_access a where a.status = 'active' and a.cohort <> 'tester'),
      'test_members', (select count(*) from ops.member_access a where a.status = 'active' and a.cohort = 'tester'),
      'registrations_this_week', (select count(*) from ops.registrations r where r.claimed_at >= v_week),
      'registration_cap', (select s.total_cap from ops.registration_settings s where s.id),
      'registration_paused', (select s.paused from ops.registration_settings s where s.id),
      'by_referral', (select count(*) from ops.registrations r where r.kind = 'referral'),
      -- Consumer activation (6.2): within 7 days of registering, a follow and a qualifying meaningful activity.
      'activation_eligible', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days'
                                  and not social.is_official(f.creator_id))
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id)),
      'retained', (select count(distinct c.consumer) from ops.connections(v_week, pg_catalog.now()) c
                   where not c.test and c.consumer in (select c2.consumer from ops.connections(ops.week_start(pg_catalog.now(), -1), v_week) c2))),
    'discovery', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'searches_7d', coalesce((select sum(m.searches) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'searches_with_results_7d', coalesce((select sum(m.with_results) from social.search_metrics_daily m where m.surface = 'search' and m.day > current_date - 7), 0),
      'follows_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_search_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and e.source = 'search' and e.occurred_at > pg_catalog.now() - interval '7 days'),
      'follows_from_discover_7d', (select count(*) from social.follow_events e where e.action = 'followed' and not social.is_official(e.creator_id) and e.source = 'discover' and e.occurred_at > pg_catalog.now() - interval '7 days')),
    'content', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'posts_7d', (select count(*) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and not social.is_official(s.author_id)),
      'creators_posting_7d', (select count(distinct s.author_id) from social.posts s where s.deleted_at is null and s.created_at > pg_catalog.now() - interval '7 days' and not social.is_official(s.author_id)),
      'meaningful_comments_7d', (select count(*) from social.comments c join social.posts s on s.id = c.post_id where c.deleted_at is null and not social.is_official(s.author_id) and c.created_at > pg_catalog.now() - interval '7 days' and social.meaningful_comment(c.body))),
    'rewards', pg_catalog.jsonb_build_object(
      'kind', 'simulated',
      'recognized_points', coalesce((select sum(l.points) from sim.points_ledger l where not l.redeemable), 0),
      'referrals_waiting', (select count(*) from sim.points_ledger l where l.action = 'qualified_referral' and l.reverses is null and sim.award_state(l.id) = 'pending_review'),
      'open_pool_cents', sim.open_pool_cents(),
      'revenue_cents', coalesce((select sum(r.net_cents) from sim.revenue_entries r), 0)),
    'advertising', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'active_campaigns', (select count(*) from ads.campaigns c where c.status = 'active'),
      'impressions_7d', (select count(*) from ads.impressions i where i.viewed_at > pg_catalog.now() - interval '7 days'),
      'clicks_7d', (select count(*) from ads.impressions i where i.clicked_at > pg_catalog.now() - interval '7 days'),
      'hidden_or_reported_7d', (select count(*) from ads.impressions i where i.feedback in ('hidden', 'reported') and i.feedback_at > pg_catalog.now() - interval '7 days'),
      'members_with_preferences', (select count(distinct p.member_id) from ads.preferences p)),
    'governance', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'open_reports', (select count(*) from ops.content_reports r where r.status = 'open'),
      'oldest_open_report_hours', (select floor(extract(epoch from pg_catalog.now() - min(r.created_at)) / 3600) from ops.content_reports r where r.status = 'open'),
      'open_appeals', (select count(*) from ops.appeals a where a.status = 'open'),
      'blocks_7d', (select count(*) from social.block_events b where b.action = 'blocked' and b.occurred_at > pg_catalog.now() - interval '7 days'),
      'active_limits', (select count(*) from ops.enforcements e where e.level <> 'warning' and (e.ends_at is null or e.ends_at > pg_catalog.now())
                        and not exists (select 1 from ops.enforcement_lifts l where l.enforcement_id = e.id))),
    -- The official account (20261225000000), apart from every organic figure above.
    'official', pg_catalog.jsonb_build_object(
      'kind', 'official',
      'set_up', social.official_id() is not null,
      'followers', (select count(*) from social.follows f where social.is_official(f.creator_id)),
      'automatic_follows', (select count(*) from social.official_auto_follows),
      'posts_7d', (select count(*) from social.official_posts o where o.published_at > pg_catalog.now() - interval '7 days' and o.withdrawn_at is null),
      'deliveries_7d', (select count(*) from social.official_deliveries d where d.delivered_at > pg_catalog.now() - interval '7 days')),
    'operations', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'external_access_approved', coalesce((select s.external_access_approved from ops.member_launch_settings s where s.id), false)));
end;
$$;
comment on function public.app_founder_overview() is 'Founder: ecosystem intelligence. The North Star by week with its founder-dependent share and test data apart, and acquisition, activation, retention, discovery, content, rewards (simulated), advertising, governance and operations indicators, each labelled, and the official account apart (excluded from every organic figure). Aggregates only.';
revoke all on function public.app_founder_overview() from public, anon;
grant execute on function public.app_founder_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Activation: its 20261219000000 definition, where follows of the
--     official account (automatic at onboarding) never count.

create or replace function public.app_founder_activation()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_out jsonb;
begin
  perform v_uid;
  with mem as (
    select a.user_id as id from ops.member_access a
    where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder')),
  meaningful as (
    -- Meaningful engagement: recognition awards for thoughtful comments, saves and reposts that still stand.
    select l.member_id, l.creator_id from sim.points_ledger l
    where l.reverses is null and l.action in ('meaningful_comment', 'save', 'repost') and l.creator_id is not null
      and l.creator_id <> l.member_id and sim.award_state(l.id) in ('recognized', 'approved', 'settled'))
  select pg_catalog.jsonb_build_object(
    'kind', 'actual',
    'effective_from', '2026-11-26',
    'transition_until', '2026-12-26',
    'creator', pg_catalog.jsonb_build_object(
      'definition', 'Published at least one eligible original post and has at least one meaningful audience connection (an eligible follower, or meaningful engagement from another member)',
      'denominator_definition', 'Active pilot members, testers and the founder excluded',
      'denominator', (select count(*) from mem),
      'activated', (select count(*) from mem m
                    where exists (select 1 from social.posts s where s.author_id = m.id and s.deleted_at is null and s.hidden_at is null)
                      and (exists (select 1 from social.follows f where f.creator_id = m.id and f.follower_id <> m.id and sim.eligible_member(f.follower_id))
                           or exists (select 1 from meaningful g where g.creator_id = m.id)))),
    'consumer', pg_catalog.jsonb_build_object(
      'definition', 'Intentionally follows at least three creators, has at least one creator in their Clique and has completed at least one meaningful engagement',
      'denominator_definition', 'Active pilot members, testers and the founder excluded',
      'denominator', (select count(*) from mem),
      'activated', (select count(*) from mem m
                    where (select count(*) from social.follows f where f.follower_id = m.id and not social.is_official(f.creator_id)) >= 3
                      and exists (select 1 from social.clique_members c where c.fan_id = m.id and c.removed_at is null)
                      and exists (select 1 from meaningful g where g.member_id = m.id))),
    'consumer_previous', pg_catalog.jsonb_build_object(
      'definition', 'Previous metric (until 2026-12-26): within 7 days of registering, a follow and a qualifying connection',
      'denominator_definition', 'Registrations at least 7 days old',
      'denominator', (select count(*) from ops.registrations r where r.claimed_at < pg_catalog.now() - interval '7 days'),
      'activated', (select count(*) from ops.registrations r
                    where r.claimed_at < pg_catalog.now() - interval '7 days'
                      and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days'
                                  and not social.is_official(f.creator_id))
                      and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id))),
    'advertiser', pg_catalog.jsonb_build_object(
      'definition', 'Completed managed onboarding (approved) and launched an approved test campaign with measurable delivery (at least one viewed impression)',
      'denominator_definition', 'Advertisers who started onboarding',
      'denominator', (select count(*) from ads.advertisers),
      'activated', (select count(*) from ads.advertisers v
                    where v.status = 'approved'
                      and exists (select 1 from ads.campaigns c join ads.impressions i on i.campaign_id = c.id
                                  where c.advertiser_id = v.id and c.status <> 'draft' and i.viewed_at is not null))),
    'comparability', 'The creator and advertiser metrics are new. The new consumer metric has no time window and a different denominator, so it is not comparable with the previous one; both are reported until 2026-12-26.')
  into v_out;
  return v_out;
end;
$$;
comment on function public.app_founder_activation() is 'Founder: activation by the SP-PRG-001 definitions (effective 2026-11-26), with each definition, denominator and classification, and the previous consumer metric alongside until 2026-12-26. Follows of the official account never count. Aggregates only.';

-- ---------------------------------------------------------------------------
-- 12b. First-time setup: its 20261123000000 definition, which now follows the
--     official account and delivers the welcome post the first time.


-- Saves all of the member's own details at once (each may be empty) and
-- marks first-time setup as done.
create or replace function public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_identity text := nullif(lower(pg_catalog.btrim(coalesce(p_identity, ''))), '');
  v_bio text := nullif(pg_catalog.regexp_replace(coalesce(p_bio, ''), '^\s+|\s+$', '', 'g'), '');
  v_reason text := nullif(pg_catalog.regexp_replace(coalesce(p_follow_reason, ''), '^\s+|\s+$', '', 'g'), '');
  v_topics text[];
  v_onboarded boolean;
begin
  if v_identity is not null and v_identity not in ('creator', 'fan', 'both') then
    raise exception 'invalid_identity' using errcode = 'P0001', detail = 'Choose creator, fan or both.';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'bio_too_long' using errcode = 'P0001', detail = 'Keep your bio to 160 characters.';
  end if;
  if v_reason is not null and char_length(v_reason) > 140 then
    raise exception 'follow_reason_too_long' using errcode = 'P0001', detail = 'Keep this to 140 characters.';
  end if;
  if (v_bio is not null and v_bio ~ '[\u0001-\u001F\u007F-\u009F]')
     or (v_reason is not null and v_reason ~ '[\u0001-\u001F\u007F-\u009F]') then
    raise exception 'invalid_text' using errcode = 'P0001', detail = 'Use a single paragraph without special characters.';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_topics
  from unnest(coalesce(p_topics, '{}')) x where x is not null;
  if cardinality(v_topics) > 5 then
    raise exception 'too_many_topics' using errcode = 'P0001', detail = 'Choose up to 5 interests.';
  end if;
  if exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.topics t where t.slug = x and t.active)) then
    raise exception 'unknown_topic' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;

  v_onboarded := exists (select 1 from social.profile_details d where d.user_id = v_uid and d.onboarded_at is not null);

  -- The details row first: its row lock serialises concurrent saves by the
  -- same member, so the interests can never exceed 5.
  insert into social.profile_details as d (user_id, identity, bio, follow_reason, onboarded_at)
  values (v_uid, v_identity, v_bio, v_reason, pg_catalog.now())
  on conflict (user_id) do update
    set identity = excluded.identity, bio = excluded.bio, follow_reason = excluded.follow_reason,
        onboarded_at = coalesce(d.onboarded_at, excluded.onboarded_at), updated_at = pg_catalog.now();

  delete from social.member_topics m where m.user_id = v_uid and m.topic <> all (v_topics);
  insert into social.member_topics (user_id, topic)
  select v_uid, x from unnest(v_topics) x
  on conflict do nothing;

  -- The first time setup is done (saved or skipped): follow the official
  -- account, as the setup screen says, and receive the welcome post (20261225000000).
  if not v_onboarded then
    perform social.official_onboarding_follow(v_uid);
  end if;
end;
$$;
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post.';

-- ---------------------------------------------------------------------------
-- 13. Members: the official account and their own "From Splitpost" slot.

-- The official account (for the Official badge), or nothing before setup.
create function public.app_official_account()
returns table (id uuid, username text, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select v.id, v.username, v.display_name
  from social.official_account o join social.visible_members v on v.id = o.user_id;
end;
$$;
comment on function public.app_official_account() is 'The official Splitpost account (id, username, display name) for the Official badge; nothing before it is set up or if the member blocked it.';

-- The member's official items: delivered to them, not dismissed, not
-- withdrawn, hidden or deleted, delivered in the last 14 days, while they
-- follow the official account and haven't muted it. The welcome post first,
-- then newest delivery first. Never ranked by popularity; at most 3.
create function public.app_official_feed()
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  official_kind text, delivered_at timestamptz, edited_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false, false,
         social.post_media_json(s.id),
         o.kind, d.delivered_at, o.edited_at
  from social.official_deliveries d
  join social.official_posts o on o.post_id = d.post_id
  join social.posts s on s.id = d.post_id
  join social.visible_members p on p.id = s.author_id
  where d.member_id = v_uid and d.dismissed_at is null and o.withdrawn_at is null
    and s.deleted_at is null and s.hidden_at is null
    and d.delivered_at > pg_catalog.now() - interval '14 days'
    and exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  order by (o.kind = 'welcome') desc, d.delivered_at desc, s.id desc
  limit 3;
end;
$$;
comment on function public.app_official_feed() is 'The member''s "From Splitpost" items: official posts delivered to them in the last 14 days and not dismissed, while they follow the official account. Welcome first, then newest delivery; at most 3; never ranked by popularity.';

create function public.app_official_dismiss(p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  update social.official_deliveries set dismissed_at = pg_catalog.now()
  where post_id = p_post and member_id = v_uid and dismissed_at is null;
end;
$$;
comment on function public.app_official_dismiss(uuid) is 'Removes an official item from the member''s own Home slot. The post stays on the official profile.';

-- ---------------------------------------------------------------------------
-- 14. The founder: publishing as the official account (recorded).

create function public.app_founder_official_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_official uuid := social.official_id();
begin
  perform v_uid;
  return pg_catalog.jsonb_build_object(
    'set_up', v_official is not null,
    'account', (select pg_catalog.jsonb_build_object(
                  'id', p.id, 'username', p.username, 'display_name', p.display_name, 'set_up_at', o.set_up_at,
                  'followers', (select count(*) from social.follows f where f.creator_id = p.id),
                  'automatic_follows', (select count(*) from social.official_auto_follows))
                from social.official_account o join public.profiles p on p.id = o.user_id),
    'eligible', (select count(*) from social.official_audience('{}'::jsonb)),
    'posts', coalesce((select pg_catalog.jsonb_agg(x order by x.published_at desc) from (
               select o.post_id as id, o.kind, s.body, s.media_kind, o.audience, o.published_at, o.edited_at, o.withdrawn_at,
                      o.recipients, s.hidden_at is not null as hidden,
                      (select count(*) from social.official_deliveries d where d.post_id = o.post_id and d.dismissed_at is not null) as dismissed
               from social.official_posts o join social.posts s on s.id = o.post_id
               order by o.published_at desc limit 20) x), '[]'::jsonb),
    'actions', coalesce((select pg_catalog.jsonb_agg(x order by x.id desc) from (
                 select a.id, a.occurred_at, a.action, a.post_id, a.kind, a.media_kind, a.recipients
                 from ops.official_actions a order by a.id desc limit 20) x), '[]'::jsonb));
end;
$$;
comment on function public.app_founder_official_status() is 'Founder: the official account, eligible members, the latest official posts with their audience and recipient and dismissal counts, and the latest recorded actions. Counts only: never who received or dismissed what.';

create function public.app_founder_official_audience_count(p_audience jsonb)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform v_uid;
  if not social.official_audience_valid(coalesce(p_audience, '{}'::jsonb)) then
    raise exception 'invalid_audience' using errcode = 'P0001';
  end if;
  return (select count(*) from social.official_audience(coalesce(p_audience, '{}'::jsonb)));
end;
$$;
comment on function public.app_founder_official_audience_count(jsonb) is 'Founder: how many eligible members an audience reaches (approved criteria only: cohort, membership age, onboarding complete).';

-- Publishes as the official account: text, or the founder's own stored
-- photo or video upload (the existing pipeline), to an audience, or as the
-- new welcome post (delivered at onboarding). One post per request id.
create function public.app_founder_official_publish(
  p_body text, p_request_id uuid, p_audience jsonb default '{}'::jsonb,
  p_media uuid default null, p_media_description text default null, p_welcome boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_official uuid := social.official_id();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), e' \t\r\n');
  v_desc text := nullif(pg_catalog.btrim(coalesce(p_media_description, ''), e' \t\r\n'), '');
  v_audience jsonb := coalesce(p_audience, '{}'::jsonb);
  v_kind text;
  v_id uuid;
  v_n integer := 0;
  u record;
begin
  if v_official is null then
    raise exception 'official_not_set_up' using errcode = 'P0001';
  end if;
  if p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not social.official_audience_valid(v_audience) or (coalesce(p_welcome, false) and v_audience <> '{}'::jsonb) then
    raise exception 'invalid_audience' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('official:publish', 0));
  -- A repeat of a request already stored: the same post.
  select s.id into v_id from social.posts s where s.author_id = v_official and s.client_request_id = p_request_id;
  if v_id is not null then
    return pg_catalog.jsonb_build_object('post_id', v_id, 'recipients', (select o.recipients from social.official_posts o where o.post_id = v_id));
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_body = '' and p_media is null then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if v_body <> '' and (v_body !~ '\S' or v_body ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]') then
    raise exception 'posts_body_valid' using errcode = 'P0001';
  end if;
  if v_desc is not null and (char_length(v_desc) > 250 or v_desc ~ '[\u0001-\u001F\u007F]') then
    raise exception 'invalid_description' using errcode = 'P0001';
  end if;
  if coalesce(p_welcome, false) and exists (select 1 from social.official_posts o where o.kind = 'welcome' and o.withdrawn_at is null) then
    raise exception 'welcome_exists' using errcode = 'P0001', detail = 'Withdraw the current welcome post first, or edit it.';
  end if;
  if (select count(*) from social.official_posts o where o.published_at > pg_catalog.now() - interval '1 day') >= 20 then
    raise exception 'official_limit' using errcode = 'P0001';
  end if;
  if p_media is not null then
    select x.id, x.kind, x.status, x.stored_at, x.purpose into u from social.media_uploads x where x.id = p_media and x.user_id = v_uid for update;
    if u.id is null or u.status <> 'stored' or u.purpose <> 'post' then
      raise exception 'upload_not_ready' using errcode = 'P0001';
    end if;
    if u.kind = 'video' then
      if not ops.videos_open() then
        raise exception 'videos_unavailable' using errcode = 'P0001';
      end if;
    elsif not coalesce(ops.photos_open(), false) then
      raise exception 'photos_unavailable' using errcode = 'P0001';
    end if;
    if u.stored_at < pg_catalog.now() - (case when u.kind = 'video' then interval '2 hours' else interval '30 minutes' end) then
      raise exception 'upload_expired' using errcode = 'P0001';
    end if;
    v_kind := u.kind;
  end if;

  insert into social.posts (author_id, body, client_request_id, media_kind)
  values (v_official, v_body, p_request_id, v_kind)
  returning id into v_id;
  if p_media is not null then
    insert into social.post_media (post_id, upload_id, kind, description) values (v_id, p_media, v_kind, v_desc);
    update social.media_uploads set status = 'published', finished_at = pg_catalog.now() where id = p_media;
  end if;
  insert into social.official_posts (post_id, kind, audience, published_by)
  values (v_id, case when coalesce(p_welcome, false) then 'welcome' else 'announcement' end, v_audience, v_uid);
  if not coalesce(p_welcome, false) then
    insert into social.official_deliveries (post_id, member_id)
    select v_id, a.member_id from social.official_audience(v_audience) a;
    get diagnostics v_n = row_count;
    update social.official_posts set recipients = v_n where post_id = v_id;
  end if;
  insert into ops.official_actions (action, actor_id, actor, post_id, kind, media_kind, audience, recipients)
  values ('published', v_uid, 'founder', v_id, case when coalesce(p_welcome, false) then 'welcome' else 'announcement' end, v_kind, v_audience, v_n);
  return pg_catalog.jsonb_build_object('post_id', v_id, 'recipients', v_n);
end;
$$;
comment on function public.app_founder_official_publish(text, uuid, jsonb, uuid, text, boolean) is 'Founder: publishes as the official account (text, or the founder''s own stored photo or video) to an approved audience, or as the welcome post. Recorded with the audience and recipient count. One post per request id; 20 a day.';

create function public.app_founder_official_edit(p_post uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_official uuid := social.official_id();
  v_post social.posts%rowtype;
  v_kind text;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), e' \t\r\n');
begin
  select s.* into v_post from social.posts s join social.official_posts o on o.post_id = s.id
  where s.id = p_post and s.author_id = v_official and s.deleted_at is null and o.withdrawn_at is null
  for update of s;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_body = '' and v_post.media_kind is null then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_body <> '' and (v_body !~ '\S' or v_body ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]') then
    raise exception 'posts_body_valid' using errcode = 'P0001';
  end if;
  if v_body = v_post.body then
    return; -- nothing changed: nothing is recorded
  end if;
  insert into social.post_edits (post_id, editor_id, previous_body, previous_topic) values (v_post.id, v_uid, v_post.body, v_post.topic);
  update social.posts s set body = v_body, edited_at = pg_catalog.now() where s.id = v_post.id;
  update social.official_posts o set edited_at = pg_catalog.now() where o.post_id = v_post.id returning o.kind into v_kind;
  insert into ops.official_actions (action, actor_id, actor, post_id, kind) values ('edited', v_uid, 'founder', v_post.id, v_kind);
end;
$$;
comment on function public.app_founder_official_edit(uuid, text) is 'Founder: edits the text of a live official post. The earlier version is kept (social.post_edits) and the edit recorded.';

create function public.app_founder_official_withdraw(p_post uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_kind text;
begin
  if char_length(v_reason) not between 3 and 500 or strpos(v_reason, '@') > 0 then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Give a short reason (no contact details).';
  end if;
  update social.official_posts o set withdrawn_at = pg_catalog.now()
  where o.post_id = p_post and o.withdrawn_at is null
  returning o.kind into v_kind;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update social.posts s set deleted_at = pg_catalog.now() where s.id = p_post and s.deleted_at is null;
  insert into ops.official_actions (action, actor_id, actor, post_id, kind, reason) values ('withdrawn', v_uid, 'founder', p_post, v_kind, v_reason);
end;
$$;
comment on function public.app_founder_official_withdraw(uuid, text) is 'Founder: withdraws an official post everywhere (deleted from the profile, every slot and the post page), with a recorded reason.';

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.app_official_account()',
    'public.app_official_feed()',
    'public.app_official_dismiss(uuid)',
    'public.app_founder_official_status()',
    'public.app_founder_official_audience_count(jsonb)',
    'public.app_founder_official_publish(text, uuid, jsonb, uuid, text, boolean)',
    'public.app_founder_official_edit(uuid, text)',
    'public.app_founder_official_withdraw(uuid, text)',
    'public.app_feed_items_page(timestamptz, uuid, integer, text)',
    'public.app_founder_overview()',
    'public.app_founder_activation()'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
