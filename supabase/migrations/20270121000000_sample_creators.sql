-- SP-ACT-001 Release 2, items R2.2 to R2.4 (docs/sp-act-001/DECISIONS.md,
-- docs/sp-act-001/SIMULATION-45-DAY.md, docs/member-activation/ASSESSMENT.md
-- sections 8 to 10). Operator guide: docs/sp-act-001/SAMPLE-CREATORS.md.
-- Held from member Production until the founder authorizes its release
-- (supabase/members-held-migrations.txt).
--
-- Splitpost-managed sample creators: fictional, clearly labelled accounts,
-- one per approved primary topic, that publish reviewed posts on a schedule.
--
--   R2.2 The registry ops.managed_accounts (kind 'sample_creator'), the one
--        helper ops.is_sample(uuid), and guards in the database:
--        * a sample account never earns consumer points: an award (never a
--          reversal) to a sample account is not written, in the legacy ledger
--          (sim.points_ledger) or the loyalty ledger (sim.loyalty_ledger), as
--          for the official account (points_ledger_not_official);
--        * a sample account never refers anyone (registration links,
--          registrations, creator links, invitations, share links and share
--          opens), never follows, Cliques or supports anyone, never views or
--          reads (post views, opens, reading and video sessions, qualified
--          reads) and never engages (likes, comments, reposts, saves, shares):
--          each is refused before insert;
--        * a sample account is never a pilot member (ops.member_access) and
--          never the official account, so it is never counted as a genuine
--          member and consumes no registration capacity
--          (ops.registration_check counts ops.registrations, and nothing here
--          writes one; a registration for a sample account is refused).
--        Genuine members follow, Clique, read and engage with sample creators
--        exactly as with anyone else and earn normally (D5): only the sample
--        account as the actor (or as the consumer earning points) is refused.
--        Creator-side records (posts, creator qualification, settlement) are
--        not touched, so simulated creator earnings can be added later (R3.1).
--        Members see sample creators like members (profile, posts, follows,
--        reports, blocks) though they hold no membership: social.visible_members
--        and social.listed_members gain a third, separate branch for active
--        (unretired) sample accounts, exactly as 20261225000000 added the
--        official account. public.app_sample_creators() tells the app which
--        authors are sample creators (for the badge), members only.
--   R2.3 Owner-only, recorded provisioning and retirement:
--        ops.provision_sample_creator and ops.retire_sample_creator. Sign-in
--        is disabled as for the official account (banned_until). No
--        membership, registration, age attestation or policy acceptance is
--        written: sample posts never pass through social.current_member (the
--        same as the official account's publishing), so no acceptance is
--        required, and none is made to look like a person's own.
--   R2.4 The publishing queue (ops.sample_post_queue), created PAUSED, the
--        worker ops.publish_due_sample_posts (pg_cron, installed by the founder
--        with scripts/db/schedule-sample-publishing.sql), one post per
--        request id (the 20261119000000 idempotency), the member composer's
--        text rules, retries with backoff, a log row per attempt, owner-only
--        controls (pause, resume, per-creator pause, cancel, replace,
--        requeue), the status view and the daily shortfall check.
--
-- Forward compatible (docs/RELEASE-GOVERNANCE.md rule 2): adds objects,
-- triggers and one member function; replaces only the two member views, with
-- the same columns. No existing function's signature or answer changes.
-- Rollback (staging only): scripts/db/staging-rollback-sample-creators.sql.

-- ---------------------------------------------------------------------------
-- 1. The registry.

create table ops.managed_accounts (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  kind              text not null check (kind in ('sample_creator')),
  -- The creator's primary topic: a tx-0.2 interest id such as 'int.food'.
  topic             text not null check (topic ~ '^int\.[a-z][a-z0-9_]{0,40}$'),
  display_label     text not null check (char_length(display_label) between 1 and 100),
  -- A label such as 'founder', never an email.
  created_by        text not null check (char_length(created_by) between 1 and 100 and strpos(created_by, '@') = 0),
  created_at        timestamptz not null default pg_catalog.now(),
  publishing_paused boolean not null default false,
  retired_at        timestamptz,
  retired_reason    text check (retired_reason is null or (char_length(retired_reason) between 1 and 500 and strpos(retired_reason, '@') = 0)),
  check ((retired_at is null) = (retired_reason is null))
);
-- One active sample creator per topic (D10: one per approved primary topic).
create unique index managed_accounts_one_per_topic on ops.managed_accounts (topic) where retired_at is null and kind = 'sample_creator';
comment on table ops.managed_accounts is 'Splitpost-managed accounts (SP-ACT-001 R2.2): fictional sample creators, clearly labelled, one per primary topic. Written only by ops.provision_sample_creator, ops.retire_sample_creator and ops.sample_creator_pause (owner only). Never pilot members; never retired by deletion.';
alter table ops.managed_accounts enable row level security;
revoke all on table ops.managed_accounts from public, anon, authenticated, service_role;

create function ops.is_sample(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
     and exists (select 1 from ops.managed_accounts m where m.user_id = p_user and m.kind = 'sample_creator');
$$;
comment on function ops.is_sample(uuid) is 'Whether an account is a Splitpost-managed sample creator, retired or not (20270121000000). The one test every guard uses. Server use only.';
revoke all on function ops.is_sample(uuid) from public, anon, authenticated, service_role;

-- Every recorded action on or about sample accounts and their queue. Append-only.
create table ops.sample_actions (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default pg_catalog.now(),
  action      text not null check (action in ('provisioned', 'refreshed', 'retired', 'queue_paused', 'queue_resumed',
                                              'creator_paused', 'creator_resumed', 'batch_loaded', 'post_cancelled',
                                              'post_replaced', 'post_requeued')),
  -- A label such as 'founder', never an email.
  actor       text not null check (char_length(actor) between 1 and 100 and strpos(actor, '@') = 0),
  user_id     uuid,
  queue_id    bigint,
  reason      text check (reason is null or (char_length(reason) <= 500 and strpos(reason, '@') = 0)),
  -- Counts, ids and lengths only, never post text.
  detail      jsonb not null default '{}'::jsonb
);
create index sample_actions_by_user on ops.sample_actions (user_id, occurred_at);
comment on table ops.sample_actions is 'Every provisioning, retirement and queue control action for Splitpost-managed sample accounts (20270121000000), with the actor label and reason. Append-only.';
alter table ops.sample_actions enable row level security;
revoke all on table ops.sample_actions from public, anon, authenticated, service_role;
create trigger sample_actions_no_update
before update or delete on ops.sample_actions
for each row execute function ops.history_append_only();
create trigger sample_actions_no_truncate
before truncate on ops.sample_actions
for each statement execute function ops.history_append_only();

-- An actor label and a reason, as the official account's functions require.
create function ops.sample_check_actor(p_actor text, p_reason text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_actor is null or char_length(p_actor) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'refused: give a label for who is running it (no email address)';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 or strpos(p_reason, '@') > 0 then
    raise exception 'refused: give a reason (1 to 500 characters, no email address)';
  end if;
end;
$$;
revoke all on function ops.sample_check_actor(text, text) from public, anon, authenticated, service_role;

-- A tx-0.2 subject (interest) id: one of the active taxonomy's selectable
-- subjects when a taxonomy is active, otherwise the id's shape only.
create function ops.sample_topic_valid(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_topic is not null and p_topic ~ '^int\.[a-z][a-z0-9_]{0,40}$'
     and (taxonomy.active_version() is null or taxonomy.selectable_subject(taxonomy.active_version(), p_topic));
$$;
revoke all on function ops.sample_topic_valid(text) from public, anon, authenticated, service_role;

create function ops.sample_purpose_valid(p_purpose text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_purpose is not null and p_purpose ~ '^pur\.[a-z][a-z0-9_]{0,40}$'
     and (taxonomy.active_version() is null
          or exists (select 1 from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = p_purpose
                     and n.kind = 'purpose' and n.status = 'active'));
$$;
revoke all on function ops.sample_purpose_valid(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Guards.

-- Refuses a row whose actor column (each trigger argument) is a sample account.
create function ops.sample_actor_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text;
  v_row jsonb := pg_catalog.to_jsonb(new);
begin
  foreach c in array tg_argv loop
    if ops.is_sample((v_row ->> c)::uuid) then
      raise exception 'sample_account_not_allowed' using errcode = 'P0001',
        detail = 'Splitpost-managed sample accounts cannot follow, Clique, view, engage, refer, register or be members.';
    end if;
  end loop;
  return new;
end;
$$;
comment on function ops.sample_actor_guard() is 'Before insert: refuses a row whose actor (the columns named as trigger arguments) is a Splitpost-managed sample account (20270121000000).';
revoke all on function ops.sample_actor_guard() from public, anon, authenticated, service_role;

-- Each trigger is named to run first among the table's BEFORE triggers, so the
-- refusal is always this one.
-- Follows and Cliques (genuine members may follow and Clique a sample creator: only the follower or fan is checked).
create trigger aa_sample_actor_guard before insert on social.follows for each row execute function ops.sample_actor_guard('follower_id');
create trigger aa_sample_actor_guard before insert on social.follow_events for each row execute function ops.sample_actor_guard('follower_id');
create trigger aa_sample_actor_guard before insert on social.clique_members for each row execute function ops.sample_actor_guard('fan_id');
create trigger aa_sample_actor_guard before insert on intent.support_intents for each row execute function ops.sample_actor_guard('member_id');
-- Views and reading.
create trigger aa_sample_actor_guard before insert on social.post_views for each row execute function ops.sample_actor_guard('viewer_id');
create trigger aa_sample_actor_guard before insert on social.post_opens for each row execute function ops.sample_actor_guard('viewer_id');
create trigger aa_sample_actor_guard before insert on sim.reading_sessions for each row execute function ops.sample_actor_guard('member_id');
create trigger aa_sample_actor_guard before insert on sim.reading_qualifications for each row execute function ops.sample_actor_guard('member_id');
create trigger aa_sample_actor_guard before insert on sim.video_sessions for each row execute function ops.sample_actor_guard('member_id');
-- Engagement.
create trigger aa_sample_actor_guard before insert on social.likes for each row execute function ops.sample_actor_guard('user_id');
create trigger aa_sample_actor_guard before insert on social.comments for each row execute function ops.sample_actor_guard('author_id');
create trigger aa_sample_actor_guard before insert on social.reposts for each row execute function ops.sample_actor_guard('reposter_id');
create trigger aa_sample_actor_guard before insert on social.saves for each row execute function ops.sample_actor_guard('member_id');
create trigger aa_sample_actor_guard before insert on social.shares for each row execute function ops.sample_actor_guard('member_id');
-- Referrals, registration and membership.
create trigger aa_sample_actor_guard before insert on ops.registration_links for each row execute function ops.sample_actor_guard('owner_id');
create trigger aa_sample_actor_guard before insert on ops.registrations for each row execute function ops.sample_actor_guard('user_id', 'referrer_id', 'creator_id');
create trigger aa_sample_actor_guard before insert on ops.creator_links for each row execute function ops.sample_actor_guard('creator_id');
create trigger aa_sample_actor_guard before insert on ops.invitations for each row execute function ops.sample_actor_guard('invited_by', 'accepted_user_id');
create trigger aa_sample_actor_guard before insert on sim.share_links for each row execute function ops.sample_actor_guard('member_id');
create trigger aa_sample_actor_guard before insert on sim.share_opens for each row execute function ops.sample_actor_guard('opener_id');
create trigger aa_sample_actor_guard before insert or update on ops.member_access for each row execute function ops.sample_actor_guard('user_id');
create trigger aa_sample_actor_guard before insert or update on social.official_account for each row execute function ops.sample_actor_guard('user_id');

-- No consumer points: an award (never a reversal) to a sample account is not
-- written, in either ledger. Points genuine members earn from a sample
-- creator's content (creator_id) are written as for anyone.
create function sim.sample_award_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reverses is null and ops.is_sample(new.member_id) then
    return null;
  end if;
  return new;
end;
$$;
comment on function sim.sample_award_guard() is 'Before insert on sim.points_ledger and sim.loyalty_ledger: an award (not a reversal) to a Splitpost-managed sample account is not written (20270121000000), as points_ledger_not_official does for the official account.';
revoke all on function sim.sample_award_guard() from public, anon, authenticated, service_role;
create trigger points_ledger_not_sample before insert on sim.points_ledger for each row execute function sim.sample_award_guard();
create trigger loyalty_ledger_not_sample before insert on sim.loyalty_ledger for each row execute function sim.sample_award_guard();

-- ---------------------------------------------------------------------------
-- 3. Members see active sample creators like members, though they hold no
--    membership. Each view is its 20261225000000 definition, unchanged, with
--    active (unretired) sample creators added as a third, separate branch.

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
  where p.username is not null and p.display_name is not null
  union all
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.managed_accounts m on m.user_id = p.id and m.kind = 'sample_creator' and m.retired_at is null
  where p.username is not null and p.display_name is not null;
comment on view social.listed_members is 'Members with a complete profile and active, unexpired pilot membership, the official Splitpost account, and active Splitpost-managed sample creators, before blocks and suspensions. Only for reporting and moderation.';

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
                      and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id))
  union all
  -- Active sample creators (20270121000000): the same block and suspension rules, no membership; retired ones are hidden.
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.managed_accounts m on m.user_id = p.id and m.kind = 'sample_creator' and m.retired_at is null
  where p.username is not null and p.display_name is not null
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                       or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
    and not exists (select 1 from ops.enforcements e
                    where e.member_id = p.id and e.level = 'suspension'
                      and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                      and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id));
comment on view social.visible_members is 'Members others may see or interact with: a complete profile, active pilot membership (or the official Splitpost account, or an active Splitpost-managed sample creator), no block either way with the signed-in member, and not suspended.';

-- Which authors are sample creators, for the badge. Members only.
create function public.app_sample_creators()
returns table (user_id uuid, topic text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select m.user_id, m.topic
  from ops.managed_accounts m
  where v_uid is not null and m.kind = 'sample_creator' and m.retired_at is null
  order by m.topic;
end;
$$;
comment on function public.app_sample_creators() is 'SP-ACT-001 R2.2 (20270121000000): the active Splitpost-managed sample creators (account id and primary topic), so the app can badge them. Read only, for active members.';
revoke all on function public.app_sample_creators() from public, anon;
grant execute on function public.app_sample_creators() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Provisioning and retirement (owner only: the founder, in the SQL Editor). Recorded.

-- The sample creator's public profile description (a creator, with its bio).
-- Kept in the social schema: membership code (ops) never reads profile details.
create function social.sample_creator_details(p_user uuid, p_bio text)
returns void
language sql
set search_path = ''
as $$
  insert into social.profile_details (user_id, identity, bio) values (p_user, 'creator', p_bio)
  on conflict (user_id) do update set identity = 'creator', bio = excluded.bio, updated_at = pg_catalog.now();
$$;
comment on function social.sample_creator_details(uuid, text) is 'Sets a sample creator''s profile description (identity creator, bio), for ops.provision_sample_creator only (20270121000000). Server use only.';
revoke all on function social.sample_creator_details(uuid, text) from public, anon, authenticated, service_role;

create function ops.provision_sample_creator(p_actor text, p_user uuid, p_topic text, p_username text,
                                             p_display_name text, p_bio text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing ops.managed_accounts%rowtype;
  v_username text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));
  v_name text := pg_catalog.btrim(coalesce(p_display_name, ''));
  v_bio text := nullif(pg_catalog.btrim(coalesce(p_bio, '')), '');
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if not ops.sample_topic_valid(p_topic) then
    raise exception 'refused: % is not a subject id of the content taxonomy (for example int.food)', coalesce(p_topic, 'null');
  end if;
  if v_username !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'refused: the username must be 3 to 30 lowercase letters, digits or underscores';
  end if;
  if char_length(v_name) not between 1 and 50 then
    raise exception 'refused: the display name must be 1 to 50 characters';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'refused: the bio must be at most 160 characters';
  end if;
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) then
    raise exception 'refused: no confirmed account with that id';
  end if;
  if social.is_official(p_user) then
    raise exception 'refused: that is the official Splitpost account';
  end if;
  if exists (select 1 from public.profiles p where p.username = v_username and p.id <> p_user) then
    raise exception 'refused: the username % is taken', v_username;
  end if;

  select * into v_existing from ops.managed_accounts m where m.user_id = p_user;
  if found and v_existing.retired_at is not null then
    raise exception 'refused: that sample creator was retired; provision a new account instead';
  end if;
  if not found then
    -- A new account used only for Splitpost: never a pilot member, never registered, no activity.
    if exists (select 1 from ops.member_access a where a.user_id = p_user) then
      raise exception 'refused: that account is or was a pilot member; create an account used only for Splitpost';
    end if;
    if exists (select 1 from ops.registrations r where p_user in (r.user_id, r.referrer_id) or r.creator_id = p_user)
       or exists (select 1 from social.posts s where s.author_id = p_user)
       or exists (select 1 from social.comments c where c.author_id = p_user)
       or exists (select 1 from social.follows f where p_user in (f.follower_id, f.creator_id))
       or exists (select 1 from social.follow_events e where p_user in (e.follower_id, e.creator_id))
       or exists (select 1 from social.clique_members c where p_user in (c.fan_id, c.creator_id))
       or exists (select 1 from sim.points_ledger l where p_user in (l.member_id, l.creator_id)) then
      raise exception 'refused: that account already has activity; create an account used only for Splitpost';
    end if;
    insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by)
    values (p_user, 'sample_creator', p_topic, v_name, p_actor);
  else
    update ops.managed_accounts set topic = p_topic, display_label = v_name where user_id = p_user;
  end if;

  insert into public.profiles (id, username, display_name) values (p_user, v_username, v_name)
  on conflict (id) do update set username = excluded.username, display_name = excluded.display_name, updated_at = pg_catalog.now();
  perform social.sample_creator_details(p_user, v_bio);

  -- Nobody signs in as a sample creator (where Supabase Auth's column exists), as for the official account.
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute 'update auth.users set banned_until = $2 where id = $1' using p_user, '2999-12-31 00:00:00+00'::timestamptz;
  end if;

  insert into ops.sample_actions (action, actor, user_id, reason, detail)
  values (case when v_existing.user_id is null then 'provisioned' else 'refreshed' end, p_actor, p_user, pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('topic', p_topic, 'username', v_username));
  return p_user;
end;
$$;
comment on function ops.provision_sample_creator(text, uuid, text, text, text, text, text) is 'Owner only (the founder, SQL Editor): makes a new, unused, confirmed account on a Splitpost-controlled mailbox a Splitpost-managed sample creator for one topic, sets its username, display name and bio, and disables its sign-in. Writes no membership, registration, age attestation or policy acceptance. Rerunning it refreshes the profile. Recorded in ops.sample_actions (20270121000000).';
revoke all on function ops.provision_sample_creator(text, uuid, text, text, text, text, text) from public, anon, authenticated, service_role;

create function ops.retire_sample_creator(p_actor text, p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  update ops.managed_accounts
  set retired_at = pg_catalog.now(), retired_reason = pg_catalog.btrim(p_reason), publishing_paused = true
  where user_id = p_user and kind = 'sample_creator' and retired_at is null;
  if not found then
    raise exception 'refused: that account is not an active sample creator';
  end if;
  insert into ops.sample_actions (action, actor, user_id, reason) values ('retired', p_actor, p_user, pg_catalog.btrim(p_reason));
end;
$$;
comment on function ops.retire_sample_creator(text, uuid, text) is 'Owner only: retires a sample creator. Its profile and posts leave every member read (social.visible_members), as a revoked membership does, and its queue stops; nothing is deleted, so genuine members keep every point they earned. Recorded (20270121000000).';
revoke all on function ops.retire_sample_creator(text, uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The publishing queue, its switch and its log.

create table ops.sample_publishing (
  id         boolean primary key default true check (id),
  paused     boolean not null default true,
  updated_at timestamptz not null default pg_catalog.now(),
  updated_by text not null default 'migration' check (char_length(updated_by) between 1 and 100 and strpos(updated_by, '@') = 0)
);
insert into ops.sample_publishing (id, paused) values (true, true);
comment on table ops.sample_publishing is 'The sample publishing switch (one row). Created paused: nothing publishes until the founder runs ops.sample_queue_resume (20270121000000).';
alter table ops.sample_publishing enable row level security;
revoke all on table ops.sample_publishing from public, anon, authenticated, service_role;

create table ops.sample_post_queue (
  id              bigserial primary key,
  user_id         uuid not null references ops.managed_accounts (user_id) on delete cascade,
  scheduled_at    timestamptz not null,
  body            text not null check (char_length(body) between 1 and 2000),
  topic           text check (topic is null or topic ~ '^int\.[a-z][a-z0-9_]{0,40}$'),
  purpose         text check (purpose is null or purpose ~ '^pur\.[a-z][a-z0-9_]{0,40}$'),
  request_id      uuid not null unique default gen_random_uuid(),
  status          text not null default 'approved' check (status in ('approved', 'published', 'failed', 'cancelled')),
  attempts        integer not null default 0 check (attempts >= 0),
  last_error      text check (last_error is null or char_length(last_error) <= 60),
  next_attempt_at timestamptz,
  post_id         uuid references social.posts (id) on delete set null,
  batch           text check (batch is null or batch ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  content_key     text unique check (content_key is null or content_key ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  approved_by     text not null check (char_length(approved_by) between 1 and 100 and strpos(approved_by, '@') = 0),
  created_at      timestamptz not null default pg_catalog.now(),
  updated_at      timestamptz not null default pg_catalog.now()
);
create index sample_post_queue_due on ops.sample_post_queue (status, scheduled_at);
create index sample_post_queue_by_user on ops.sample_post_queue (user_id, scheduled_at);
comment on table ops.sample_post_queue is 'Approved, scheduled posts for Splitpost-managed sample creators (20270121000000). Published by ops.publish_due_sample_posts, once per request id. Rows are never deleted: cancelled or published rows stay as the record.';
alter table ops.sample_post_queue enable row level security;
revoke all on table ops.sample_post_queue from public, anon, authenticated, service_role;
revoke all on sequence ops.sample_post_queue_id_seq from public, anon, authenticated, service_role;

create table ops.sample_publish_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default pg_catalog.now(),
  queue_id    bigint not null,
  user_id     uuid not null,
  attempt     integer not null check (attempt >= 1),
  outcome     text not null check (outcome in ('published', 'failed')),
  -- A short error code (sanitised), never post text or row data.
  error       text check (error is null or char_length(error) <= 60),
  post_id     uuid
);
create index sample_publish_log_by_queue on ops.sample_publish_log (queue_id, occurred_at);
comment on table ops.sample_publish_log is 'One row per publishing attempt of the sample queue, with its outcome and a sanitised error code (20270121000000). Append-only.';
alter table ops.sample_publish_log enable row level security;
revoke all on table ops.sample_publish_log from public, anon, authenticated, service_role;
create trigger sample_publish_log_no_update
before update or delete on ops.sample_publish_log
for each row execute function ops.history_append_only();
create trigger sample_publish_log_no_truncate
before truncate on ops.sample_publish_log
for each statement execute function ops.history_append_only();

-- ---------------------------------------------------------------------------
-- 6. Publishing one row: the member composer's rules (public.app_create_post:
--    trimmed, 1 to 2,000 characters, the post rate limit, one post per request
--    id), then the topic as a member sets it (app_set_post_topic: the legacy
--    topic, where the subject has one) and the creator labels as
--    app_set_post_labels writes them (while creator_profiles is on and a
--    taxonomy is active). Standing, classification queueing, analytics and
--    the rewards hooks run as for any post, through social.posts' triggers.
--    Text only. Never through social.current_member: the author is a
--    sample account, not the caller (as for the official account).

create function ops.sample_publish_one(p_row ops.sample_post_queue)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := p_row.user_id;
  v_body text := pg_catalog.btrim(coalesce(p_row.body, ''), e' \t\r\n');
  v_id uuid;
  v_existing_body text;
  v_version bigint := taxonomy.active_version();
  v_release text;
  v_slug text;
  v_hash text;
begin
  -- A repeat of a request already stored: same text, same post (never a second post).
  select s.id, s.body into v_id, v_existing_body
  from social.posts s where s.author_id = v_uid and s.client_request_id = p_row.request_id;
  if v_id is not null then
    if v_existing_body is distinct from v_body then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return v_id;
  end if;

  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  perform social.rate_check('post', v_uid);

  -- The legacy topic a member would set with app_set_post_topic: the subject's legacy slug, if it is an active topic.
  if p_row.topic is not null then
    if v_version is not null then
      v_slug := (select n.legacy_slug from taxonomy.nodes n where n.version_id = v_version and n.id = p_row.topic and n.kind = 'interest');
    else
      v_slug := pg_catalog.substr(p_row.topic, 5);
    end if;
    if not exists (select 1 from social.topics t where t.slug = v_slug and t.active) then
      v_slug := null;
    end if;
  end if;

  insert into social.posts (author_id, body, client_request_id, topic)
  values (v_uid, v_body, p_row.request_id, v_slug)
  on conflict (author_id, client_request_id) where client_request_id is not null do nothing
  returning social.posts.id into v_id;
  if v_id is null then
    select s.id, s.body into v_id, v_existing_body
    from social.posts s where s.author_id = v_uid and s.client_request_id = p_row.request_id;
    if v_existing_body is distinct from v_body then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return v_id;
  end if;

  -- The creator labels, as app_set_post_labels writes them (source creator, explicit, accepted), under the same switch.
  if p_row.topic is not null and v_version is not null and ops.feature_on('creator_profiles')
     and taxonomy.selectable_subject(v_version, p_row.topic) then
    select x.release into v_release from taxonomy.versions x where x.id = v_version;
    v_hash := intel.content_hash(intel.classifier_input(v_id));
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (v_id, v_hash, 'interest', p_row.topic, 'primary', 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
    if p_row.purpose is not null and ops.sample_purpose_valid(p_row.purpose) then
      insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
      values (v_id, v_hash, 'purpose', p_row.purpose, 'primary', 'explicit', 'creator', 'accepted', v_release)
      on conflict (post_id, content_hash, facet, node_id, source) do nothing;
    end if;
    insert into intel.creator_label_events (post_id, author_id, subject, topics, purpose, taxonomy_version)
    values (v_id, v_uid, p_row.topic, '{}', case when ops.sample_purpose_valid(p_row.purpose) then p_row.purpose end, v_release);
  end if;
  return v_id;
end;
$$;
comment on function ops.sample_publish_one(ops.sample_post_queue) is 'Publishes one sample queue row as its sample creator with the member composer''s rules and the request id idempotency (20270121000000). Server use only (the worker).';
revoke all on function ops.sample_publish_one(ops.sample_post_queue) from public, anon, authenticated, service_role;

-- The worker (pg_cron, every minute, once the founder installs it). Due rows:
-- approved, or failed and retryable with next_attempt_at passed; scheduled_at
-- passed; the account active and not paused; the queue not paused. Each row is
-- published in its own subtransaction, so one failure never stops the others.
-- On error: attempts + 1, a sanitised code, status failed, retried after 2
-- then 10 minutes; after the third attempt (or a permanent refusal: empty,
-- too long, request reused, suspended, restricted) it stays failed until
-- requeued. One log row per attempt. Returns the number published.
create function ops.publish_due_sample_posts(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r ops.sample_post_queue%rowtype;
  v_post uuid;
  v_n integer := 0;
  v_state text;
  v_msg text;
  v_code text;
  v_attempt integer;
  v_retry_at timestamptz;
  c_max_attempts constant integer := 3;
  c_backoff constant integer[] := array[2, 10, 30];  -- minutes after attempt 1, 2 (and 3, never used while the maximum is 3)
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'refused: p_limit must be between 1 and 500';
  end if;
  if coalesce((select s.paused from ops.sample_publishing s where s.id), true) then
    return 0;
  end if;
  for r in
    select q.* from ops.sample_post_queue q
    join ops.managed_accounts m on m.user_id = q.user_id
    where m.kind = 'sample_creator' and m.retired_at is null and not m.publishing_paused
      and q.scheduled_at <= pg_catalog.now()
      and (q.status = 'approved'
           or (q.status = 'failed' and q.attempts < c_max_attempts and q.next_attempt_at is not null and q.next_attempt_at <= pg_catalog.now()))
    order by q.scheduled_at, q.id
    limit p_limit
    for update of q skip locked
  loop
    v_attempt := r.attempts + 1;
    begin
      v_post := ops.sample_publish_one(r);
      update ops.sample_post_queue
      set status = 'published', post_id = v_post, attempts = v_attempt, last_error = null, next_attempt_at = null, updated_at = pg_catalog.now()
      where id = r.id;
      insert into ops.sample_publish_log (queue_id, user_id, attempt, outcome, post_id) values (r.id, r.user_id, v_attempt, 'published', v_post);
      v_n := v_n + 1;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      -- Only our own short codes are kept; anything else is reduced to its SQLSTATE.
      v_code := case when v_state = 'P0001' and v_msg ~ '^[a-z_]{1,40}$' then v_msg else 'sqlstate_' || v_state end;
      v_retry_at := case when v_code in ('empty', 'too_long', 'request_reused', 'suspended', 'restricted') or v_attempt >= c_max_attempts then null
                         else pg_catalog.now() + pg_catalog.make_interval(mins => c_backoff[v_attempt]) end;
      update ops.sample_post_queue
      set status = 'failed', attempts = v_attempt, last_error = v_code, next_attempt_at = v_retry_at, updated_at = pg_catalog.now()
      where id = r.id;
      insert into ops.sample_publish_log (queue_id, user_id, attempt, outcome, error) values (r.id, r.user_id, v_attempt, 'failed', v_code);
    end;
  end loop;
  return v_n;
end;
$$;
comment on function ops.publish_due_sample_posts(integer) is 'The sample publishing worker (20270121000000): publishes due, approved rows of active, unpaused sample creators while the queue is resumed, each once (request id), with retries (2 and 10 minutes, 3 attempts) and a log row per attempt. Owner only (pg_cron as the owner).';
revoke all on function ops.publish_due_sample_posts(integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Loading reviewed batches (scripts/db/sample-content-load.mjs writes the call).

-- p_posts: [{"key", "account_topic", "scheduled_at", "body", "topic", "purpose"}, ...].
-- account_topic names the active sample creator (one per topic). Every row is
-- checked again here: an active account, the post rules, valid ids, and the
-- spacing rules against rows already queued (4 hours for one creator, 3
-- minutes between creators). Any failure loads nothing.
create function ops.sample_queue_add(p_actor text, p_batch text, p_approved_by text, p_posts jsonb, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e jsonb;
  v_user uuid;
  v_body text;
  v_ids bigint[] := '{}';
  v_id bigint;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if p_approved_by is null or char_length(p_approved_by) not between 1 and 100 or strpos(p_approved_by, '@') > 0 then
    raise exception 'refused: approved_by must name the reviewer (no email address)';
  end if;
  if p_batch is null or p_batch !~ '^[a-z0-9][a-z0-9._-]{0,63}$' then
    raise exception 'refused: the batch name must be 1 to 64 lowercase letters, digits, dots, dashes or underscores';
  end if;
  if p_posts is null or pg_catalog.jsonb_typeof(p_posts) <> 'array' or pg_catalog.jsonb_array_length(p_posts) = 0 then
    raise exception 'refused: no posts given';
  end if;
  for e in select x from pg_catalog.jsonb_array_elements(p_posts) x loop
    select m.user_id into v_user from ops.managed_accounts m
    where m.kind = 'sample_creator' and m.retired_at is null and m.topic = (e ->> 'account_topic');
    if v_user is null then
      raise exception 'refused: no active sample creator for %', coalesce(e ->> 'account_topic', 'null');
    end if;
    v_body := pg_catalog.btrim(coalesce(e ->> 'body', ''), e' \t\r\n');
    if char_length(v_body) not between 1 and 2000 then
      raise exception 'refused: post % is empty or longer than 2,000 characters', coalesce(e ->> 'key', 'null');
    end if;
    if (e ->> 'topic') is not null and not ops.sample_topic_valid(e ->> 'topic') then
      raise exception 'refused: post % has an unknown topic', e ->> 'key';
    end if;
    if (e ->> 'purpose') is not null and not ops.sample_purpose_valid(e ->> 'purpose') then
      raise exception 'refused: post % has an unknown purpose', e ->> 'key';
    end if;
    insert into ops.sample_post_queue (user_id, scheduled_at, body, topic, purpose, batch, content_key, approved_by)
    values (v_user, (e ->> 'scheduled_at')::timestamptz, v_body, e ->> 'topic', e ->> 'purpose', p_batch, e ->> 'key', p_approved_by)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  -- Spacing, against everything queued (this batch included), cancelled rows aside.
  if exists (select 1 from ops.sample_post_queue a join ops.sample_post_queue b
             on b.user_id = a.user_id and b.id <> a.id and b.status <> 'cancelled'
             and b.scheduled_at > a.scheduled_at - interval '4 hours' and b.scheduled_at < a.scheduled_at + interval '4 hours'
             where a.id = any (v_ids)) then
    raise exception 'refused: two posts of one creator would be less than 4 hours apart';
  end if;
  if exists (select 1 from ops.sample_post_queue a join ops.sample_post_queue b
             on b.user_id <> a.user_id and b.status <> 'cancelled'
             and b.scheduled_at > a.scheduled_at - interval '3 minutes' and b.scheduled_at < a.scheduled_at + interval '3 minutes'
             where a.id = any (v_ids)) then
    raise exception 'refused: posts of two creators would be less than 3 minutes apart';
  end if;
  insert into ops.sample_actions (action, actor, reason, detail)
  values ('batch_loaded', p_actor, pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('batch', p_batch, 'rows', pg_catalog.cardinality(v_ids), 'approved_by', p_approved_by));
  return pg_catalog.cardinality(v_ids);
end;
$$;
comment on function ops.sample_queue_add(text, text, text, jsonb, text) is 'Owner only: queues a reviewed batch of sample posts (approved), checking every row and the spacing rules against the whole queue; all or nothing. Recorded (20270121000000).';
revoke all on function ops.sample_queue_add(text, text, text, jsonb, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Controls (owner only), each recorded.

create function ops.sample_queue_pause(p_actor text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  update ops.sample_publishing set paused = true, updated_at = pg_catalog.now(), updated_by = p_actor where id;
  insert into ops.sample_actions (action, actor, reason) values ('queue_paused', p_actor, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.sample_queue_pause(text, text) from public, anon, authenticated, service_role;

create function ops.sample_queue_resume(p_actor text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  update ops.sample_publishing set paused = false, updated_at = pg_catalog.now(), updated_by = p_actor where id;
  insert into ops.sample_actions (action, actor, reason) values ('queue_resumed', p_actor, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.sample_queue_resume(text, text) from public, anon, authenticated, service_role;

create function ops.sample_creator_pause(p_actor text, p_user uuid, p_paused boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if p_paused is null then
    raise exception 'refused: say whether to pause (true) or resume (false)';
  end if;
  update ops.managed_accounts set publishing_paused = p_paused
  where user_id = p_user and kind = 'sample_creator' and retired_at is null;
  if not found then
    raise exception 'refused: that account is not an active sample creator';
  end if;
  insert into ops.sample_actions (action, actor, user_id, reason)
  values (case when p_paused then 'creator_paused' else 'creator_resumed' end, p_actor, p_user, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.sample_creator_pause(text, uuid, boolean, text) from public, anon, authenticated, service_role;

create function ops.sample_post_cancel(p_actor text, p_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  update ops.sample_post_queue set status = 'cancelled', next_attempt_at = null, updated_at = pg_catalog.now()
  where id = p_id and status in ('approved', 'failed')
  returning user_id into v_user;
  if v_user is null then
    raise exception 'refused: only an unpublished (approved or failed) row can be cancelled';
  end if;
  insert into ops.sample_actions (action, actor, user_id, queue_id, reason) values ('post_cancelled', p_actor, v_user, p_id, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.sample_post_cancel(text, bigint, text) from public, anon, authenticated, service_role;

create function ops.sample_post_replace(p_actor text, p_id bigint, p_new_body text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := pg_catalog.btrim(coalesce(p_new_body, ''), e' \t\r\n');
  v_user uuid;
  v_old integer;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if char_length(v_body) not between 1 and 2000 then
    raise exception 'refused: the new text must be 1 to 2,000 characters';
  end if;
  select q.user_id, char_length(q.body) into v_user, v_old from ops.sample_post_queue q
  where q.id = p_id and q.status in ('approved', 'failed') for update;
  if v_user is null then
    raise exception 'refused: only an unpublished (approved or failed) row can be replaced';
  end if;
  update ops.sample_post_queue set body = v_body, updated_at = pg_catalog.now() where id = p_id;
  insert into ops.sample_actions (action, actor, user_id, queue_id, reason, detail)
  values ('post_replaced', p_actor, v_user, p_id, pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('old_length', v_old, 'new_length', char_length(v_body)));
end;
$$;
revoke all on function ops.sample_post_replace(text, bigint, text, text) from public, anon, authenticated, service_role;

create function ops.sample_post_requeue(p_actor text, p_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  update ops.sample_post_queue set status = 'approved', attempts = 0, last_error = null, next_attempt_at = null, updated_at = pg_catalog.now()
  where id = p_id and status = 'failed'
  returning user_id into v_user;
  if v_user is null then
    raise exception 'refused: only a failed row can be requeued';
  end if;
  insert into ops.sample_actions (action, actor, user_id, queue_id, reason) values ('post_requeued', p_actor, v_user, p_id, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.sample_post_requeue(text, bigint, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Status and the daily check (America/Toronto days).

create view ops.sample_queue_status as
  with t as (select (pg_catalog.now() at time zone 'America/Toronto')::date as today)
  select m.user_id, m.topic, m.display_label, m.publishing_paused,
         (select s.paused from ops.sample_publishing s where s.id) as queue_paused,
         count(q.id) filter (where (q.scheduled_at at time zone 'America/Toronto')::date = t.today and q.status <> 'cancelled') as today_scheduled,
         count(q.id) filter (where (q.scheduled_at at time zone 'America/Toronto')::date = t.today and q.status = 'published') as today_published,
         count(q.id) filter (where (q.scheduled_at at time zone 'America/Toronto')::date = t.today and q.status = 'failed') as today_failed,
         count(q.id) filter (where q.status = 'failed') as failed_total,
         count(q.id) filter (where q.status = 'approved') as approved_remaining,
         count(distinct (q.scheduled_at at time zone 'America/Toronto')::date)
           filter (where q.status = 'approved' and (q.scheduled_at at time zone 'America/Toronto')::date > t.today) as buffer_days,
         count(distinct (q.scheduled_at at time zone 'America/Toronto')::date)
           filter (where q.status = 'approved' and (q.scheduled_at at time zone 'America/Toronto')::date > t.today) < 7 as buffer_low
  from ops.managed_accounts m
  cross join t
  left join ops.sample_post_queue q on q.user_id = m.user_id
  where m.kind = 'sample_creator' and m.retired_at is null
  group by m.user_id, m.topic, m.display_label, m.publishing_paused, t.today;
comment on view ops.sample_queue_status is 'Per active sample creator: today''s scheduled, published and failed rows (Toronto day), failed rows, approved rows remaining, days of approved posts after today, and buffer_low when fewer than 7 days remain (20270121000000). Owner only.';
revoke all on table ops.sample_queue_status from public, anon, authenticated, service_role;

create function ops.sample_daily_shortfall(p_day date)
returns table (user_id uuid, topic text, display_label text, published integer)
language sql
stable
security definer
set search_path = ''
as $$
  select x.user_id, x.topic, x.display_label, x.published
  from (
    select m.user_id, m.topic, m.display_label,
           (select count(*) from social.posts s
            where s.author_id = m.user_id and s.deleted_at is null
              and s.created_at >= (p_day::timestamp at time zone 'America/Toronto')
              and s.created_at < ((p_day + 1)::timestamp at time zone 'America/Toronto'))::integer as published
    from ops.managed_accounts m
    where m.kind = 'sample_creator'
      and m.created_at < ((p_day + 1)::timestamp at time zone 'America/Toronto')
      and (m.retired_at is null or m.retired_at >= ((p_day + 1)::timestamp at time zone 'America/Toronto'))
  ) x
  where x.published < 2
  order by x.topic;
$$;
comment on function ops.sample_daily_shortfall(date) is 'Sample creators (active on that day) with fewer than 2 live posts on a Toronto calendar day (20270121000000). Owner only.';
revoke all on function ops.sample_daily_shortfall(date) from public, anon, authenticated, service_role;
