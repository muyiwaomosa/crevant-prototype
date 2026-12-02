-- TEST ONLY (throwaway databases). UX-42 direct messages (20261231930000),
-- built behind the direct_messages switch, created off.
--
--   F = ...0b500001 founder   A = 0002   B = 0003   C = 0004   D = 0005 (third member)
--   E = 0006 (settings)       R = 0007 (restricted)   S = 0008 (suspended)
--   N = 0009 (account under 72 hours)   M = 0010 moderator   X1..X5 = 0011..0015 (decliners)
--
-- A follows B, so B's messages reach A directly; nobody else is followed by A,
-- so C's and D's arrive as requests. A Realtime stub (realtime.send) records
-- the signals the server sends, to prove they carry no content.
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b50' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
-- Runs q as member n and returns its first column as text, or 'ERR:<message>'.
create function pg_temp.run(n text, q text) returns text language plpgsql as $$
declare
  r text;
begin
  perform pg_temp.as_member(n);
  set local role authenticated;
  begin
    execute q into r;
  exception when others then
    reset role;
    return 'ERR:' || sqlerrm;
  end;
  reset role;
  return r;
end;
$$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then
    raise exception 'FAIL: direct messages: %', what;
  end if;
end;
$$;
create function pg_temp.expect(got text, want text, what text) returns void language plpgsql as $$
begin
  if got is null or got !~ want then
    raise exception 'FAIL: direct messages: % (expected %, got %)', what, want, coalesce(got, 'null');
  end if;
end;
$$;
create function pg_temp.conv(a text, b text) returns uuid language sql as $$
  select c.id from msg.conversations c where c.member_lo = least(pg_temp.u(a), pg_temp.u(b)) and c.member_hi = greatest(pg_temp.u(a), pg_temp.u(b));
$$;

-- A Realtime stub: realtime.send records what it was given.
create schema realtime;
create table realtime.sent (payload jsonb, event text, topic text, private boolean);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
language sql as $$ insert into realtime.sent values (payload, event, topic, private) $$;

-- ===========================================================================
-- 0. The switch is created off.
do $$
begin
  perform pg_temp.check((select enabled from ops.feature_switches where feature = 'direct_messages') is false
                        and (select updated_by from ops.feature_switches where feature = 'direct_messages') = 'migration'
                        and not exists (select 1 from ops.feature_switch_events where feature = 'direct_messages'),
                        'the switch is not created off by the migration');
  raise notice 'PASS: direct messages: the direct_messages switch exists, off, with no recorded change';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'dm-' || n || '@example.test', now(), '{}', case when n = '0009' then now() - interval '1 hour' else now() - interval '30 days' end
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012', '0013', '0014', '0015']) n;
reset role;
update public.profiles p set username = 'dm_' || n, display_name = 'Dm ' || n
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012', '0013', '0014', '0015']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'dm-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'dm-test')
from unnest(array['0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012', '0013', '0014', '0015']) n;
select ops.grant_moderator(pg_temp.u('0010'), 'dm-test');
insert into social.follows (follower_id, creator_id) values (pg_temp.u('0002'), pg_temp.u('0003'));

-- ===========================================================================
-- 1. Off: the state says so, nobody may listen, every other member function refuses.
do $$
begin
  perform pg_temp.expect(pg_temp.run('0002', 'select public.app_dm_state()::text'), '^\{"enabled": false\}$', 'the state while off');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_can_listen(%L)::text', 'dm:' || pg_temp.u('0002'))), '^false$', 'listening while off');
  perform pg_temp.expect(pg_temp.run('0003', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'hi')), 'not_available', 'sending while off');
  perform pg_temp.expect(pg_temp.run('0002', 'select count(*)::text from public.app_dm_inbox()'), 'not_available', 'the inbox while off');
  perform pg_temp.expect(pg_temp.run('0002', 'select public.app_dm_set_who(''no_one'')::text'), 'not_available', 'settings while off');
  perform pg_temp.expect(pg_temp.run('0002', format('select count(*)::text from public.app_dm_thread(%L)', gen_random_uuid())), 'not_available', 'a thread while off');
  perform pg_temp.check(not exists (select 1 from msg.messages) and not exists (select 1 from realtime.sent), 'something was stored or signalled while off');
  raise notice 'PASS: direct messages: while off the state reads off, nobody may listen and every member function refuses (not_available)';
