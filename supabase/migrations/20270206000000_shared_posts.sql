-- Shared posts people without an account can open, and the post's picture on phone notifications (founder, Jan 2, 2027:
-- "sharing a post should also show a preview and also allow users to view the post and given the option to join"; "put a
-- picture of the post to replace the logo on the right"). Additive, and nothing opens by itself: the project-wide switch
-- for previews (ops.public_preview_settings) stays as it is, off on member Production.
--
--   1. ops.preview_notice_accepted: whether a member accepted the documents that cover shared posts: the Member Privacy Notice
--      1.10 or later and the Terms 1.2 or later (Terms 1.1 let Splitpost show a post to members only). Until their creator has, nobody's posts can be opened by visitors, whatever the switch says.
--   2. public.svc_public_post, for the post-media Edge Function only: one shared post for a visitor: its words, its photo
--      or video, its topic, when it was posted and its creator's name. The same gates, limits and visit counts as
--      public.app_public_post (20261222000000), which keeps answering without the picture and now also needs 1. Never
--      counts, comments or anything about another member: a reaction shows the reaction alone, not what it answers.
--   3. public.svc_push_pictures, for the push-notifications Edge Function only: where the small picture of a post is kept.
--      The function turns it into a short-lived link inside the encrypted message.
--
-- Points, rewards, views and ledgers: nothing here reads or writes them. A visitor's look is never a view.
--
-- Rollback: first, switch previews off (select ops.set_public_previews('founder', false, '<reason>');). Full removal:
-- scripts/db/staging-rollback-shared-posts.sql.

-- ---------------------------------------------------------------------------
-- 1. The notice.

create function ops.preview_notice_accepted(p_member uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select pg_catalog.count(distinct a.document) = 2
  from ops.policy_acceptances a
  cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
  where a.user_id = p_member and a.document in ('privacy', 'terms')
    and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= case a.document when 'privacy' then 10 else 2 end));
