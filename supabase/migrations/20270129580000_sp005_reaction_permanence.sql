-- SP-PRODUCT-005C (Staging): reaction permanence. Founder requirements of Dec 18, 2026, behind reaction_permanence
-- (created off by 20270129200000). Held from member Production until a separate release approval; the switch may not
-- be turned on for members before the founder approves the policy text (docs/sp-product-005/PERMANENCE-DESIGN.md).
--
-- Prospective only: a reaction is PERMANENT only if, when it was published, the switch was on, the original's creator
-- had turned on "Keep reactions if you delete a post" (opt-in) and the reaction author accepted the notice for that
-- publication (same request id). Every other reaction keeps today's behaviour exactly. With the switch off every
-- member function answers exactly as before.
--
--   1. social.reaction_persistence_settings: the creator's opt-in (a row only while on), next to
--      social.reaction_settings; app_reaction_persistence and app_set_reaction_persistence.
--   2. social.reaction_permanence_acceptances: the reaction author's acceptance for one publication
--      (app_accept_reaction_permanence, same request id as the publish call), used once, deleted after 24 hours.
--   3. social.retained_originals (per original: media kind, paths and display metadata, state, override; no member
--      id, name or avatar) and social.reaction_permanence (per permanent reaction: the caption snapshot at publication
--      and the acceptance). Written by a trigger on social.reactions, whichever creation function published it.
--   4. social.reactions: the original creator's link becomes null on account deletion (on delete set null) and, for a
--      reaction that is not permanent, the row is then deleted exactly as the earlier cascade did.
--   5. social.reaction_original_state: the one state source (active, deleted_by_creator, account_deleted,
--      removed_by_moderation, removed_on_request, removal_reversed), read by app_post_reactions (as
--      reaction.original_state while reaction_permanence or live_points is on) and by sim.loyalty_live_attribution
--      (mapped to its existing attributions; percentages unchanged).
--   6. Overrides that always win: a moderator's hide of the original; ops.reaction_original_override and
--      ops.reaction_member_originals_override (owner only) for privacy requests, copyright takedowns, safety and
--      moderation removal of a retained original. Final for that original.
--   7. Storage: the media drain never deletes a retained original's file; release (snapshots deleted, paths
--      cleared, files queued) once no permanent reaction to it is live or restorable, or an override applies.
--   8. Playback: app_post_photos and app_post_videos return a retained original's paths, for its own id, to members
--      who can see a live permanent reaction showing it (switch on; videos only while video_playback is on).
--
-- No earning rule, attribution percentage, ledger row, award or balance changes. Rollback:
-- scripts/db/staging-rollback-sp005-reaction-permanence.sql (tested by scripts/db/rollback-sp005-reaction-permanence-test.sh).

do $$
begin
  if not exists (select 1 from ops.feature_switches where feature = 'reaction_permanence') then
    raise exception 'reaction_permanence is missing (20270129200000 first)';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. The creator's opt-in.

create table social.reaction_persistence_settings (
  member_id      uuid primary key references auth.users (id) on delete cascade,
  notice_version text not null check (notice_version ~ '^permanence-[a-z0-9-]{1,40}$'),
  updated_at     timestamptz not null default pg_catalog.now()
);
comment on table social.reaction_persistence_settings is 'SP-PRODUCT-005C (20270129580000): creators who turned on "Keep reactions if you delete a post" (a row only while on; off by default). Applies to reactions published while it is on.';
alter table social.reaction_persistence_settings enable row level security;
revoke all on table social.reaction_persistence_settings from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The reaction author's acceptance, for one publication.

create table social.reaction_permanence_acceptances (
  member_id        uuid not null references auth.users (id) on delete cascade,
  request_id       uuid not null,
  original_post_id uuid not null,
  notice_version   text not null check (notice_version ~ '^permanence-[a-z0-9-]{1,40}$'),
  accepted_at      timestamptz not null default pg_catalog.now(),
  primary key (member_id, request_id)
);
create index reaction_permanence_acceptances_age on social.reaction_permanence_acceptances (accepted_at);
comment on table social.reaction_permanence_acceptances is 'SP-PRODUCT-005C (20270129580000): a reaction author''s acceptance of the permanence notice for one publication (the request id of the publish call). Used once by that publication, then deleted; unused ones are deleted after 24 hours.';
alter table social.reaction_permanence_acceptances enable row level security;
revoke all on table social.reaction_permanence_acceptances from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Retained originals and permanent reactions.

