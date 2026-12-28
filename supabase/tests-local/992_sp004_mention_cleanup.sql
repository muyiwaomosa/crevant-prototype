-- TEST ONLY (throwaway databases). SP-PRODUCT-004A (20270128800000): recorded @mentions follow deletion, keeping
-- moderation evidence; suggestions never reveal who keeps the caller in their Clique.
--   1. A member deletes a post or a comment: its mention rows go; the author's other items and other authors' items
--      keep theirs.
--   2. A report snapshot holds them: a reported item deleted by its author keeps its rows (still out of Notifications);
--      a legal hold keeps them past retention; they go when the last kept snapshot is erased by the retention purge,
--      not before. Comments too.
--   3. Restore (the deletion register's replay): an item whose rows went is recorded again from its text, dated when
--      it was written; one whose rows were kept keeps them exactly. A blocked member is still never recorded.
--   4. Hard delete (also by cascade): rows go unless held; held rows go when the snapshot is erased.
--   5. A moderator's hide is not a deletion: rows stay through the hide, the purge and the restore.
--   6. Suggestions: the caller's own Clique first; a member who keeps the caller in their Clique ranks as any other
--      follower (or, without a follow, as any other member: only once something is typed, not connected); blocked
--      members never appear, either way.
--   7. The one-time cleanup, reapplied on stale rows: deleted and gone items lose theirs; held, hidden and live keep.
--   8. Members cannot call the new functions, and none of them reaches points, awards, ledgers or switches.
--
--   01 founder, moderator  02 A author  03 B  04 C  05 Z blocks A  06 X reporter  07 D keeps A in their Clique
--   08 E in A's Clique  09 F follows A  10 G  11 H blocked by A
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99200' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 mention cleanup: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000992' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
create function pg_temp.post(m text, body text, rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', body, pg_temp.rq(rq)));
  perform pg_temp.ok(pg_temp.err(r) is null, 'post by ' || m || ': ' || r::text);
  return (r #>> '{}')::uuid;
end $$;
create function pg_temp.comment(m text, p uuid, txt text, rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid, null))', p, txt, pg_temp.rq(rq)));
  perform pg_temp.ok(pg_temp.err(r) is null, 'comment by ' || m || ': ' || r::text);
  return (select c.id from social.comments c where c.post_id = p and c.author_id = pg_temp.u(m) and c.body = txt order by c.created_at desc limit 1);
end $$;
create function pg_temp.report(m text, kind text, item uuid) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_report(%L, %L::uuid, ''harassment''))', kind, item));
  perform pg_temp.ok(pg_temp.err(r) is null, 'report of ' || kind || ' by ' || m || ': ' || r::text);
  return (select id from ops.content_reports where target_type = kind and target_id = item and reporter_id = pg_temp.u(m) order by created_at desc limit 1);
end $$;
create function pg_temp.named(kind text, item uuid) returns text[] language sql as $$
  select coalesce(array_agg(p.username order by p.username), '{}') from social.mentions m join public.profiles p on p.id = m.mentioned_id
  where m.item_kind = kind and m.item_id = item;
$$;
create function pg_temp.mentions_of(m text) returns uuid[] language sql as $$
  select coalesce(array_agg(coalesce(e ->> 'comment_id', e ->> 'post_id')::uuid order by e ->> 'at'), '{}')
  from jsonb_array_elements(pg_temp.q(m, 'select public.app_activity(null, 50)') -> 'items') e
  where e ->> 'kind' = 'mention';
$$;
create function pg_temp.suggest(m text, query text) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select coalesce(jsonb_agg(to_jsonb(s)), ''[]'') from public.app_mention_suggestions(%L) s', query));
$$;
create function pg_temp.handles(s jsonb) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'username' order by o), '{}') from jsonb_array_elements(s) with ordinality x(e, o);
$$;
-- An expired, resolved report (as if 100 days old), ready for the retention purge.
create function pg_temp.expire(rid uuid) returns void language sql as $$
  update ops.content_reports set status = 'dismissed', resolved_at = now() - interval '100 days' where id = rid and status = 'open';
  update ops.content_reports set resolved_at = now() - interval '100 days' where id = rid;
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp4c-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n;
reset role;
update public.profiles set username = 'pkgc_' || right(id::text, 2), display_name = 'Cleanup ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99200%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4c-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4c-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp4c-test')
from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n on conflict do nothing;
-- Since 20270128900000 a member is recorded as mentioned only once they have accepted Member Privacy Notice 1.4 or
-- later. Every member here has (the rule itself is tested in 993).
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
select pg_temp.u(n), 'privacy', '1.4-interim', 'sp4c-test', now() - interval '1 day', 'in_app'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']) n;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4c test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4c test: none required');
select ops.grant_moderator(pg_temp.u('01'), 'test', 'sp4c test');
update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations', 'mentions');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('05'), pg_temp.u('02')), (pg_temp.u('02'), pg_temp.u('11'));

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