$$;
revoke all on function ops.preview_notice_accepted(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. One shared post.

-- 20261222000000's body, plus the notice.
create or replace function public.app_public_post(p_post uuid, p_ref text default null)
returns table (
  id uuid, body text, created_at timestamptz, edited boolean, has_photo boolean,
  topic_label text, author_username text, author_display_name text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_minute timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_all constant uuid := '00000000-0000-0000-0000-000000000000';
  v_total integer;
  v_this integer;
  v_ref text := case when p_ref ~ '^[0-9a-f]{16}$' then p_ref else '' end;
begin
  -- Previews off: nothing at all, the same answer as a missing post.
  if not coalesce((select s.enabled from ops.public_preview_settings s where s.id), false) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Rate limits: 600 a minute overall, 60 a minute per post.
  delete from social.preview_rate r where r.minute < v_minute - interval '5 minutes';
  insert into social.preview_rate as r (minute, post_id, n) values (v_minute, v_all, 1)
  on conflict (minute, post_id) do update set n = r.n + 1 returning r.n into v_total;
  insert into social.preview_rate as r (minute, post_id, n) values (v_minute, p_post, 1)
  on conflict (minute, post_id) do update set n = r.n + 1 returning r.n into v_this;
  if v_total > 600 or v_this > 60 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if not exists (
    select 1
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    where s.id = p_post
      and s.deleted_at is null
      and s.body <> ''
      and not exists (select 1 from social.preview_optouts o where o.member_id = s.author_id)
      and ops.preview_notice_accepted(s.author_id)
      and not exists (select 1 from ops.content_reports r where r.target_type = 'post' and r.target_id = s.id and r.status = 'open')
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into social.preview_visits as v (day, post_id, ref_code, views) values ((pg_catalog.now() at time zone 'utc')::date, p_post, v_ref, 1)
  on conflict (day, post_id, ref_code) do update set views = v.views + 1;
  return query
  select s.id, s.body, s.created_at, s.edited_at is not null, s.media_kind is not null,
         t.label, p.username, p.display_name
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  left join social.topics t on t.slug = s.topic
  where s.id = p_post;
end;
$$;

create function public.svc_public_post(p_post uuid, p_ref text default null, p_count boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_minute timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_all constant uuid := '00000000-0000-0000-0000-000000000000';
  v_total integer;
  v_this integer;
  v_ref text := case when p_ref ~ '^[0-9a-f]{16}$' then p_ref else '' end;
  v_post jsonb;
begin
  if not coalesce((select s.enabled from ops.public_preview_settings s where s.id), false) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- The same limits as app_public_post, counted together: 600 a minute overall, 60 a minute per post.
  delete from social.preview_rate r where r.minute < v_minute - interval '5 minutes';
  insert into social.preview_rate as r (minute, post_id, n) values (v_minute, v_all, 1)
  on conflict (minute, post_id) do update set n = r.n + 1 returning r.n into v_total;
  insert into social.preview_rate as r (minute, post_id, n) values (v_minute, p_post, 1)
  on conflict (minute, post_id) do update set n = r.n + 1 returning r.n into v_this;
  if v_total > 600 or v_this > 60 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  select pg_catalog.jsonb_build_object(
    'id', s.id, 'body', s.body, 'created_at', s.created_at, 'edited', s.edited_at is not null,
    'topic', t.label, 'username', p.username, 'display_name', p.display_name,
    'media', case when u.id is null then null
                  when m.kind = 'photo' then pg_catalog.jsonb_build_object('kind', 'photo', 'full_path', u.full_path, 'feed_path', u.feed_path,
                                                                          'width', u.width, 'height', u.height, 'description', m.description)
                  else pg_catalog.jsonb_build_object('kind', 'video', 'full_path', u.full_path,
                                                     'feed_path', case when u.feed_bytes is not null then u.feed_path end,
                                                     'width', u.width, 'height', u.height, 'description', m.description, 'bytes', u.full_bytes) end)
  into v_post
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  left join social.topics t on t.slug = s.topic
  left join social.post_media m on m.post_id = s.id and (m.kind = 'photo' or ops.feature_on('video_playback'))
  left join social.media_uploads u on u.id = m.upload_id
  where s.id = p_post
    and s.deleted_at is null and s.hidden_at is null
    -- Something of its own to show.
    and (s.body <> '' or u.id is not null)
    and not exists (select 1 from social.preview_optouts o where o.member_id = s.author_id)
    and ops.preview_notice_accepted(s.author_id)
    and not exists (select 1 from ops.content_reports r where r.target_type = 'post' and r.target_id = s.id and r.status = 'open');
  if v_post is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- A chat app reading the link for its preview is nobody visiting.
  if p_count is not false then
    insert into social.preview_visits as v (day, post_id, ref_code, views) values ((pg_catalog.now() at time zone 'utc')::date, p_post, v_ref, 1)
    on conflict (day, post_id, ref_code) do update set views = v.views + 1;
  end if;
  return v_post;
end;
$$;
comment on function public.svc_public_post(uuid, text, boolean) is 'Shared posts (20270206000000), for the post-media Edge Function only: one eligible post for a visitor: words, photo or video, time, topic and the creator''s name; never counts, comments or another member. Only while previews are on project-wide, for creators who accepted Privacy Notice 1.10 and Terms 1.2 or later and did not switch previews off; the limits and visit counts of app_public_post.';
revoke all on function public.svc_public_post(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.svc_public_post(uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 3. The picture of a post, for a notification about it.

-- Its own small photo or cover; for a reaction without one, the post's it answers. Nothing for a deleted or hidden post.
create function public.svc_push_pictures(p_posts uuid[])
returns table (post_id uuid, kind text, path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_posts is null or pg_catalog.cardinality(p_posts) > 500 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return query
  select distinct on (w.id) w.id, m.kind, u.feed_path
  from unnest(p_posts) as w(id)
  join social.posts asked on asked.id = w.id and asked.deleted_at is null and asked.hidden_at is null
  left join social.reactions r on r.post_id = w.id
  join social.posts s on s.id in (w.id, r.original_post_id) and s.deleted_at is null and s.hidden_at is null
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id
  join social.media_uploads u on u.id = m.upload_id and u.feed_bytes is not null
  order by w.id, (s.id = w.id) desc;
end;
$$;
comment on function public.svc_push_pictures(uuid[]) is 'Phone notifications (20270206000000), worker only: where the small picture of each post is kept (a photo, or a video''s cover), so a notification can show it.';
revoke all on function public.svc_push_pictures(uuid[]) from public, anon, authenticated;
grant execute on function public.svc_push_pictures(uuid[]) to service_role;
