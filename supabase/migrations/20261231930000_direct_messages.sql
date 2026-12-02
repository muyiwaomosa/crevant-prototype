-- SP-UX-002 UX-42: private direct messaging, built INACTIVE behind the
-- `direct_messages` switch, created OFF (docs/sp-ux-002/messaging-architecture.md).
-- Launch (turning the switch on), the privacy notice lines and every
-- Production step are the founder's decisions; nothing here turns it on.
--
-- Independent of the migrations held from member Production
-- (supabase/members-held-migrations.txt) and of the other SP-UX-002
-- migrations: it creates new objects only, widens three check lists and the
-- switch list from whatever lists are in force, and replaces nothing. It
-- reads social.follows, social.blocks, social.visible_members,
-- social.listed_members, ops.member_standing and ops.feature_on, and writes
-- only msg.*, ops.content_reports and ops.moderation_actions. No point,
-- Discover, advertising or analytics object is read or changed, and no
-- trigger is created on any msg table.
--
--   1. ops.feature_switches gains `direct_messages`, OFF. Changed only by the
--      founder through public.app_founder_set_switch (reason recorded).
--   2. Schema msg (private; no grants to anon or authenticated; row level
--      security on every table): settings, conversations, participants,
--      messages, hidden_messages, report_context.
--   3. Who may message whom: if the recipient follows the sender, the
--      message goes straight to their inbox; otherwise it is a message
--      request (one per pair; decline is silent; 30 days to answer or before
--      a declined sender may ask again). "Who can message me": everyone,
--      people I follow, no one. Blocks either way and suspended members end
--      messaging (social.visible_members); suspended senders can read only;
--      restricted senders cannot start requests. Limits: 30 a minute, 300 an
--      hour, 10 requests a day (3 and no links under 72 hours), no link in a
--      first request, no requests for 7 days after 5 declines in 7 days.
--   4. Real-time: msg.signal sends a content-free signal
--      ({conversation_id}) to the private Realtime topic dm:<member> through
--      realtime.send, where that function exists, from inside the sending
--      transaction. Members may join only their own topic, only while the
--      switch is on (public.app_dm_can_listen, used by a policy on
--      realtime.messages where that table exists). Clients may not broadcast.
--   5. Reports: app_dm_report writes an ordinary ops.content_reports row
--      (target_type 'message', no text in its snapshot) and keeps the message
--      with up to 10 earlier ones in msg.report_context, erased with the
--      report's data by the existing 90-day purge unless on legal hold.
--      Moderators read it only through app_mod_message_report, and every
--      opening is logged (viewed_message_report); app_mod_remove_message
--      replaces the message with a placeholder for both.
--   6. Deletion: a deleted account's messages, settings and participation
--      cascade with auth.users (the deletion register's account row re-applies
--      it after a restore); its conversation slot becomes empty.
--      msg.purge_expired erases expired requests and messages both members
--      deleted. msg.member_export answers a privacy access request.

-- ---------------------------------------------------------------------------
-- 1. The switch, off; and the moderation check lists widened.

do $$
declare
  r record;
  v_list text[];