\o
do $$
declare p1 uuid; p2 uuid; p3 uuid; c1 uuid; c2 uuid; r jsonb;
begin
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.release_mentions(text, uuid)', 'execute')
                     and not has_function_privilege('authenticated', 'ops.mention_item_held(text, uuid)', 'execute')
                     and not has_function_privilege('authenticated', 'ops.mention_item_deleted(text, uuid)', 'execute')
                     and not has_function_privilege('authenticated', 'ops.mentions_follow_deletion()', 'execute')
                     and not has_function_privilege('anon', 'ops.release_mentions(text, uuid)', 'execute'),
                     'members and visitors cannot call the new functions');

  p1 := pg_temp.post('02', 'Hello @pkgc_03 and @pkgc_04', '01');
  p2 := pg_temp.post('02', 'Also @pkgc_03', '02');
  p3 := pg_temp.post('06', 'X says hi to @pkgc_03', '03');
  c1 := pg_temp.comment('02', p3, 'Replying to @pkgc_04', '04');
  c2 := pg_temp.comment('02', p3, 'And @pkgc_03 too', '05');
  insert into ids values ('p1', p1), ('p2', p2), ('p3', p3), ('c1', c1), ('c2', c2);
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgc_03', 'pkgc_04'] and pg_temp.named('comment', c1) = array['pkgc_04'],
                     'recorded as before');

  -- 1. The author deletes a post, then a comment.
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p1));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A deletes p1: ' || r::text);
  perform pg_temp.ok(pg_temp.named('post', p1) = '{}', 'a deleted post loses its mention rows: ' || pg_temp.named('post', p1)::text);
  perform pg_temp.ok(pg_temp.named('post', p2) = array['pkgc_03'] and pg_temp.named('post', p3) = array['pkgc_03']
                     and pg_temp.named('comment', c1) = array['pkgc_04'] and pg_temp.named('comment', c2) = array['pkgc_03'],
                     'the author''s other items and other authors'' items keep theirs');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_comment(%L::uuid))', c1));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A deletes c1: ' || r::text);
  perform pg_temp.ok(pg_temp.named('comment', c1) = '{}' and pg_temp.named('comment', c2) = array['pkgc_03'],
                     'a deleted comment loses its rows; the author''s other comment keeps its');
  perform pg_temp.ok(not (p1 = any (pg_temp.mentions_of('03'))) and not (c1 = any (pg_temp.mentions_of('04'))), 'and neither is in Notifications');
  raise notice 'PASS: sp004 mention cleanup: a deleted post or comment loses its mention rows; the author''s other items and others'' items keep theirs';
end $$;

