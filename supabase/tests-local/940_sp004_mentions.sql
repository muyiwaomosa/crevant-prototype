-- TEST ONLY (throwaway databases). SP-PRODUCT-004 v1.1 B1 (20270127900000): recorded @mentions.
--   1. Recording, whatever the switch says: one row per member per item, resolved to a member id when written; never
--      the author, a blocked member (either way), an unknown handle or an email address; at most 10 per item; an edit
--      adds newly named members and removes members no longer named; comments too. Members cannot read the table.
--   2. Off: Notifications reads mentions from the text exactly as before.
--   3. On: Notifications reads the recorded mentions. A renamed member keeps their mentions and whoever takes the old
--      handle does not get them. Deleted posts, and authors the member blocked after the mention, drop out at once.
--   4. Suggestions while writing @: nothing while off; connected people first; never oneself or a blocked member.
--   5. No award, ledger or shadow entry changes.
--
--   01 founder   A 02 author   B 03   C 04   Z 05 blocks A   X 06   07 to 14 more members
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a94000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 mentions: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000094' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
create function pg_temp.post(m text, body text, rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', body, pg_temp.rq(rq)));
  perform pg_temp.ok(pg_temp.err(r) is null, 'post by ' || m || ': ' || r::text);
  return (r #>> '{}')::uuid;
end $$;
create function pg_temp.named(kind text, item uuid) returns text[] language sql as $$
  select coalesce(array_agg(p.username order by p.username), '{}') from social.mentions m join public.profiles p on p.id = m.mentioned_id
  where m.item_kind = kind and m.item_id = item;
$$;
-- The mentions in m's Notifications, as post or comment ids.
create function pg_temp.mentions_of(m text) returns uuid[] language sql as $$
  select coalesce(array_agg(coalesce(e ->> 'comment_id', e ->> 'post_id')::uuid order by e ->> 'at'), '{}')
  from jsonb_array_elements(pg_temp.q(m, 'select public.app_activity(null, 50)') -> 'items') e
  where e ->> 'kind' = 'mention';
$$;
create function pg_temp.suggest(m text, query text) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'username' order by o), '{}')
  from jsonb_array_elements(pg_temp.q(m, pg_catalog.format('select coalesce(jsonb_agg(to_jsonb(s)), ''[]'') from public.app_mention_suggestions(%L) s', query))) with ordinality x(e, o);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp4m-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) n;
reset role;
update public.profiles set username = 'pkgm_' || right(id::text, 2), display_name = 'Mention ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a94000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4m-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4m-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp4m-test')
from unnest(array['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) n on conflict do nothing;
-- Since 20270128900000 a member is recorded as mentioned only once they have accepted Member Privacy Notice 1.4 or
-- later. Every member here has (the rule itself is tested in 993).
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
select pg_temp.u(n), 'privacy', '1.4-interim', 'sp4m-test', now() - interval '1 day', 'in_app'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14']) n;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4m test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4m test: none required');
update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations');
update ops.feature_switches set enabled = false where feature = 'mentions';
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('05'), pg_temp.u('02'));

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