begin
  for r in
    select * from (values
      ('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'direct_messages'),
      ('ops.content_reports', 'content_reports_target_type_check', 'target_type', 'message'),
      ('ops.moderation_actions', 'moderation_actions_target_type_check', 'target_type', 'message'),
      ('ops.moderation_actions', 'moderation_actions_action_check', 'action', 'viewed_message_report')) v(tbl, con, col, added)
  loop
    select array_agg(m[1] order by ord) into v_list
    from pg_catalog.pg_constraint c,
         lateral pg_catalog.regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') with ordinality as x(m, ord)
    where c.conname = r.con and c.conrelid = r.tbl::regclass;
    if v_list is null or r.added = any (v_list) then
      raise exception 'unexpected list %: %', r.con, v_list;
    end if;
    execute pg_catalog.format('alter table %s drop constraint %I', r.tbl, r.con);
    execute pg_catalog.format('alter table %s add constraint %I check (%I in (%s))', r.tbl, r.con, r.col,
      (select string_agg(pg_catalog.quote_literal(f), ', ' order by o) from unnest(v_list || r.added) with ordinality u(f, o)));
  end loop;
end $$;
insert into ops.feature_switches (feature, enabled) values ('direct_messages', false);

-- ---------------------------------------------------------------------------
-- 2. Tables.

create schema msg;
revoke all on schema msg from public, anon, authenticated;
comment on schema msg is 'Private direct messages (UX-42, 20261231930000). Reached only through public.app_dm_* and public.app_mod_*message* functions.';

create table msg.settings (
  member_id  uuid primary key references auth.users (id) on delete cascade,
  who        text not null default 'everyone' check (who in ('everyone', 'following', 'no_one')),
  updated_at timestamptz not null default pg_catalog.now()
);
comment on table msg.settings is 'Who can message the member: everyone (people they follow directly, others as requests), people they follow, or no one. No row means everyone.';

create table msg.conversations (
  id              uuid primary key default gen_random_uuid(),
  -- The pair, smaller id first. A deleted account's slot becomes null.
  member_lo       uuid references auth.users (id) on delete set null,
  member_hi       uuid references auth.users (id) on delete set null,
  status          text not null check (status in ('request', 'active', 'declined')),
  requested_by    uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default pg_catalog.now(),
  accepted_at     timestamptz,
  declined_at     timestamptz,
  last_message_at timestamptz not null default pg_catalog.now(),
  constraint conversations_pair_ordered check (member_lo is null or member_hi is null or member_lo < member_hi),
  constraint conversations_declined_at check ((status = 'declined') = (declined_at is not null)),
  constraint conversations_pair_unique unique (member_lo, member_hi)
);
create index conversations_by_hi on msg.conversations (member_hi);
create index conversations_expiry on msg.conversations (status, created_at) where status <> 'active';
comment on table msg.conversations is 'One conversation per pair of members: a request until accepted (or declined, silently), then active.';

create table msg.participants (
  conversation_id uuid not null references msg.conversations (id) on delete cascade,
  member_id       uuid not null references auth.users (id) on delete cascade,
  last_read_at    timestamptz,
  muted           boolean not null default false,
  cleared_before  timestamptz,
  primary key (conversation_id, member_id)
);
create index participants_by_member on msg.participants (member_id);
comment on table msg.participants is 'Each member''s own view of a conversation: last read, muted, and messages cleared for them.';

create table msg.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references msg.conversations (id) on delete cascade,
  sender_id       uuid not null references auth.users (id) on delete cascade,
  body            text check (body is null or (char_length(body) between 1 and 2000
                                               and body !~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]')),
  client_id       uuid,
  created_at      timestamptz not null default pg_catalog.clock_timestamp(),
  unsent_at       timestamptz,
  removed_at      timestamptz,
  constraint messages_text_or_placeholder check ((body is null) = (unsent_at is not null or removed_at is not null)),
  constraint messages_client_once unique (sender_id, client_id)
);
create index messages_thread on msg.messages (conversation_id, created_at desc);
create index messages_by_sender on msg.messages (sender_id, created_at);
comment on table msg.messages is 'Private messages. The text is erased (placeholder kept) when the sender unsends it or a moderator removes it; the row goes with the sender''s account.';

create table msg.hidden_messages (
  member_id  uuid not null references auth.users (id) on delete cascade,
  message_id uuid not null references msg.messages (id) on delete cascade,
  hidden_at  timestamptz not null default pg_catalog.now(),
  primary key (member_id, message_id)
);
create index hidden_messages_by_message on msg.hidden_messages (message_id);
comment on table msg.hidden_messages is '"Delete for me": a message hidden from one member''s view only.';

create table msg.report_context (
  report_id       uuid primary key references ops.content_reports (id) on delete cascade,
  conversation_id uuid not null,
  messages        jsonb not null,
  created_at      timestamptz not null default pg_catalog.now()
);
comment on table msg.report_context is 'For a reported message: it and up to 10 earlier messages, as they were. Read only through app_mod_message_report (each opening logged). Erased with the report''s data (90 days after resolution unless on legal hold).';

alter table msg.settings enable row level security;
alter table msg.conversations enable row level security;
alter table msg.participants enable row level security;
alter table msg.messages enable row level security;
alter table msg.hidden_messages enable row level security;
alter table msg.report_context enable row level security;
revoke all on all tables in schema msg from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Server helpers (no grants).

-- Refuses while the switch is off.
create function msg.require_on()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not ops.feature_on('direct_messages') then
    raise exception 'not_available' using errcode = 'P0001', detail = 'Messages are not available.';
  end if;
end;
$$;

-- The other member of a conversation the caller may see, or an error. A
-- deleted other member is null (allowed); a blocked, suspended or departed
-- one hides the conversation (social.visible_members reads the caller).
create function msg.open_conversation(p_conversation uuid, p_uid uuid)
returns msg.conversations
language plpgsql
stable
set search_path = ''
as $$
declare
  c msg.conversations;
  v_other uuid;
begin
  select * into c from msg.conversations x
  where x.id = p_conversation
    and exists (select 1 from msg.participants p where p.conversation_id = x.id and p.member_id = p_uid);
  if c.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_other := case when c.member_lo = p_uid then c.member_hi else c.member_lo end;
  if v_other is not null and not exists (select 1 from social.visible_members v where v.id = v_other) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_other is null and c.status <> 'active' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return c;
end;
$$;

-- A content-free signal to each member's private topic, where Realtime is
-- installed. Never fails the caller.
create function msg.signal(p_members uuid[], p_conversation uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  m uuid;
begin
  if pg_catalog.to_regprocedure('realtime.send(jsonb, text, text, boolean)') is null then
    return;
  end if;
  foreach m in array coalesce(p_members, '{}') loop
    continue when m is null;
    begin
      execute 'select realtime.send($1, $2, $3, true)'
        using pg_catalog.jsonb_build_object('conversation_id', p_conversation), 'dm', 'dm:' || m::text;
    exception when others then
      null;
    end;
  end loop;
end;
$$;

-- Retention: requests unanswered or declined more than 30 days ago, messages
-- every remaining member deleted for themselves, conversations with no
-- members left. Returns what it erased.
create function msg.purge_expired()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conversations integer;
  v_messages integer;
begin
  delete from msg.conversations c
  where (c.status = 'request' and c.created_at < pg_catalog.now() - interval '30 days')
     or (c.status = 'declined' and c.declined_at < pg_catalog.now() - interval '30 days')
     or (c.member_lo is null and c.member_hi is null);
  get diagnostics v_conversations = row_count;
  delete from msg.messages m
  where not exists (select 1 from msg.participants p
                    where p.conversation_id = m.conversation_id
                      and not (p.cleared_before is not null and p.cleared_before >= m.created_at)
                      and not exists (select 1 from msg.hidden_messages h where h.member_id = p.member_id and h.message_id = m.id));
  get diagnostics v_messages = row_count;
  return pg_catalog.jsonb_build_object('conversations', v_conversations, 'messages', v_messages);
end;
$$;

-- A privacy access request: the member's setting and conversations, with the
-- other member by username only. Run by the founder (SQL editor) when
-- answering an access request; never granted to members or the service key.
create function msg.member_export(p_member uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'who_can_message_me', coalesce((select s.who from msg.settings s where s.member_id = p_member), 'everyone'),
    'conversations', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'with', coalesce((select pr.username from public.profiles pr
                                 where pr.id = case when c.member_lo = p_member then c.member_hi else c.member_lo end), 'Deleted account'),
               'status', case when c.status = 'declined' and c.requested_by = p_member then 'request' else c.status end,
               'started_at', c.created_at,
               'messages', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                              'from_me', m.sender_id = p_member, 'sent_at', m.created_at, 'text', m.body,
                                              'unsent', m.unsent_at is not null, 'removed', m.removed_at is not null)
                                            order by m.created_at)
                                     from msg.messages m where m.conversation_id = c.id), '[]'::jsonb))
             order by c.created_at)
      from msg.conversations c
      where p_member in (c.member_lo, c.member_hi)), '[]'::jsonb));
