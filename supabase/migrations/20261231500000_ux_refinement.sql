-- SP-UX-001 revision 4, migration M2 (docs/SP-UX-001.md, section 10.4;
-- register items UX-19, UX-21 to UX-26; amended Dec 1 for the founder's
-- decisions F3 and F4). One migration after 20261231400000 (M), independent
-- of the migrations held from member Production
-- (supabase/members-held-migrations.txt): it creates new objects, adds three
-- columns to M's milestones table, widens three check constraints, and
-- replaces only three functions, none defined by a held migration:
-- public.app_feed_resurfaced and public.app_discover_feed (both created by M)
-- and public.svc_media_drain_claim (20261213000000). No point value, cap,
-- multiplier, target, settlement,
-- ledger or award path changes; profile_scores, advertising, real payments
-- and historical conversion are untouched.
--
--   1. Custom profile covers (UX-19), the avatar pipeline (20261125000000)
--      reused. A private `profile-covers` bucket (JPEG only, 307200 bytes) with
--      no storage policies: members never touch Storage. Every upload goes
--      through the avatar Edge Function (supabase/functions/avatar, routes
--      cover-upload, cover-remove, cover-links), which checks the caller with
--      Supabase Auth and asks the database, as the caller, before anything;
--      it accepts only an exact 1500 x 600 JPEG, decodes it under hard limits
--      and stores only a fresh encode of at most 300 KB (no EXIF, GPS or ICC).
--        * social.profile_covers: each member's current cover (unique path in
--          the member's own folder) and its focal point (focal_x, focal_y,
--          each 0 to 1), so repositioning never re-uploads.
--        * social.cover_uploads: uploads the database authorised (path chosen
--          here), committable for 15 minutes.
--        * social.cover_events: never changed, for the limits (10 changes and
--          100 repositionings a day); kept 30 days (purged by the drain claim)
--          and removed with the account, except while a kept profile report
--          holds the member's cover.
--        * Members: app_cover_status, app_cover_begin, app_cover_set_focus,
--          app_cover_remove, app_covers (visible members only: not hidden by
--          moderation, not blocked either way, not suspended).
--        * Service role only (the Edge Function): svc_cover_commit (re-checks
--          membership and the switch at that moment) and svc_cover_orphan.
--        * Moderators: app_mod_cover_remove (removes the cover, records a
--          cover_removed moderation action, sends a cover_removed notice).
--        * Cleanup. Files are never deleted by the Edge Function: a replaced
--          or removed cover, and the cover of a deleted account (the row goes
--          with public.profiles), is queued in ops.media_deletions (bucket
--          profile-covers) by a trigger, and the post-media drain deletes it.
--          The drain claim (replaced here, otherwise as 20261213000000 wrote
--          it) also expires uploads never committed within 24 hours, sweeps
--          stray cover files, never returns a current cover, and holds a file
--          that a kept profile report refers to.
--          REQUIRED FIRST: post-media must be deployed with profile-covers
--          support (it refuses unknown buckets) before this migration in each
--          environment; otherwise queued cover rows are recorded as failed.
--        * Report holds. ops.cover_report_holds, filled by a trigger on
--          ops.content_reports (profile reports; the report function is not
--          redefined): the cover of a reported profile is held while the
--          report's data is kept (until its 90-day purge, or a legal hold).
--        * The `profile_covers` feature switch, OFF. While off, no upload,
--          commit or repositioning is accepted and app_covers returns nothing
--          (the branded default shows). Removal stays possible.
--
--   2. Boost your score (UX-22): app_boost_overview(), read-only, own data.
--      Every figure comes from the rule version in force (sim.point_rules,
--      sim.connection_rules, sim.connection_levels; what app_points_schedule
--      and app_connection_progress read), the meaningful-comment length is
--      measured from social.meaningful_comment itself, and the caller's use of
--      each daily limit is counted exactly as sim.award counts it. Zero-point
--      actions (Like, Original post) are listed with earns = false.
--
--   3. Insights additions (UX-24, Phase 1): app_post_insights_detail(post),
--      for the post's author only, and app_my_top_posts(days), both under the
--      5-viewer threshold of social.audience_figures, never a member id; a
--      figure that isn't recorded is null, never 0. app_post_insights (the
--      fallback) and app_creator_insights are unchanged.
--
--   4. Repost resurfacing once (UX-25): social.repost_firsts, each member's
--      first-ever repost time per post (append-only, filled by an insert
--      trigger on social.reposts, backfilled), and app_feed_resurfaced
--      replaced (same signature) to resurface at the first followed repost's
--      FIRST time, so undoing and redoing never moves the card back to the top.
--
--   5. Tour progress (UX-21): tour_version, tour_step and tour_step_at on
--      social.member_milestones; app_mark_tour_step(version, step), own data,
--      idempotent; app_my_tour_progress(). app_my_milestones is unchanged.
--
--   6. Viewer counts on posts (UX-23, decision F3): app_post_viewer_counts
--      (posts), batched (at most 100): each post's unique viewers, counted as
--      social.audience_figures counts them for the author, only for posts the
--      caller may see (the rules of app_post) and only at 5 viewers or more;
--      nothing otherwise, never a member id. Viewers, never views.
--
--   7. Reposts as a bounded Discovery signal (UX-26, decision F4):
--      social.discover_repost_lift and app_discover_feed replaced (same
--      signature): M's tiers, rounds, rotation, recency and exclusions stay
--      the order; within one tier and round a post under 7 days old may move
--      at most 2 places for recent, distinct, legitimate reposts.
--
-- Not here: attention recording (Phase 2), viewer identities (Phase 3).
-- Every new member function runs as
-- its owner with an empty search path, is callable by signed-in members only
-- (never visitors), and checks social.current_member(), so the policy
-- acceptance gate (20261231300000) applies.

-- ---------------------------------------------------------------------------
-- 1. Profile covers

-- 1.1 The bucket (where Storage is installed: hosted projects and local Supabase).
do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('profile-covers', 'profile-covers', false, 307200, array['image/jpeg']);
  end if;
end;
$$;

-- 1.2 The switch, off.
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores', 'profile_covers'));
insert into ops.feature_switches (feature, enabled) values ('profile_covers', false);

-- 1.3 The deletion queue knows the bucket; moderation knows the removal.
alter table ops.media_deletions drop constraint media_deletions_bucket_path;
alter table ops.media_deletions add constraint media_deletions_bucket_path check (
  (bucket = 'post-photos' and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-feed)?\.jpg$')
  or (bucket = 'post-videos' and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$')
  or (bucket = 'profile-covers' and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$')
);
alter table ops.moderation_actions drop constraint moderation_actions_action_check;
alter table ops.moderation_actions add constraint moderation_actions_action_check
  check (action in ('hide', 'restore', 'dismiss', 'hold_set', 'hold_cleared', 'retention_purge', 'storage_cleanup_preview', 'storage_cleanup',
                    'enforce', 'lift', 'appeal_upheld', 'appeal_reversed', 'cover_removed'));
alter table ops.member_notices drop constraint member_notices_kind_check;
alter table ops.member_notices add constraint member_notices_kind_check
  check (kind in ('content_hidden', 'content_restored', 'warning', 'restriction', 'suspension',
                  'enforcement_lifted', 'appeal_upheld', 'appeal_reversed', 'cover_removed'));

-- 1.4 Tables (private: reached only through functions).
create table social.profile_covers (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  path        text not null unique,
  focal_x     numeric(4, 3) not null default 0.5 check (focal_x >= 0 and focal_x <= 1),
  focal_y     numeric(4, 3) not null default 0.5 check (focal_y >= 0 and focal_y <= 1),
  created_at  timestamptz not null default pg_catalog.now(),
  updated_at  timestamptz not null default pg_catalog.now(),
  -- <member id>/<random id>.jpg, inside the member's own folder.
  constraint profile_covers_path_format check (
    path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    and pg_catalog.split_part(path, '/', 1) = user_id::text)
);
comment on table social.profile_covers is 'Each member''s current profile cover (a 1500 x 600 JPEG in the private profile-covers bucket) and its focal point, 0 to 1 each way (UX-19, 20261231500000). Changed only through the avatar Edge Function and the cover functions.';

create table social.cover_uploads (
  path          text primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'committed', 'failed')),
  created_at    timestamptz not null default pg_catalog.now(),
  finished_at   timestamptz,
  constraint cover_uploads_path_format check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  constraint cover_uploads_path_owner check (pg_catalog.split_part(path, '/', 1) = user_id::text)
);
create index cover_uploads_pending on social.cover_uploads (created_at) where status = 'pending';
comment on table social.cover_uploads is 'Cover uploads the database authorised, with the path it chose (20261231500000). Committable for 15 minutes; never committed within 24 hours, the file is queued for deletion.';