end $$;

-- The founder turns it on (recorded, with a reason).
do $$
begin
  perform pg_temp.expect(pg_temp.run('0001', 'select public.app_founder_set_switch(''direct_messages'', true, ''dm behaviour test'')::text'), '^$|^null$', 'the founder turning messages on');
end $$;
select pg_temp.check(ops.feature_on('direct_messages') and exists (select 1 from ops.feature_switch_events where feature = 'direct_messages' and enabled), 'the founder could not turn messages on');

-- Exclusion baseline: points and analytics before the messaging journey (sections 2 and 3 do nothing but message).
create temp table baseline as
select (select count(*) from sim.points_ledger) as ledger, (select count(*) from analytics.events) as events,
       (select count(*) from sim.unrewarded) as unrewarded;

-- ===========================================================================
-- 2. A follows B: B's message goes straight to A's inbox; a signal without content reaches both.
do $$
declare
  r jsonb;
  c uuid;
begin
  r := pg_temp.run('0003', format('select public.app_dm_send(%L, %L, %L)::text', pg_temp.u('0002'), '  Hello A, thanks for the follow!  ', pg_temp.u('c001')))::jsonb;
  c := (r ->> 'conversation_id')::uuid;
  perform pg_temp.check(r ->> 'status' = 'active' and c = pg_temp.conv('0002', '0003'), 'B to A (A follows B) is not active: ' || r::text);
  perform pg_temp.check((select body from msg.messages where id = (r ->> 'message_id')::uuid) = 'Hello A, thanks for the follow!', 'the text was not trimmed and stored');
  -- A retry with the same client id returns the same message.
  perform pg_temp.check((pg_temp.run('0003', format('select public.app_dm_send(%L, %L, %L)::text', pg_temp.u('0002'), 'Hello A, thanks for the follow!', pg_temp.u('c001')))::jsonb ->> 'message_id') = r ->> 'message_id'
                        and (select count(*) from msg.messages) = 1, 'a retry with the same client id stored a second message');
  perform pg_temp.expect(pg_temp.run('0002', 'select (public.app_dm_state() ->> ''unread'')'), '^1$', 'A''s unread total');
  perform pg_temp.expect(pg_temp.run('0002', 'select string_agg(status || ''|'' || other_username || ''|'' || unread || ''|'' || last_text, '','') from public.app_dm_inbox(''inbox'')'),
                         '^active\|dm_0003\|1\|Hello A, thanks for the follow!$', 'A''s inbox');
  perform pg_temp.expect(pg_temp.run('0002', 'select count(*)::text from public.app_dm_inbox(''requests'')'), '^0$', 'A''s requests');
  perform pg_temp.expect(pg_temp.run('0002', format('select string_agg(body || ''|'' || from_me || ''|'' || state, '','') from public.app_dm_thread(%L)', c)),
                         '^Hello A, thanks for the follow!\|false\|sent$', 'A reading the thread');
  -- Signals: to both members' own topics, private, with the conversation id only.
  perform pg_temp.check((select count(*) from realtime.sent) = 2
                        and (select array_agg(topic order by topic) from realtime.sent) = array['dm:' || pg_temp.u('0002'), 'dm:' || pg_temp.u('0003')]
                        and not exists (select 1 from realtime.sent where payload <> jsonb_build_object('conversation_id', c) or event <> 'dm' or not private),
                        'the real-time signals are not content-free private signals to both members');
  -- Real-time catch-up: only what is newer than the last message seen.
  perform pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0003'), 'Hi B!'));
  perform pg_temp.expect(pg_temp.run('0003', format('select string_agg(body, '','') from public.app_dm_thread(%L, %L)', c, (select created_at from msg.messages where id = (r ->> 'message_id')::uuid))),
                         '^Hi B!$', 'B catching up after the last message seen');
  perform pg_temp.run('0002', format('select public.app_dm_mark_read(%L)::text', c));
  perform pg_temp.expect(pg_temp.run('0002', 'select (public.app_dm_state() ->> ''unread'')'), '^0$', 'A''s unread after reading');
  -- Listening: only one's own topic.
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_can_listen(%L)::text', 'dm:' || pg_temp.u('0002'))), '^true$', 'A listening to their own topic');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_can_listen(%L)::text', 'dm:' || pg_temp.u('0003'))), '^false$', 'A listening to B''s topic');
  raise notice 'PASS: direct messages: a member the recipient follows reaches their inbox at once; retries are safe; unread and catch-up work; signals carry only the conversation id to each member''s own topic';