$$;

-- The report's data purge (ops.purge_expired_report_data) erases the copy here too.
create function msg.report_data_purged()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from msg.report_context where report_id = new.id;
  return new;
end;
$$;
create trigger message_report_data_purged
after update of data_purged_at on ops.content_reports
for each row when (new.data_purged_at is not null and new.target_type = 'message')
execute function msg.report_data_purged();

revoke all on all functions in schema msg from public, anon, authenticated;
revoke all on function msg.member_export(uuid) from service_role;
grant execute on function msg.purge_expired() to service_role;

-- ---------------------------------------------------------------------------
-- 4. Member functions.

-- The client's switch and badge: whether messages are on, total unread
-- (unmuted conversations) and requests waiting. Never refuses for the switch.
create function public.app_dm_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('direct_messages') then
    return pg_catalog.jsonb_build_object('enabled', false);
  end if;
  return pg_catalog.jsonb_build_object(
    'enabled', true,
    'who_can_message_me', coalesce((select s.who from msg.settings s where s.member_id = v_uid), 'everyone'),
    'unread', (select count(*) from msg.participants p
               join msg.conversations c on c.id = p.conversation_id and c.status = 'active'
               join msg.messages m on m.conversation_id = c.id
               where p.member_id = v_uid and not p.muted
                 and m.sender_id <> v_uid and m.body is not null
                 and m.created_at > coalesce(p.last_read_at, '-infinity') and m.created_at > coalesce(p.cleared_before, '-infinity')
                 and not exists (select 1 from msg.hidden_messages h where h.member_id = v_uid and h.message_id = m.id)
                 and exists (select 1 from social.visible_members v where v.id = m.sender_id)),
    'requests', (select count(*) from msg.conversations c
                 where c.status = 'request' and c.requested_by <> v_uid and v_uid in (c.member_lo, c.member_hi)
                   and exists (select 1 from social.visible_members v where v.id = c.requested_by)));