create table social.cover_events (
  id           bigint generated always as identity primary key,
  -- No foreign key: an event can outlive its account only while a kept profile
  -- report holds that member's cover (ops.cover_report_holds); otherwise the
  -- account deletion trigger (1.5) removes it with the account.
  user_id      uuid not null,
  action       text not null check (action in ('upload_started', 'committed', 'removed', 'focus_set', 'moderator_removed')),
  occurred_at  timestamptz not null default pg_catalog.now()
);
create index cover_events_by_user on social.cover_events (user_id, occurred_at);
create index cover_events_by_time on social.cover_events (occurred_at);
comment on table social.cover_events is 'Cover changes (no image), for the limits (10 changes and 100 repositionings a day). Kept 30 days (purged by the post-media drain claim), and removed with the account, except while a kept profile report holds the member''s cover. Never changed.';
create trigger cover_events_no_update before update on social.cover_events
for each row execute function ops.history_append_only();
-- Whether an event's retention is over: older than 30 days, or its account is gone.
create function ops.cover_event_expired(p_user uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_at < pg_catalog.now() - interval '30 days' or not exists (select 1 from auth.users u where u.id = p_user);
$$;
revoke all on function ops.cover_event_expired(uuid, timestamptz) from public, anon, authenticated;
-- Deleting is refused, except an expired row (the retention purge in the drain
-- claim) or a deletion run by a trigger (the account deletion, 1.5).
create trigger cover_events_no_delete before delete on social.cover_events
for each row when (pg_trigger_depth() = 0 and not ops.cover_event_expired(old.user_id, old.occurred_at))
execute function ops.history_append_only();
create trigger cover_events_no_truncate before truncate on social.cover_events
for each statement execute function ops.history_append_only();

create table ops.cover_report_holds (
  report_id   uuid not null references ops.content_reports (id) on delete cascade,
  path        text not null check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  held_at     timestamptz not null default pg_catalog.now(),
  primary key (report_id, path)
);
create index cover_report_holds_by_path on ops.cover_report_holds (path);
comment on table ops.cover_report_holds is 'The cover a reported profile had when it was reported (20261231500000): not deleted while the report''s data is kept (until its purge, or while on legal hold).';

alter table social.profile_covers enable row level security;
alter table social.cover_uploads enable row level security;
alter table social.cover_events enable row level security;
alter table ops.cover_report_holds enable row level security;
revoke all on table social.profile_covers, social.cover_uploads, social.cover_events, ops.cover_report_holds from public, anon, authenticated;
grant select on table social.profile_covers, social.cover_uploads, social.cover_events, ops.cover_report_holds to service_role;

-- 1.5 Helpers.

-- One cover change at a time per member (uploads, commits, removals, focus).
create function social.cover_lock(p_user uuid)
returns void
language sql
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.cover:' || p_user::text, 0));
$$;
revoke all on function social.cover_lock(uuid) from public, anon, authenticated;

-- At most 10 changes (uploads started, removals) and 100 repositionings in 24 hours.
create function social.cover_rate_check(p_user uuid, p_kind text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_kind = 'focus' then
    if (select count(*) from social.cover_events e
        where e.user_id = p_user and e.action = 'focus_set' and e.occurred_at > pg_catalog.now() - interval '24 hours') >= 100 then
      raise exception 'rate_limited' using errcode = 'P0001', detail = 'You can reposition your cover 100 times a day.';
    end if;
  elsif (select count(*) from social.cover_events e
         where e.user_id = p_user and e.action in ('upload_started', 'removed') and e.occurred_at > pg_catalog.now() - interval '24 hours') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'You can change your cover 10 times a day.';
  end if;
end;
$$;
revoke all on function social.cover_rate_check(uuid, text) from public, anon, authenticated;

-- Whether a kept profile report holds one of the member's cover files (the
-- report's data not yet purged, or under a legal hold): the member's cover
-- events are then kept as evidence until the hold ends.
create function ops.cover_events_held(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                 where pg_catalog.split_part(h.path, '/', 1) = p_user::text and (r.data_purged_at is null or r.legal_hold));
$$;
revoke all on function ops.cover_events_held(uuid) from public, anon, authenticated;

-- Account deletion removes the member's cover events (as the account's other
-- rows go with it), unless a kept profile report holds the member's cover:
-- then they stay until the hold ends, and the drain claim's purge removes them
-- at its next run (their account is gone).
create function ops.cover_events_account_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not ops.cover_events_held(old.id) then
    delete from social.cover_events e where e.user_id = old.id;
  end if;
  return old;
end;
$$;
revoke all on function ops.cover_events_account_deleted() from public, anon, authenticated;
create trigger cover_events_account_deleted
after delete on auth.users
for each row execute function ops.cover_events_account_deleted();

-- A cover leaving social.profile_covers (removed, replaced, or with its
-- account) is queued for the post-media drain. The reason is set by the
-- function that changes it; a cascade from a deleted account has none.
create function ops.profile_cover_retired()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform ops.queue_media_deletion('profile-covers', old.path,
      coalesce(nullif(pg_catalog.current_setting('crevant.cover_change', true), ''), 'cover of a deleted account'));
    return old;
  end if;
  if new.path is distinct from old.path then
    perform ops.queue_media_deletion('profile-covers', old.path, 'cover replaced');
  end if;
  return new;
end;
$$;
revoke all on function ops.profile_cover_retired() from public, anon, authenticated;
create trigger profile_cover_retired after update of path or delete on social.profile_covers
for each row execute function ops.profile_cover_retired();

-- A profile report holds the profile's current cover.
create function ops.cover_report_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into ops.cover_report_holds (report_id, path)
  select new.id, c.path from social.profile_covers c where c.user_id = new.target_id
  on conflict do nothing;
  return null;
end;
$$;
revoke all on function ops.cover_report_hold() from public, anon, authenticated;
create trigger cover_report_hold after insert on ops.content_reports
for each row when (new.target_type = 'profile') execute function ops.cover_report_hold();

-- 1.6 Member functions (signed in, active pilot membership, complete profile, documents accepted).

-- Whether covers are on, the member's own cover, and what is left today.
create function public.app_cover_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_c social.profile_covers%rowtype;
begin
  select * into v_c from social.profile_covers c where c.user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'enabled', ops.feature_on('profile_covers'),
    'width', 1500, 'height', 600, 'max_bytes', 307200,
    'cover', case when v_c.user_id is null then null
                  else pg_catalog.jsonb_build_object('focal_x', v_c.focal_x, 'focal_y', v_c.focal_y, 'updated_at', v_c.updated_at) end,
    'changes_left_today', greatest(10 - (select count(*) from social.cover_events e
                                          where e.user_id = v_uid and e.action in ('upload_started', 'removed')
                                            and e.occurred_at > pg_catalog.now() - interval '24 hours'), 0));