end $$;

-- ===========================================================================
-- 3. Requests: C (not followed by A) asks; one at a time; no link first; decline is silent.
do $$
declare
  r jsonb;
  c uuid;
begin
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'See https://example.com')), 'links_not_allowed', 'a link in a first request');
  r := pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Hi A, love your posts'))::jsonb;
  c := (r ->> 'conversation_id')::uuid;
  perform pg_temp.check(r ->> 'status' = 'request', 'C to A is not a request');
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Hello?')), 'request_pending', 'a second message before an answer');
  perform pg_temp.expect(pg_temp.run('0002', 'select string_agg(other_username || ''|'' || last_text, '','') from public.app_dm_inbox(''requests'')'), '^dm_0004\|Hi A, love your posts$', 'A''s requests');
  perform pg_temp.expect(pg_temp.run('0002', 'select (public.app_dm_state() ->> ''requests'')'), '^1$', 'A''s request count');
  perform pg_temp.expect(pg_temp.run('0002', 'select count(*)::text from public.app_dm_inbox(''inbox'') where other_username = ''dm_0004'''), '^0$', 'a request in A''s inbox');
  perform pg_temp.expect(pg_temp.run('0004', 'select string_agg(status || ''|'' || requested_by_me, '','') from public.app_dm_inbox(''inbox'')'), '^request\|true$', 'C seeing their own request');
  -- Decline: silent. C still sees a request and still cannot send.
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_decline(%L)::text', c)), 'not_found', 'the sender declining their own request');
  perform pg_temp.run('0002', format('select public.app_dm_decline(%L)::text', c));
  perform pg_temp.check((select status from msg.conversations where id = c) = 'declined', 'the decline was not recorded');
  perform pg_temp.expect(pg_temp.run('0004', 'select string_agg(status, '','') from public.app_dm_inbox(''inbox'')'), '^request$', 'C learning of the decline');
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Please?')), 'request_pending', 'C sending after a decline');
  perform pg_temp.expect(pg_temp.run('0002', 'select count(*)::text from public.app_dm_inbox(''requests'')'), '^0$', 'a declined request still waiting for A');
  -- A replying later opens it both ways.
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0004'), 'Thanks C!')), '"status": "active"', 'A replying after declining');
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Yay')), '"status": "active"', 'C after A replied');
  -- D asks; A accepts.
  r := pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Hello from D'))::jsonb;
  perform pg_temp.run('0002', format('select public.app_dm_accept(%L)::text', (r ->> 'conversation_id')));
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Thanks for accepting')), '"status": "active"', 'D after A accepted');
  raise notice 'PASS: direct messages: others arrive as one request at a time with no link; accept or reply opens it both ways; decline is silent to the sender';
end $$;

-- No points, unrewarded entries or analytics from sending, requests, accepting, declining or reading.
select pg_temp.check((select ledger from baseline) = (select count(*) from sim.points_ledger)
                     and (select events from baseline) = (select count(*) from analytics.events)
                     and (select unrewarded from baseline) = (select count(*) from sim.unrewarded), 'messaging changed points or analytics');

-- ===========================================================================
-- 4. A third member can read, list or change nothing of A and B's conversation, and nobody reaches the tables.
do $$
declare
  c uuid := pg_temp.conv('0002', '0003');
  m uuid := (select id from msg.messages where conversation_id = pg_temp.conv('0002', '0003') and sender_id = pg_temp.u('0003') limit 1);
  before text := (select string_agg(id::text || coalesce(body, '-') || coalesce(unsent_at::text, '-'), ',' order by id) from msg.messages);