end;
$$;

-- Realtime authorization: may the caller join this private topic? Only
-- their own (dm:<their id>) and only while the switch is on.
create function public.app_dm_can_listen(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return ops.feature_on('direct_messages') and p_topic is not null and p_topic = 'dm:' || v_uid::text;
end;
$$;

-- The inbox ('inbox': open conversations and the caller's own requests,
-- which stay "request" even if declined) or 'requests' (waiting for the
-- caller), latest first, paged on the last message time.
create function public.app_dm_inbox(p_box text default 'inbox', p_before timestamptz default null, p_limit integer default 30)
returns table (
  conversation_id uuid, status text, requested_by_me boolean,
  other_id uuid, other_username text, other_display_name text,
  last_message_at timestamptz, last_text text, last_from_me boolean, last_removed boolean,
  unread bigint, muted boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_member();
begin
  perform msg.require_on();
  if p_box is null or p_box not in ('inbox', 'requests') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return query
  with mine as (
    select c.*, p.muted as p_muted, p.last_read_at, p.cleared_before,
           case when c.member_lo = v_uid then c.member_hi else c.member_lo end as other
    from msg.participants p
    join msg.conversations c on c.id = p.conversation_id
    where p.member_id = v_uid
      and (p_before is null or c.last_message_at < p_before)
      and case p_box
            when 'inbox' then c.status = 'active' or c.requested_by = v_uid
            else c.status = 'request' and c.requested_by is distinct from v_uid
          end
  )
  select x.id,
         case when x.status = 'declined' then 'request' else x.status end,
         x.requested_by = v_uid,
         x.other, v.username, v.display_name,
         x.last_message_at,
         l.body, l.sender_id = v_uid, l.body is null and l.id is not null,
         (select count(*) from msg.messages m
          where m.conversation_id = x.id and m.sender_id <> v_uid and m.body is not null
            and m.created_at > coalesce(x.last_read_at, '-infinity') and m.created_at > coalesce(x.cleared_before, '-infinity')
            and not exists (select 1 from msg.hidden_messages h where h.member_id = v_uid and h.message_id = m.id)),
         x.p_muted
  from mine x
  left join social.visible_members v on v.id = x.other
  left join lateral (select m.id, m.body, m.sender_id from msg.messages m
                     where m.conversation_id = x.id and m.created_at > coalesce(x.cleared_before, '-infinity')
                       and not exists (select 1 from msg.hidden_messages h where h.member_id = v_uid and h.message_id = m.id)
                     order by m.created_at desc limit 1) l on true
  where (x.other is null and x.status = 'active') or v.id is not null
  order by x.last_message_at desc, x.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

-- One conversation's messages in time order: the latest p_limit before
-- p_before, or (for real-time catch-up) those after p_after.
create function public.app_dm_thread(p_conversation uuid, p_after timestamptz default null, p_before timestamptz default null, p_limit integer default 50)
returns table (id uuid, from_me boolean, body text, created_at timestamptz, state text, can_unsend boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_member();
  c msg.conversations;
  v_cleared timestamptz;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform msg.require_on();
  c := msg.open_conversation(p_conversation, v_uid);
  select p.cleared_before into v_cleared from msg.participants p where p.conversation_id = c.id and p.member_id = v_uid;
  return query
  select t.id, t.sender_id = v_uid, t.body, t.created_at,
         case when t.removed_at is not null then 'removed' when t.unsent_at is not null then 'unsent' else 'sent' end,
         t.sender_id = v_uid and t.body is not null and t.created_at > pg_catalog.now() - interval '15 minutes'
  from (select m.* from msg.messages m
        where m.conversation_id = c.id
          and m.created_at > coalesce(v_cleared, '-infinity')
          and (p_after is null or m.created_at > p_after)
          and (p_before is null or m.created_at < p_before)
          and not exists (select 1 from msg.hidden_messages h where h.member_id = v_uid and h.message_id = m.id)
        order by case when p_after is null then m.created_at end desc, case when p_after is not null then m.created_at end asc
        limit v_limit) t
  order by t.created_at, t.id;
end;
$$;

-- Sends a message to a member: straight in if they follow the sender (and
-- their setting allows), as a request otherwise. p_client_id makes a retry
-- safe (the same id returns the message already sent).
create function public.app_dm_send(p_to uuid, p_body text, p_client_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_body text := pg_catalog.regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
  v_lo uuid;
  v_hi uuid;
  c msg.conversations;
  v_who text;
  v_follows boolean;
  v_new_account boolean;
  v_link boolean;
  v_standing text;
  v_id uuid;
  v_existing record;
  v_request_limit integer;
begin
  perform msg.require_on();
  if p_to is null or p_to = v_uid then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 1 then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_body ~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;
  -- A retry of a message already sent.
  if p_client_id is not null then
    select m.id, m.conversation_id, c2.status into v_existing
    from msg.messages m join msg.conversations c2 on c2.id = m.conversation_id
    where m.sender_id = v_uid and m.client_id = p_client_id;
    if found then
      return pg_catalog.jsonb_build_object('conversation_id', v_existing.conversation_id, 'message_id', v_existing.id,
                                           'status', case when v_existing.status = 'declined' then 'request' else v_existing.status end);
    end if;
  end if;
  v_standing := ops.member_standing(v_uid);
  if v_standing = 'suspended' then
    raise exception 'suspended' using errcode = 'P0001', detail = 'Your account is suspended. You can read your notices and appeal.';
  end if;
  -- The recipient: a current member the caller may see (no block either way, not suspended).
  if not exists (select 1 from social.visible_members v where v.id = p_to)
     or exists (select 1 from social.blocks b where (b.blocker_id = v_uid and b.blocked_id = p_to) or (b.blocker_id = p_to and b.blocked_id = v_uid)) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select count(*) from msg.messages m where m.sender_id = v_uid and m.created_at > pg_catalog.now() - interval '1 minute') >= 30
     or (select count(*) from msg.messages m where m.sender_id = v_uid and m.created_at > pg_catalog.now() - interval '1 hour') >= 300 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;
  v_new_account := (select u.created_at from auth.users u where u.id = v_uid) > pg_catalog.now() - interval '72 hours';
  v_link := v_body ~* '(https?://|www\.|[a-z0-9-]+\.(com|net|org|io|co|ca|app|ly|me|gg|tv|xyz|link|info|biz|shop|store|online|site|uk|us)\M)';
  if v_link and v_new_account then
    raise exception 'links_not_allowed' using errcode = 'P0001', detail = 'New accounts can''t send links yet.';
  end if;

  perform msg.purge_expired();
  v_lo := least(v_uid, p_to);
  v_hi := greatest(v_uid, p_to);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('msg.pair:' || v_lo::text || v_hi::text, 0));
  select * into c from msg.conversations x where x.member_lo = v_lo and x.member_hi = v_hi for update;
  v_who := coalesce((select s.who from msg.settings s where s.member_id = p_to), 'everyone');
  v_follows := exists (select 1 from social.follows f where f.follower_id = p_to and f.creator_id = v_uid);

  if c.id is null then
    if v_who = 'no_one' or (v_who = 'following' and not v_follows) then
      raise exception 'not_accepting' using errcode = 'P0001', detail = 'This member isn''t accepting messages.';
    end if;
    if v_follows then
      insert into msg.conversations (member_lo, member_hi, status, requested_by, accepted_at)
      values (v_lo, v_hi, 'active', v_uid, pg_catalog.now()) returning * into c;
    else
      -- A message request.
      if v_standing = 'restricted' then
        raise exception 'restricted' using errcode = 'P0001', detail = 'You can''t start new conversations while a restriction is in place.';
      end if;
      if v_link then
        raise exception 'links_not_allowed' using errcode = 'P0001', detail = 'A first message can''t contain a link.';
      end if;
      v_request_limit := case when v_new_account then 3 else 10 end;
      if (select count(*) from msg.conversations x where x.requested_by = v_uid and x.accepted_at is null
            and x.created_at > pg_catalog.now() - interval '1 day') >= v_request_limit
         or (select count(*) from msg.conversations x where x.requested_by = v_uid and x.status = 'declined'
               and x.declined_at > pg_catalog.now() - interval '7 days') >= 5 then
        raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
      end if;
      insert into msg.conversations (member_lo, member_hi, status, requested_by)
      values (v_lo, v_hi, 'request', v_uid) returning * into c;
    end if;
    insert into msg.participants (conversation_id, member_id) values (c.id, v_uid), (c.id, p_to);
  elsif c.status <> 'active' then
    if c.requested_by = v_uid then
      -- The requester again: only once the recipient follows them (and allows it). A decline looks the same as waiting.
      if v_follows and v_who <> 'no_one' then
        update msg.conversations set status = 'active', accepted_at = pg_catalog.now(), declined_at = null where id = c.id returning * into c;
      else
        raise exception 'request_pending' using errcode = 'P0001', detail = 'Your message request hasn''t been accepted yet.';
      end if;
    else
      -- The recipient replying accepts.
      update msg.conversations set status = 'active', accepted_at = pg_catalog.now(), declined_at = null where id = c.id returning * into c;
    end if;
  end if;

  insert into msg.messages (conversation_id, sender_id, body, client_id) values (c.id, v_uid, v_body, p_client_id) returning id into v_id;
  update msg.conversations set last_message_at = pg_catalog.clock_timestamp() where id = c.id;
  perform msg.signal(array[v_uid, p_to], c.id);
  return pg_catalog.jsonb_build_object('conversation_id', c.id, 'message_id', v_id, 'status', c.status);
end;
$$;

-- The recipient of a request accepts it.
create function public.app_dm_accept(p_conversation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c msg.conversations;
begin
  perform msg.require_on();
  c := msg.open_conversation(p_conversation, v_uid);
  if c.status = 'active' then
    return;
  end if;
  if c.requested_by = v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update msg.conversations set status = 'active', accepted_at = pg_catalog.now(), declined_at = null where id = c.id;
  perform msg.signal(array[c.member_lo, c.member_hi], c.id);
end;
$$;

-- The recipient of a request declines it, silently.
create function public.app_dm_decline(p_conversation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c msg.conversations;
begin
  perform msg.require_on();
  c := msg.open_conversation(p_conversation, v_uid);
  if c.status <> 'request' or c.requested_by = v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update msg.conversations set status = 'declined', declined_at = pg_catalog.now() where id = c.id;
end;
$$;

create function public.app_dm_mark_read(p_conversation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c msg.conversations;
begin
  perform msg.require_on();
  c := msg.open_conversation(p_conversation, v_uid);
  update msg.participants set last_read_at = pg_catalog.clock_timestamp() where conversation_id = c.id and member_id = v_uid;
  -- The caller's other devices update their badge.
  perform msg.signal(array[v_uid], c.id);
end;
$$;

create function public.app_dm_mute(p_conversation uuid, p_muted boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c msg.conversations;
begin
  perform msg.require_on();
  if p_muted is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  c := msg.open_conversation(p_conversation, v_uid);
  update msg.participants set muted = p_muted where conversation_id = c.id and member_id = v_uid;
end;
$$;

-- "Delete for me": one message, from the caller's view only.
create function public.app_dm_delete_for_me(p_message uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conversation uuid;
begin
  perform msg.require_on();
  select m.conversation_id into v_conversation from msg.messages m
  where m.id = p_message and exists (select 1 from msg.participants p where p.conversation_id = m.conversation_id and p.member_id = v_uid);
  if v_conversation is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into msg.hidden_messages (member_id, message_id) values (v_uid, p_message) on conflict do nothing;
end;
$$;

-- Clears a whole conversation from the caller's view (it returns with the next message).
create function public.app_dm_clear(p_conversation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform msg.require_on();
  update msg.participants set cleared_before = pg_catalog.clock_timestamp(), last_read_at = pg_catalog.clock_timestamp()
  where conversation_id = p_conversation and member_id = v_uid;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- Unsend: the sender, within 15 minutes; removed for both (placeholder kept).
create function public.app_dm_unsend(p_message uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  m msg.messages;
  c msg.conversations;
begin
  perform msg.require_on();
  select * into m from msg.messages x where x.id = p_message and x.sender_id = v_uid for update;
  if m.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if m.body is null then
    return;
  end if;
  if m.created_at <= pg_catalog.now() - interval '15 minutes' then
    raise exception 'too_late' using errcode = 'P0001', detail = 'Messages can be unsent for 15 minutes.';
  end if;
  update msg.messages set body = null, unsent_at = pg_catalog.now() where id = m.id;
  select * into c from msg.conversations x where x.id = m.conversation_id;
  perform msg.signal(array[c.member_lo, c.member_hi], c.id);
end;
$$;

create function public.app_dm_set_who(p_who text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform msg.require_on();
  if p_who is null or p_who not in ('everyone', 'following', 'no_one') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into msg.settings as s (member_id, who) values (v_uid, p_who)
  on conflict (member_id) do update set who = excluded.who, updated_at = pg_catalog.now();
end;
$$;

-- Reports a message the other member sent, into the existing moderation
-- queue. The report row holds no message text; the message and up to 10
-- earlier ones are kept in msg.report_context.
create function public.app_dm_report(p_message uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_details text := nullif(pg_catalog.regexp_replace(coalesce(p_details, ''), '^\s+|\s+$', '', 'g'), '');
  m msg.messages;
  v_report uuid;
begin
  perform msg.require_on();
  perform ops.purge_expired_report_data();
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001', detail = 'Choose a reason from the list.';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_details is not null and v_details ~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;
  -- A live message the caller received (a block does not stop a report).
  select * into m from msg.messages x
  where x.id = p_message and x.body is not null and x.sender_id <> v_uid
    and exists (select 1 from msg.participants p where p.conversation_id = x.conversation_id and p.member_id = v_uid);
  if m.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from ops.content_reports r where r.reporter_id = v_uid and r.target_type = 'message' and r.target_id = m.id and r.status = 'open') then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  if (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 hour') >= 10
     or (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 day') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, details, snapshot)
  values (v_uid, 'message', m.id, m.sender_id, p_reason, p_reason in ('violence', 'self_harm'), v_details,
          pg_catalog.jsonb_build_object('kind', 'message', 'sent_at', m.created_at))
  on conflict do nothing
  returning id into v_report;
  if v_report is null then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  insert into msg.report_context (report_id, conversation_id, messages)
  select v_report, m.conversation_id, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', t.id, 'reported', t.id = m.id, 'from', coalesce(pr.username, 'Deleted account'),
           'from_reporter', t.sender_id = v_uid, 'sent_at', t.created_at, 'text', t.body,
           'state', case when t.removed_at is not null then 'removed' when t.unsent_at is not null then 'unsent' else 'sent' end)
         order by t.created_at)
  from (select x.* from msg.messages x
        where x.conversation_id = m.conversation_id and (x.created_at < m.created_at or x.id = m.id)
        order by x.created_at desc limit 11) t
  left join public.profiles pr on pr.id = t.sender_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Moderators: a message report's context (every opening logged), and removal.

create function public.app_mod_message_report(p_report uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
  r ops.content_reports;
begin
  select * into r from ops.content_reports x where x.id = p_report and x.target_type = 'message';
  if r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into ops.moderation_actions (actor_id, actor_label, action, target_type, target_id, report_id)
  values (v_uid, 'moderator', 'viewed_message_report', 'message', r.target_id, r.id);
  return pg_catalog.jsonb_build_object(
    'id', r.id, 'reason', r.reason, 'priority', r.priority, 'details', r.details, 'status', r.status,
    'created_at', r.created_at, 'resolved_at', r.resolved_at, 'data_purged', r.data_purged_at is not null,
    'target_owner_id', r.target_owner_id,
    'message_state', (select case when m.id is null then 'gone' when m.removed_at is not null then 'removed'
                                  when m.unsent_at is not null then 'unsent' else 'live' end
                      from (select 1) one left join msg.messages m on m.id = r.target_id),
    'context', (select x.messages from msg.report_context x where x.report_id = r.id));
end;
$$;

create function public.app_mod_remove_message(p_report uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
  v_note text := ops.clean_note(p_note);
  r ops.content_reports;
  c msg.conversations;
begin
  select * into r from ops.content_reports x where x.id = p_report and x.target_type = 'message' for update;
  if r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update msg.messages set body = null, removed_at = pg_catalog.now()
  where id = r.target_id and body is not null;
  if not found then
    raise exception 'not_live' using errcode = 'P0001', detail = 'This message is already removed or unsent.';
  end if;
  update ops.content_reports set status = 'hidden', resolved_at = pg_catalog.now()
  where target_type = 'message' and target_id = r.target_id and status = 'open';
  insert into ops.moderation_actions (actor_id, actor_label, action, target_type, target_id, report_id, note)
  values (v_uid, 'moderator', 'hide', 'message', r.target_id, r.id, v_note);
  select x.* into c from msg.conversations x join msg.messages m on m.conversation_id = x.id where m.id = r.target_id;
  perform msg.signal(array[c.member_lo, c.member_hi], c.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Privileges and descriptions.

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.app_dm_state()', 'public.app_dm_can_listen(text)', 'public.app_dm_inbox(text, timestamptz, integer)',
    'public.app_dm_thread(uuid, timestamptz, timestamptz, integer)', 'public.app_dm_send(uuid, text, uuid)',
    'public.app_dm_accept(uuid)', 'public.app_dm_decline(uuid)', 'public.app_dm_mark_read(uuid)', 'public.app_dm_mute(uuid, boolean)',
    'public.app_dm_delete_for_me(uuid)', 'public.app_dm_clear(uuid)', 'public.app_dm_unsend(uuid)', 'public.app_dm_set_who(text)',
    'public.app_dm_report(uuid, text, text)', 'public.app_mod_message_report(uuid)', 'public.app_mod_remove_message(uuid, text)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

comment on function public.app_dm_state() is 'Messages (UX-42): whether they are on; while on, the caller''s unread total (unmuted conversations), requests waiting and setting. Never a count of anyone else''s messages.';
comment on function public.app_dm_can_listen(text) is 'Realtime authorization (UX-42): the caller may join only their own private topic dm:<id>, only while direct_messages is on.';
comment on function public.app_dm_inbox(text, timestamptz, integer) is 'Messages: the caller''s conversations (inbox) or requests waiting for them, latest first. Hides members blocked either way or suspended.';
comment on function public.app_dm_thread(uuid, timestamptz, timestamptz, integer) is 'Messages: one conversation of the caller''s, in time order; p_after for real-time catch-up, p_before for older pages.';
comment on function public.app_dm_send(uuid, text, uuid) is 'Messages: sends 1 to 2,000 characters; straight in if the recipient follows the sender, else a request. Blocks, suspension, setting, links and rate limits apply. Sends a content-free real-time signal.';
comment on function public.app_dm_accept(uuid) is 'Messages: the recipient accepts a request.';
comment on function public.app_dm_decline(uuid) is 'Messages: the recipient declines a request; the sender is not told.';
comment on function public.app_dm_mark_read(uuid) is 'Messages: marks a conversation read for the caller.';
comment on function public.app_dm_mute(uuid, boolean) is 'Messages: mutes or unmutes a conversation for the caller (no unread badge).';
comment on function public.app_dm_delete_for_me(uuid) is 'Messages: hides one message from the caller''s view only.';
comment on function public.app_dm_clear(uuid) is 'Messages: clears a conversation from the caller''s view only.';
comment on function public.app_dm_unsend(uuid) is 'Messages: the sender removes a message for both within 15 minutes.';
comment on function public.app_dm_set_who(text) is 'Messages: who can message the caller (everyone, following, no_one).';
comment on function public.app_dm_report(uuid, text, text) is 'Messages: reports a message the caller received into the moderation queue, with up to 10 earlier messages kept for the moderator.';
comment on function public.app_mod_message_report(uuid) is 'Moderators only: a message report with its context. Every opening is recorded (viewed_message_report). Never the reporter.';
comment on function public.app_mod_remove_message(uuid, text) is 'Moderators only: replaces a reported message with "Message removed" for both members and resolves its open reports, recorded.';
comment on function msg.purge_expired() is 'Retention (UX-42): erases requests unanswered or declined over 30 days ago, messages every remaining member deleted, and conversations with no members left.';
comment on function msg.member_export(uuid) is 'Privacy access request (founder, SQL editor): the member''s messaging setting and conversations, other members by username only.';
comment on function msg.signal(uuid[], uuid) is 'A content-free real-time signal ({conversation_id}) to each member''s private topic, where Realtime is installed. Never fails the caller.';

-- ---------------------------------------------------------------------------
-- 7. Realtime: members receive only their own topic's signals, only while
-- the switch is on. No insert policy, so clients cannot broadcast. Only
-- where Supabase Realtime is installed.

do $$
begin
  if pg_catalog.to_regclass('realtime.messages') is not null then
    execute $p$create policy "dm: members receive their own signals" on realtime.messages
      for select to authenticated
      using (realtime.messages.extension = 'broadcast' and public.app_dm_can_listen((select realtime.topic())))$p$;
  end if;
end $$;