end;
$$;

-- Authorises one cover upload and returns the path the Edge Function must use.
create function public.app_cover_begin()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_path text;
begin
  if not ops.feature_on('profile_covers') then
    raise exception 'covers_unavailable' using errcode = 'P0001', detail = 'Profile covers are not available yet.';
  end if;
  perform social.cover_lock(v_uid);
  perform social.cover_rate_check(v_uid, 'change');
  v_path := v_uid::text || '/' || gen_random_uuid()::text || '.jpg';
  insert into social.cover_uploads (path, user_id) values (v_path, v_uid);
  insert into social.cover_events (user_id, action) values (v_uid, 'upload_started');
  return v_path;
end;
$$;

-- Moves the focal point of the member's own cover (no new upload).
create function public.app_cover_set_focus(p_x numeric, p_y numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_x is null or p_y is null or p_x < 0 or p_x > 1 or p_y < 0 or p_y > 1 then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'The focal point is from 0 to 1 each way.';
  end if;
  if not ops.feature_on('profile_covers') then
    raise exception 'covers_unavailable' using errcode = 'P0001', detail = 'Profile covers are not available yet.';
  end if;
  perform social.cover_lock(v_uid);
  if not exists (select 1 from social.profile_covers c where c.user_id = v_uid) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform social.cover_rate_check(v_uid, 'focus');
  update social.profile_covers c
  set focal_x = pg_catalog.round(p_x, 3), focal_y = pg_catalog.round(p_y, 3), updated_at = pg_catalog.now()
  where c.user_id = v_uid;
  insert into social.cover_events (user_id, action) values (v_uid, 'focus_set');
  return public.app_cover_status();
end;
$$;

-- Removes the member's own cover; the database queues the file. True if there was one.
create function public.app_cover_remove()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform social.cover_lock(v_uid);
  if not exists (select 1 from social.profile_covers c where c.user_id = v_uid) then
    return false;
  end if;
  perform social.cover_rate_check(v_uid, 'change');
  perform pg_catalog.set_config('crevant.cover_change', 'cover removed by the member', true);
  delete from social.profile_covers c where c.user_id = v_uid;
  perform pg_catalog.set_config('crevant.cover_change', '', true);
  insert into social.cover_events (user_id, action) values (v_uid, 'removed');
  return true;
end;
$$;

-- Current covers of visible members (complete profile, active membership, not
-- suspended, no block either way, not hidden by moderation), while covers are on.
create function public.app_covers(p_members uuid[])
returns table (id uuid, path text, focal_x numeric, focal_y numeric, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if pg_catalog.cardinality(coalesce(p_members, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  if not ops.feature_on('profile_covers') then
    return;
  end if;
  return query
  select c.user_id, c.path, c.focal_x, c.focal_y, c.updated_at
  from social.profile_covers c
  join social.visible_members v on v.id = c.user_id
  left join social.profile_details d on d.user_id = c.user_id
  where c.user_id = any (coalesce(p_members, '{}')) and d.hidden_at is null;
end;
$$;

-- 1.7 Moderators: remove a cover (profile content under the Community Standards).
create function public.app_mod_cover_remove(p_member uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_action bigint;
begin
  if p_member is null or char_length(v_reason) < 3 or char_length(v_reason) > 300 then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Give a reason (3 to 300 characters).';
  end if;
  perform social.cover_lock(p_member);
  if not exists (select 1 from social.profile_covers c where c.user_id = p_member) then
    return false;
  end if;
  perform pg_catalog.set_config('crevant.cover_change', 'cover removed by a moderator', true);
  delete from social.profile_covers c where c.user_id = p_member;
  perform pg_catalog.set_config('crevant.cover_change', '', true);
  insert into social.cover_events (user_id, action) values (p_member, 'moderator_removed');
  insert into ops.moderation_actions (actor_id, actor_label, action, target_type, target_id, note)
  values (v_uid, 'moderator', 'cover_removed', 'profile', p_member, v_reason)
  returning ops.moderation_actions.id into v_action;
  perform ops.notify_member(p_member, 'cover_removed', 'profile', p_member, v_reason, null, v_action, null, null);
  return true;
end;
$$;

-- 1.8 Service-only functions (the avatar Edge Function's service role, never members).

-- Makes an authorised upload the member's cover (focal point centred). Re-checks
-- membership and the switch NOW. The previous file is queued by the trigger.
create function public.svc_cover_commit(p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  select * into u from social.cover_uploads where path = p_path for update;
  if u.path is null or u.status <> 'pending' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if u.created_at <= pg_catalog.now() - interval '15 minutes' then
    update social.cover_uploads set status = 'failed', finished_at = pg_catalog.now() where path = p_path;
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  if not ops.feature_on('profile_covers') then
    update social.cover_uploads set status = 'failed', finished_at = pg_catalog.now() where path = p_path;
    raise exception 'covers_unavailable' using errcode = 'P0001';
  end if;
  if not ops.member_access_active(u.user_id)
     or not exists (select 1 from public.profiles p where p.id = u.user_id and p.username is not null and p.display_name is not null) then
    update social.cover_uploads set status = 'failed', finished_at = pg_catalog.now() where path = p_path;
    raise exception 'no_pilot_access' using errcode = 'P0001';
  end if;
  perform social.cover_lock(u.user_id);
  insert into social.profile_covers as c (user_id, path) values (u.user_id, p_path)
  on conflict (user_id) do update set path = excluded.path, focal_x = 0.5, focal_y = 0.5, updated_at = pg_catalog.now();
  update social.cover_uploads set status = 'committed', finished_at = pg_catalog.now() where path = p_path;
  insert into social.cover_events (user_id, action) values (u.user_id, 'committed');
end;
$$;

-- A file a failed step may have left behind: closes its upload and queues it.
create function public.svc_cover_orphan(p_path text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_path is null or p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if exists (select 1 from social.profile_covers c where c.path = p_path) then
    -- Someone's current cover is never queued.
    return;
  end if;
  update social.cover_uploads set status = 'failed', finished_at = pg_catalog.now() where path = p_path and status = 'pending';
  perform ops.queue_media_deletion('profile-covers', p_path, pg_catalog.left('cover upload failed: ' || coalesce(p_reason, 'unknown'), 100));
end;
$$;

comment on function public.app_cover_status() is 'Whether profile covers are on, the signed-in member''s own cover (focal point, time) and the changes left today (20261231500000).';
comment on function public.app_cover_begin() is 'Authorises one cover upload for the signed-in member (switch on; 10 changes a day) and returns the path to use. Called by the avatar Edge Function.';
comment on function public.app_cover_set_focus(numeric, numeric) is 'Moves the focal point (0 to 1 each way) of the signed-in member''s own cover; no new upload. 100 a day.';
comment on function public.app_cover_remove() is 'Removes the signed-in member''s cover; the file is queued for deletion. True if there was one.';
comment on function public.app_covers(uuid[]) is 'Current cover paths and focal points of visible members, not hidden by moderation (at most 100 ids); nothing while covers are off. Called by the avatar Edge Function to sign links.';
comment on function public.app_mod_cover_remove(uuid, text) is 'Moderators only: removes a member''s cover with a reason, queues the file, records the action and notifies the member.';
comment on function public.svc_cover_commit(text) is 'Service role only (avatar Edge Function): makes an authorised upload the member''s cover, re-checking membership and the switch; the previous file is queued.';
comment on function public.svc_cover_orphan(text, text) is 'Service role only (avatar Edge Function): closes a failed upload and queues its file for deletion.';

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.app_cover_status()', 'public.app_cover_begin()', 'public.app_cover_set_focus(numeric, numeric)',
    'public.app_cover_remove()', 'public.app_covers(uuid[])', 'public.app_mod_cover_remove(uuid, text)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public.svc_cover_commit(text)', 'public.svc_cover_orphan(text, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
    execute pg_catalog.format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- 1.9 The drain claim: as 20261213000000 wrote it, plus profile covers (and
-- the 30-day purge of social.cover_events, since this claim is the scheduled
-- housekeeping that already runs every 15 minutes). For
-- both media buckets: uploads never published within 24 hours (device tests
-- included) and files nothing refers to are queued; live posts' files and
-- evidence are never returned. For covers: uploads never committed within 24
-- hours and stray files are queued; a current cover is never returned, nor a
-- cover a kept profile report holds.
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
           returning x.full_path, x.feed_path, x.kind loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'upload never published');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'upload never published');
  end loop;
  for u in update social.cover_uploads x set status = 'failed', finished_at = pg_catalog.now()
           where x.status = 'pending' and x.created_at < pg_catalog.now() - interval '24 hours'
           returning x.path loop
    perform ops.queue_media_deletion('profile-covers', u.path, 'cover upload never committed');
  end loop;
  -- Cover events are kept 30 days (the limits read only the last 24 hours), and no longer
  -- than their account, except while a kept profile report holds the member's cover.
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
      on conflict (bucket, path) do nothing$q$;
  end if;
  return query
  with eligible as (
    select q.id from ops.media_deletions q
    where q.deleted_at is null and q.attempts < 8
      and (q.last_attempt_at is null or q.last_attempt_at < pg_catalog.now() - pg_catalog.make_interval(mins => 5 * (2 ^ greatest(q.attempts - 1, 0))::integer))
      and not exists (select 1 from ops.content_reports r
                      where r.snapshot is not null and (r.snapshot->>'media_full_path' = q.path or r.snapshot->>'media_feed_path' = q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      -- Covers: never someone's current cover; held while a profile report about it keeps its data.
      and not (q.bucket = 'profile-covers' and exists (select 1 from social.profile_covers c where c.path = q.path))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                                                       where h.path = q.path and (r.data_purged_at is null or r.legal_hold)))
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
-- 2. Boost your score (read-only, own data, the rules in force)

create function public.app_boost_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version text := (select s.rule_version from sim.reward_settings s where s.id);
  v_conn sim.connection_rules := sim.connection_settings();
  v_since timestamptz;
  v_score bigint := sim.connection_score(v_uid);
  v_level jsonb := sim.connection_level(v_score);
  v_issued integer;
  v_comment_min integer;
begin
  v_since := sim.day_start(v_conn.time_zone);
  -- The meaningful-comment length, measured from the rule itself (social.meaningful_comment), never restated here.
  select min(n) into v_comment_min from pg_catalog.generate_series(1, 1000) n where social.meaningful_comment(pg_catalog.repeat('a', n));
  -- CP from contributions today, counted as sim.award counts it against the daily issuance limit.
  select coalesce(sum(l.points), 0)::integer into v_issued from sim.points_ledger l
  where l.member_id = v_uid and l.reverses is null and l.points > 0 and l.created_at >= v_since
    and l.source_key not like 'restored:%'
    and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post');
  return pg_catalog.jsonb_build_object(
    'rule_version', v_version,
    'rewards_paused', coalesce((select s.paused from sim.reward_settings s where s.id), false),
    'time_zone', v_conn.time_zone,
    -- Every listed action of the version in force, earning or not (a like and an original post earn 0).
    'actions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'action', case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end,
                 'label', r.label,
                 'earns', r.points > 0,
                 'general', r.points,
                 'clique', case when r.points > 0 then r.clique_points end,
                 'daily_limit', case when r.points > 0 then r.daily_cap end,
                 'used_today', case when r.points > 0 and r.daily_cap is not null then u.used end,
                 'left_today', case when r.points > 0 and r.daily_cap is not null then greatest(r.daily_cap - u.used, 0) end)
               order by r.display_order, r.action)
               from sim.point_rules r
               cross join lateral (
                 select count(*)::integer as used from sim.points_ledger l
                 where l.member_id = v_uid and l.reverses is null and l.created_at >= v_since and l.source_key not like 'restored:%'
                   -- The referral is written under either name (recognition, or the one award of the unified economy).
                   and l.action in (r.action, case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end)) u
               where r.version = v_version and r.label is not null), '[]'::jsonb),
    'daily_issuance', pg_catalog.jsonb_build_object('limit', v_conn.daily_issuance_cap, 'used_today', v_issued,
                                                    'left_today', greatest(v_conn.daily_issuance_cap - v_issued, 0)),
    'creator_daily_limit', v_conn.creator_daily_cap,
    'clique', pg_catalog.jsonb_build_object(
      'multiplier', v_conn.clique_multiplier,
      'min_age_hours', (extract(epoch from v_conn.clique_min_age) / 3600)::numeric,
      -- Counts only: Clique memberships whose creator the multiplier applies to now, and those still waiting.
      'ready', (select count(*) from social.clique_members m
                where m.fan_id = v_uid and m.removed_at is null and m.added_at <= pg_catalog.now() - v_conn.clique_min_age),
      'waiting', (select count(*) from social.clique_members m
                  where m.fan_id = v_uid and m.removed_at is null and m.added_at > pg_catalog.now() - v_conn.clique_min_age)),
    'video', pg_catalog.jsonb_build_object('min_seconds', v_conn.video_min_seconds, 'required_share', v_conn.video_required_share),
    'share_requires_verification', v_conn.share_requires_verification,
    'duplicate_window_days', (extract(epoch from v_conn.duplicate_window) / 86400)::numeric,
    'comment_min_chars', v_comment_min,
    'progress', pg_catalog.jsonb_build_object(
      'score', v_score,
      'qualifying_score', sim.qualifying_score(v_uid),
      'qualification_target', v_conn.qualification_target,
      'meets_qualification_target', sim.qualifying_score(v_uid) >= v_conn.qualification_target and sim.in_good_standing(v_uid),
      'level', v_level -> 'level',
      'level_name', v_level -> 'level_name',
      'next_level', v_level -> 'next_level',
      'next_name', v_level -> 'next_name',
      'next_threshold', v_level -> 'next_threshold',
      'remaining', v_level -> 'remaining',
      'progress_pct', v_level -> 'progress_pct',
      -- As app_connection_progress: today and this calendar month (the score never resets).
      'today', coalesce((select sum(l.points) from sim.points_ledger l
                         where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                           and l.source_key not like 'restored:%' and l.created_at >= v_since), 0),
      'this_month', coalesce((select sum(l.points) from sim.points_ledger l
                         where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                           and l.source_key not like 'restored:%'
                           and l.created_at >= pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_conn.time_zone) at time zone v_conn.time_zone), 0)),
    'levels', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', l.level, 'name', l.name, 'threshold', l.threshold) order by l.level)
                        from sim.connection_levels l where l.version = v_conn.version), '[]'::jsonb),
    -- The last 5 contributions that earned (as the server recorded them; never another member's id).
    'recent', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'action', x.action, 'points', x.points, 'clique', x.clique, 'status', x.state, 'created_at', x.created_at,
                 'creator_username', x.username, 'creator_display_name', x.display_name, 'post_id', x.post_id) order by x.id desc)
               from (select l.id, l.action, l.points, l.clique, sim.award_state(l.id) as state, l.created_at, p.username, p.display_name, l.post_id
                     from sim.points_ledger l
                     left join social.visible_members p on p.id = l.creator_id
                     where l.member_id = v_uid and l.reverses is null and l.points > 0 and l.source_key not like 'restored:%'
                     order by l.id desc limit 5) x), '[]'::jsonb));