begin
  perform pg_temp.expect(pg_temp.run('0005', format('select count(*)::text from public.app_dm_thread(%L)', c)), 'not_found', 'D reading A and B''s thread');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_mark_read(%L)::text', c)), 'not_found', 'D marking it read');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_mute(%L, true)::text', c)), 'not_found', 'D muting it');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_accept(%L)::text', c)), 'not_found', 'D accepting it');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_clear(%L)::text', c)), 'not_found', 'D clearing it');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_unsend(%L)::text', m)), 'not_found', 'D unsending B''s message');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_unsend(%L)::text', m)), 'not_found', 'A unsending B''s message');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_delete_for_me(%L)::text', m)), 'not_found', 'D deleting it for themselves');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_report(%L, ''spam'')::text', m)), 'not_found', 'D reporting it');
  perform pg_temp.expect(pg_temp.run('0005', 'select count(*)::text from public.app_dm_inbox(''inbox'') where other_username = ''dm_0003'''), '^0$', 'D listing it');
  perform pg_temp.expect(pg_temp.run('0005', 'select count(*)::text from msg.messages'), 'permission denied', 'a member reading the messages table');
  perform pg_temp.expect(pg_temp.run('0005', 'select count(*)::text from msg.conversations'), 'permission denied', 'a member reading the conversations table');
  perform pg_temp.expect(pg_temp.run('0005', 'select msg.purge_expired()::text'), 'permission denied', 'a member running the purge');
  perform pg_temp.expect(pg_temp.run('0005', format('select msg.member_export(%L)::text', pg_temp.u('0002'))), 'permission denied', 'a member exporting another''s messages');
  perform pg_temp.check((select string_agg(id::text || coalesce(body, '-') || coalesce(unsent_at::text, '-'), ',' order by id) from msg.messages) = before, 'a refused call changed a message');
  raise notice 'PASS: direct messages: a third member cannot read, list, change or report another pair''s messages, and no member reaches the tables or helpers';
end $$;

-- ===========================================================================
-- 5. Blocks end messaging both ways and hide the conversation; unblocking shows it again.
do $$
declare
  c uuid := pg_temp.conv('0002', '0003');