do $$
declare p4 uuid; p5 uuid; c3 uuid; p3 uuid := (select id from ids where k = 'p3'); r1 uuid; r2 uuid; rc uuid; r jsonb; n integer;
begin
  -- 2. Held by a report snapshot.
  p4 := pg_temp.post('02', 'Reported @pkgc_03 @pkgc_04', '06');
  insert into ids values ('p4', p4);
  r1 := pg_temp.report('06', 'post', p4);
  r2 := pg_temp.report('03', 'post', p4);
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p4));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A deletes the reported p4: ' || r::text);
  perform pg_temp.ok(ops.mention_item_held('post', p4) and ops.mention_item_deleted('post', p4), 'p4 is held and deleted');
  perform pg_temp.ok(pg_temp.named('post', p4) = array['pkgc_03', 'pkgc_04'], 'a held deleted post keeps its rows as evidence');
  perform pg_temp.ok(not (p4 = any (pg_temp.mentions_of('03'))), 'but it is not in Notifications');

  -- A legal hold keeps one snapshot past retention; the other is erased: still held.
  perform pg_temp.expire(r1);
  perform pg_temp.expire(r2);
  perform ops.set_report_hold(r2, true, 'sp4c test', 'test hold');
  n := ops.purge_expired_report_data();
  perform pg_temp.ok(n >= 1 and (select snapshot is null from ops.content_reports where id = r1)
                     and (select snapshot is not null from ops.content_reports where id = r2), 'the purge erased one snapshot, the hold kept the other');
  perform pg_temp.ok(pg_temp.named('post', p4) = array['pkgc_03', 'pkgc_04'], 'rows stay while another kept snapshot holds them');
  perform ops.set_report_hold(r2, false, 'sp4c test', 'test hold cleared');
  perform ops.purge_expired_report_data();
  perform pg_temp.ok((select snapshot is null from ops.content_reports where id = r2), 'the last snapshot is erased');
  perform pg_temp.ok(pg_temp.named('post', p4) = '{}', 'and the rows go with it: ' || pg_temp.named('post', p4)::text);

  -- Comments: a reported comment deleted by its author keeps its rows until the snapshot is erased.
  c3 := pg_temp.comment('02', p3, 'Held @pkgc_04', '07');
  insert into ids values ('c3', c3);
  rc := pg_temp.report('06', 'comment', c3);
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_comment(%L::uuid))', c3));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A deletes the reported comment: ' || r::text);
  perform pg_temp.ok(pg_temp.named('comment', c3) = array['pkgc_04'], 'a held deleted comment keeps its rows');
  perform pg_temp.expire(rc);
  perform ops.purge_expired_report_data();
  perform pg_temp.ok(pg_temp.named('comment', c3) = '{}', 'and loses them when the snapshot is erased');

  -- A purge never releases a live item's rows: a reported live post keeps its rows after its snapshot is erased.
  p5 := pg_temp.post('02', 'Live and reported @pkgc_03', '08');
  insert into ids values ('p5', p5);
  r1 := pg_temp.report('06', 'post', p5);
  perform pg_temp.expire(r1);
  perform ops.purge_expired_report_data();
  perform pg_temp.ok(pg_temp.named('post', p5) = array['pkgc_03'], 'a live item keeps its rows when its snapshot is erased');
  raise notice 'PASS: sp004 mention cleanup: a kept report snapshot (or legal hold) holds a deleted item''s rows as evidence; the retention purge releases them with the last snapshot, never a live item''s';
end $$;

do $$
declare p1 uuid := (select id from ids where k = 'p1'); c1 uuid := (select id from ids where k = 'c1'); p6 uuid; p6_at timestamptz;
        p7 uuid; r1 uuid; before_rows text; r jsonb;
