-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package D (20270127200000): enhanced conversations.
--   1. Off by default: no write works, the conversation reads as before (comments made the old way), members reach
--      no conversation table.
--   2. Threads and direct replies: a reply names its parent and thread; idempotent per request id; a reply only to a
--      live comment on the same post; the old comment function still works beside it.
--   3. Follow, mute and unread replies: default following on one's own post and where one commented; follow, mute and
--      none; unread counts only others' comments since the last read; marking read clears it; the member's
--      conversations list.
--   4. Pinned comments and creator moderation: only the creator pins (one first comment, replacing) and hides (not
--      their own; a hidden thread is hidden from everyone but the creator and the hidden comment's author; no reply to
--      it; hiding unpins; showing again restores); a blocked member sees nothing.
--   5. Sharing a comment as a take: a Package C reaction to the comment's post with its attribution, quoting the
--      comment and crediting its author; idempotent; one take per member per post; hidden and deleted comments are
--      never shown on the card. Nothing live changes.
--
--   F 01 founder   A 02 post creator   R 03 replier   C 04 commenter   B 05 a member A blocks   X 06 viewer
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a88000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: pkgd: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000000' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
-- A comment as member m on post p (a reply when parent is given), with request id rq.
create function pg_temp.cm(m text, p uuid, body text, rq text, parent uuid default null) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid, %L::uuid))', p, body, pg_temp.rq(rq), parent));
$$;
create function pg_temp.conv(m text, p uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select public.app_conversation(%L::uuid)', p));
$$;
create function pg_temp.ids_of(c jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e ->> 'id')::uuid order by (e ->> 'created_at'), e ->> 'id'), '{}') from jsonb_array_elements(c -> 'comments') e;
$$;
create function pg_temp.call(m text, sql text, variadic a text[]) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format(sql, variadic a));
$$;
-- A stored video of member m's own (v8.3, 20270131970000: a take, a shared comment included, is a video).
create function pg_temp.clip(m text) returns uuid language plpgsql as $$
declare r jsonb; v uuid;
begin
  r := pg_temp.q(m, 'select to_jsonb(b.upload_id) from public.app_video_upload_begin(2000000, 20000, ''post'') b');
  perform pg_temp.ok(pg_temp.err(r) is null, 'upload by ' || m || ': ' || r::text);
  v := (r #>> '{}')::uuid;
  set local role service_role;
  perform public.svc_video_upload_stored(v, 2000000, 1280, 720, 20000, 'avc1');
  reset role;
  return v;
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'pkgd-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'pkgd_' || right(id::text, 2), display_name = 'Package D ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a88000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('pkgd-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'pkgd-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pkgd-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'pkgd test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'pkgd test: none required');

create temp table live_before as
select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
       (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;

\o
do $$
declare r jsonb; a1 uuid; a2 uuid; o1 uuid; c1 uuid; r1 uuid; r2 uuid; c2 uuid; r3 uuid; ca uuid; t1 uuid; e jsonb;
begin
  r := pg_temp.q('02', $q$select to_jsonb(public.app_create_post('A post to talk about', '00000000-0000-4000-9000-00000000d001'::uuid))$q$);
  perform pg_temp.ok(pg_temp.err(r) is null, 'A posts: ' || r::text);
  a1 := (r #>> '{}')::uuid;
  r := pg_temp.q('02', $q$select to_jsonb(public.app_create_post('A second post', '00000000-0000-4000-9000-00000000d002'::uuid))$q$);
  a2 := (r #>> '{}')::uuid;

  -- 1. Off by default.
  perform pg_temp.ok(not ops.feature_on('conversations'), 'conversations starts off');
  perform pg_temp.ok((pg_temp.q('03', 'select public.app_features()') ->> 'conversations')::boolean = false, 'app_features says conversations is off');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('04', a1, 'Hello', '01')) = 'not_available', 'no conversation comment while off');
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_add_comment(%L::uuid, %L, %L::uuid))', a1, 'The first comment', pg_temp.rq('02')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the old comment function works while off: ' || r::text);
  o1 := (r #>> '{}')::uuid;
  perform pg_temp.ok(pg_temp.err(pg_temp.call('06', 'select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', a1::text, 'following')) = 'not_available', 'no follow while off');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('06', 'select to_jsonb(public.app_mark_conversation_read(%L::uuid))', a1::text)) = 'not_available', 'no read mark while off');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_pin_comment(%L::uuid, true))', o1::text)) = 'not_available', 'no pin while off');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_hide_comment(%L::uuid, true))', o1::text)) = 'not_available', 'no hide while off');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', o1::text, 'Quote', pg_temp.rq('03')::text)) = 'not_available', 'no share while off');
  r := pg_temp.conv('06', a1);
  perform pg_temp.ok(r ->> 'enabled' = 'false' and pg_temp.ids_of(r) = array[o1] and r -> 'comments' -> 0 ->> 'parent_id' is null, 'the conversation reads as before: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.comment_replies')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.conversation_prefs')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.conversation_reads')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.comment_pins')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.comment_moderation')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.comment_shares')) is not null, 'members reach no conversation table');
  perform pg_temp.ok((select count(*) from social.comment_replies) + (select count(*) from social.conversation_prefs) + (select count(*) from social.conversation_reads) = 0,
                     'nothing was written while off');
  raise notice 'PASS: pkgd: off by default (no write; the conversation reads as before); conversation tables closed';

  -- 2. Threads and direct replies.
  update ops.feature_switches set enabled = true where feature = 'conversations';
  r := pg_temp.cm('04', a1, 'A thread starts', '04');
  perform pg_temp.ok(pg_temp.err(r) is null, 'C comments: ' || r::text);
  c1 := (r #>> '{}')::uuid;
  r := pg_temp.cm('03', a1, 'R answers C', '05', c1);
  perform pg_temp.ok(pg_temp.err(r) is null, 'R replies: ' || r::text);
  r1 := (r #>> '{}')::uuid;
  r := pg_temp.cm('04', a1, 'C answers R', '06', r1);
  r2 := (r #>> '{}')::uuid;
  perform pg_temp.ok((select parent_id = c1 and root_id = c1 from social.comment_replies where comment_id = r1)
                     and (select parent_id = r1 and root_id = c1 from social.comment_replies where comment_id = r2), 'replies keep their parent and thread');
  perform pg_temp.ok(pg_temp.cm('03', a1, 'R answers C', '05', c1) #>> '{}' = r1::text, 'the same request returns the same reply');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('03', a1, 'R answers C', '05', r2)) = 'request_reused', 'a request id is not reused for another parent');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('03', a1, 'R answers C', '05')) = 'request_reused', 'a reply''s request id is not reused at the top');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('03', a2, 'Wrong post', '07', c1)) = 'not_found', 'a reply only to a comment on the same post');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('03', a1, 'Nothing', '08', gen_random_uuid())) = 'not_found', 'a reply to an unknown comment is not found');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('03', a1, '', '09', c1)) is not null and not exists (select 1 from social.comments where client_request_id = pg_temp.rq('09')),
                     'an empty reply is refused (the comment rules)');
  r := pg_temp.q('06', pg_catalog.format('select to_jsonb(public.app_add_comment(%L::uuid, %L, %L::uuid))', a1, 'X joins in', pg_temp.rq('10')));
  c2 := (r #>> '{}')::uuid;
  r := pg_temp.conv('05', a1);
  perform pg_temp.ok(r ->> 'enabled' = 'true' and pg_temp.ids_of(r) @> array[o1, c1, r1, r2, c2] and cardinality(pg_temp.ids_of(r)) = 5, 'every comment is listed: ' || r::text);
  select x into e from jsonb_array_elements(r -> 'comments') x where x ->> 'id' = r2::text;
  perform pg_temp.ok(e ->> 'parent_id' = r1::text and e ->> 'root_id' = c1::text and e -> 'reply_to' ->> 'username' = 'pkgd_03'
                     and e -> 'author' ->> 'username' = 'pkgd_04' and e ->> 'is_mine' = 'false', 'a reply names who it answers: ' || e::text);
  raise notice 'PASS: pkgd: threads and direct replies keep parent and thread; idempotent per request; same post only; the comment rules apply; the old function still works';

  -- 3. Follow, mute and unread replies. The transaction's clock stands still, so the past is set by hand.
  perform pg_temp.ok(pg_temp.conv('02', a1) ->> 'state' = 'following' and pg_temp.conv('04', a1) ->> 'state' = 'following'
                     and pg_temp.conv('06', a1) ->> 'state' = 'following' and pg_temp.conv('05', a1) ->> 'state' = 'none',
                     'by default: the creator and commenters follow, others do not');
  update social.posts set created_at = now() - interval '1 hour' where id = a1;
  update social.comments set created_at = now() - interval '30 minutes' where post_id = a1;
  update social.conversation_reads set read_at = now() - interval '30 minutes' where post_id = a1;
  r := pg_temp.cm('03', a1, 'R comes back', '11', c1);
  r3 := (r #>> '{}')::uuid;
  update social.comments set created_at = now() + interval '1 minute' where id = r3;
  perform pg_temp.ok((pg_temp.conv('02', a1) ->> 'unread')::integer = 6, 'the creator: every comment by others is unread: ' || (pg_temp.conv('02', a1) ->> 'unread'));
  perform pg_temp.ok((pg_temp.conv('04', a1) ->> 'unread')::integer = 1, 'C: only what came after C last read');
  perform pg_temp.ok((pg_temp.conv('03', a1) ->> 'unread')::integer = 0, 'R: one''s own replies are never unread');
  perform pg_temp.ok((pg_temp.conv('05', a1) ->> 'unread')::integer = 0, 'B: nothing unread without following');
  perform pg_temp.ok(pg_temp.call('05', 'select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', a1::text, 'following') #>> '{}' = 'following'
                     and pg_temp.conv('05', a1) ->> 'state' = 'following' and (pg_temp.conv('05', a1) ->> 'unread')::integer = 1, 'B follows: what comes after counts');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('06', 'select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', a1::text, 'muted')) is null
                     and pg_temp.conv('06', a1) ->> 'state' = 'muted' and (pg_temp.conv('06', a1) ->> 'unread')::integer = 0, 'X mutes: nothing unread');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('06', 'select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', a1::text, 'loud')) = 'invalid_request', 'an unknown state is refused');
  r := pg_temp.q('02', 'select public.app_my_conversations()');
  perform pg_temp.ok(jsonb_array_length(r) = 1 and r -> 0 ->> 'post_id' = a1::text and (r -> 0 ->> 'unread')::integer = 6
                     and r -> 0 -> 'author' ->> 'username' = 'pkgd_02', 'the creator''s conversations: ' || r::text);
  perform pg_temp.ok(pg_temp.q('06', 'select public.app_my_conversations()') = '[]'::jsonb, 'a muted conversation is not listed');
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_my_conversations()') -> 0 ->> 'post_id' = a1::text, 'a commenter''s conversations');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_my_conversations(51)')) = 'invalid_request', 'at most 50');
  update social.comments set created_at = now() where id = r3;
  perform pg_temp.ok((pg_temp.conv('02', a1) ->> 'unread')::integer = 6, 'still unread before reading');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_mark_conversation_read(%L::uuid))', a1::text)) is null
                     and (pg_temp.conv('02', a1) ->> 'unread')::integer = 0 and pg_temp.conv('02', a1) ->> 'read_at' is not null, 'reading clears unread');
  perform pg_temp.ok(pg_temp.call('05', 'select to_jsonb(public.app_set_conversation_state(%L::uuid, %L))', a1::text, 'none') #>> '{}' = 'none'
                     and pg_temp.conv('05', a1) ->> 'state' = 'none', 'B leaves the conversation');
  raise notice 'PASS: pkgd: follow, mute and none; default following for the creator and commenters; unread counts others'' comments since the last read and clears on reading; the member''s conversations list';

  -- 4. Pinned comments and creator moderation.
  perform pg_temp.ok(pg_temp.err(pg_temp.call('04', 'select to_jsonb(public.app_pin_comment(%L::uuid, true))', c1::text)) = 'not_allowed', 'only the creator pins');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_pin_comment(%L::uuid, true))', c1::text)) is null
                     and pg_temp.conv('06', a1) ->> 'pinned_id' = c1::text, 'the creator pins a comment');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_pin_comment(%L::uuid, true))', r1::text)) = 'invalid_request', 'a reply is not pinned');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_pin_comment(%L::uuid, true))', c2::text)) is null
                     and pg_temp.conv('06', a1) ->> 'pinned_id' = c2::text and (select count(*) from social.comment_pins where post_id = a1) = 1, 'a new pin replaces the old one');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_hide_comment(%L::uuid, true))', c1::text)) = 'not_allowed', 'only the creator hides');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_add_comment(%L::uuid, %L, %L::uuid))', a1, 'The creator speaks', pg_temp.rq('12')));
  ca := (r #>> '{}')::uuid;
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_hide_comment(%L::uuid, true))', ca::text)) = 'cannot_hide_own', 'the creator does not hide their own');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_hide_comment(%L::uuid, true))', c1::text)) is null, 'the creator hides C''s thread');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_hide_comment(%L::uuid, true))', c2::text)) is null
                     and pg_temp.conv('06', a1) ->> 'pinned_id' is null, 'hiding the pinned comment unpins it');
  r := pg_temp.conv('05', a1);
  perform pg_temp.ok(pg_temp.ids_of(r) = array[o1, ca], 'others see no hidden thread: ' || r::text);
  r := pg_temp.conv('04', a1);
  perform pg_temp.ok(pg_temp.ids_of(r) @> array[c1] and not (pg_temp.ids_of(r) && array[r1, r2, r3, c2]), 'C sees their own hidden comment, not the replies: ' || r::text);
  select x into e from jsonb_array_elements(r -> 'comments') x where x ->> 'id' = c1::text;
  perform pg_temp.ok(e ->> 'hidden' = 'true', 'and is told it is hidden');
  perform pg_temp.ok(not (pg_temp.ids_of(pg_temp.conv('03', a1)) && array[c1, r1, r3]), 'R sees nothing of the hidden thread');
  r := pg_temp.conv('02', a1);
  perform pg_temp.ok(cardinality(pg_temp.ids_of(r)) = 7 and r ->> 'is_creator' = 'true'
                     and (select bool_and((x ->> 'hidden')::boolean) from jsonb_array_elements(r -> 'comments') x where (x ->> 'id')::uuid in (c1, r1, r2, r3, c2)),
                     'the creator sees everything, hidden marked: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('06', a1, 'Into the hidden', '13', c1)) = 'not_found', 'no reply into a hidden thread');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('02', a1, 'The creator may', '14', c1)) is null, 'the creator may still reply there');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_pin_comment(%L::uuid, true))', c1::text)) = 'invalid_request', 'a hidden comment is not pinned');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_hide_comment(%L::uuid, false))', c1::text)) is null
                     and pg_temp.ids_of(pg_temp.conv('05', a1)) @> array[c1, r1, r2, r3], 'showing it again restores the thread');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('05'));
  perform pg_temp.ok(pg_temp.conv('05', a1) = 'null'::jsonb, 'a blocked member gets no conversation');
  perform pg_temp.ok(pg_temp.err(pg_temp.cm('05', a1, 'Blocked', '15')) = 'not_found', 'a blocked member cannot comment');
  raise notice 'PASS: pkgd: only the creator pins (one first comment, replacing) and hides (not their own; the thread hidden from everyone but the creator and its author; no reply into it; unpinned); showing again restores; blocks hold';

  -- 5. Sharing a comment as a take.
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', c1::text, 'Quote', pg_temp.rq('16')::text)) = 'not_available',
                     'reactions off: no share');
  update ops.feature_switches set enabled = true where feature in ('reactions', 'video_posts');
  update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', c2::text, 'Quote', pg_temp.rq('17')::text)) = 'not_found',
                     'a hidden comment is not shared');
  -- v8.3 (20270131970000): a comment shared with no video of the member's own is a written reaction, refused.
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', c1::text, 'C said it well', pg_temp.rq('18')::text)) = 'reaction_video_required'
                     and not exists (select 1 from social.comment_shares where comment_id = c1), 'a comment shared without a video is refused, nothing stored');
  r := pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', c1::text, 'C said it well', pg_temp.rq('18')::text, pg_temp.clip('03')::text);
  perform pg_temp.ok(pg_temp.err(r) is null, 'R shares C''s comment: ' || r::text);
  t1 := (r #>> '{}')::uuid;
  perform pg_temp.ok((select original_post_id = a1 and original_creator_id = pg_temp.u('02') and reactor_id = pg_temp.u('03') from social.reactions where post_id = t1)
                     and (select comment_id = c1 and comment_author_id = pg_temp.u('04') from social.comment_shares where take_post_id = t1)
                     and exists (select 1 from sim.shadow_reaction_links where reaction_post_id = t1 and original_creator_id = pg_temp.u('02')),
                     'the take reacts to the post, attributed to its creator, quoting C''s comment');
  perform pg_temp.ok(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', c1::text, 'C said it well', pg_temp.rq('18')::text) #>> '{}' = t1::text,
                     'the same request returns the same take');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', ca::text, 'C said it well', pg_temp.rq('18')::text)) = 'request_reused',
                     'a request id is not reused for another comment');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('03', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', ca::text, 'Again', pg_temp.rq('19')::text)) = 'already_reacted',
                     'one take per member per post');
  perform pg_temp.ok(pg_temp.err(pg_temp.call('02', 'select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid))', c1::text, 'Own post', pg_temp.rq('20')::text)) = 'cannot_react_own',
                     'never on one''s own post');
  r := pg_temp.call('06', 'select public.app_take_comments(array[%L::uuid, %L::uuid])', t1::text, a1::text);
  perform pg_temp.ok(r -> t1::text ->> 'state' = 'available' and r -> t1::text -> 'comment' ->> 'body' = 'A thread starts'
                     and r -> t1::text -> 'author' ->> 'username' = 'pkgd_04' and not (r ? a1::text), 'the card quotes the comment: ' || r::text);
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_hide_comment(%L::uuid, true))', c1));
  r := pg_temp.call('06', 'select public.app_take_comments(array[%L::uuid])', t1::text);
  perform pg_temp.ok(r -> t1::text ->> 'state' = 'unavailable' and r -> t1::text -> 'comment' = 'null'::jsonb, 'a hidden comment is not shown: ' || r::text);
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_hide_comment(%L::uuid, false))', c1));
  perform pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_delete_comment(%L::uuid))', c1));
  r := pg_temp.call('06', 'select public.app_take_comments(array[%L::uuid])', t1::text);
  perform pg_temp.ok(r -> t1::text ->> 'state' = 'removed' and r -> t1::text -> 'comment' = 'null'::jsonb and r -> t1::text -> 'author' ->> 'username' = 'pkgd_04',
                     'a deleted comment shows removed, its author still credited: ' || r::text);
  perform pg_temp.ok(not (pg_temp.ids_of(pg_temp.conv('06', a1)) && array[c1, r1, r2, r3]), 'a deleted first comment takes its replies off the page');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('06', 'select public.app_take_comments(array_fill(gen_random_uuid(), array[101]))')) = 'invalid_request', 'at most 100 takes');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_before),
                     'no live award, ledger or shadow entry changed');
  raise notice 'PASS: pkgd: a comment shared as a take is a reaction to its post with the post creator''s attribution, quoting the comment and crediting its author; idempotent; one per post; hidden and deleted comments never shown; nothing live changed';
end $$;
\o /dev/null

rollback;
