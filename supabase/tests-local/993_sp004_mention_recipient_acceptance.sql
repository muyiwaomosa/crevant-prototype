-- TEST ONLY (throwaway databases). SP-PRODUCT-004A (20270128900000): a member is recorded as @mentioned only once they
-- have accepted Member Privacy Notice 1.4 or later, whatever is required now.
--   1. Required versions with privacy 1.4-interim: an author who accepted everything names, by typed handle, a visible
--      member who has not accepted privacy 1.4-interim: not recorded in a post, a comment, or an edit that adds them.
--      A member who accepted 1.4-interim is recorded. Recording is the same with the mentions switch off.
--   2. Versions: 1.5-interim and 2.0 count (also when 1.4-interim itself was never accepted); 1.3-interim, a version
--      that does not read as major.minor, and 1.4-interim of another document do not.
--   3. Independent of what is required: with requirements cleared, or a later version (2.0) required, the same members
--      are and are not recorded.
--   4. A member who accepts later is recorded at the next edit of a post or comment naming them (not before).
--   5. Earlier rules unchanged: never the author, nobody blocked either way, nobody not visible (membership revoked),
--      at most 10 in the order named (a member who has not accepted takes no place), and an edit removes members no
--      longer named.
--   6. The restore of a deleted item (20270128800000) follows the same rule.
--   7. The one-time cleanup, reapplied over stale rows: rows of members who have not accepted are removed, unless a
--      kept report snapshot holds the item; accepted members' rows stay.
--   8. Members cannot run ops.record_mentions, and it reaches no points, awards, ledgers or switches.
--
--   01 founder  02 A author  03 B privacy 1.3-interim  04 C 1.4-interim  05 D 1.5-interim  06 E 2.0
--   07 F '1.4 interim' (does not read)  08 G terms 1.4-interim, privacy 1.0-interim  09 H blocks A (1.4-interim)
--   10 I membership revoked (1.4-interim)  11 X reporter  12 to 23 twelve members with 1.4-interim  24 K no privacy at all
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99300' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 mention recipient acceptance: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000993' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
create function pg_temp.post(m text, body text, rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', body, pg_temp.rq(rq)));
  perform pg_temp.ok(pg_temp.err(r) is null, 'post by ' || m || ': ' || r::text);
  return (r #>> '{}')::uuid;
end $$;
create function pg_temp.edit(m text, p uuid, body text) returns void language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_edit_post(%L::uuid, %L, null))', p, body));
  perform pg_temp.ok(pg_temp.err(r) is null, 'edit by ' || m || ': ' || r::text);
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
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'sp4r-test', now(), 'in_app');
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'sp4r-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from generate_series(1, 24) n;
reset role;
update public.profiles set username = 'pkgr_' || right(id::text, 2), display_name = 'Recipient ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99300%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4r-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
-- Memberships are granted while nothing is required; the versions are required below.
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4r test: none while granting');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4r test: none while granting');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4r-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'sp4r-test') from generate_series(2, 24) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 24) n on conflict do nothing;
-- A (author) and X (reporter) accepted every version that will be required.
select pg_temp.accept(m, d, v)
from unnest(array['02', '11']) m,
     (values ('terms', '1.0-interim'), ('privacy', '1.4-interim'), ('standards', '1.0-interim'), ('rewards', '1.0-interim')) x(d, v);
select pg_temp.accept('03', 'privacy', '1.3-interim');
select pg_temp.accept('04', 'privacy', '1.4-interim');
select pg_temp.accept('05', 'privacy', '1.5-interim');
select pg_temp.accept('06', 'privacy', '2.0');
select pg_temp.accept('07', 'privacy', '1.4 interim');
select pg_temp.accept('08', 'terms', '1.4-interim');
select pg_temp.accept('08', 'privacy', '1.0-interim');
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.4-interim') from generate_series(9, 10) n;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.4-interim') from generate_series(12, 23) n;
select ops.set_policy_requirements('founder', '1.0-interim', '1.4-interim', '1.0-interim', '1.0-interim', 'sp4r test: privacy 1.4-interim required');
select ops.grant_moderator(pg_temp.u('01'), 'test', 'sp4r test');
update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations', 'mentions');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('09'), pg_temp.u('02'));
select ops.revoke_member_access(pg_temp.u('10'), 'sp4r-test', 'sp4r test: not visible');

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