begin
  -- 3. Restore, as the deletion register's replay does.
  update social.posts set deleted_at = null, hidden_at = null where id = p1 and deleted_at is not null;
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgc_03', 'pkgc_04'], 'a restored post is recorded again: ' || pg_temp.named('post', p1)::text);
  perform pg_temp.ok((select bool_and(m.created_at = s.created_at) from social.mentions m join social.posts s on s.id = m.item_id where m.item_id = p1),
                     'dated when the post was written, so the restore alerts no one anew');
  update social.comments set deleted_at = null, hidden_at = null where id = c1 and deleted_at is not null;
  perform pg_temp.ok(pg_temp.named('comment', c1) = array['pkgc_04'], 'a restored comment is recorded again');

  -- A post naming Z (who blocks A) and H (whom A blocks): never recorded, also after a delete and restore.
  p6 := pg_temp.post('02', 'Hi @pkgc_05 @pkgc_11 @pkgc_03', '09');
  perform pg_temp.ok(pg_temp.named('post', p6) = array['pkgc_03'], 'blocked members are never recorded: ' || pg_temp.named('post', p6)::text);
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p6));
  perform pg_temp.ok(pg_temp.err(r) is null and pg_temp.named('post', p6) = '{}', 'deleted: ' || r::text);
  update social.posts set deleted_at = null where id = p6;
  perform pg_temp.ok(pg_temp.named('post', p6) = array['pkgc_03'], 'restored: still never a blocked member: ' || pg_temp.named('post', p6)::text);

  -- A held item restored keeps its rows exactly (same members, same times).
  p7 := pg_temp.post('02', 'Held then restored @pkgc_04', '10');
  r1 := pg_temp.report('06', 'post', p7);
  update social.mentions set created_at = created_at - interval '1 hour' where item_kind = 'post' and item_id = p7;
  select string_agg(mentioned_id || '@' || created_at, ',' order by mentioned_id) into before_rows from social.mentions where item_kind = 'post' and item_id = p7;
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p7));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A deletes p7: ' || r::text);
  update social.posts set deleted_at = null where id = p7;
  perform pg_temp.ok((select string_agg(mentioned_id || '@' || created_at, ',' order by mentioned_id) from social.mentions where item_kind = 'post' and item_id = p7) = before_rows,
                     'a held item restored keeps its rows exactly');
  raise notice 'PASS: sp004 mention cleanup: a restored item is recorded again, dated when written, never naming a blocked member; a held item keeps its rows exactly';
end $$;

do $$
declare p3 uuid := (select id from ids where k = 'p3'); c2 uuid := (select id from ids where k = 'c2'); p8 uuid; p9 uuid; c4 uuid; r1 uuid;
begin
  -- 4. Hard delete: the post's rows and, by cascade, its comments' rows go.
  perform pg_temp.ok(pg_temp.named('comment', c2) = array['pkgc_03'], 'c2 still recorded');
  delete from social.posts where id = p3;
  perform pg_temp.ok(pg_temp.named('post', p3) = '{}' and pg_temp.named('comment', c2) = '{}', 'a removed post and its comments lose their rows');
  -- A held removed post keeps them until its snapshot is erased.
  p8 := pg_temp.post('02', 'Removed but reported @pkgc_04', '11');
  r1 := pg_temp.report('06', 'post', p8);
  delete from social.posts where id = p8;
  perform pg_temp.ok(pg_temp.named('post', p8) = array['pkgc_04'], 'a held removed post keeps its rows');
  perform pg_temp.expire(r1);
  perform ops.purge_expired_report_data();
  perform pg_temp.ok(pg_temp.named('post', p8) = '{}', 'released when the snapshot is erased');
  -- A held removed comment too.
  p9 := pg_temp.post('06', 'Thread', '12');
  c4 := pg_temp.comment('02', p9, 'Removed comment @pkgc_03', '13');
  r1 := pg_temp.report('06', 'comment', c4);
  delete from social.comments where id = c4;
  perform pg_temp.ok(pg_temp.named('comment', c4) = array['pkgc_03'], 'a held removed comment keeps its rows');
  perform pg_temp.expire(r1);
  perform ops.purge_expired_report_data();
  perform pg_temp.ok(pg_temp.named('comment', c4) = '{}', 'released when the snapshot is erased');
  raise notice 'PASS: sp004 mention cleanup: a removed post or comment (also by cascade) loses its rows unless held; held rows go when the snapshot is erased';
end $$;