\o
do $$
declare p1 uuid; p2 uuid; p3 uuid; r jsonb; c1 uuid;
begin
  perform pg_temp.ok(not ops.feature_on('mentions'), 'mentions is created off');
  perform pg_temp.ok(not has_table_privilege('authenticated', 'social.mentions', 'SELECT')
                     and not has_table_privilege('anon', 'social.mentions', 'SELECT'), 'members cannot read social.mentions');

  p1 := pg_temp.post('02', 'Morning @pkgm_03 and @PKGM_03 again, @pkgm_02 (me), @pkgm_05 who blocked me, @nobody_here, mail x@pkgm_04.test, @pkgm_031', '01');
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgm_03'],
                     'one row for B however often named; never the author, a blocker, an unknown handle, an email or a longer handle: ' || pg_temp.named('post', p1)::text);
  insert into ids values ('p1', p1);

  p2 := pg_temp.post('02', 'Shout out @pkgm_03 @pkgm_04 @pkgm_06 @pkgm_07 @pkgm_08 @pkgm_09 @pkgm_10 @pkgm_11 @pkgm_12 @pkgm_13 @pkgm_14', '02');
  perform pg_temp.ok(cardinality(pg_temp.named('post', p2)) = 10 and not ('pkgm_14' = any (pg_temp.named('post', p2))),
                     'at most 10 members per item, the first 10 named: ' || pg_temp.named('post', p2)::text);
  insert into ids values ('p2', p2);

  -- An edit: C is newly named, B is no longer named.
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_edit_post(%L::uuid, %L, null))', p1, 'Morning @pkgm_04'));
  perform pg_temp.ok(pg_temp.err(r) is null, 'A edits: ' || r::text);
  perform pg_temp.ok(pg_temp.named('post', p1) = array['pkgm_04'], 'an edit adds C and removes B: ' || pg_temp.named('post', p1)::text);

  -- A comment by C on X's post names B.
  p3 := pg_temp.post('06', 'X shares a thought', '03');
  insert into ids values ('p3', p3);
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid, null))', p3, 'Agree with @pkgm_03', pg_temp.rq('04')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'C comments: ' || r::text);
  select c.id into c1 from social.comments c where c.post_id = p3;
  perform pg_temp.ok(pg_temp.named('comment', c1) = array['pkgm_03'], 'comments record mentions too');
  insert into ids values ('c1', c1);

  raise notice 'PASS: sp004 mentions: recorded once per member per item by member id, never the author, a blocker, unknown handles or emails; at most 10; edits add and remove; comments too; members cannot read the table';
end $$;

do $$
declare p1 uuid := (select id from ids where k = 'p1'); p2 uuid := (select id from ids where k = 'p2'); c1 uuid := (select id from ids where k = 'c1');
begin
  -- Off: read from the text, as before. B is still named in p2's text and in C's comment.
  perform pg_temp.ok(pg_temp.mentions_of('03') @> array[p2, c1] and not (p1 = any (pg_temp.mentions_of('03'))),
                     'off: B''s mentions come from the text: ' || pg_temp.mentions_of('03')::text);
  perform pg_temp.ok(pg_temp.suggest('02', 'pkgm') = '{}', 'off: no suggestions');
  raise notice 'PASS: sp004 mentions: off, Notifications reads mentions from the text exactly as before and nothing is suggested';
end $$;

do $$
declare p1 uuid := (select id from ids where k = 'p1'); p2 uuid := (select id from ids where k = 'p2'); c1 uuid := (select id from ids where k = 'c1');
        p4 uuid; p5 uuid; x_before uuid[];