\o
do $$
declare p1 uuid; p2 uuid; p3 uuid; c1 uuid;
begin
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.record_mentions(text, uuid, uuid, text)', 'execute')
                     and not has_function_privilege('anon', 'ops.record_mentions(text, uuid, uuid, text)', 'execute'),
                     'members and visitors cannot run ops.record_mentions');
  perform pg_temp.ok(not ops.policies_outstanding(pg_temp.u('02')) and ops.policies_outstanding(pg_temp.u('03')),
                     'A accepted every required version; B has privacy 1.4-interim outstanding');
  perform pg_temp.ok((select count(*) from social.visible_members v where v.id in (pg_temp.u('03'), pg_temp.u('04'))) = 2, 'B and C are visible');

  -- 1. (a) a post, (b) a comment, (c) an edit that adds the handle.
  p1 := pg_temp.post('02', 'Hello @pkgr_03 and @pkgr_04', '01');
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgr_04'], 'a post records C (1.4-interim), not B: ' || pg_temp.named('post', p1)::text);
  c1 := pg_temp.comment('02', p1, 'Comment for @pkgr_03 and @pkgr_04', '02');
  perform pg_temp.ok(pg_temp.named('comment', c1) = array['pkgr_04'], 'a comment records C, not B: ' || pg_temp.named('comment', c1)::text);
  p2 := pg_temp.post('02', 'No one named yet', '03');
  perform pg_temp.edit('02', p2, 'Now naming @pkgr_03 and @pkgr_04');
  perform pg_temp.ok(pg_temp.named('post', p2) = array['pkgr_04'], 'an edit that adds B records C only: ' || pg_temp.named('post', p2)::text);
  perform pg_temp.ok(not exists (select 1 from social.mentions where mentioned_id = pg_temp.u('03')), 'no row about B anywhere');
  -- The switch off: recording is the same.
  update ops.feature_switches set enabled = false where feature = 'mentions';
  p3 := pg_temp.post('02', 'Switch off @pkgr_03 @pkgr_04', '04');
  perform pg_temp.ok(pg_temp.named('post', p3) = array['pkgr_04'], 'with the switch off, C is recorded and B is not: ' || pg_temp.named('post', p3)::text);
  update ops.feature_switches set enabled = true where feature = 'mentions';
  insert into ids values ('p1', p1), ('p2', p2), ('p3', p3), ('c1', c1);
  raise notice 'PASS: sp004 mention recipient acceptance: a member who has not accepted privacy 1.4-interim is not recorded in a post, a comment or an edit; one who has is, with the switch on or off';
end $$;

do $$
declare p4 uuid;
begin
  -- 2. Versions.
  p4 := pg_temp.post('02', 'Versions @pkgr_03 @pkgr_04 @pkgr_05 @pkgr_06 @pkgr_07 @pkgr_08 @pkgr_24', '05');
  perform pg_temp.ok(pg_temp.named('post', p4) = array['pkgr_04', 'pkgr_05', 'pkgr_06'],
                     '1.4-interim, 1.5-interim and 2.0 count; 1.3-interim, an unreadable version, 1.4-interim of the terms and no privacy at all do not: '
                     || pg_temp.named('post', p4)::text);
  perform pg_temp.ok(ops.policies_outstanding(pg_temp.u('05')) and ops.policies_outstanding(pg_temp.u('06')),
                     'D and E are recorded although they never accepted the required 1.4-interim itself');
  insert into ids values ('p4', p4);

  -- 3. Independent of what is required: cleared, the same members are and are not recorded.
  perform ops.set_policy_requirements('founder', null, null, null, null, 'sp4r test: none required');
  perform pg_temp.edit('02', p4, 'Versions again @pkgr_03 @pkgr_04 @pkgr_05 @pkgr_06 @pkgr_07 @pkgr_08 @pkgr_24');
  perform pg_temp.ok(pg_temp.named('post', p4) = array['pkgr_04', 'pkgr_05', 'pkgr_06'],
                     'with nothing required, the same members: ' || pg_temp.named('post', p4)::text);
  -- A later version required (2.0, which A accepts): C's 1.4-interim still counts, B's 1.3-interim still does not.
  perform ops.set_policy_requirements('founder', '1.0-interim', '2.0', '1.0-interim', '1.0-interim', 'sp4r test: privacy 2.0 required');
  perform pg_temp.accept('02', 'privacy', '2.0');
  perform pg_temp.ok(ops.policies_outstanding(pg_temp.u('04')) and not ops.policies_outstanding(pg_temp.u('02')), 'C now has privacy 2.0 outstanding, A has not');
  p4 := pg_temp.post('02', 'Later version required @pkgr_03 @pkgr_04', '06');
  perform pg_temp.ok(pg_temp.named('post', p4) = array['pkgr_04'], 'with 2.0 required, C is still recorded and B is not: ' || pg_temp.named('post', p4)::text);
  perform ops.set_policy_requirements('founder', '1.0-interim', '1.4-interim', '1.0-interim', '1.0-interim', 'sp4r test: privacy 1.4-interim required');
  raise notice 'PASS: sp004 mention recipient acceptance: privacy 1.4 or later counts (1.5-interim, 2.0), 1.3-interim, unreadable versions and other documents do not, whatever is required';