end;
$$;
comment on function public.app_boost_overview() is 'Boost your score (UX-22, 20261231500000): the signed-in member''s score, level and progress, and every rule of the version in force (points with the Clique rate and wait, daily and per-creator limits with what is left today, video, share, duplicate and comment rules; zero-point actions with earns = false), and the last 5 contributions. Read only; changes nothing.';
revoke all on function public.app_boost_overview() from public, anon;
grant execute on function public.app_boost_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Insights additions (UX-24, Phase 1)

-- One post's figures for its author. Each member counts once; a like is
-- engagement here (it still earns nothing). Suppressed below 5 unique viewers.
-- Never a member id. What isn't recorded is null, never 0.
create function social.post_insights_detail(p_author uuid, p_post uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_kind text;
  v_t record;
  v_share record;
  v_video jsonb;
  v_required numeric := (sim.connection_settings()).video_required_share;
begin
  select s.media_kind into v_kind from social.posts s where s.id = p_post;
  with contact as (
    select v.viewer_id as member_id, v.viewed_at as at, false as engaged from social.post_views v where v.post_id = p_post
    union all
    select o.viewer_id, o.opened_at, false from social.post_opens o where o.post_id = p_post
    union all
    select l.user_id, l.created_at, true from social.likes l where l.post_id = p_post
    union all
    select c.author_id, c.created_at, true from social.comments c where c.post_id = p_post and c.deleted_at is null
    union all
    select sv.member_id, sv.saved_at, true from social.saves sv where sv.post_id = p_post
    union all
    select r.reposter_id, r.created_at, true from social.reposts r where r.post_id = p_post
    union all
    select h.member_id, h.created_at, true from social.shares h where h.post_id = p_post
    union all
    select vs.member_id, coalesce(vs.finished_at, vs.started_at), true from sim.video_sessions vs
    where vs.post_id = p_post and vs.outcome in ('recognized', 'pending_review', 'limit_reached')
  ),
  audience as (
    select x.member_id,
           pg_catalog.bool_or(x.engaged) as engaged,
           coalesce(min(x.at) filter (where not x.engaged), min(x.at)) as seen_at
    from contact x
    where x.member_id <> p_author
    group by x.member_id
  ),
  status as (
    select a.engaged,
           coalesce((select e.action = 'followed' from social.follow_events e
                     where e.follower_id = a.member_id and e.creator_id = p_author and e.occurred_at <= a.seen_at
                     order by e.occurred_at desc, e.id desc limit 1), false) as follower,
           exists (select 1 from social.clique_members m
                   where m.fan_id = a.member_id and m.creator_id = p_author
                     and m.added_at <= a.seen_at and (m.removed_at is null or m.removed_at > a.seen_at)) as clique,
           -- Returning: they had already viewed or opened another of the author's posts before this one.
           (exists (select 1 from social.post_views v join social.posts s on s.id = v.post_id
                    where v.viewer_id = a.member_id and s.author_id = p_author and s.id <> p_post and v.viewed_at < a.seen_at)
            or exists (select 1 from social.post_opens o join social.posts s on s.id = o.post_id
                       where o.viewer_id = a.member_id and s.author_id = p_author and s.id <> p_post and o.opened_at < a.seen_at)) as is_returning
    from audience a
  )
  select count(*) as unique_viewers,
         count(*) filter (where st.engaged) as engaged_viewers,
         count(*) filter (where st.follower) as follower_viewers,
         count(*) filter (where st.clique) as clique_viewers,
         count(*) filter (where st.is_returning) as returning_viewers
    into v_t
  from status st;

  if v_t.unique_viewers < 5 then
    return pg_catalog.jsonb_build_object('suppressed', true, 'threshold', 5, 'media_kind', v_kind,
      'overview', null, 'audience', null, 'attention', null,
      'not_measured', pg_catalog.jsonb_build_array('total_views', 'repeat_viewing', 'viewing_time'));
  end if;

  select (select count(*) from social.shares h where h.post_id = p_post) as taps,
         (select count(distinct h.member_id) from social.shares h where h.post_id = p_post) as sharers,
         (select count(distinct x.sharer) from (
            select l.member_id as sharer from sim.points_ledger l
            where l.post_id = p_post and l.action = 'external_share' and l.reverses is null and l.source_key like 'share-verified:%'
            union
            select u.member_id from sim.unrewarded u
            where u.post_id = p_post and u.action = 'external_share' and u.source_key like 'share-verified:%') x) as verified,
         (select count(distinct o.opener_id) from sim.share_opens o join sim.share_links k on k.token = o.token where k.post_id = p_post) as visitors,
         (select count(distinct o.opener_id) from sim.share_opens o join sim.share_links k on k.token = o.token
          where k.post_id = p_post
            and (exists (select 1 from social.likes l where l.user_id = o.opener_id and l.post_id = p_post and l.created_at >= o.opened_at)
                 or exists (select 1 from social.comments c where c.author_id = o.opener_id and c.post_id = p_post and c.deleted_at is null and c.created_at >= o.opened_at)
                 or exists (select 1 from social.saves sv where sv.member_id = o.opener_id and sv.post_id = p_post and sv.saved_at >= o.opened_at)
                 or exists (select 1 from social.reposts r where r.reposter_id = o.opener_id and r.post_id = p_post and r.created_at >= o.opened_at))) as visitors_engaged
    into v_share;

  if v_kind = 'video' then
    -- First eligible watches only (sim.video_sessions): estimates, at 5 or more sessions.
    with sess as (
      select vs.duration_ms::bigint as d, vs.covered, vs.outcome,
             least(coalesce((select sum(greatest(least((e ->> 1)::bigint, vs.duration_ms) - greatest((e ->> 0)::bigint, 0), 0))
                             from pg_catalog.jsonb_array_elements(vs.covered) e), 0), vs.duration_ms)::bigint as watched
      from sim.video_sessions vs
      where vs.post_id = p_post and vs.member_id <> p_author and vs.duration_ms > 0
    ),
    agg as (
      select count(*) as n, coalesce(sum(s.watched), 0) as total,
             count(*) filter (where s.outcome in ('recognized', 'pending_review', 'limit_reached') or s.watched >= v_required * s.d) as completed,
             avg(s.watched::numeric / s.d) as pct
      from sess s
    )
    select case
             when a.n < 5 then pg_catalog.jsonb_build_object('estimate', true, 'suppressed', true, 'threshold', 5,
               'sessions', null, 'average_watch_ms', null, 'total_watch_ms', null, 'completion_rate', null,
               'average_pct_watched', null, 'retention', null)
             else pg_catalog.jsonb_build_object('estimate', true, 'suppressed', false, 'threshold', 5,
               'sessions', a.n,
               'average_watch_ms', round(a.total::numeric / a.n),
               'total_watch_ms', a.total,
               'completion_rate', round(a.completed::numeric / a.n, 4),
               'average_pct_watched', round(a.pct, 4),
               -- The share of sessions that played the middle of each 5% of the video (20 points).
               'retention', (select pg_catalog.jsonb_agg(round(r.share, 4) order by r.k) from (
                               select k, (select count(*) from sess s
                                          where exists (select 1 from pg_catalog.jsonb_array_elements(s.covered) e
                                                        where (e ->> 0)::numeric <= (k + 0.5) * s.d / 20 and (e ->> 1)::numeric >= (k + 0.5) * s.d / 20))::numeric / a.n as share
                               from pg_catalog.generate_series(0, 19) k) r))
           end
      into v_video
    from agg a;
  end if;

  return pg_catalog.jsonb_build_object(
    'suppressed', false, 'threshold', 5, 'media_kind', v_kind,
    'overview', pg_catalog.jsonb_build_object(
      'unique_viewers', v_t.unique_viewers,
      'engaged_viewers', v_t.engaged_viewers,
      'passive_viewers', greatest(v_t.unique_viewers - v_t.engaged_viewers, 0),
      'engagement_rate', round(v_t.engaged_viewers::numeric / v_t.unique_viewers, 4),
      'likes', (select count(*) from social.likes l where l.post_id = p_post),
      'comments', (select count(*) from social.comments c where c.post_id = p_post and c.deleted_at is null),
      'saves', (select count(*) from social.saves sv where sv.post_id = p_post),
      'reposts', (select count(*) from social.reposts r where r.post_id = p_post),
      -- Taps on Share outside Splitpost (recorded before the share sheet opens), not completed shares.
      'share_taps', v_share.taps,
      'sharers', v_share.sharers,
      'verified_shares', v_share.verified,
      'share_link_visitors', v_share.visitors,
      'share_link_visitors_engaged', v_share.visitors_engaged,
      'total_views', null),
    'audience', pg_catalog.jsonb_build_object(
      -- Status at the member's first view: following = an existing connection, not following = discovery.
      'existing_connection_viewers', v_t.follower_viewers,
      'discovery_viewers', v_t.unique_viewers - v_t.follower_viewers,
      'clique_viewers', v_t.clique_viewers,
      'general_viewers', v_t.unique_viewers - v_t.clique_viewers,
      'new_viewers', v_t.unique_viewers - v_t.returning_viewers,
      'returning_viewers', v_t.returning_viewers),
    'attention', pg_catalog.jsonb_build_object(
      'video', v_video,
      'viewing_time', null),
    'not_measured', pg_catalog.jsonb_build_array('total_views', 'repeat_viewing', 'viewing_time'));
end;
$$;
comment on function social.post_insights_detail(uuid, uuid) is 'One post''s detailed aggregate figures for its author (20261231500000): overview (likes count as engagement), share taps and verified shares, audience at view time, new and returning viewers, and video first-watch estimates at 5 or more sessions; suppressed below 5 unique viewers; never a member id; unrecorded figures null. Server use only.';
revoke all on function social.post_insights_detail(uuid, uuid) from public, anon, authenticated;

create function public.app_post_insights_detail(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- The post's author only; anyone else (and a deleted or hidden post) is refused.
  if p_post is null or not exists (select 1 from social.posts s where s.id = p_post and s.author_id = v_uid and s.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return social.post_insights_detail(v_uid, p_post);
end;
$$;
comment on function public.app_post_insights_detail(uuid) is 'The author only: Post Insights Overview, Audience and Attention for one live post (UX-24 Phase 1, 20261231500000), suppressed below 5 unique viewers, never a member id; what isn''t measured is null.';
revoke all on function public.app_post_insights_detail(uuid) from public, anon;
grant execute on function public.app_post_insights_detail(uuid) to authenticated;

create function public.app_my_top_posts(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 90);
  v_rows jsonb;
  v_below integer;
begin
  with mine as (
    select s.id, s.body, s.topic, s.created_at, social.audience_figures(v_uid, array[s.id]) as f
    from social.posts s
    where s.author_id = v_uid and s.deleted_at is null
      and s.created_at > pg_catalog.now() - pg_catalog.make_interval(days => v_days)
  )
  select coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'id', t.id, 'excerpt', pg_catalog.left(t.body, 80), 'topic', t.topic, 'created_at', t.created_at,
             'unique_viewers', (t.f ->> 'unique_viewers')::bigint,
             'engaged_viewers', (t.f ->> 'engaged_viewers')::bigint,
             'engagement_rate', (t.f ->> 'engagement_rate')::numeric,
             'likes', (select count(*) from social.likes l where l.post_id = t.id),
             'comments', (select count(*) from social.comments c where c.post_id = t.id and c.deleted_at is null),
             'saves', (select count(*) from social.saves sv where sv.post_id = t.id),
             'reposts', (select count(*) from social.reposts r where r.post_id = t.id),
             'share_taps', (select count(*) from social.shares h where h.post_id = t.id))
           order by (t.f ->> 'unique_viewers')::bigint desc, t.created_at desc)
           from (select m.* from mine m where m.f ->> 'suppressed' = 'false'
                 order by (m.f ->> 'unique_viewers')::bigint desc, m.created_at desc limit 5) t), '[]'::jsonb),
         (select count(*)::integer from mine m where m.f ->> 'suppressed' <> 'false')
    into v_rows, v_below;
  return pg_catalog.jsonb_build_object('days', v_days, 'threshold', 5, 'posts', v_rows, 'below_threshold', v_below);