begin
  perform pg_temp.run('0002', format('select public.app_block(%L)::text', pg_temp.u('0003')));
  perform pg_temp.expect(pg_temp.run('0003', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'still there?')), 'not_found', 'B messaging A after A blocked B');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0003'), 'bye')), 'not_found', 'A messaging B after blocking');
  perform pg_temp.expect(pg_temp.run('0002', format('select count(*)::text from public.app_dm_thread(%L)', c)), 'not_found', 'A reading the blocked conversation');
  perform pg_temp.expect(pg_temp.run('0003', format('select count(*)::text from public.app_dm_thread(%L)', c)), 'not_found', 'B reading the blocked conversation');
  perform pg_temp.expect(pg_temp.run('0002', 'select count(*)::text from public.app_dm_inbox() where other_id = ''' || pg_temp.u('0003') || ''''), '^0$', 'the blocked conversation in A''s inbox');
  perform pg_temp.expect(pg_temp.run('0003', 'select count(*)::text from public.app_dm_inbox() where other_id = ''' || pg_temp.u('0002') || ''''), '^0$', 'the blocked conversation in B''s inbox');
  perform pg_temp.run('0002', format('select public.app_unblock(%L)::text', pg_temp.u('0003')));
  perform pg_temp.expect(pg_temp.run('0002', format('select count(*)::text from public.app_dm_thread(%L)', c)), '^2$', 'A reading it after unblocking');
  -- The block ended A's follow of B, so B's next message would be a request; the open conversation stays open.
  perform pg_temp.expect(pg_temp.run('0003', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'Hello again')), '"status": "active"', 'B in the open conversation after the unblock');
  raise notice 'PASS: direct messages: a block stops messages both ways and hides the conversation for both; unblocking shows it again';
end $$;

-- ===========================================================================
-- 6. Unsend within 15 minutes (for both); delete for me (only me); clear.
do $$
declare
  c uuid := pg_temp.conv('0002', '0003');
  m uuid := (select id from msg.messages where conversation_id = pg_temp.conv('0002', '0003') and body = 'Hello again');
  old uuid := (select id from msg.messages where conversation_id = pg_temp.conv('0002', '0003') and body = 'Hi B!');
begin
  perform pg_temp.run('0003', format('select public.app_dm_unsend(%L)::text', m));
  perform pg_temp.check((select body is null and unsent_at is not null from msg.messages where id = m), 'unsend did not erase the text');
  perform pg_temp.expect(pg_temp.run('0002', format('select string_agg(state || ''|'' || coalesce(body, ''-''), '','') from public.app_dm_thread(%L) where id = %L', c, m)), '^unsent\|-$', 'A seeing the unsent message');
  update msg.messages set created_at = created_at - interval '16 minutes' where id = old;
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_unsend(%L)::text', old)), 'too_late', 'unsending after 15 minutes');
  -- Delete for me.
  perform pg_temp.run('0002', format('select public.app_dm_delete_for_me(%L)::text', old));
  perform pg_temp.expect(pg_temp.run('0002', format('select count(*)::text from public.app_dm_thread(%L) where id = %L', c, old)), '^0$', 'A still seeing a message A deleted');
  perform pg_temp.expect(pg_temp.run('0003', format('select count(*)::text from public.app_dm_thread(%L) where id = %L', c, old)), '^1$', 'B losing a message A deleted for themselves');
  -- Clear the whole conversation for A only.
  perform pg_temp.run('0002', format('select public.app_dm_clear(%L)::text', c));
  perform pg_temp.expect(pg_temp.run('0002', format('select count(*)::text from public.app_dm_thread(%L)', c)), '^0$', 'A''s cleared conversation');
  perform pg_temp.expect(pg_temp.run('0003', format('select count(*)::text from public.app_dm_thread(%L)', c)), '^[1-9]', 'B''s view after A cleared');
  raise notice 'PASS: direct messages: unsend removes the text for both within 15 minutes; delete for me and clear change only the caller''s view';
end $$;

-- ===========================================================================
-- 7. "Who can message me", standing and limits.
do $$
declare
  i integer;
begin
  perform pg_temp.run('0006', 'select public.app_dm_set_who(''no_one'')::text');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0006'), 'hi E')), 'not_accepting', 'messaging someone who accepts no one');
  perform pg_temp.run('0006', 'select public.app_dm_set_who(''following'')::text');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0006'), 'hi E')), 'not_accepting', 'a request to someone who accepts only people they follow');
  insert into social.follows (follower_id, creator_id) values (pg_temp.u('0006'), pg_temp.u('0005'));
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0006'), 'hi E')), '"status": "active"', 'someone E follows');
  perform pg_temp.expect(pg_temp.run('0006', 'select public.app_dm_set_who(''anyone'')::text'), 'invalid_request', 'an unknown setting');
  -- Restricted: no new requests, but open conversations continue.
  insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('0007'), 'restriction', 'spam', now() + interval '3 days');
  perform pg_temp.expect(pg_temp.run('0007', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'hi')), 'restricted', 'a restricted member starting a request');
  insert into social.follows (follower_id, creator_id) values (pg_temp.u('0002'), pg_temp.u('0007'));
  perform pg_temp.expect(pg_temp.run('0007', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'hi A')), '"status": "active"', 'a restricted member messaging someone who follows them');
  -- Suspended: can read, cannot send, and cannot be reached.
  perform pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0008'), 'hi S'));
  insert into ops.enforcements (member_id, level, reason) values (pg_temp.u('0008'), 'suspension', 'spam');
  perform pg_temp.expect(pg_temp.run('0008', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'hi')), 'suspended', 'a suspended member sending');
  perform pg_temp.expect(pg_temp.run('0008', format('select count(*)::text from public.app_dm_thread(%L)', pg_temp.conv('0002', '0008'))), '^1$', 'a suspended member reading');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0008'), 'still?')), 'not_found', 'messaging a suspended member');
  -- A new account: no links at all, 3 requests a day.
  perform pg_temp.expect(pg_temp.run('0009', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0011'), 'look at www.example.org')), 'links_not_allowed', 'a link from a new account');
  for i in 11..13 loop
    perform pg_temp.expect(pg_temp.run('0009', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('00' || i), 'hello')), '"status": "request"', 'a new account''s request ' || i);
  end loop;
  perform pg_temp.expect(pg_temp.run('0009', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0014'), 'hello')), 'rate_limited', 'a new account''s fourth request in a day');
  -- Five declines in 7 days: no requests for a week.
  for i in 11..15 loop
    perform pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('00' || i), 'hello from C'));
    perform pg_temp.run('00' || i, format('select public.app_dm_decline(%L)::text', pg_temp.conv('0004', '00' || i)));
  end loop;
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0005'), 'hello D')), 'rate_limited', 'requests after five declines');
  -- 30 a minute.
  insert into msg.messages (conversation_id, sender_id, body)
  select pg_temp.conv('0005', '0006'), pg_temp.u('0005'), 'burst ' || g
  from generate_series(1, 29 - (select count(*) from msg.messages where sender_id = pg_temp.u('0005') and created_at > now() - interval '1 minute')::integer) g;
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0006'), 'the 30th')), '"status": "active"', 'the 30th message in a minute');
  perform pg_temp.expect(pg_temp.run('0005', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0006'), 'the 31st')), 'rate_limited', 'the 31st message in a minute');
  -- Text rules.
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0004'), '   ')), 'empty', 'an empty message');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0004'), repeat('x', 2001))), 'too_long', 'over 2,000 characters');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0004'), 'bell' || chr(7))), 'invalid_text', 'a control character');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0004'), 'two' || chr(10) || 'lines')), '"status": "active"', 'a new line');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0002'), 'me')), 'invalid_request', 'messaging oneself');
  raise notice 'PASS: direct messages: the setting, restriction, suspension, new-account, decline and per-minute limits, and the text rules hold';
end $$;

-- ===========================================================================
-- 8. Reports: the existing queue, no text in the report row, context for the moderator, every opening logged, removal, purge.
do $$
declare
  c uuid := pg_temp.conv('0002', '0004');
  m uuid := (select id from msg.messages where conversation_id = pg_temp.conv('0002', '0004') and body = 'Yay');
  rep uuid;
  ctx jsonb;
  before text;
begin
  perform pg_temp.expect(pg_temp.run('0004', format('select public.app_dm_report(%L, ''spam'')::text', m)), 'not_found', 'reporting one''s own message');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_report(%L, ''nonsense'')::text', m)), 'invalid_reason', 'an unknown reason');
  perform pg_temp.run('0002', format('select public.app_dm_report(%L, ''harassment'', ''keeps messaging'')::text', m));
  select id into rep from ops.content_reports where target_type = 'message' and target_id = m;
  perform pg_temp.check(rep is not null and (select reporter_id = pg_temp.u('0002') and target_owner_id = pg_temp.u('0004') and status = 'open' and snapshot::text !~ 'Yay'
                                             from ops.content_reports where id = rep), 'the report row is wrong or holds the message text');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_report(%L, ''spam'')::text', m)), 'already_reported', 'a second open report');
  ctx := (select messages from msg.report_context where report_id = rep);
  perform pg_temp.check(jsonb_array_length(ctx) between 2 and 11 and (ctx -> -1 ->> 'reported')::boolean and ctx -> -1 ->> 'text' = 'Yay'
                        and ctx -> -1 ->> 'from' = 'dm_0004', 'the context is not the message and the ones before it: ' || ctx::text);
  -- Non-moderators cannot open it; the moderator's opening is logged each time.
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_mod_message_report(%L)::text', rep)), 'not_moderator', 'a member opening a message report');
  perform pg_temp.expect(pg_temp.run('0010', format('select (public.app_mod_message_report(%L) -> ''context'' -> -1 ->> ''text'')', rep)), '^Yay$', 'the moderator opening the report');
  perform pg_temp.run('0010', format('select public.app_mod_message_report(%L)::text', rep));
  perform pg_temp.check((select count(*) from ops.moderation_actions where action = 'viewed_message_report' and report_id = rep and actor_id = pg_temp.u('0010')) = 2,
                        'each opening is not logged');
  -- The queue lists it; the existing hide refuses it, changing nothing.
  perform pg_temp.expect(pg_temp.run('0010', 'select count(*)::text from public.app_mod_queue(''open'') q where q.target_type = ''message'''), '^1$', 'the report in the moderation queue');
  before := (select status || coalesce(body, '-') from ops.content_reports r, msg.messages x where r.id = rep and x.id = m);
  perform pg_temp.expect(pg_temp.run('0010', format('select public.app_mod_hide(%L)::text', rep)), '^ERR:', 'the post and profile hide on a message report');
  perform pg_temp.check((select status || coalesce(body, '-') from ops.content_reports r, msg.messages x where r.id = rep and x.id = m) = before, 'the refused hide changed something');
  -- Removal: a placeholder for both; reports resolved; logged.
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_mod_remove_message(%L)::text', rep)), 'not_moderator', 'a member removing a message');
  perform pg_temp.run('0010', format('select public.app_mod_remove_message(%L, ''harassment'')::text', rep));
  perform pg_temp.check((select body is null and removed_at is not null from msg.messages where id = m)
                        and (select status = 'hidden' from ops.content_reports where id = rep)
                        and exists (select 1 from ops.moderation_actions where action = 'hide' and target_type = 'message' and target_id = m),
                        'the removal is incomplete');
  perform pg_temp.expect(pg_temp.run('0004', format('select state from public.app_dm_thread(%L) where id = %L', c, m)), '^removed$', 'the sender seeing the removal');
  perform pg_temp.expect(pg_temp.run('0010', format('select public.app_mod_remove_message(%L)::text', rep)), 'not_live', 'removing twice');
  -- The 90-day purge erases the context with the report's data, unless on hold.
  perform pg_temp.check((select data_purged_at is null from ops.content_reports where id = rep), 'purged too early');
  update ops.content_reports set resolved_at = now() - interval '91 days' where id = rep;
  perform ops.purge_expired_report_data();
  perform pg_temp.check(not exists (select 1 from msg.report_context where report_id = rep), 'the context outlived the report''s data');
  raise notice 'PASS: direct messages: a received message is reported into the existing queue with no text in the report row; only moderators open its context and each opening is logged; removal leaves a placeholder; the 90-day purge erases the context';