end $$;

do $$
declare p1 uuid := (select id from ids where k = 'p1'); p2 uuid := (select id from ids where k = 'p2'); c1 uuid := (select id from ids where k = 'c1');
begin
  -- 4. B accepts 1.4-interim later: nothing is backfilled; the next edit records B.
  perform pg_temp.accept('03', 'privacy', '1.4-interim');
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgr_04'] and pg_temp.named('comment', c1) = array['pkgr_04'],
                     'accepting records nothing by itself (no backfill)');
  perform pg_temp.edit('02', p2, 'Now naming @pkgr_03 and @pkgr_04 (edited)');
  perform pg_temp.ok(pg_temp.named('post', p2) = array['pkgr_03', 'pkgr_04'], 'the next edit records B: ' || pg_temp.named('post', p2)::text);
  update social.comments set body = 'Comment for @pkgr_03 and @pkgr_04 (edited)' where id = c1;
  perform pg_temp.ok(pg_temp.named('comment', c1) = array['pkgr_03', 'pkgr_04'], 'an edit of a comment records B too: ' || pg_temp.named('comment', c1)::text);
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgr_04'], 'an item not edited since stays as it was');
  raise notice 'PASS: sp004 mention recipient acceptance: a member who accepts later is recorded at the next edit, never backfilled';
end $$;

do $$
declare p5 uuid; p6 uuid; body text;
begin
  -- 5. Earlier rules unchanged.
  p5 := pg_temp.post('02', 'Rules @pkgr_02 @pkgr_09 @pkgr_10 @pkgr_04', '07');
  perform pg_temp.ok(pg_temp.named('post', p5) = array['pkgr_04'], 'never the author, a blocker or a member who is not visible: ' || pg_temp.named('post', p5)::text);
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('05'));
  perform pg_temp.edit('02', p5, 'Rules @pkgr_05 @pkgr_04');
  perform pg_temp.ok(pg_temp.named('post', p5) = array['pkgr_04'], 'nor a member the author blocks: ' || pg_temp.named('post', p5)::text);
  delete from social.blocks where blocker_id = pg_temp.u('02') and blocked_id = pg_temp.u('05');
  -- At most 10, in the order named; K (no privacy) and F (unreadable) named first take no place.
  select 'Many @pkgr_24 @pkgr_07 ' || string_agg('@pkgr_' || lpad(n::text, 2, '0'), ' ' order by n) into body from generate_series(12, 23) n;
  p6 := pg_temp.post('02', body, '08');
  perform pg_temp.ok(pg_temp.named('post', p6) = (select array_agg('pkgr_' || lpad(n::text, 2, '0') order by n) from generate_series(12, 21) n),
                     'at most 10, the first ten accepted members named: ' || pg_temp.named('post', p6)::text);
  -- An edit removes members no longer named.
  perform pg_temp.edit('02', p6, 'Fewer @pkgr_12 @pkgr_23');
  perform pg_temp.ok(pg_temp.named('post', p6) = array['pkgr_12', 'pkgr_23'], 'an edit removes members no longer named: ' || pg_temp.named('post', p6)::text);
  raise notice 'PASS: sp004 mention recipient acceptance: never the author, blocked or invisible members; at most 10; edits remove members no longer named';
end $$;