end;
$$;
comment on function public.app_my_top_posts(integer) is 'The signed-in creator''s top live posts of the last p_days (1 to 90, default 30) by unique viewers, at most 5, only posts at or above the 5-viewer threshold, with how many posts are below it (UX-24, 20261231500000). Never a member id.';
revoke all on function public.app_my_top_posts(integer) from public, anon;
grant execute on function public.app_my_top_posts(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Repost resurfacing once (UX-25)

create table social.repost_firsts (
  reposter_id uuid not null references auth.users (id) on delete cascade,
  post_id     uuid not null references social.posts (id) on delete cascade,
  first_at    timestamptz not null,
  primary key (reposter_id, post_id)
);
comment on table social.repost_firsts is 'Each member''s first-ever repost time per post (UX-25, 20261231500000), kept when the repost is undone, so a redo never resurfaces the post again. Append-only (rows go only with the account or the post).';
alter table social.repost_firsts enable row level security;
revoke all on table social.repost_firsts from public, anon, authenticated;
-- Cascades (an account or a post deleted) run at trigger depth > 0 and are allowed.
create trigger repost_firsts_append_only before update or delete on social.repost_firsts
for each row when (pg_trigger_depth() = 0) execute function ops.history_append_only();

insert into social.repost_firsts (reposter_id, post_id, first_at)
select r.reposter_id, r.post_id, r.created_at from social.reposts r
on conflict (reposter_id, post_id) do nothing;

-- Caller's privileges, like every social helper: it runs inside app_repost, which runs as its owner.
create function social.record_repost_first()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into social.repost_firsts (reposter_id, post_id, first_at) values (new.reposter_id, new.post_id, new.created_at)
  on conflict (reposter_id, post_id) do nothing;
  return null;
end;
$$;
revoke all on function social.record_repost_first() from public, anon, authenticated;
create trigger record_repost_first after insert on social.reposts
for each row execute function social.record_repost_first();

-- As 20261231400000 wrote it, except that a followed member's share counts
-- from their FIRST repost of the post (social.repost_firsts), not from the
-- current row's time: undoing and redoing never moves the card back to the
-- top. The share must still be active (an undone repost never resurfaces).
create or replace function public.app_feed_resurfaced(p_limit integer default 50)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  resurfaced_at timestamptz, shared_by_id uuid, shared_by_username text, shared_by_display_name text,
  other_sharers integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_official uuid;
begin
  -- The official account (held 20261225000000) exists only where that migration is applied; Home leaves its
  -- posts out (they have their own slot). Read dynamically, so nothing here depends on the held migration.
  if pg_catalog.to_regclass('social.' || 'official_account') is not null then
    execute 'select o.user_id from social.' || 'official_account o' into v_official;
  end if;
  return query
  with followed_shares as (
    -- Active shares by followed members, each at its first-ever time.
    select r.post_id, r.reposter_id, least(coalesce(rf.first_at, r.created_at), r.created_at) as created_at
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
    left join social.repost_firsts rf on rf.reposter_id = r.reposter_id and rf.post_id = r.post_id
  ),
  first_share as (
    select distinct on (fs.post_id) fs.post_id, fs.reposter_id, fs.created_at
    from followed_shares fs
    order by fs.post_id, fs.created_at, fs.reposter_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         false,
         social.post_media_json(s.id),
         fs.created_at, fs.reposter_id, sp.username, sp.display_name,
         (select count(*)::integer from followed_shares o
          join social.visible_members ov on ov.id = o.reposter_id
          where o.post_id = s.id and o.reposter_id <> fs.reposter_id
            and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = o.reposter_id))
  from first_share fs
  join social.posts s on s.id = fs.post_id
  join social.visible_members p on p.id = s.author_id
  join social.visible_members sp on sp.id = fs.reposter_id
  where s.deleted_at is null
    and s.author_id <> v_uid
    and (v_official is null or s.author_id <> v_official)
    and fs.created_at <= s.created_at + interval '7 days'
    and fs.created_at > pg_catalog.now() - interval '7 days'
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, fs.reposter_id))
    -- Not if the member had already engaged with the post before the share (their own first repost included).
    and not exists (select 1 from social.saves sv where sv.member_id = v_uid and sv.post_id = s.id and sv.saved_at < fs.created_at)
    and not exists (select 1 from social.comments c where c.author_id = v_uid and c.post_id = s.id and c.created_at < fs.created_at)
    and not exists (select 1 from social.repost_firsts mr where mr.reposter_id = v_uid and mr.post_id = s.id and mr.first_at < fs.created_at)
    and not exists (select 1 from social.shares sh where sh.member_id = v_uid and sh.post_id = s.id and sh.created_at < fs.created_at)
  order by fs.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;