begin
  update ops.feature_switches set enabled = true where feature = 'mentions';
  perform pg_temp.ok(pg_temp.mentions_of('03') @> array[p2, c1] and cardinality(pg_temp.mentions_of('03')) = 2,
                     'on: B sees the recorded mentions: ' || pg_temp.mentions_of('03')::text);
  perform pg_temp.ok(pg_temp.mentions_of('04') = array[p1, p2] or pg_temp.mentions_of('04') = array[p2, p1],
                     'on: C sees the edit that named them and the shout out: ' || pg_temp.mentions_of('04')::text);
  perform pg_temp.ok(not (p2 = any (pg_temp.mentions_of('14'))), 'on: the 11th member named is not alerted');
  perform pg_temp.ok(cardinality(pg_temp.mentions_of('02')) = 0, 'on: the author is never alerted');

  -- B renames; X takes B's old handle. B keeps the mentions; X does not inherit them.
  p5 := pg_temp.post('04', 'Thanks @pkgm_03', '06');
  x_before := pg_temp.mentions_of('06');
  update public.profiles set username = 'pkgm_b3' where id = pg_temp.u('03');
  update public.profiles set username = 'pkgm_03' where id = pg_temp.u('06');
  perform pg_temp.ok(pg_temp.mentions_of('03') @> array[p2, c1, p5], 'on: a renamed member keeps their mentions');
  perform pg_temp.ok(not (p5 = any (pg_temp.mentions_of('06'))), 'on: a post naming the old handle stays with B');
  perform pg_temp.ok(pg_temp.mentions_of('06') = x_before, 'on: whoever takes an old handle does not get its mentions: ' || pg_temp.mentions_of('06')::text);
  update public.profiles set username = 'pkgm_06' where id = pg_temp.u('06');
  update public.profiles set username = 'pkgm_03' where id = pg_temp.u('03');

  -- A deleted post drops out; so does an author the member blocks after the mention.
  update social.posts set deleted_at = now() where id = p1;
  perform pg_temp.ok(not (p1 = any (pg_temp.mentions_of('04'))), 'on: a deleted post drops out');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('03'), pg_temp.u('04'));
  perform pg_temp.ok(not (c1 = any (pg_temp.mentions_of('03'))) and not (p5 = any (pg_temp.mentions_of('03'))) and p2 = any (pg_temp.mentions_of('03')),
                     'on: blocking the author after the mention removes it at once, and only theirs');
  delete from social.blocks where blocker_id = pg_temp.u('03') and blocked_id = pg_temp.u('04');

  -- Recorded from the moment of writing, whatever the switch: a post written while on is recorded the same way.
  p4 := pg_temp.post('04', 'Hello @pkgm_02', '05');
  perform pg_temp.ok(p4 = any (pg_temp.mentions_of('02')), 'on: a new mention reaches A');
  -- Control: the same reuse read from text (switch off) would have moved the mention, which is why it is recorded.
  update public.profiles set username = 'pkgm_b3' where id = pg_temp.u('03');
  update public.profiles set username = 'pkgm_03' where id = pg_temp.u('06');
  update ops.feature_switches set enabled = false where feature = 'mentions';
  perform pg_temp.ok(p5 = any (pg_temp.mentions_of('06')), 'control: read from text, the new holder of the handle would get it');
  update ops.feature_switches set enabled = true where feature = 'mentions';
  update public.profiles set username = 'pkgm_06' where id = pg_temp.u('06');
  update public.profiles set username = 'pkgm_03' where id = pg_temp.u('03');
  perform pg_temp.ok(pg_temp.named('post', p4) = array['pkgm_02'], 'on: recorded the same way');
  create temp table live_before as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;
  raise notice 'PASS: sp004 mentions: on, Notifications reads the recorded mentions; renames and handle reuse never move them; deleted posts and later blocks drop out at once';
end $$;

do $$
declare s text[];
begin
  -- A follows member 11: people A is connected to are offered first.
  insert into social.follows (follower_id, creator_id) values (pg_temp.u('02'), pg_temp.u('11'));
  s := pg_temp.suggest('02', 'pkgm');
  perform pg_temp.ok(s[1] = 'pkgm_11', 'people A follows come first: ' || s::text);
  perform pg_temp.ok(not ('pkgm_02' = any (s)) and not ('pkgm_05' = any (s)), 'never oneself or a member who blocked them: ' || s::text);
  perform pg_temp.ok(cardinality(s) <= 8, 'at most 8');
  perform pg_temp.ok(pg_temp.suggest('02', '@pkgm_1') && array['pkgm_11', 'pkgm_12'], 'a leading @ is ignored and handles match by prefix');
  perform pg_temp.ok(pg_temp.suggest('02', 'Mention 13') = array['pkgm_13'], 'names match too');
  perform pg_temp.ok(pg_temp.suggest('02', '') = array['pkgm_11'], 'with nothing typed, only connected people');
  perform pg_temp.ok(pg_temp.suggest('02', 'x''; drop table') = '{}', 'anything that is not a handle or name returns nothing');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select count(*) from social.mentions')) is not null, 'members cannot query the table');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_before),
                     'reading mentions and suggestions changed no award, ledger, points or shadow entry');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname in ('social', 'public') and p.proname in ('record_mentions', 'mentions_from_post', 'mentions_from_comment', 'app_mention_suggestions')
                                   and p.prosrc ~ '(sim\.|ledger|points|award)'),
                     'no mentions function touches points, awards or ledgers');
  raise notice 'PASS: sp004 mentions: suggestions put connected people first, never oneself or a blocker, at most 8, nothing while off; no award or ledger change';
end $$;
\o /dev/null

rollback;
