-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 correction: first-run interests reach My Interests (20270131000000).
-- One transaction, rolled back. Proves:
--   1. with ux13_my_interests on, a member who saves interests through app_set_profile_details (first run, Settings)
--      then reads them in app_my_interests (by legacy slug, active taxonomy; a deprecated interest is never added);
--   2. with ux13_my_interests off, app_set_profile_details leaves social.member_interest_nodes untouched and writes
--      social.member_topics exactly as before;
--   3. saving again, and rerunning social.member_interests_copy_legacy, adds nothing (idempotent);
--   4. a pick the member removed in My Interests is not re-added by a later rerun of the copy, and saving details
--      without it does not re-add it; saving details never removes a My Interests pick;
--   5. only the caller's own rows change;
--   6. a member who chose only some of an interest's topics in My Interests keeps that choice: neither a details save
--      nor the migration's one-time repair (rerun here) adds the whole interest.
--
--   01 founder   02 joins with My Interests on   03 joins with My Interests off   04 bystander
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000f1a000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: first-run interests: %', what; end if;
end $$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.details(m text, topics text[]) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_set_profile_details(null, null, null, %L::text[]))', topics));
$$;
create function pg_temp.mine(m text) returns text[] language sql as $$
  select coalesce(array_agg(node_id order by node_id), '{}') from social.member_interest_nodes where member_id = pg_temp.u(m);
$$;
create function pg_temp.legacy(m text) returns text[] language sql as $$
  select coalesce(array_agg(topic order by topic), '{}') from social.member_topics where user_id = pg_temp.u(m);
$$;
create function pg_temp.read(m text) returns text[] language sql as $$
  select coalesce(array(select x ->> 'id' from jsonb_array_elements(pg_temp.q(m, 'select public.app_my_interests()') -> 'nodes') x order by 1), '{}');
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'firstrun-' || n || '@example.test', now() - interval '10 days', '{}'
from unnest(array['01', '02', '03', '04']) n;
reset role;
update public.profiles set username = 'firstrun_' || right(id::text, 2), display_name = 'First Run ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('firstrun-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'firstrun-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'firstrun-test') from unnest(array['02', '03', '04']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'first run interests test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'first run interests test: none required');

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "first-run-interests-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"},
    {"id": "int.sports", "kind": "interest", "label": "Sports", "legacy_slug": "sports"},
    {"id": "int.music", "kind": "interest", "label": "Music", "legacy_slug": "music", "status": "deprecated"},
    {"id": "top.recipes", "kind": "topic", "parent": "int.food", "label": "Home cooking & recipes"}
  ],
  "mappings": []}$j$, 'test', 'first run interests test taxonomy'), 'test', 'first run interests test taxonomy');
-- The legacy topics these tests save must be active.
update social.topics set active = true where slug in ('food', 'money', 'sports', 'music');
delete from social.member_interest_nodes where member_id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04']) n);
delete from social.member_topics where user_id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04']) n);
-- The bystander already has a My Interests pick and a legacy topic of their own.
insert into social.member_topics (user_id, topic) values (pg_temp.u('04'), 'money');
insert into social.member_interest_nodes (member_id, node_id, source) values (pg_temp.u('04'), 'int.money', 'member');

\o
do $$
declare
  r jsonb;
  other text;