comment on function public.app_feed_resurfaced(integer) is 'Home share resurfacing (UX-04, 20261231400000; UX-25, 20261231500000): posts the member''s followed members shared, each once at the first followed share''s FIRST time (undo and redo never move it), within 7 days of the post and in the last 7 days, unless the member engaged before; with the first sharer and the count of other followed sharers. Never the member''s own posts, muted or blocked creators or sharers, or hidden posts.';

-- ---------------------------------------------------------------------------
-- 5. Tour progress (UX-21)

alter table social.member_milestones
  add column tour_version text check (tour_version is null or tour_version ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  add column tour_step    text check (tour_step is null or tour_step ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  add column tour_step_at timestamptz,
  add constraint member_milestones_tour_step_version check ((tour_step is null) = (tour_version is null) and (tour_step is null) = (tour_step_at is null));
comment on column social.member_milestones.tour_version is 'The interactive tour version the member last reached a step of (UX-21, 20261231500000).';
comment on column social.member_milestones.tour_step is 'The last tour step the member reached in tour_version, so the tour resumes there on any device.';

create function public.app_my_tour_progress()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_m social.member_milestones%rowtype;
begin
  select * into v_m from social.member_milestones m where m.user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'tour_version', v_m.tour_version,
    'tour_step', v_m.tour_step,
    'tour_step_at', v_m.tour_step_at,
    'tour_completed_at', v_m.tour_completed_at,
    'tour_dismissed_at', v_m.tour_dismissed_at);
end;
$$;
comment on function public.app_my_tour_progress() is 'The signed-in member''s interactive tour progress: the version and step last reached (resume on any device), and when the tour was completed or dismissed (20261231500000).';
revoke all on function public.app_my_tour_progress() from public, anon;
grant execute on function public.app_my_tour_progress() to authenticated;

create function public.app_mark_tour_step(p_version text, p_step text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_version is null or p_version !~ '^[a-z0-9][a-z0-9._-]{0,31}$' or p_step is null or p_step !~ '^[a-z0-9][a-z0-9_-]{0,39}$' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.member_milestones (user_id) values (v_uid) on conflict (user_id) do nothing;
  -- Idempotent: the same step again changes nothing (not even its time).
  update social.member_milestones m
  set tour_version = p_version, tour_step = p_step, tour_step_at = pg_catalog.now()
  where m.user_id = v_uid and (m.tour_version is distinct from p_version or m.tour_step is distinct from p_step);
  return public.app_my_tour_progress();
end;
$$;
comment on function public.app_mark_tour_step(text, text) is 'Records the interactive tour step the signed-in member reached (version and step), so the tour resumes there on any device; the same step again changes nothing. Completion and dismissal stay app_mark_milestone (20261231500000).';
revoke all on function public.app_mark_tour_step(text, text) from public, anon;
grant execute on function public.app_mark_tour_step(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Viewer counts on posts (UX-23, founder decision F3, approved December 1)

-- Unique viewers per post, exactly as social.audience_figures counts them for
-- the author (post views and opens, plus members who commented, saved,
-- reposted, shared or watched through without a logged view; each member
-- once; never the author). Only each member's first view is recorded, so this
-- counts viewers, never views. Server use only.
create function social.post_viewer_counts(p_posts uuid[])
returns table (post_id uuid, viewers bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with contact as (
    select v.post_id, v.viewer_id as member_id from social.post_views v where v.post_id = any (p_posts)
    union
    select o.post_id, o.viewer_id from social.post_opens o where o.post_id = any (p_posts)
    union
    select c.post_id, c.author_id from social.comments c where c.post_id = any (p_posts) and c.deleted_at is null
    union
    select sv.post_id, sv.member_id from social.saves sv where sv.post_id = any (p_posts)
    union
    select r.post_id, r.reposter_id from social.reposts r where r.post_id = any (p_posts)
    union
    select h.post_id, h.member_id from social.shares h where h.post_id = any (p_posts)
    union
    select vs.post_id, vs.member_id from sim.video_sessions vs
    where vs.post_id = any (p_posts) and vs.outcome in ('recognized', 'pending_review', 'limit_reached')
  )
  select x.post_id, count(*)
  from contact x
  join social.posts s on s.id = x.post_id
  where x.member_id <> s.author_id
  group by x.post_id;
$$;
comment on function social.post_viewer_counts(uuid[]) is 'Unique viewers per post, as social.audience_figures counts them for the author (each member once, never the author; first views only, so viewers, not views). No threshold here: callers apply it. Server use only (20261231500000).';
revoke all on function social.post_viewer_counts(uuid[]) from public, anon, authenticated;

-- The eye on every card: the unique-viewer count of each post the caller may
-- see, at 5 viewers or more. A post the caller may see is exactly what the
-- post page and the feeds show (app_post): live (not deleted by its author,
-- not hidden by moderation, which sets deleted_at), by a visible member (a
-- complete profile, active membership, not suspended, no block either way
-- with the caller). Below 5 viewers, and for any post the caller may not see,
-- nothing is returned (never a 0). Never a member id. At most 100 posts.
create function public.app_post_viewer_counts(p_posts uuid[])
returns table (post_id uuid, viewers bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_visible uuid[];
begin
  if pg_catalog.cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- What the caller may see: the rules of app_post (visible_members reads the caller's blocks).
  select coalesce(pg_catalog.array_agg(s.id), '{}') into v_visible
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.id = any (p_posts) and s.deleted_at is null and v_uid is not null;
  return query
  select c.post_id, c.viewers
  from social.post_viewer_counts(v_visible) c
  where c.viewers >= 5;
end;
$$;
comment on function public.app_post_viewer_counts(uuid[]) is 'Unique viewers of up to 100 posts the signed-in member may see (live, by a visible member: no block either way, not suspended, not hidden), only at 5 viewers or more; nothing for any other post. Viewers, not views. Never a member id (UX-23, decision F3, 20261231500000).';
revoke all on function public.app_post_viewer_counts(uuid[]) from public, anon;
grant execute on function public.app_post_viewer_counts(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Reposts as a bounded Discovery signal (UX-26, founder decision F4, approved December 1)

-- The lift a post gets from recent legitimate reposts, 0, 1 or 2 places:
--   * each member counts once per post (social.reposts' primary key), only
--     while their repost is active, and its age is taken from their FIRST
--     repost (social.repost_firsts): undoing and redoing never adds or
--     refreshes anything;
--   * only reposts first made in the last 7 days, each weighing 1 - age/7 days
--     (a linear decay to 0 at 7 days);
--   * only legitimate reposters: not the author; a visible member for the
--     caller (complete profile, active membership, not suspended, no block
--     with the caller); no block either way with the author; in good standing
--     (no restriction or suspension in force); no integrity flag in the last 30
--     days (sim.integrity_flags: reciprocal engagement, pair concentration,
--     referral lockstep, repetitive content, artificial playback); an account
--     at least 7 days old when they first reposted. Points, awards, holds on
--     awards or money and every other economy record are never read here:
--     distribution never reads progression (checks 033 and 034);
--   * signal = least(2, log2(1 + sum of weights)), and places = the signal
--     rounded to the nearest whole place: one fresh repost gives 1 place (and
--     keeps it while its weight is at least 0.42, about 4 days), three fresh
--     reposts give 2, and nothing gives more than 2.
-- Never likes, views, followers, scores, points or rewards. Server use only.
create function social.discover_repost_lift(p_posts uuid[])
returns table (post_id uuid, signal numeric, places integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select w.post_id, w.signal, pg_catalog.round(w.signal)::integer
  from (
  select r.post_id,
         least(2::numeric, pg_catalog.log(2::numeric, 1 + sum(1 - extract(epoch from (pg_catalog.now() - rf.first_at))::numeric / 604800))) as signal
  from social.reposts r
  join social.repost_firsts rf on rf.reposter_id = r.reposter_id and rf.post_id = r.post_id
  join social.posts s on s.id = r.post_id
  join social.visible_members vm on vm.id = r.reposter_id
  join auth.users u on u.id = r.reposter_id
  where r.post_id = any (p_posts)
    and r.reposter_id <> s.author_id
    and rf.first_at > pg_catalog.now() - interval '7 days'
    and u.created_at <= rf.first_at - interval '7 days'
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = r.reposter_id and b.blocked_id = s.author_id)
                       or (b.blocker_id = s.author_id and b.blocked_id = r.reposter_id))
    -- Good standing, read from moderation itself (no restriction or suspension in force), as
    -- the good-standing rule of 20261217000000 does: distribution never reads progression (check 033).
    and not exists (select 1 from ops.enforcements e
                    where e.member_id = r.reposter_id and e.level in ('restriction', 'suspension')
                      and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                      and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id))
    and not exists (select 1 from sim.integrity_flags f
                    where f.member_id = r.reposter_id and f.day >= (pg_catalog.now() - interval '30 days')::date)
  group by r.post_id
  ) w;
$$;
comment on function social.discover_repost_lift(uuid[]) is 'Discovery repost lift (UX-26, decision F4, 20261231500000): 0, 1 or 2 places from distinct legitimate reposters (not the author, visible, no block, good standing, no integrity flag in 30 days, account 7+ days old) whose first repost is under 7 days old, each decaying linearly over 7 days: round(least(2, log2(1 + sum))). Server use only.';
revoke all on function social.discover_repost_lift(uuid[]) from public, anon, authenticated;

-- As 20261231400000 wrote it (same signature, eligibility, exclusions, tiers,
-- at most two per creator, the daily fair rotation and recency), plus one
-- bounded nudge inside each band. A band is one tier and one round (every
-- creator's first post, then every creator's second). Within a band each post
-- keeps M's position (the rotation, then recency) unless it has a repost lift
-- (social.discover_repost_lift: 0, 1 or 2 places, only for posts under 7 days
-- old): it is then placed as if it stood that many places earlier. So a post
-- moves at most 2 places, up or down, within its own band; it never leaves its tier or
-- round, never adds a post for a creator, and the per-creator limits hold.
create or replace function public.app_discover_feed(p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text, tier integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  -- The eligibility of app_discover_content (20261204000000): live posts with a
  -- topic, under 30 days old, from visible members (no block either way, not
  -- suspended) the member doesn't follow or mute, never their own.
  with candidates as (
    select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
           case when p_topic is not null or not v_has_interests
                  or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = s.topic)
                then 1 else 2 end as t
    from social.posts s
    where s.deleted_at is null
      and s.topic is not null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and (p_topic is null or s.topic = p_topic)
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  ranked as (
    select c.post_id, c.creator_id, c.t,
           pg_catalog.row_number() over (partition by c.creator_id, c.t order by c.posted_at desc, c.post_id desc) as nth_in_tier
    from candidates c
  ),
  tier_one as (
    select r.post_id, r.creator_id, r.t, r.nth_in_tier as nth from ranked r where r.t = 1 and r.nth_in_tier <= 2
  ),
  -- Tier 2 only while tier 1 has fewer than 6 posts. At most two per creator
  -- across both tiers: a creator's tier 2 posts come after their tier 1 posts.
  tier_two as (
    select r.post_id, r.creator_id, r.t,
           r.nth_in_tier + (select count(*) from tier_one o where o.creator_id = r.creator_id) as nth
    from ranked r
    where r.t = 2 and (select count(*) from tier_one) < 6
  ),
  chosen as (
    select o.post_id, o.creator_id, o.t, o.nth from tier_one o
    union all
    select w.post_id, w.creator_id, w.t, w.nth from tier_two w where w.nth <= 2
  ),
  -- M's order inside each band (tier, round): the daily rotation, then recency.
  placed as (
    select e.post_id, e.t, e.nth,
           pg_catalog.row_number() over (partition by e.t, e.nth
                                         order by pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id) as band_pos,
           s.created_at > pg_catalog.now() - interval '7 days' as recent
    from chosen e
    join social.posts s on s.id = e.post_id
    join social.visible_members p on p.id = s.author_id
    join social.topics tp on tp.slug = s.topic
  ),
  -- The bounded repost nudge: at most 2 places, inside the band only.
  nudged as (
    select x.post_id, x.t, x.nth, x.band_pos,
           case when x.recent then coalesce(l.places, 0) else 0 end as lift
    from placed x
    left join social.discover_repost_lift((select pg_catalog.array_agg(y.post_id) from placed y)) l on l.post_id = x.post_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, tp.label,
         case
           when e.t = 2 then 'New on Splitpost, outside your interests: ' || tp.label
           when p_topic is not null then 'In ' || tp.label || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || tp.label
           else 'New in ' || tp.label || '. Choose interests to tailor this'
         end,
         e.t
  from nudged e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  join social.topics tp on tp.slug = s.topic
  -- Tier first, then the round (every creator's newest post before anyone's
  -- second); within that band, M's position less the repost lift (a tie goes
  -- to the lifted post, then to M's position). Never likes, views, followers,
  -- a score, points or rewards.
  order by e.t, e.nth, e.band_pos - e.lift, e.lift desc, e.band_pos
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_feed(text, integer) is 'Progressive For you (UX-11, 20261231400000; UX-26, 20261231500000): tier 1 in the member''s interests (or the chosen topic), then, while tier 1 has fewer than 6 posts and no topic is chosen, tier 2 outside their interests, labelled. Eligibility, exclusions and the daily fair rotation of app_discover_content; at most two per creator. Within its tier and round, a post under 7 days old moves at most 2 places for recent legitimate reposts (social.discover_repost_lift); no popularity signal.';