do $$
declare p7 uuid; r jsonb;
begin
  -- 6. Restore (20270128800000): recorded again with the same rule. K never accepted privacy; C did.
  p7 := pg_temp.post('02', 'Restored @pkgr_24 @pkgr_04', '09');
  perform pg_temp.ok(pg_temp.named('post', p7) = array['pkgr_04'], 'recorded: C only');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p7));
  perform pg_temp.ok(pg_temp.err(r) is null and pg_temp.named('post', p7) = '{}', 'deleted, rows released: ' || r::text);
  update social.posts set deleted_at = null, hidden_at = null where id = p7;
  perform pg_temp.ok(pg_temp.named('post', p7) = array['pkgr_04'], 'restored: C again, never K: ' || pg_temp.named('post', p7)::text);
  -- K accepts, the post is deleted and restored again: K now recorded.
  perform pg_temp.accept('24', 'privacy', '1.4-interim');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', p7));
  update social.posts set deleted_at = null, hidden_at = null where id = p7;
  perform pg_temp.ok(pg_temp.named('post', p7) = array['pkgr_04', 'pkgr_24'], 'after K accepts, a restore records K: ' || pg_temp.named('post', p7)::text);
  raise notice 'PASS: sp004 mention recipient acceptance: a restored item is recorded again with the same rule';
end $$;

-- 7. The one-time cleanup, reapplied over stale rows (as on a database where earlier migrations recorded members who had
--    not accepted). Rows are written directly, as 20270127900000 would have recorded them.
\o /dev/null
do $$
declare s1 uuid; s2 uuid; s3 uuid;
begin
  s1 := pg_temp.post('02', 'Stale @pkgr_07 @pkgr_04', '20');
  s2 := pg_temp.post('02', 'Stale held @pkgr_08', '21');
  s3 := pg_temp.post('02', 'Stale deleted held @pkgr_07', '22');
  perform pg_temp.report('11', 'post', s2);
  perform pg_temp.report('11', 'post', s3);
  insert into social.mentions (item_kind, item_id, mentioned_id, author_id) values
    ('post', s1, pg_temp.u('07'), pg_temp.u('02')), ('post', s2, pg_temp.u('08'), pg_temp.u('02')), ('post', s3, pg_temp.u('07'), pg_temp.u('02'));
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', s3));
  perform pg_temp.ok(pg_temp.named('post', s1) = array['pkgr_04', 'pkgr_07'] and pg_temp.named('post', s2) = array['pkgr_08']
                     and pg_temp.named('post', s3) = array['pkgr_07'], 'stale rows in place before the cleanup');
  insert into ids values ('s1', s1), ('s2', s2), ('s3', s3);
end $$;
\i supabase/migrations/20270128900000_sp004_mention_recipient_acceptance.sql
\o
do $$
declare s1 uuid := (select id from ids where k = 's1'); s2 uuid := (select id from ids where k = 's2'); s3 uuid := (select id from ids where k = 's3');
begin
  perform pg_temp.ok(pg_temp.named('post', s1) = array['pkgr_04'], 'the cleanup removes the row of a member who has not accepted, keeps the accepted one: '
                     || pg_temp.named('post', s1)::text);
  perform pg_temp.ok(pg_temp.named('post', s2) = array['pkgr_08'] and pg_temp.named('post', s3) = array['pkgr_07'],
                     'rows of items held by a kept report snapshot stay (live or deleted)');
  perform pg_temp.ok(pg_temp.named('post', (select id from ids where k = 'p2')) = array['pkgr_03', 'pkgr_04']
                     and pg_temp.named('post', (select id from ids where k = 'p4')) = array['pkgr_04', 'pkgr_05', 'pkgr_06'], 'and every accepted member''s row');
  perform pg_temp.ok(not exists (select 1 from social.mentions m
                                 where not ops.mention_item_held(m.item_kind, m.item_id)
                                   and m.mentioned_id in (pg_temp.u('07'), pg_temp.u('08'))), 'no unheld row of a member who has not accepted');
  raise notice 'PASS: sp004 mention recipient acceptance: the one-time cleanup removes rows of members who have not accepted, keeping rows held as evidence';
end $$;

do $$
begin
  -- 8. Nothing earns.
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname = 'ops' and p.proname = 'record_mentions'
                                   and p.prosrc ~* '(sim\.|ledger|points|award|shadow|feature_switches|app_features)'),
                     'ops.record_mentions touches no points, awards, ledgers, the shadow engine or switches');
  perform pg_temp.ok((select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
                      where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure), 'owner-run with an empty search path');
  raise notice 'PASS: sp004 mention recipient acceptance: recording stays owner-run and touches no points, awards, ledgers or switches';
end $$;
\o /dev/null

rollback;