end $$;

-- A held report keeps its context.
do $$
declare
  m uuid := (select id from msg.messages where conversation_id = pg_temp.conv('0002', '0004') and body = 'Thanks C!');
  rep uuid;
begin
  perform pg_temp.run('0004', format('select public.app_dm_report(%L, ''spam'')::text', m));
  select id into rep from ops.content_reports where target_type = 'message' and target_id = m;
  perform ops.set_report_hold(rep, true, 'dm-test', 'legal hold test');
  perform pg_temp.run('0010', format('select public.app_mod_dismiss(%L)::text', rep));
  update ops.content_reports set resolved_at = now() - interval '91 days' where id = rep;
  perform ops.purge_expired_report_data();
  perform pg_temp.check(exists (select 1 from msg.report_context where report_id = rep), 'a held report lost its context');
  raise notice 'PASS: direct messages: dismissing works as for any report, and a report on legal hold keeps its context';
end $$;

-- ===========================================================================
-- 9. Privacy access request: the member's own conversations, others by username only.
do $$
declare
  e jsonb := msg.member_export(pg_temp.u('0002'));
begin
  perform pg_temp.check(jsonb_array_length(e -> 'conversations') >= 4 and e::text ~ 'dm_0003' and e::text ~ 'Thanks C!'
                        and e::text !~ ('' || pg_temp.u('0003')) and e::text !~ 'dm-0003@', 'the export is incomplete or names members by id or email: ' || left(e::text, 300));
  raise notice 'PASS: direct messages: the access-request export holds the member''s conversations with others by username only';