do $$
declare p10 uuid; r1 uuid; r jsonb;
begin
  -- 5. A moderator's hide is not a deletion.
  p10 := pg_temp.post('02', 'Hidden @pkgc_03 @pkgc_04', '14');
  insert into ids values ('p10', p10);
  r1 := pg_temp.report('06', 'post', p10);
  r := pg_temp.q('01', pg_catalog.format('select to_jsonb(public.app_mod_hide(%L::uuid, null))', r1));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the moderator hides p10: ' || r::text);
  perform pg_temp.ok((select hidden_at is not null and deleted_at is not null from social.posts where id = p10), 'p10 is hidden');
  perform pg_temp.ok(pg_temp.named('post', p10) = array['pkgc_03', 'pkgc_04'], 'a hidden post keeps its rows');
  perform pg_temp.ok(not (p10 = any (pg_temp.mentions_of('03'))), 'and Notifications leaves it out');
  perform pg_temp.expire(r1);
  perform ops.purge_expired_report_data();
  perform pg_temp.ok(pg_temp.named('post', p10) = array['pkgc_03', 'pkgc_04'], 'even after its snapshot is erased');
  update social.posts set hidden_at = null, deleted_at = null where id = p10;
  perform pg_temp.ok(pg_temp.named('post', p10) = array['pkgc_03', 'pkgc_04'], 'and after a restore');
  raise notice 'PASS: sp004 mention cleanup: a moderator''s hide is not a deletion: rows stay through the hide, the purge and the restore';
end $$;

do $$
declare s jsonb; h text[];
begin
  -- 6. Suggestions (before 7, which applies the migration again). A follows G (rank 2); F follows A (rank 3); E is in A's own Clique (rank 1); D follows A and keeps
  --    A in D's Clique, which A must not learn.
  insert into social.follows (follower_id, creator_id) values
    (pg_temp.u('02'), pg_temp.u('10')), (pg_temp.u('09'), pg_temp.u('02')), (pg_temp.u('02'), pg_temp.u('08')), (pg_temp.u('07'), pg_temp.u('02'));
  insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('02'), pg_temp.u('08')), (pg_temp.u('07'), pg_temp.u('02'));
  s := pg_temp.suggest('02', '');
  h := pg_temp.handles(s);
  perform pg_temp.ok(h[1] = 'pkgc_08', 'the caller''s own Clique comes first: ' || h::text);
  perform pg_temp.ok(h = array['pkgc_08', 'pkgc_10', 'pkgc_07', 'pkgc_09'],
                     'then people A follows, then A''s followers; D, who keeps A in their Clique, ranks as any follower: ' || h::text);
  perform pg_temp.ok((select bool_and((e ->> 'connected')::boolean) from jsonb_array_elements(s) e), 'all connected, as followers are');
  perform pg_temp.ok(not (h && array['pkgc_05', 'pkgc_11', 'pkgc_02']), 'never a blocked member, either way, or oneself');
  h := pg_temp.handles(pg_temp.suggest('02', 'pkgc'));
  perform pg_temp.ok(h[1:4] = array['pkgc_08', 'pkgc_10', 'pkgc_07', 'pkgc_09'] and not (h && array['pkgc_05', 'pkgc_11', 'pkgc_02']),
                     'typed: the same order first, still no blocked member: ' || h::text);
  perform pg_temp.ok(pg_temp.handles(pg_temp.suggest('02', 'pkgc_05')) = '{}' and pg_temp.handles(pg_temp.suggest('02', 'pkgc_11')) = '{}',
                     'a blocked member is not found by typing');

  -- Without the follow (D's Clique row left open): D is any other member, offered only once something is typed.
  delete from social.follows where follower_id = pg_temp.u('07') and creator_id = pg_temp.u('02');
  s := pg_temp.suggest('02', '');
  perform pg_temp.ok(not ('pkgc_07' = any (pg_temp.handles(s))), 'with nothing typed, D is not offered: ' || pg_temp.handles(s)::text);
  s := pg_temp.suggest('02', 'pkgc_07');
  perform pg_temp.ok(pg_temp.handles(s) = array['pkgc_07'] and (s -> 0 ->> 'connected')::boolean = false,
                     'typed, D is found, not connected: ' || s::text);
  -- Control: D's own view still ranks A (in D's Clique) first.
  perform pg_temp.ok((pg_temp.handles(pg_temp.suggest('07', '')))[1] = 'pkgc_02', 'D''s own Clique comes first for D');
  raise notice 'PASS: sp004 mention cleanup: suggestions put only the caller''s own Clique first; who keeps the caller in their Clique is never shown; blocked members never appear';
end $$;