create table social.retained_originals (
  original_post_id     uuid primary key,
  state                text not null default 'retained' check (state in ('retained', 'released')),
  media_kind           text check (media_kind is null or media_kind in ('photo', 'video')),
  bucket               text check (bucket is null or bucket in ('post-photos', 'post-videos')),
  full_path            text,
  feed_path            text,
  full_bytes           integer,
  width                integer,
  height               integer,
  duration_ms          integer,
  has_poster           boolean,
  description          text,
  original_created_at  timestamptz,
  moderation_hidden_at timestamptz,
  override             text check (override is null or override in ('privacy_request', 'moderation_removal', 'copyright_takedown', 'safety')),
  override_at          timestamptz,
  override_by          text check (override_by is null or (char_length(override_by) between 1 and 100 and strpos(override_by, '@') = 0)),
  retained_at          timestamptz not null default pg_catalog.now(),
  released_at          timestamptz,
  constraint retained_originals_media check ((media_kind is null) = (full_path is null) and (full_path is null) = (feed_path is null)
                                             and (full_path is null) = (bucket is null)),
  constraint retained_originals_released check (state = 'retained' or (released_at is not null and full_path is null and description is null)),
  constraint retained_originals_override check ((override is null) = (override_at is null) and (override is null) = (override_by is null)),
  constraint retained_originals_override_released check (override is null or state = 'released')
);
create index retained_originals_full on social.retained_originals (full_path) where state = 'retained';
create index retained_originals_feed on social.retained_originals (feed_path) where state = 'retained';
comment on table social.retained_originals is 'SP-PRODUCT-005C (20270129580000): an original shown by permanent reactions: its media kind, Storage paths and display metadata (no member id, name or avatar), whether a moderator has it hidden, and any override (privacy request, copyright takedown, safety, moderation removal: final). Released (paths and metadata cleared, files queued) when no permanent reaction to it is live or restorable, or an override applies.';
alter table social.retained_originals enable row level security;
revoke all on table social.retained_originals from public, anon, authenticated;

create table social.reaction_permanence (
  post_id             uuid primary key references social.reactions (post_id) on delete cascade,
  original_post_id    uuid not null references social.retained_originals (original_post_id),
  body_snapshot       text check (body_snapshot is null or char_length(body_snapshot) <= 500),
  creator_opted_in_at timestamptz not null,
  accepted_at         timestamptz not null,
  notice_version      text not null check (notice_version ~ '^permanence-[a-z0-9-]{1,40}$'),
  created_at          timestamptz not null default pg_catalog.now()
);
create index reaction_permanence_by_original on social.reaction_permanence (original_post_id);
comment on table social.reaction_permanence is 'SP-PRODUCT-005C (20270129580000): a permanent reaction: the original''s caption as it was at the reaction''s publication (500 characters, as cards show; cleared on release), when the creator had opted in, and the author''s acceptance. Removed with the reaction.';
alter table social.reaction_permanence enable row level security;
revoke all on table social.reaction_permanence from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The original creator's link on account deletion.

alter table social.reactions drop constraint reactions_original_creator_id_fkey;
alter table social.reactions alter column original_creator_id drop not null;
alter table social.reactions add constraint reactions_original_creator_id_fkey
  foreign key (original_creator_id) references auth.users (id) on delete set null;

