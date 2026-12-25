-- Splitpost v8.1 (design_v3): a post's colour skin and long-form story. Founder request, Dec 25, 2026 ("Allow creators
-- to choose from a curated selection of post colour skins"; "Support long-form written content alongside images"),
-- built for a direct Production update (v8.1). No new switch: the app shows both only while design_v3 is on.
--
--   1. social.post_extras: one optional row per original post: its skin (one of the eight curated ids, or none: Auto,
--      today's colour) and its story (plain text, 1 to 20,000 characters, or none). A post without a row is Auto with no
--      story, which is every post published before this migration: nothing is backfilled or changed.
--   2. social.post_extra_edits: append-only history of every changed or removed story or skin (like social.post_edits
--      for the caption), kept as moderation evidence.
--   3. app_set_post_extras(p_post, p_skin, p_story): the author only, on their own live, visible original post (not a
--      reaction); the same text rules as a caption plus no control characters; the same edit rate limit as app_edit_post
--      when a saved story or skin is changed.
--   4. app_post_extras(p_posts): read for up to 100 live posts of visible members (as app_post_styles); a hidden or
--      deleted post's story is never returned.
--   5. app_report: the post's story is kept in the report's snapshot, as its caption is, so moderators see it (the
--      definition of 20270128400000 with that one addition). Hiding a post (app_mod_hide) hides its story with it.
--
-- Nothing here reads or writes points, rewards, views, balances, awards, ledgers, switches or analytics.
-- Rollback: scripts/db/rollback-v81-post-extras.sql (drops 1 to 4 and restores app_report as 20270128400000 wrote it;
-- the stories and skins are lost, every post shows as Auto again).

-- ---------------------------------------------------------------------------
-- 1. The skin and the story.

create table social.post_extras (
  post_id    uuid primary key references social.posts (id) on delete cascade,
  skin       text check (skin is null or skin in ('cobalt', 'seafoam', 'coral', 'saffron', 'violet', 'forest', 'berry', 'midnight')),
  story      text check (story is null or pg_catalog.char_length(story) between 1 and 20000),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint post_extras_not_empty check (skin is not null or story is not null)
);
alter table social.post_extras enable row level security;
revoke all on table social.post_extras from public, anon, authenticated;
comment on table social.post_extras is 'Splitpost v8.1 (20270131600000): an original post''s colour skin (a curated id; none is Auto) and long-form story (plain text, never markup). Read and written only through app_post_extras and app_set_post_extras; a reported story is kept in the report snapshot (app_report).';

-- ---------------------------------------------------------------------------
-- 2. The history of changes.

create table social.post_extra_edits (
  id             bigint generated always as identity primary key,
  post_id        uuid not null references social.posts (id) on delete cascade,
  editor_id      uuid not null,
  previous_skin  text,
  previous_story text,
  edited_at      timestamptz not null default pg_catalog.now()
);
create index post_extra_edits_by_post on social.post_extra_edits (post_id, edited_at);
alter table social.post_extra_edits enable row level security;
revoke all on table social.post_extra_edits from public, anon, authenticated;
comment on table social.post_extra_edits is 'Splitpost v8.1 (20270131600000): append-only history of a post''s earlier skin and story, recorded whenever its author changes or removes them (as social.post_edits for the caption).';
create trigger post_extra_edits_append_only
  before update or delete on social.post_extra_edits
  for each row when (pg_trigger_depth() = 0)
  execute function social.content_history_is_append_only();

-- ---------------------------------------------------------------------------
-- 3. Saving.

create function public.app_set_post_extras(p_post uuid, p_skin text, p_story text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_story text := nullif(pg_catalog.btrim(coalesce(p_story, ''), e' \t\r\n'), '');
  v_old social.post_extras%rowtype;
begin
  if p_post is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_skin is not null and p_skin not in ('cobalt', 'seafoam', 'coral', 'saffron', 'violet', 'forest', 'berry', 'midnight') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if v_story is not null and pg_catalog.char_length(v_story) > 20000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  -- Line breaks and tabs are kept; no other control character.
  if v_story is not null and v_story ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;
  -- The author's own live, visible original post (not a reaction).
  perform 1 from social.posts s
  where s.id = p_post and s.author_id = v_uid and s.deleted_at is null and s.hidden_at is null
    and not exists (select 1 from social.reactions r where r.post_id = s.id)
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_old from social.post_extras e where e.post_id = p_post for update;
  if found then
    if v_old.skin is not distinct from p_skin and v_old.story is not distinct from v_story then
      return; -- nothing changed: nothing is recorded
    end if;
    -- A change to what was saved: the caption's edit limit, and the earlier version kept.
    perform social.content_rate_check(v_uid, array['edit'], 30);
    insert into social.post_extra_edits (post_id, editor_id, previous_skin, previous_story) values (p_post, v_uid, v_old.skin, v_old.story);
    insert into social.content_actions (member_id, action) values (v_uid, 'edit');
  end if;
  if p_skin is null and v_story is null then
    delete from social.post_extras where post_id = p_post;
    return;
  end if;
  insert into social.post_extras (post_id, skin, story) values (p_post, p_skin, v_story)
  on conflict (post_id) do update set skin = excluded.skin, story = excluded.story, updated_at = pg_catalog.now();
end;
$$;
comment on function public.app_set_post_extras(uuid, text, text) is 'Splitpost v8.1 (20270131600000): saves the colour skin (a curated id, or null for Auto) and the long-form story (null or blank removes it) of the member''s own live original post. A change to a saved one keeps the earlier version and counts against the edit limit. Earns nothing.';
revoke all on function public.app_set_post_extras(uuid, text, text) from public, anon;
grant execute on function public.app_set_post_extras(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Reading.

create function public.app_post_extras(p_posts uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Pilot members only, like every member reader (refuses anyone else).
  v_uid uuid := social.current_member();
begin
  if p_posts is null or pg_catalog.cardinality(p_posts) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(s.id::text, pg_catalog.jsonb_build_object('skin', e.skin, 'story', e.story))
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    join social.post_extras e on e.post_id = s.id
    where s.id = any (p_posts) and s.deleted_at is null and s.hidden_at is null), '{}'::jsonb);
end;
$$;
comment on function public.app_post_extras(uuid[]) is 'Splitpost v8.1 (20270131600000): the colour skin and story of up to 100 live posts by visible members (only posts that have either). Read-only; an empty list answers {} (the app''s check that the read exists).';
revoke all on function public.app_post_extras(uuid[]) from public, anon;
grant execute on function public.app_post_extras(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reports keep the story (20270128400000's definition, the story added to a post's snapshot).

create or replace function public.app_report(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_details text := nullif(pg_catalog.regexp_replace(coalesce(p_details, ''), '^\s+|\s+$', '', 'g'), '');
  v_owner uuid;
  v_snapshot jsonb;
begin
  perform ops.purge_expired_report_data();
  if p_target_type is null or p_target_type not in ('post', 'profile', 'comment') or p_target_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001', detail = 'Choose a reason from the list.';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_details is not null and v_details ~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;

  -- Live content by a current member. A block does not stop a report (20261206000000).
  if p_target_type = 'post' then
    select s.author_id, pg_catalog.jsonb_build_object(
             'body', s.body, 'author_username', a.username, 'author_display_name', a.display_name, 'posted_at', s.created_at)
             -- Photo posts (20261127000000): the photo's paths, held as evidence while this snapshot is kept.
             || coalesce((select pg_catalog.jsonb_build_object('media_kind', m.kind, 'media_full_path', u.full_path,
                                  'media_feed_path', u.feed_path, 'media_description', m.description)
                          from social.post_media m join social.media_uploads u on u.id = m.upload_id
                          where m.post_id = s.id), '{}'::jsonb)
             -- Sequenced takes (20270128400000): every piece in order, the clips' paths held as evidence like a
             -- photo's while this snapshot is kept, and each line of text as written.
             || coalesce((select pg_catalog.jsonb_build_object('segments', pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                    'position', t.position, 'placement', t.placement, 'at_ms', t.at_ms, 'duration_ms', t.duration_ms,
                                    'body', t.body, 'full_path', u.full_path, 'feed_path', u.feed_path) order by t.position))
                          from social.take_segments t left join social.media_uploads u on u.id = t.upload_id
                          where t.take_id = s.id
                          having count(*) > 0), '{}'::jsonb)
             -- Splitpost v8.1 (20270131600000): the post's long-form story, kept with the report like its caption.
             || coalesce((select pg_catalog.jsonb_build_object('story', e.story)
                          from social.post_extras e where e.post_id = s.id and e.story is not null), '{}'::jsonb)
      into v_owner, v_snapshot
    from social.posts s join social.listed_members a on a.id = s.author_id
    where s.id = p_target_id and s.deleted_at is null;
  elsif p_target_type = 'comment' then
    select c.author_id, pg_catalog.jsonb_build_object(
             'body', c.body, 'author_username', a.username, 'author_display_name', a.display_name,
             'post_id', c.post_id, 'commented_at', c.created_at)
      into v_owner, v_snapshot
    from social.comments c
    join social.posts s on s.id = c.post_id and s.deleted_at is null
    join social.listed_members a on a.id = c.author_id
    where c.id = p_target_id and c.deleted_at is null;
  else
    select p.id, pg_catalog.jsonb_build_object(
             'username', p.username, 'display_name', p.display_name,
             'identity', d.identity, 'bio', d.bio, 'follow_reason', d.follow_reason)
      into v_owner, v_snapshot
    from social.listed_members p
    left join social.profile_details d on d.user_id = p.id
    where p.id = p_target_id;
  end if;
  if v_owner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_owner = v_uid then
    raise exception 'cannot_report_self' using errcode = 'P0001';
  end if;

  -- One open report per member and target; 10 an hour, 30 a day.
  if exists (select 1 from ops.content_reports r where r.reporter_id = v_uid and r.target_type = p_target_type and r.target_id = p_target_id and r.status = 'open') then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  if (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 hour') >= 10
     or (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 day') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, details, snapshot)
  values (v_uid, p_target_type, p_target_id, v_owner, p_reason, p_reason in ('violence', 'self_harm'), v_details, v_snapshot)
  on conflict do nothing;
  if not found then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;

