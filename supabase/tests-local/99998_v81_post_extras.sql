-- TEST ONLY (throwaway databases). Splitpost v8.1: a post's colour skin and long-form story (20270131600000).
-- One transaction, rolled back. Proves:
--   1. The author saves a skin and a story on their own live original post; every member who can see the post reads
--      them; an unchanged save records nothing; a change keeps the earlier version (social.post_extra_edits, append
--      only) and counts as an edit; null skin and blank story remove the row.
--   2. Refused: another member's post, a reaction, a deleted or hidden post, an unknown skin, a story over 20,000
--      characters or with control characters, more than 100 posts in one read; members only.
--   3. A hidden or deleted post's story is never read; a blocked author's is not either (visible_members).
--   4. A report of the post keeps its story in the snapshot, as its caption.
--   5. Nothing economic changes.
--
--   02 author A  03 reader R  04 reactor T  05 blocked B (R blocks B)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e81000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: v8.1 post extras: %', what; end if;
end $$;
create function pg_temp.set(m text, p text, skin text, story text) returns jsonb language sql as $$
  select case when jsonb_typeof(r) = 'object' then r else 'null'::jsonb end
  from pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_set_post_extras(%L::uuid, %L, %L))', pg_temp.u(p), skin, story)) r $$;
create function pg_temp.void(r jsonb) returns jsonb language sql as $$ select case when jsonb_typeof(r) = 'object' then r else 'null'::jsonb end $$;
create function pg_temp.read(m text, variadic p text[]) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select public.app_post_extras(%L::uuid[])', (select array_agg(pg_temp.u(x)) from unnest(p) x))) $$;
create function pg_temp.econ() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.shadow_ledger),
                   (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'v81-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'veightone_' || right(id::text, 2), display_name = 'Veight One ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e81000%';
select ops.set_external_access('v81-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'v81-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['02', '03', '04', '05']) n
on conflict do nothing;
select ops.set_policy_requirements(c, null, null, null, null, 'v81 test: none required') from unnest(array['fan', 'founder', 'tester']) c;

-- A's photo post P1, text post P2, a post to delete P3 and one to hide P4; T's reaction R1 on P1; B's post P5.
insert into social.posts (id, author_id, body, created_at, media_kind) values
  (pg_temp.u('11'), pg_temp.u('02'), 'How did the fire not burn them?', now() - interval '2 hours', 'photo'),
  (pg_temp.u('12'), pg_temp.u('02'), 'Words only', now() - interval '3 hours', null),
  (pg_temp.u('13'), pg_temp.u('02'), 'Soon gone', now() - interval '4 hours', null),
  (pg_temp.u('14'), pg_temp.u('02'), 'Soon hidden', now() - interval '5 hours', null),
  (pg_temp.u('15'), pg_temp.u('05'), 'Blocked author', now() - interval '5 hours', null),
  (pg_temp.u('21'), pg_temp.u('04'), 'My take', now() - interval '1 hour', null);
insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (pg_temp.u('21'), pg_temp.u('04'), pg_temp.u('11'), pg_temp.u('02'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('03'), pg_temp.u('05'));
select pg_temp.econ() as econ_before \gset

-- 1. Saving and reading.
select pg_temp.ok(pg_temp.set('02', '11', 'coral', E'  First paragraph.\n\n## A heading\n\n> A quote\n  ') = 'null'::jsonb, 'the author saves a skin and a story');
select pg_temp.ok((select skin = 'coral' and story = E'First paragraph.\n\n## A heading\n\n> A quote' from social.post_extras where post_id = pg_temp.u('11')), 'stored trimmed, line breaks kept');
select pg_temp.ok(pg_temp.read('03', '11', '12') = jsonb_build_object(pg_temp.u('11')::text, jsonb_build_object('skin', 'coral', 'story', E'First paragraph.\n\n## A heading\n\n> A quote')), 'a reader reads it; a post with none is left out');
select pg_temp.ok(pg_temp.q('03', 'select public.app_post_extras(''{}''::uuid[])') = '{}'::jsonb, 'an empty list answers {}');
select pg_temp.ok(pg_temp.set('02', '12', 'midnight', null) = 'null'::jsonb and pg_temp.set('02', '12', 'midnight', '   ') = 'null'::jsonb, 'a skin alone; the same again is fine');
select pg_temp.ok((select count(*) from social.post_extra_edits) = 0 and (select count(*) from social.content_actions where member_id = pg_temp.u('02')) = 0, 'a first save and an unchanged one record nothing');
select pg_temp.ok(pg_temp.set('02', '11', 'seafoam', 'A new story.') = 'null'::jsonb, 'a change is saved');
select pg_temp.ok((select previous_skin = 'coral' and previous_story like 'First paragraph.%' from social.post_extra_edits where post_id = pg_temp.u('11')), 'the earlier version is kept');
select pg_temp.ok((select count(*) from social.content_actions where member_id = pg_temp.u('02') and action = 'edit') = 1, 'a change counts as an edit');
select pg_temp.ok(pg_temp.q('02', 'select to_jsonb((select count(*) from social.post_extra_edits))') ? 'error', 'members cannot read the history directly');
do $$ begin
  begin
    update social.post_extra_edits set previous_story = 'x';
    raise exception 'FAIL: v8.1 post extras: the history is changeable';
  exception when sqlstate 'P0001' then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
select pg_temp.ok(pg_temp.set('02', '12', null, null) = 'null'::jsonb, 'Auto and no story are saved');
select pg_temp.ok(not exists (select 1 from social.post_extras where post_id = pg_temp.u('12')), 'Auto and no story remove the row');
select pg_temp.ok((select count(*) from social.post_extra_edits where post_id = pg_temp.u('12') and previous_skin = 'midnight') = 1, 'the removal is recorded');

-- 2. Refusals.
select pg_temp.ok(pg_temp.set('03', '11', 'cobalt', null) ->> 'error' = 'not_found', 'another member''s post');
select pg_temp.ok(pg_temp.set('04', '21', 'cobalt', null) ->> 'error' = 'not_found', 'a reaction');
select pg_temp.ok(pg_temp.set('02', '11', 'neon', null) ->> 'error' = 'invalid_request', 'an unknown skin');
select pg_temp.ok(pg_temp.set('02', '11', null, repeat('a', 20001)) ->> 'error' = 'too_long', 'a story over 20,000 characters');
select pg_temp.ok(pg_temp.set('02', '11', null, repeat('a', 20000)) = 'null'::jsonb, 'a story of 20,000 characters');
select pg_temp.ok(pg_temp.set('02', '11', null, E'bell\u0007') ->> 'error' = 'invalid_text', 'a control character');
select pg_temp.ok(pg_temp.set('02', '11', null, E'tab\there') = 'null'::jsonb, 'a tab is kept');
select pg_temp.ok(pg_temp.q('03', pg_catalog.format('select public.app_post_extras(%L::uuid[])', (select array_agg(gen_random_uuid()) from generate_series(1, 101)))) ->> 'error' = 'invalid_request', 'more than 100 posts');
select pg_temp.ok(pg_temp.q('99', 'select public.app_post_extras(''{}''::uuid[])') ? 'error', 'members only (read)');
select pg_temp.ok(pg_temp.q('99', format('select to_jsonb(public.app_set_post_extras(%L::uuid, null, ''x''))', pg_temp.u('11'))) ? 'error', 'members only (save)');
do $$ begin
  if has_function_privilege('anon', 'public.app_post_extras(uuid[])', 'EXECUTE') or has_function_privilege('anon', 'public.app_set_post_extras(uuid, text, text)', 'EXECUTE') then
    raise exception 'FAIL: v8.1 post extras: anon may call them';
  end if;
end $$;

-- 3. Deleted, hidden and blocked.
select pg_temp.ok(pg_temp.set('02', '13', 'berry', 'Story') = 'null'::jsonb and pg_temp.set('02', '14', 'berry', 'Story') = 'null'::jsonb, 'stories on P3 and P4');
update social.posts set deleted_at = now() where id = pg_temp.u('13');
update social.posts set deleted_at = now(), hidden_at = now() where id = pg_temp.u('14');
select pg_temp.ok(pg_temp.read('03', '13', '14') = '{}'::jsonb, 'a deleted or hidden post''s story is never read');
select pg_temp.ok(pg_temp.set('02', '13', null, 'x') ->> 'error' = 'not_found' and pg_temp.set('02', '14', null, 'x') ->> 'error' = 'not_found', 'a deleted or hidden post cannot be changed');
insert into social.post_extras (post_id, story) values (pg_temp.u('15'), 'Blocked story');
select pg_temp.ok(pg_temp.read('03', '15') = '{}'::jsonb, 'a blocked author''s story is not read');

-- 4. Reports keep the story.
select pg_temp.ok(pg_temp.set('02', '11', 'coral', 'The story that was reported.') = 'null'::jsonb, 'a story to report');
select pg_temp.ok(pg_temp.void(pg_temp.q('03', format('select to_jsonb(public.app_report(''post'', %L::uuid, ''other'', null))', pg_temp.u('11')))) = 'null'::jsonb, 'the reader reports the post');
select pg_temp.ok((select snapshot ->> 'story' = 'The story that was reported.' and snapshot ->> 'body' = 'How did the fire not burn them?' from ops.content_reports where target_id = pg_temp.u('11')), 'the snapshot keeps the caption and the story');
select pg_temp.ok(pg_temp.void(pg_temp.q('03', format('select to_jsonb(public.app_report(''post'', %L::uuid, ''spam'', null))', pg_temp.u('12')))) = 'null'::jsonb, 'a post without a story');
select pg_temp.ok((select not (snapshot ? 'story') from ops.content_reports where target_id = pg_temp.u('12')), 'no story key without one');

-- 5. Nothing economic.
select pg_temp.ok(pg_temp.econ() = :'econ_before', 'no ledger row or switch changed');

\o
select 'PASS: v8.1 post extras: skins and stories saved by the author only, read for visible live posts, history kept, reports keep the story, nothing economic' as result;
rollback;