end $$;

-- ===========================================================================
-- 10. Retention: expired and declined requests after 30 days; messages both deleted.
do $$
declare
  r jsonb;
begin
  update msg.conversations set created_at = now() - interval '31 days' where id = pg_temp.conv('0009', '0011');
  update msg.conversations set declined_at = now() - interval '31 days' where id = pg_temp.conv('0004', '0012');
  insert into msg.hidden_messages (member_id, message_id)
  select p.member_id, m.id from msg.messages m join msg.participants p on p.conversation_id = m.conversation_id
  where m.conversation_id = pg_temp.conv('0005', '0006') and m.body like 'burst %';
  r := msg.purge_expired();
  perform pg_temp.check(pg_temp.conv('0009', '0011') is null and pg_temp.conv('0004', '0012') is null and pg_temp.conv('0009', '0012') is not null
                        and not exists (select 1 from msg.messages where body like 'burst %')
                        and exists (select 1 from msg.messages where conversation_id = pg_temp.conv('0005', '0006')), 'the purge: ' || r::text);
  raise notice 'PASS: direct messages: unanswered and declined requests go after 30 days, and messages both members deleted are erased';
end $$;

-- ===========================================================================
-- 11. Account deletion: the member's messages go with the account; the other keeps theirs, from a deleted account.
do $$
declare
  c uuid := pg_temp.conv('0002', '0004');
  n_c integer := (select count(*) from msg.messages where sender_id = pg_temp.u('0004'));
