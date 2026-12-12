-- SP-PRODUCT-003 v3.1 Package E correction (Staging acceptance run #28, E1): the bell counted one comment twice.
--
-- 20270127300000's bell is notifications since the member last opened Notifications ("new") plus unread replies in the
-- conversations they follow ("unread_replies", Package D). A comment on the member's own post is both: a "comment"
-- notification, and an unread reply in their own conversation (a creator follows their own post's conversation). So one
-- comment showed 2 on the bell, and opening Notifications left 1 behind, against Package E's own acceptance ("Open the
-- bell ... The bell's count clears").
--
-- From here the bell counts each thing once, and opening Notifications clears it:
--   * "new" is unchanged;
--   * "unread_replies" counts only what Notifications does not already list: unread comments in followed conversations
--     on other members' posts that are not replies to the member's own comments and do not mention them, and only those
--     that arrived after the member last opened Notifications.
-- What a conversation shows as unread (app_conversation, app_my_conversations, the Conversations tab) is unchanged: it
-- still clears when the member reads that conversation. Nothing is written; no earning rule, balance, award or ledger
-- is touched. Staging only, behind activity_centre and conversations; held from member Production with Package E.

-- Unread comments in one followed conversation after p_after, as social.conversation_unread counts them (same rules:
-- following, since the member last read or joined, never their own, a live thread, not hidden), less those
-- Notifications already lists: replies to the member's own comments and comments that @mention them.
create function social.bell_unread_after(p_member uuid, p_post uuid, p_after timestamptz)
returns bigint
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_since timestamptz;
  v_username text := (select p.username from public.profiles p where p.id = p_member);
begin
  if social.conversation_state(p_member, p_post) <> 'following' then
    return 0;
  end if;
  v_since := greatest(
    coalesce((select r.read_at from social.conversation_reads r where r.member_id = p_member and r.post_id = p_post), '-infinity'::timestamptz),
    coalesce((select c.updated_at from social.conversation_prefs c where c.member_id = p_member and c.post_id = p_post),
             (select s.created_at from social.posts s where s.id = p_post and s.author_id = p_member),
             (select pg_catalog.min(c.created_at) from social.comments c where c.post_id = p_post and c.author_id = p_member and c.deleted_at is null),
             '-infinity'::timestamptz),
    coalesce(p_after, '-infinity'::timestamptz));
  return (select count(*) from social.comments c
          join social.visible_members a on a.id = c.author_id
          left join social.comment_replies r on r.comment_id = c.id
          left join social.comments rc on rc.id = r.root_id
          left join social.comments pc on pc.id = r.parent_id
          where c.post_id = p_post and c.deleted_at is null and c.author_id <> p_member and c.created_at > v_since
            and (r.root_id is null or rc.deleted_at is null)
            and not social.comment_hidden(c.id)
            and (pc.id is null or pc.author_id <> p_member)
            and (v_username is null or c.body !~* ('(^|[^a-z0-9_])@' || v_username || '([^a-z0-9_]|$)')));
end;
$$;
comment on function social.bell_unread_after(uuid, uuid, timestamptz) is 'Package E correction (20270127500000): unread comments in one followed conversation after a time, as social.conversation_unread counts them, less replies to the member and @mentions of them (Notifications lists those). For the bell only.';
revoke all on function social.bell_unread_after(uuid, uuid, timestamptz) from public, anon, authenticated;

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
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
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
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000, corrected 20270127500000): the bell''s counts, each thing once: notifications since the member last opened Notifications (at most 100 counted), and unread comments since then in followed conversations on other members'' posts that Notifications does not list (while conversations is on). Opening Notifications clears both. Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;
