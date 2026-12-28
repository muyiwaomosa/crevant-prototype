-- SP-PRODUCT-007H Porcelain Activity, Conversations view (additive; no switch, no table, nothing stored).
--
-- 1. public.app_my_conversations keeps its signature, its gate, its order, its limit and every field it returned
--    (post_id, author, excerpt, last_activity, unread) and adds, per conversation, what the Conversations view shows:
--      reply_count       the comments a member can see in it (live, not hidden, author visible, thread's first comment live)
--      media             the post's photo or video description, social.post_media_json (null without one)
--      latest_replies    the newest one or two of those comments, newest first: id, author, body, created_at
--      newest_unread_id  the newest comment counted in unread (null when nothing is unread), for a direct link
--    The app reads each of them only where present, so today's app and today's answer keep working either way.
-- 2. social.conversation_unread_comments: the comments social.conversation_unread counts (same rules), as rows.
--    social.conversation_unread is not changed.
-- 3. public.app_activity_summary keeps new, unread_replies and conversations_unread exactly as 20270129400000 wrote them
--    and, while conversations is on, adds conversations_beyond: the unread comments of the followed conversations that
--    the 'new' count does not already hold (not among the notifications since Notifications was last opened). So a bell
--    that shows new + conversations_beyond counts every notification and every unread conversation comment, each once.
--
-- Read only: nothing is written; no switch, earning rule, award, balance or ledger is touched.
-- Rollback (Staging): scripts/db/staging-rollback-sp007-conversations-v2.sql.

-- ---------------------------------------------------------------------------
-- 2. The unread comments themselves.

create function social.conversation_unread_comments(p_member uuid, p_post uuid)
returns table (id uuid, created_at timestamptz)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_since timestamptz;
begin
  if social.conversation_state(p_member, p_post) <> 'following' then
    return;
  end if;
  v_since := greatest(
    coalesce((select r.read_at from social.conversation_reads r where r.member_id = p_member and r.post_id = p_post), '-infinity'::timestamptz),
    coalesce((select c.updated_at from social.conversation_prefs c where c.member_id = p_member and c.post_id = p_post),
             (select s.created_at from social.posts s where s.id = p_post and s.author_id = p_member),
             (select pg_catalog.min(c.created_at) from social.comments c where c.post_id = p_post and c.author_id = p_member and c.deleted_at is null),
             '-infinity'::timestamptz));
  return query
    select c.id, c.created_at from social.comments c
    join social.visible_members a on a.id = c.author_id
    left join social.comment_replies r on r.comment_id = c.id
    left join social.comments rc on rc.id = r.root_id
    where c.post_id = p_post and c.deleted_at is null and c.author_id <> p_member and c.created_at > v_since
      and (r.root_id is null or rc.deleted_at is null)
      and not social.comment_hidden(c.id);
end;
$$;
comment on function social.conversation_unread_comments(uuid, uuid) is 'SP-PRODUCT-007H (20270130400000): the comments social.conversation_unread counts, as rows (id and time): by others, since the member last read the conversation or began following it, only what they could see; none when not following.';
revoke all on function social.conversation_unread_comments(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. The member's conversations, with what the Conversations view shows.

create or replace function public.app_my_conversations(p_limit integer default 20)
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
             'unread', social.conversation_unread(v_uid, y.id))
           -- 20270130400000 (SP-PRODUCT-007H): what the Conversations view shows; the five fields above are unchanged.
           || pg_catalog.jsonb_build_object(
             'reply_count', (select pg_catalog.count(*) from social.comments c
                             join social.visible_members a on a.id = c.author_id
                             left join social.comment_replies r on r.comment_id = c.id
                             left join social.comments rc on rc.id = r.root_id
                             where c.post_id = y.id and c.deleted_at is null
                               and (r.root_id is null or rc.deleted_at is null)
                               and not social.comment_hidden(c.id)),
             'media', social.post_media_json(y.id),
             'latest_replies', coalesce((
               select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                        'id', l.id,
                        'author', pg_catalog.jsonb_build_object('id', l.author_id, 'username', l.username, 'display_name', l.display_name),
                        'body', pg_catalog.left(l.body, 280),
                        'created_at', l.created_at) order by l.created_at desc, l.id)
               from (
                 select c.id, c.author_id, a.username, a.display_name, c.body, c.created_at
                 from social.comments c
                 join social.visible_members a on a.id = c.author_id
                 left join social.comment_replies r on r.comment_id = c.id
                 left join social.comments rc on rc.id = r.root_id
                 where c.post_id = y.id and c.deleted_at is null
                   and (r.root_id is null or rc.deleted_at is null)
                   and not social.comment_hidden(c.id)
                 order by c.created_at desc, c.id
                 limit 2) l), '[]'::jsonb),
             'newest_unread_id', (select u.id from social.conversation_unread_comments(v_uid, y.id) u
                                  order by u.created_at desc, u.id limit 1))
           order by y.last_activity desc, y.id)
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
comment on function public.app_my_conversations(integer) is 'Package D (20270127200000; SP-PRODUCT-007H 20270130400000): the conversations the member follows that have comments, latest activity first (at most 50): the post, its creator, an excerpt and the unread count; since 20270130400000 also reply_count, media (the post''s photo or video description), latest_replies (the newest one or two visible comments, newest first) and newest_unread_id (the newest unread comment, or null).';
revoke all on function public.app_my_conversations(integer) from public, anon;
grant execute on function public.app_my_conversations(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The bell's counts, with conversations_beyond.

create or replace function public.app_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
  v_out jsonb;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  v_out := pg_catalog.jsonb_build_object(
    -- At most 100 are counted: the bell shows 99+ beyond that.
    'new', (select pg_catalog.count(*) from social.activity_items(v_uid, null, 100) i where v_seen is null or i.at > v_seen),
    -- 20270127500000: only what Notifications does not list (conversations on other members' posts, not replies to the
    -- member or mentions of them), and only since Notifications was last opened, so each thing counts once and opening
    -- Notifications clears the bell.
    'unread_replies', case when ops.feature_on('conversations') then coalesce((
       select pg_catalog.sum(social.bell_unread_after(v_uid, s.id, v_seen))
       from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c
       join social.posts s on s.id = (c ->> 'post_id')::uuid and s.author_id <> v_uid), 0)
       else 0 end);
  -- 20270129400000: the Conversations icon's own count, every unread comment in the conversations the member follows as
  -- Conversations shows them (no author filter, no Notifications cut-off); reading a conversation clears its part.
  if ops.feature_on('conversations') then
    v_out := v_out || pg_catalog.jsonb_build_object('conversations_unread', coalesce((
      select pg_catalog.sum((c ->> 'unread')::bigint) from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c), 0));
    -- 20270130400000 (SP-PRODUCT-007H): the same unread comments less those 'new' already counts (a comment among the
    -- notifications since Notifications was last opened, read from the very items 'new' counts), so new +
    -- conversations_beyond counts each notification and each unread conversation comment once.
    v_out := v_out || pg_catalog.jsonb_build_object('conversations_beyond', (
      select pg_catalog.count(*)
      from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c
      cross join lateral social.conversation_unread_comments(v_uid, (c ->> 'post_id')::uuid) u
      where u.id not in (select i.comment_id from social.activity_items(v_uid, null, 100) i
                         where i.comment_id is not null and (v_seen is null or i.at > v_seen))));
  end if;
  return v_out;
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000, corrected 20270127500000; 20270129400000; 20270130400000): the bell''s counts, each thing once: notifications since the member last opened Notifications (at most 100 counted), and unread comments since then in followed conversations on other members'' posts that Notifications does not list (while conversations is on). Opening Notifications clears both. While conversations is on, also conversations_unread for the Conversations icon: every unread comment in the conversations the member follows (app_my_conversations), cleared by reading them, not by opening Notifications; and conversations_beyond (SP-PRODUCT-007H): those unread comments less the ones new already counts, so one bell can show new + conversations_beyond. Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;