begin
  perform pg_temp.check(n_c > 0, 'C has no messages to delete');
  set local role supabase_auth_admin;
  delete from auth.users where id = pg_temp.u('0004');
  reset role;
  perform pg_temp.check(not exists (select 1 from msg.messages where sender_id = pg_temp.u('0004'))
                        and not exists (select 1 from msg.participants where member_id = pg_temp.u('0004'))
                        and exists (select 1 from ops.deletion_register where kind = 'account' and target_id = pg_temp.u('0004')),
                        'C''s messages or participation survived the deletion, or no register row');
  perform pg_temp.expect(pg_temp.run('0002', format('select string_agg(coalesce(other_username, ''Deleted account'') || ''|'' || status, '','') from public.app_dm_inbox() where conversation_id = %L', c)),
                         '^Deleted account\|active$', 'A''s conversation with a deleted account');
  perform pg_temp.expect(pg_temp.run('0002', format('select bool_and(from_me)::text from public.app_dm_thread(%L)', c)), '^true$', 'A keeping only their own messages');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0004'), 'hello?')), 'not_found', 'messaging a deleted account');
  raise notice 'PASS: direct messages: deleting an account removes its messages and participation (register row written); the other member sees a deleted account';
end $$;

-- ===========================================================================
-- 12. Exclusions (points and analytics checked after section 3): no signal content, no message analytics; switching off refuses again.
do $$
begin
  perform pg_temp.check(not exists (select 1 from analytics.events where name ~ '(message|dm_)'), 'an analytics event about messages');
  perform pg_temp.check(not exists (select 1 from realtime.sent where payload ?| array['body', 'text', 'message', 'sender_id']), 'a signal carried content');
end $$;
select pg_temp.run('0001', 'select public.app_founder_set_switch(''direct_messages'', false, ''dm behaviour test done'')::text');
do $$
begin
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_send(%L, %L)::text', pg_temp.u('0003'), 'hi')), 'not_available', 'sending after switching off');
  perform pg_temp.expect(pg_temp.run('0002', 'select public.app_dm_state()::text'), '^\{"enabled": false\}$', 'the state after switching off');
  perform pg_temp.expect(pg_temp.run('0002', format('select public.app_dm_can_listen(%L)::text', 'dm:' || pg_temp.u('0002'))), '^false$', 'listening after switching off');
  raise notice 'PASS: direct messages: no points, unrewarded entries or analytics from a messaging journey, no content in any signal; switching off refuses again';
end $$;

drop schema realtime cascade;