-- 7. The one-time cleanup, reapplied over stale rows (as on a database where 20270127900000 recorded mentions of
--    items that were deleted before this migration). Its objects are removed first, inside this test's transaction.
\o /dev/null
do $$
declare s2 uuid;
begin
  s2 := pg_temp.post('02', 'Stale held @pkgc_03', '21');
  perform pg_temp.report('06', 'post', s2);
  insert into ids values ('s2', s2);
end $$;
drop trigger mentions_follow_deletion on social.posts;
drop trigger mentions_follow_deletion on social.comments;
drop trigger mentions_follow_removal on social.posts;
drop trigger mentions_follow_removal on social.comments;
drop function ops.mentions_follow_deletion();
drop function ops.release_mentions(text, uuid);
drop function ops.mention_item_deleted(text, uuid);
drop function ops.mention_item_held(text, uuid);
do $$
declare s1 uuid; s2 uuid := (select id from ids where k = 's2'); s3 uuid; s4 uuid; s5 uuid; c5 uuid;
begin
  s1 := pg_temp.post('02', 'Stale deleted @pkgc_03', '20');
  s3 := pg_temp.post('02', 'Stale hidden @pkgc_04', '22');
  s4 := pg_temp.post('02', 'Stale removed @pkgc_04', '23');
  s5 := pg_temp.post('02', 'Live @pkgc_03', '24');
  c5 := pg_temp.comment('02', s5, 'Stale comment @pkgc_04', '25');
  update social.posts set deleted_at = now() where id in (s1, s2);
  update social.posts set deleted_at = now(), hidden_at = now() where id = s3;
  delete from social.posts where id = s4;
  update social.comments set deleted_at = now() where id = c5;
  insert into ids values ('s1', s1), ('s3', s3), ('s4', s4), ('s5', s5), ('c5', c5);
  perform pg_temp.ok((select count(*) from social.mentions where item_id in (s1, s2, s3, s4, s5, c5)) = 6, 'six stale or live rows before');
end $$;
\i supabase/migrations/20270128800000_sp004_mention_cleanup.sql
\o
do $$
declare s1 uuid := (select id from ids where k = 's1'); s2 uuid := (select id from ids where k = 's2'); s3 uuid := (select id from ids where k = 's3');
        s4 uuid := (select id from ids where k = 's4'); s5 uuid := (select id from ids where k = 's5'); c5 uuid := (select id from ids where k = 'c5');
begin
  perform pg_temp.ok(pg_temp.named('post', s1) = '{}' and pg_temp.named('post', s4) = '{}' and pg_temp.named('comment', c5) = '{}',
                     'the cleanup removes rows of deleted and removed items');
  perform pg_temp.ok(pg_temp.named('post', s2) = array['pkgc_03'], 'held rows stay');
  perform pg_temp.ok(pg_temp.named('post', s3) = array['pkgc_04'], 'hidden rows stay');
  perform pg_temp.ok(pg_temp.named('post', s5) = array['pkgc_03'], 'live rows stay');
  perform pg_temp.ok(pg_temp.named('post', (select id from ids where k = 'p10')) = array['pkgc_03', 'pkgc_04']
                     and pg_temp.named('post', (select id from ids where k = 'p1')) = array['pkgc_03', 'pkgc_04'], 'and every other row');
  raise notice 'PASS: sp004 mention cleanup: the one-time cleanup removes rows of deleted and removed items and keeps held, hidden and live ones';
end $$;

do $$
begin
  -- 8. Nothing earns. (Posting, commenting and deleting change points as they always have, so the ledgers are not
  --    compared here; the functions this migration adds are checked never to reach them.)
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname = 'ops' and p.proname in ('mention_item_held', 'mention_item_deleted', 'release_mentions', 'mentions_follow_deletion')
                                   and p.prosrc ~* '(sim\.|ledger|points|award|shadow|feature_switches|app_features)'),
                     'no new function touches points, awards, ledgers, the shadow engine or switches');
  raise notice 'PASS: sp004 mention cleanup: the new functions touch no points, awards, ledgers or switches';
end $$;
\o /dev/null

rollback;