begin
  perform pg_temp.ok((select count(*) from social.topics where slug in ('food', 'money', 'sports', 'music') and active) = 4,
                     'the test topics exist');
  -- Switching My Interests on (step 1) runs the global legacy copy for every member, by design (20270126300000). In the
  -- full sequence, earlier tests leave other members with legacy picks not yet copied, so settle them first: the
  -- snapshot then shows that nothing this migration adds (details saves, the one-time repair) touches anyone else.
  perform social.member_interests_copy_legacy(taxonomy.active_version());
  other := (select string_agg(member_id::text || node_id, ',' order by member_id, node_id) from social.member_interest_nodes
            where member_id not in (select pg_temp.u(n) from unnest(array['02', '03']) n));

  -- 2. My Interests off: details write member_topics only, exactly as before.
  perform pg_temp.switch('ux13_my_interests', false);
  r := pg_temp.details('03', array['food', 'sports']);
  perform pg_temp.ok(r ->> 'error' is null, 'details save with My Interests off: ' || coalesce(r ->> 'error', ''));
  perform pg_temp.ok(pg_temp.legacy('03') = array['food', 'sports'], 'legacy interests saved with the switch off');
  perform pg_temp.ok(pg_temp.mine('03') = '{}'::text[], 'My Interests untouched with the switch off: ' || array_to_string(pg_temp.mine('03'), ','));

  -- 1. My Interests on (switching it on copies 03's legacy picks, as designed in 20270126300000).
  perform pg_temp.switch('ux13_my_interests', true);
  perform pg_temp.ok(pg_temp.mine('03') = array['int.food', 'int.sports'], 'switching on copies the legacy picks once');
  -- 02 completes first run after the switch went on (the defect): food, sports and the deprecated music.
  r := pg_temp.details('02', array['food', 'sports', 'music']);
  perform pg_temp.ok(r ->> 'error' is null, 'details save with My Interests on: ' || coalesce(r ->> 'error', ''));
  perform pg_temp.ok(pg_temp.legacy('02') = array['food', 'music', 'sports'], 'legacy interests saved as before');
  perform pg_temp.ok(pg_temp.mine('02') = array['int.food', 'int.sports'],
                     'first-run picks reach My Interests, never a deprecated one: ' || array_to_string(pg_temp.mine('02'), ','));
  perform pg_temp.ok(pg_temp.read('02') = array['int.food', 'int.sports'],
                     'app_my_interests shows the first-run picks: ' || array_to_string(pg_temp.read('02'), ','));
  perform pg_temp.ok((select bool_and(source = 'legacy_copy' and consented_at is null) from social.member_interest_nodes
                      where member_id = pg_temp.u('02')), 'added as a legacy copy, no consent assumed');

  -- 3. Idempotent: saving again and rerunning the copy add nothing.
  r := pg_temp.details('02', array['food', 'sports', 'music']);
  perform pg_temp.ok(social.member_interests_copy_legacy(taxonomy.active_version()) = 0, 'the rerun adds nothing');
  perform pg_temp.ok(pg_temp.mine('02') = array['int.food', 'int.sports'], 'still the same two picks');

  -- 4. Removed in My Interests: not re-added by the copy or by a details save without it; details never remove.
  r := pg_temp.q('02', 'select to_jsonb(public.app_set_my_interests(array[''int.food'']::text[], false, null))');
  perform pg_temp.ok(r ->> 'error' is null, 'My Interests save: ' || coalesce(r ->> 'error', ''));
  perform pg_temp.ok(pg_temp.mine('02') = array['int.food'] and not ('sports' = any (pg_temp.legacy('02'))),
                     'My Interests removed sports from both lists');
  perform pg_temp.ok(social.member_interests_copy_legacy(taxonomy.active_version()) = 0, 'the rerun does not re-add sports');
  -- The bystander gains a legacy pick not yet in My Interests: a details save by anyone else must not copy it.
  insert into social.member_topics (user_id, topic) values (pg_temp.u('04'), 'sports');
  r := pg_temp.details('02', array['food', 'money']);
  perform pg_temp.ok(pg_temp.mine('02') = array['int.food', 'int.money'], 'a details save adds money, not sports: '
                     || array_to_string(pg_temp.mine('02'), ','));
  r := pg_temp.details('02', array['money']);
  perform pg_temp.ok(pg_temp.mine('02') = array['int.food', 'int.money'], 'a details save never removes a My Interests pick');

  -- 5. Only the caller's own rows changed (the bystander's pending sports pick was not copied by anyone's save).
  perform pg_temp.ok(pg_temp.mine('04') = array['int.money'], 'a details save copies only the caller''s picks: '
                     || array_to_string(pg_temp.mine('04'), ','));
  perform pg_temp.ok(other is not distinct from (select string_agg(member_id::text || node_id, ',' order by member_id, node_id)
                     from social.member_interest_nodes where member_id not in (select pg_temp.u(n) from unnest(array['02', '03']) n)),
                     'no one else''s My Interests changed');
  -- 6. Topic picks are kept as chosen (03 picks only Home cooking in My Interests: member_topics gets food).
  r := pg_temp.q('03', 'select to_jsonb(public.app_set_my_interests(array[''top.recipes'']::text[], false, null))');
  perform pg_temp.ok(r ->> 'error' is null, 'My Interests topic save: ' || coalesce(r ->> 'error', ''));
  perform pg_temp.ok(pg_temp.mine('03') = array['top.recipes'] and pg_temp.legacy('03') = array['food'],
                     'a topic pick stores the topic and the interest''s legacy slug: ' || array_to_string(pg_temp.mine('03'), ','));
  r := pg_temp.details('03', array['food']);
  perform pg_temp.ok(pg_temp.mine('03') = array['top.recipes'], 'a details save does not widen a topic pick to its interest: '
                     || array_to_string(pg_temp.mine('03'), ','));
  raise notice 'PASS: first-run interests reach My Interests while it is on (20270131000000): added by legacy slug, never deprecated; untouched while off; idempotent; a removed pick stays removed; only the caller';
end $$;

-- 6 (continued). The migration's one-time repair, rerun: adds nothing for 02 or 03, widens no topic pick.
\o /dev/null
\i supabase/migrations/20270131000000_ux13_first_run_interests.sql
\o
do $$
begin
  perform pg_temp.ok(pg_temp.mine('03') = array['top.recipes'], 'the repair does not widen a topic pick: ' || array_to_string(pg_temp.mine('03'), ','));
  perform pg_temp.ok(pg_temp.mine('02') = array['int.food', 'int.money'], 'the repair adds nothing for 02: ' || array_to_string(pg_temp.mine('02'), ','));
  raise notice 'PASS: the one-time repair is idempotent and keeps topic picks as chosen';
end $$;

rollback;