-- As 20270127100000 wrote it, plus: the original creator's link may become null (account deletion) at depth > 1.
create or replace function social.reactions_persistent()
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
  -- 20270129580000: is not distinct from (the creator's link may already be null): the same as = for every earlier row.
  if pg_catalog.pg_trigger_depth() > 1 and new.post_id = old.post_id and new.reactor_id = old.reactor_id
     and new.original_creator_id is not distinct from old.original_creator_id
     and new.created_at = old.created_at and new.original_post_id is null and old.original_post_id is not null then
    return new;
  end if;
  -- 20270129580000: the original creator's account deleted (on delete set null).
  if pg_catalog.pg_trigger_depth() > 1 and new.post_id = old.post_id and new.reactor_id = old.reactor_id
     and new.original_post_id is not distinct from old.original_post_id and new.created_at = old.created_at
     and new.original_creator_id is null and old.original_creator_id is not null then
    return new;
  end if;
  raise exception 'a reaction''s attribution never changes' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The one state source.

create function social.reaction_original_state(p_post uuid)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  r social.reactions%rowtype;
  v_original uuid;
  v_override text;
  v_hidden timestamptz;
  o social.posts%rowtype;
begin
  select * into r from social.reactions x where x.post_id = p_post;
  if not found then
    return null;
  end if;
  -- A permanent reaction: an override, or a moderator's hide recorded on the retained original, wins.
  select k.original_post_id, t.override, t.moderation_hidden_at into v_original, v_override, v_hidden
  from social.reaction_permanence k join social.retained_originals t on t.original_post_id = k.original_post_id
  where k.post_id = p_post;
  if v_override is not null then
    return case when v_override = 'privacy_request' then 'removed_on_request' else 'removed_by_moderation' end;
  end if;
  if v_hidden is not null then
    return 'removed_by_moderation';
  end if;
  -- Every reaction, in the order the live engine decided it (20270129300000).
  if not exists (select 1 from auth.users u where u.id = r.original_creator_id) then
    return 'account_deleted';
  end if;
  if r.original_post_id is not null then
    select * into o from social.posts p where p.id = r.original_post_id;
  end if;
  if o.id is null then
    return 'deleted_by_creator';
  end if;
  if o.hidden_at is not null then
    return 'removed_by_moderation';
  end if;
  if o.deleted_at is not null then
    return 'deleted_by_creator';
  end if;
  if exists (select 1 from ops.moderation_actions m where m.target_type = 'post' and m.target_id = o.id and m.action = 'hide') then
    return 'removal_reversed';
  end if;
  return 'active';
end;
$$;
comment on function social.reaction_original_state(uuid) is 'SP-PRODUCT-005C (20270129580000): the state of a reaction''s original, the one source for the app (app_post_reactions, reaction.original_state) and the live engine (sim.loyalty_live_attribution): removed_on_request or removed_by_moderation (an override or a moderator''s hide of a retained original), account_deleted, deleted_by_creator (deleted or erased), removed_by_moderation (hidden), removal_reversed (live again after a moderator''s hide), active. Null for a post that is not a reaction.';
revoke all on function social.reaction_original_state(uuid) from public, anon, authenticated, service_role;

-- Whether a take on p_original published now may be permanent: switch on, the original live, its creator opted in,
-- no override on it.
create function social.reaction_permanence_offered(p_original uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select ops.feature_on('reaction_permanence')
         and exists (select 1 from social.posts s join social.reaction_persistence_settings k on k.member_id = s.author_id
                     where s.id = p_original and s.deleted_at is null)
         and not exists (select 1 from social.retained_originals t where t.original_post_id = p_original and t.override is not null);
$$;
comment on function social.reaction_permanence_offered(uuid) is 'SP-PRODUCT-005C (20270129580000): whether a take on this post published now may be permanent (reaction_permanence on, the post live, its creator opted in, no override recorded for it).';
revoke all on function social.reaction_permanence_offered(uuid) from public, anon, authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 6. Releasing a retained original (storage cleanup), and the overrides.

-- Releases p_original when p_override is given (recorded, final) or no permanent reaction to it is live or
-- restorable (hidden by a moderator): every caption snapshot deleted, the paths and metadata cleared, and the files
-- queued unless a live or moderator-hidden post still uses them (live files are never deleted; hidden ones follow the
-- moderation rules). True when it released or recorded something.
create function social.reaction_retention_sweep(p_original uuid, p_override text default null, p_actor text default null)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t social.retained_originals%rowtype;
begin
  if p_override is not null and p_override not in ('privacy_request', 'moderation_removal', 'copyright_takedown', 'safety') then
    raise exception 'refused: override must be privacy_request, moderation_removal, copyright_takedown or safety';
  end if;
  if p_override is not null then
    -- Final for this original, even if no reaction keeps it yet.
    insert into social.retained_originals (original_post_id, state, released_at, original_created_at)
    values (p_original, 'released', pg_catalog.now(), (select s.created_at from social.posts s where s.id = p_original))
    on conflict (original_post_id) do nothing;
  end if;
  select * into t from social.retained_originals x where x.original_post_id = p_original for update;
  if not found or (p_override is not null and t.override is not null) then
    return false;
  end if;
  if p_override is null and (t.state = 'released' or exists (
        select 1 from social.reaction_permanence k join social.posts s on s.id = k.post_id
        where k.original_post_id = p_original and (s.deleted_at is null or s.hidden_at is not null))) then
    return false;
  end if;
  update social.reaction_permanence set body_snapshot = null where original_post_id = p_original and body_snapshot is not null;
  if t.full_path is not null and not exists (select 1 from social.posts s where s.id = p_original and (s.deleted_at is null or s.hidden_at is not null)) then
    insert into ops.media_deletions (bucket, path, reason) values (t.bucket, t.full_path, 'reaction original released')
    on conflict (bucket, path) do nothing;
    insert into ops.media_deletions (bucket, path, reason) values (t.bucket, t.feed_path, 'reaction original released')
    on conflict (bucket, path) do nothing;
  end if;
  update social.retained_originals
  set state = 'released', released_at = coalesce(released_at, pg_catalog.now()), media_kind = null, bucket = null, full_path = null,
      feed_path = null, full_bytes = null, width = null, height = null, duration_ms = null, has_poster = null, description = null,
      override = coalesce(p_override, override),
      override_at = case when p_override is not null then pg_catalog.now() else override_at end,
      override_by = case when p_override is not null then p_actor else override_by end
  where original_post_id = p_original;
  return true;
end;
$$;
comment on function social.reaction_retention_sweep(uuid, text, text) is 'SP-PRODUCT-005C (20270129580000): releases a retained original when an override is given (recorded, final) or no permanent reaction to it is live or restorable: caption snapshots deleted, paths and metadata cleared, files queued for deletion unless a live or moderator-hidden post uses them. Owner only.';
revoke all on function social.reaction_retention_sweep(uuid, text, text) from public, anon, authenticated, service_role;

-- The founder's overrides (owner only: the SQL editor). Always win; final for the original.
create function ops.reaction_original_override(p_actor text, p_original uuid, p_override text, p_confirm text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_actor is null or char_length(p_actor) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'refused: give an actor label (not an email address)';
  end if;
  if p_confirm is distinct from 'REMOVE ORIGINAL FROM REACTIONS' then
    raise exception 'refused: confirm with the exact phrase REMOVE ORIGINAL FROM REACTIONS';
  end if;
  if p_original is null then
    raise exception 'refused: give the original post id';
  end if;
  return social.reaction_retention_sweep(p_original, p_override, p_actor);
end;
$$;
comment on function ops.reaction_original_override(text, uuid, text, text) is 'SP-PRODUCT-005C (20270129580000), owner only: removes an original from every permanent reaction for a privacy request, copyright takedown, safety reason or moderation removal (final for that original), deletes its caption snapshots and releases its files. Phrase REMOVE ORIGINAL FROM REACTIONS.';
revoke all on function ops.reaction_original_override(text, uuid, text, text) from public, anon, authenticated, service_role;

create function ops.reaction_member_originals_override(p_actor text, p_member uuid, p_override text, p_confirm text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
  v uuid;
begin
  if p_member is null then
    raise exception 'refused: give the member id';
  end if;
  for v in select distinct k.original_post_id from social.reaction_permanence k join social.reactions r on r.post_id = k.post_id
           where r.original_creator_id = p_member
           union
           select s.id from social.posts s where s.author_id = p_member loop
    if ops.reaction_original_override(p_actor, v, p_override, p_confirm) then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
comment on function ops.reaction_member_originals_override(text, uuid, text, text) is 'SP-PRODUCT-005C (20270129580000), owner only: ops.reaction_original_override for every post of one member and every original of theirs kept by a permanent reaction (for example an under-18 closure, before the account is deleted). Returns the number of originals newly overridden.';
revoke all on function ops.reaction_member_originals_override(text, uuid, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. The triggers.

-- A new reaction: permanent if the switch is on, the creator opted in, the author accepted for this publication and
-- no override is recorded for the original. The acceptance is used once and deleted in any case.
create function social.reaction_permanence_on_create()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request uuid;
  a social.reaction_permanence_acceptances%rowtype;
  v_opted timestamptz;
  o social.posts%rowtype;
begin
  select s.client_request_id into v_request from social.posts s where s.id = new.post_id;
  delete from social.reaction_permanence_acceptances x
  where x.member_id = new.reactor_id and x.accepted_at < pg_catalog.now() - interval '24 hours';
  delete from social.reaction_permanence_acceptances x
  where x.member_id = new.reactor_id and x.request_id = v_request
  returning * into a;
  if v_request is null or a.request_id is distinct from v_request or a.original_post_id is distinct from new.original_post_id
     or a.accepted_at < pg_catalog.now() - interval '24 hours' or not social.reaction_permanence_offered(new.original_post_id) then
    return null;
  end if;
  select k.updated_at into v_opted from social.reaction_persistence_settings k where k.member_id = new.original_creator_id;
  select * into o from social.posts s where s.id = new.original_post_id;
  insert into social.retained_originals as t (original_post_id, media_kind, bucket, full_path, feed_path, full_bytes, width, height,
                                              duration_ms, has_poster, description, original_created_at)
  select o.id, m.kind, case when m.kind = 'video' then 'post-videos' else 'post-photos' end, u.full_path, u.feed_path, u.full_bytes,
         u.width, u.height, u.duration_ms, u.feed_bytes is not null, m.description, o.created_at
  from (select 1) one
  left join social.post_media m on m.post_id = o.id
  left join social.media_uploads u on u.id = m.upload_id
  on conflict (original_post_id) do update
    set state = 'retained', released_at = null, media_kind = excluded.media_kind, bucket = excluded.bucket, full_path = excluded.full_path,
        feed_path = excluded.feed_path, full_bytes = excluded.full_bytes, width = excluded.width, height = excluded.height,
        duration_ms = excluded.duration_ms, has_poster = excluded.has_poster, description = excluded.description,
        original_created_at = excluded.original_created_at, retained_at = pg_catalog.now()
    where t.state = 'released' and t.override is null;
  insert into social.reaction_permanence (post_id, original_post_id, body_snapshot, creator_opted_in_at, accepted_at, notice_version)
  values (new.post_id, o.id, pg_catalog.left(o.body, 500), v_opted, a.accepted_at, a.notice_version);
  return null;
end;
$$;
revoke all on function social.reaction_permanence_on_create() from public, anon, authenticated, service_role;
create trigger reactions_permanence after insert on social.reactions
  for each row execute function social.reaction_permanence_on_create();

-- The original creator's account deleted: a reaction that is not permanent is removed, exactly as the earlier cascade
-- did; a permanent one keeps its original, unless a moderator had it hidden (the removal is then final).
create function social.reactions_creator_removed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_original uuid;
  v_hidden timestamptz;
begin
  if new.original_creator_id is not null or old.original_creator_id is null then
    return null;
  end if;
  select k.original_post_id, t.moderation_hidden_at into v_original, v_hidden
  from social.reaction_permanence k join social.retained_originals t on t.original_post_id = k.original_post_id
  where k.post_id = new.post_id;
  if v_original is null then
    delete from social.reactions x where x.post_id = new.post_id;
  elsif v_hidden is not null then
    perform social.reaction_retention_sweep(v_original, 'moderation_removal', 'system:account_deleted_while_hidden');
  end if;
  return null;
end;
$$;
revoke all on function social.reactions_creator_removed() from public, anon, authenticated, service_role;
create trigger reactions_creator_removed after update of original_creator_id on social.reactions
  for each row execute function social.reactions_creator_removed();

-- A post changed: a retained original hidden or restored by a moderator; a permanent reaction deleted or restored.
create function social.reaction_permanence_post_changed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_original uuid;
begin
  if new.hidden_at is distinct from old.hidden_at then
    update social.retained_originals set moderation_hidden_at = new.hidden_at
    where original_post_id = new.id and moderation_hidden_at is distinct from new.hidden_at;
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    select k.original_post_id into v_original from social.reaction_permanence k where k.post_id = new.id;
    if v_original is not null then
      perform social.reaction_retention_sweep(v_original);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function social.reaction_permanence_post_changed() from public, anon, authenticated, service_role;
create trigger posts_reaction_permanence after update of deleted_at, hidden_at on social.posts
  for each row execute function social.reaction_permanence_post_changed();

-- A permanent reaction removed (its post erased or its author's account deleted).
create function social.reaction_permanence_removed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform social.reaction_retention_sweep(old.original_post_id);
  return null;
end;
$$;
revoke all on function social.reaction_permanence_removed() from public, anon, authenticated, service_role;
create trigger reaction_permanence_removed after delete on social.reaction_permanence
  for each row execute function social.reaction_permanence_removed();

-- Whether the signed-in member may see p_original through a live permanent reaction that shows it now (the switch
-- on, the original deleted by its creator, whose profile they can see, or its account deleted).
create function social.retained_original_visible(p_original uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select ops.feature_on('reaction_permanence') and exists (
    select 1
    from social.reaction_permanence k
    join social.retained_originals t on t.original_post_id = k.original_post_id and t.state = 'retained'
    join social.posts s on s.id = k.post_id and s.deleted_at is null
    join social.visible_members a on a.id = s.author_id
    join social.reactions r on r.post_id = k.post_id
    where k.original_post_id = p_original
      and case social.reaction_original_state(k.post_id)
            when 'account_deleted' then true
            when 'deleted_by_creator' then exists (select 1 from social.visible_members c where c.id = r.original_creator_id)
            else false end);
$$;
comment on function social.retained_original_visible(uuid) is 'SP-PRODUCT-005C (20270129580000): whether the signed-in member can see a live permanent reaction that shows this retained original now (reaction_permanence on; the original deleted by its creator, whom they can see, or its account deleted).';
revoke all on function social.retained_original_visible(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Member functions: the creator's setting and the author's acceptance.

create function public.app_reaction_persistence()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'available', ops.feature_on('reaction_permanence'),
    'keep', exists (select 1 from social.reaction_persistence_settings k where k.member_id = social.current_member()),
    'notice_version', 'permanence-draft-1');
$$;
comment on function public.app_reaction_persistence() is 'SP-PRODUCT-005C (20270129580000): whether "Keep reactions if you delete a post" can be turned on now (reaction_permanence), whether the member has it on, and the notice version.';
revoke all on function public.app_reaction_persistence() from public, anon;
grant execute on function public.app_reaction_persistence() to authenticated;

create function public.app_set_reaction_persistence(p_keep boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_keep is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not p_keep then
    -- Turning it off is always possible; reactions already published keep the terms accepted then.
    delete from social.reaction_persistence_settings where member_id = v_uid;
    return;
  end if;
  if not ops.feature_on('reaction_permanence') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  insert into social.reaction_persistence_settings (member_id, notice_version) values (v_uid, 'permanence-draft-1')
  on conflict (member_id) do nothing;
end;
$$;
comment on function public.app_set_reaction_persistence(boolean) is 'SP-PRODUCT-005C (20270129580000): turns "Keep reactions if you delete a post" on (only while reaction_permanence is on) or off (always). Applies to reactions published while it is on.';
revoke all on function public.app_set_reaction_persistence(boolean) from public, anon;
grant execute on function public.app_set_reaction_persistence(boolean) to authenticated;

create function public.app_accept_reaction_permanence(p_original uuid, p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_refusal text;
begin
  if p_original is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  v_refusal := social.reaction_refusal(v_uid, p_original);
  if v_refusal is not null then
    raise exception '%', v_refusal using errcode = 'P0001';
  end if;
  if not ops.feature_on('reaction_permanence') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if not social.reaction_permanence_offered(p_original) then
    raise exception 'permanence_not_offered' using errcode = 'P0001';
  end if;
  delete from social.reaction_permanence_acceptances
  where member_id = v_uid and accepted_at < pg_catalog.now() - interval '24 hours';
  insert into social.reaction_permanence_acceptances (member_id, request_id, original_post_id, notice_version)
  values (v_uid, p_request_id, p_original, 'permanence-draft-1')
  on conflict (member_id, request_id) do update
    set original_post_id = excluded.original_post_id, notice_version = excluded.notice_version, accepted_at = pg_catalog.now();
end;
$$;
comment on function public.app_accept_reaction_permanence(uuid, uuid) is 'SP-PRODUCT-005C (20270129580000): the member accepts the permanence notice for the take they are about to publish on this post with this request id (only when offered: reaction_permanence on and the creator opted in). Used once by that publication; unused, deleted after 24 hours. Refusals as app_create_reaction, then not_available or permanence_not_offered.';
revoke all on function public.app_accept_reaction_permanence(uuid, uuid) from public, anon;
grant execute on function public.app_accept_reaction_permanence(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. The cards: app_post_reactions. With reaction_permanence and live_points both off, exactly as 20270127100000.

create or replace function public.app_post_reactions(p_posts uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_perm boolean := ops.feature_on('reaction_permanence');
  v_state boolean := v_perm or ops.feature_on('live_points');
begin
  if p_posts is null or pg_catalog.cardinality(p_posts) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not v_state then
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
  end if;
  -- 20270129580000: the original's state (reaction_permanence or live_points on); with reaction_permanence on, whether
  -- a take may be permanent, whether this one is, and a retained original in place of a deleted one.
  return coalesce((
    select pg_catalog.jsonb_object_agg(s.id::text, pg_catalog.jsonb_build_object(
             'takes', (select count(*) from social.reactions r join social.posts t on t.id = r.post_id and t.deleted_at is null
                       join social.visible_members tm on tm.id = t.author_id
                       where r.original_post_id = s.id),
             'take_allowed', social.reaction_refusal(v_uid, s.id) is null,
             'reaction', (
               select case
                 when v_perm and k.post_id is not null and t.state = 'retained' and x.st in ('deleted_by_creator', 'account_deleted') then
                   pg_catalog.jsonb_build_object(
                     'state', case when x.st = 'deleted_by_creator' and c.id is null then 'unavailable' else 'available' end,
                     'original_creator', case when c.id is not null then pg_catalog.jsonb_build_object('id', c.id, 'username', c.username, 'display_name', c.display_name) end,
                     'original', case when x.st = 'account_deleted' or c.id is not null then pg_catalog.jsonb_build_object(
                                   'id', k.original_post_id, 'author_id', c.id, 'author_username', c.username,
                                   'author_display_name', c.display_name, 'body', coalesce(k.body_snapshot, ''),
                                   'created_at', t.original_created_at, 'retained', true,
                                   'media', case when t.media_kind is not null then
                                              pg_catalog.jsonb_build_object('kind', t.media_kind, 'width', t.width, 'height', t.height, 'description', t.description)
                                              || case when t.media_kind = 'video'
                                                      then pg_catalog.jsonb_build_object('duration_ms', t.duration_ms, 'poster', t.has_poster)
                                                      else '{}'::jsonb end end) end)
                 when v_perm and k.post_id is not null and x.st in ('removed_by_moderation', 'removed_on_request') then
                   pg_catalog.jsonb_build_object('state', 'removed', 'original_creator', case when c.id is not null then
                     pg_catalog.jsonb_build_object('id', c.id, 'username', c.username, 'display_name', c.display_name) end, 'original', null)
                 else
                   pg_catalog.jsonb_build_object(
                     'state', case when o.id is null then 'removed'
                                   when om.id is null then 'unavailable'
                                   else 'available' end,
                     'original_creator', case when c.id is not null then pg_catalog.jsonb_build_object('id', c.id, 'username', c.username, 'display_name', c.display_name) end,
                     'original', case when o.id is not null and om.id is not null then pg_catalog.jsonb_build_object(
                                   'id', o.id, 'author_id', o.author_id, 'author_username', om.username,
                                   'author_display_name', om.display_name, 'body', pg_catalog.left(o.body, 500),
                                   'created_at', o.created_at, 'media', social.post_media_json(o.id)) end)
               end
               || pg_catalog.jsonb_build_object('original_state', x.st)
               || case when v_perm then pg_catalog.jsonb_build_object('permanent', k.post_id is not null) else '{}'::jsonb end
               from social.reactions r
               cross join lateral (select social.reaction_original_state(r.post_id) as st) x
               left join social.posts o on o.id = r.original_post_id and o.deleted_at is null
               left join social.visible_members om on om.id = o.author_id
               left join social.visible_members c on c.id = r.original_creator_id
               left join social.reaction_permanence k on k.post_id = r.post_id
               left join social.retained_originals t on t.original_post_id = k.original_post_id
               where r.post_id = s.id))
           || case when v_perm then pg_catalog.jsonb_build_object(
                'permanence_offered', social.reaction_refusal(v_uid, s.id) is null and social.reaction_permanence_offered(s.id))
              else '{}'::jsonb end)
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    where s.id = any (p_posts) and s.deleted_at is null), '{}'::jsonb);
end;
$$;
comment on function public.app_post_reactions(uuid[]) is 'Package C (20270127100000; 20270129580000): for up to 100 live, visible posts: the number of live takes on each, whether the member may add one now, and for a take its original (state available, removed or unavailable; deleted, hidden, blocked or suspended content is never shown) and the original creator. While reaction_permanence or live_points is on, reaction.original_state (active, deleted_by_creator, account_deleted, removed_by_moderation, removed_on_request, removal_reversed: the same source as the live engine); while reaction_permanence is on, permanence_offered, reaction.permanent, and a permanent take shows its retained original (caption as at its publication, original.retained true; no author once the account is deleted) after a deletion, never after an override or a moderator''s hide.';

-- ---------------------------------------------------------------------------
-- 10. Playback of a retained original: its paths for its own id, through the existing post-media Edge Function.

create or replace function public.app_post_videos(p_posts uuid[])
returns table (post_id uuid, video_path text, poster_path text, has_poster boolean, video_bytes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- Playback has its own switch: pausing new uploads never hides published videos.
  if not ops.feature_on('video_playback') then
    return;
  end if;
  return query
  select s.id, u.full_path, u.feed_path, u.feed_bytes is not null, u.full_bytes
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id and m.kind = 'video'
  join social.media_uploads u on u.id = m.upload_id
  where s.id = any (coalesce(p_posts, '{}')) and s.deleted_at is null;
  -- 20270129580000: a retained original shown by a permanent reaction the member can see (reaction_permanence on).
  if ops.feature_on('reaction_permanence') then
    return query
    select t.original_post_id, t.full_path, t.feed_path, t.has_poster, t.full_bytes
    from social.retained_originals t
    where t.original_post_id = any (coalesce(p_posts, '{}')) and t.state = 'retained' and t.media_kind = 'video'
      and not exists (select 1 from social.posts s where s.id = t.original_post_id and s.deleted_at is null)
      and social.retained_original_visible(t.original_post_id);
  end if;
end;
$$;
comment on function public.app_post_videos(uuid[]) is 'Video paths of posts the member can see, for the post-media Edge Function to sign (at most 100). None while video playback is switched off (new uploads have their own switch). 20270129580000: also a retained original''s, for its own id, while reaction_permanence is on and the member can see a live permanent reaction showing it.';

create or replace function public.app_post_photos(p_posts uuid[])
returns table (post_id uuid, full_path text, feed_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  return query
  select s.id, u.full_path, u.feed_path
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id and m.kind = 'photo'
  join social.media_uploads u on u.id = m.upload_id
  where s.id = any (coalesce(p_posts, '{}')) and s.deleted_at is null;
  -- 20270129580000: a retained original shown by a permanent reaction the member can see (reaction_permanence on).
  if ops.feature_on('reaction_permanence') then
    return query
    select t.original_post_id, t.full_path, t.feed_path
    from social.retained_originals t
    where t.original_post_id = any (coalesce(p_posts, '{}')) and t.state = 'retained' and t.media_kind = 'photo'
      and not exists (select 1 from social.posts s where s.id = t.original_post_id and s.deleted_at is null)
      and social.retained_original_visible(t.original_post_id);
  end if;
end;
$$;
comment on function public.app_post_photos(uuid[]) is 'Photo paths of posts the member can see, for the post-media Edge Function to sign (at most 100). 20270129580000: also a retained original''s, for its own id, while reaction_permanence is on and the member can see a live permanent reaction showing it.';

-- ---------------------------------------------------------------------------
-- 11. The media drain: as 20270128400000 wrote it, plus: never a retained original's file, and unused acceptances
--     older than 24 hours deleted.

create or replace function public.svc_media_drain_claim(p_limit integer default 50)
returns table (id bigint, bucket text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  for u in update social.media_uploads x set status = 'expired', finished_at = pg_catalog.now()
           where x.status in ('pending', 'stored', 'failed') and x.created_at < pg_catalog.now() - interval '24 hours'
             and not exists (select 1 from ops.sample_post_queue q where q.upload_id = x.id and q.status in ('approved', 'failed', 'published') and x.status = 'stored')
           returning x.full_path, x.feed_path, x.kind loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'upload never published');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'upload never published');
  end loop;
  for u in update social.cover_uploads x set status = 'failed', finished_at = pg_catalog.now()
           where x.status = 'pending' and x.created_at < pg_catalog.now() - interval '24 hours'
           returning x.path loop
    perform ops.queue_media_deletion('profile-covers', u.path, 'cover upload never committed');
  end loop;
  -- SP-PRODUCT-005C (20270129580000): acceptances of the permanence notice never used within 24 hours.
  delete from social.reaction_permanence_acceptances a where a.accepted_at < pg_catalog.now() - interval '24 hours';
  delete from social.cover_events e
  where ops.cover_event_expired(e.user_id, e.occurred_at) and not ops.cover_events_held(e.user_id);
  if pg_catalog.to_regclass('storage.objects') is not null then
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no record refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and ((o.bucket_id = 'post-photos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-feed)?\.jpg$')
             or (o.bucket_id = 'post-videos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$'))
        and not exists (select 1 from social.media_uploads x where x.full_path = o.name or x.feed_path = o.name)
      on conflict (bucket, path) do nothing$q$;
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no cover refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and o.bucket_id = 'profile-covers' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
        and not exists (select 1 from social.profile_covers c where c.path = o.name)
        and not exists (select 1 from social.cover_uploads x where x.path = o.name and x.status = 'pending')
        and not exists (select 1 from ops.sample_identity_media s where s.path = o.name and s.status in ('pending', 'stored', 'applied'))
      on conflict (bucket, path) do nothing$q$;
  end if;
  return query
  with eligible as (
    select q.id from ops.media_deletions q
    where q.deleted_at is null and q.attempts < 8
      and (q.last_attempt_at is null or q.last_attempt_at < pg_catalog.now() - pg_catalog.make_interval(mins => 5 * (2 ^ greatest(q.attempts - 1, 0))::integer))
      and not exists (select 1 from ops.content_reports r
                      where r.snapshot is not null and ops.snapshot_holds_path(r.snapshot, q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      -- Sequenced takes (20270128400000): never a clip of a live take.
      and not exists (select 1 from social.media_uploads x join social.take_segments t on t.upload_id = x.id join social.posts s on s.id = t.take_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      -- SP-PRODUCT-005C (20270129580000): never a file of an original kept by permanent reactions.
      and not exists (select 1 from social.retained_originals h where h.state = 'retained' and (h.full_path = q.path or h.feed_path = q.path))
      and not (q.bucket = 'profile-covers' and exists (select 1 from social.profile_covers c where c.path = q.path))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                                                       where h.path = q.path and (r.data_purged_at is null or r.legal_hold)))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.sample_identity_media s where s.path = q.path and s.status in ('pending', 'stored', 'applied')))
    order by q.queued_at, q.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update of q skip locked
  )
  update ops.media_deletions d set attempts = d.attempts + 1, last_attempt_at = pg_catalog.now()
  from eligible e where d.id = e.id
  returning d.id, d.bucket, d.path;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. The live engine reads the same state (20270129300000's attributions and percentages unchanged).

create or replace function sim.loyalty_live_attribution(p_ls sim.loyalty_live_settings, p_viewer uuid, p_creator uuid, p_post uuid, p_points integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_side integer := pg_catalog.floor(p_points * p_ls.creator_share)::integer;
  v_half integer;
  r social.reactions%rowtype;
  v_state text;
begin
  select * into r from social.reactions x where x.post_id = p_post;
  if not found then
    return pg_catalog.jsonb_build_object('attribution', 'post', 'creator_side', v_side, 'creator_points', v_side,
                                         'original_points', 0, 'withheld_points', 0);
  end if;
  v_half := v_side / 2;
  -- 20270129580000: the original's state from the one source the app reads too (social.reaction_original_state).
  v_state := case social.reaction_original_state(p_post)
    when 'account_deleted' then 'original_account_deleted'
    when 'deleted_by_creator' then 'original_deleted'
    when 'removed_on_request' then 'original_deleted'
    when 'removed_by_moderation' then 'original_removed_by_moderation'
    else case
      when r.original_creator_id = p_viewer then 'viewer_is_original_creator'
      when exists (select 1 from sim.loyalty_review_signals s join sim.loyalty_signal_resolutions x on x.signal_id = s.id
                   where x.outcome = 'confirmed' and (s.member_id = r.original_creator_id or s.creator_id = r.original_creator_id)) then 'original_integrity_confirmed'
      else 'reaction_active' end end;
  return pg_catalog.jsonb_build_object(
    'attribution', v_state, 'creator_side', v_side, 'original_creator', r.original_creator_id,
    'original_post', coalesce(r.original_post_id, (select k.original_post_id from social.reaction_permanence k where k.post_id = p_post)),
    'creator_points', case when v_state in ('original_deleted', 'original_account_deleted') then v_side else v_side - v_half end,
    'original_points', case when v_state = 'reaction_active' then v_half else 0 end,
    'withheld_points', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then v_half else 0 end,
    'withheld_reason', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then v_state end,
    -- 20270129580000: the same allocation as exact ratios of the creator side (numeric, never rounded), for a
    -- fixed-precision engine to multiply by its own amount; the integer points above are 20270129300000's, unchanged.
    'reaction_share', case when v_state in ('original_deleted', 'original_account_deleted') then 1::numeric else 0.5::numeric end,
    'original_share', case when v_state = 'reaction_active' then 0.5::numeric else 0::numeric end,
    'withheld_share', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then 0.5::numeric else 0::numeric end);
end;
$$;
comment on function sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer) is 'SP-PRODUCT-005I: how the creator side of one qualified view is attributed, from the state now: an ordinary post (all to its creator); a reaction with its original active (50/50), voluntarily deleted or erased (0/100), its account deleted (0/100), removed by moderation (the original''s 50 withheld), viewed by the original creator or with a confirmed finding about them (the original''s 50 withheld). 20270129580000: the original''s state comes from social.reaction_original_state, the source app_post_reactions returns as original_state (removal_reversed counts as active; a privacy request override as a deletion; any other override as moderation); reaction_share, original_share and withheld_share give the same allocation as exact ratios of the creator side (sum 1).';
