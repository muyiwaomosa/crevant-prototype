-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 — Engagement & Experience Update, S1 groundwork part 1
-- (20270126000000). One transaction, rolled back. Proves:
--   * every new switch exists, is off, and is listed in app_features as false;
--   * app_post_topics: {} while ux13_post_layout is off; when on, the creator's topics with labels and their interest,
--     in order, for posts the caller may see; nothing for a blocked author (either way), a hidden or deleted post;
--     never the purpose; more than 100 posts refused; a visitor cannot call it (AC-4.6);
--   * member interests: the legacy copy is additive and idempotent, social.member_topics is unchanged and has no
--     trigger, a rerun adds only what is new; the table is closed to members and visitors (server functions only) (AC-2.1-3);
--   * feedback: the new types and statuses are refused while ux13_feedback is off and work when on; app_my_feedback
--     returns only the caller's own items with old types under their new names; linking needs an earlier submission
--     (AC-7.1);
--   * recognition awards: no member can read or write the record; nothing writes it (AC-7.2).
--
--   F 01 founder   C 02 creator   M 03 member   B 04 member who blocks C   K 05 member C blocks
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d13000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if m is null then
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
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
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'ux13-' || n || '@example.test', now() - interval '10 days', '{}'
from unnest(array['01', '02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'ux13_' || right(id::text, 2), display_name = 'Ux13 ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('ux13-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ux13-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ux13-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'ux13 test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'ux13 test: none required');

-- Members' legacy topics exist before the taxonomy is active (as in Production before the copy runs).
insert into social.member_topics (user_id, topic) values (pg_temp.u('03'), 'food'), (pg_temp.u('03'), 'faith'), (pg_temp.u('04'), 'money');
create temporary table snap as select user_id, topic, added_at from social.member_topics;

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "ux13-test-1", "source": {},
  "nodes": [
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"},
    {"id": "int.faith", "kind": "interest", "label": "Faith", "legacy_slug": "faith", "sensitivity": "high"},
    {"id": "top.career_growth", "kind": "topic", "parent": "int.career", "label": "Career growth"},
    {"id": "top.leadership", "kind": "topic", "parent": "int.career", "label": "Leadership"},
    {"id": "top.recipes", "kind": "topic", "parent": "int.food", "label": "Recipes"},
    {"id": "pur.educate", "kind": "purpose", "label": "Educate"}
  ],
  "mappings": []}$j$, 'test', 'ux13 groundwork test taxonomy'), 'test', 'ux13 groundwork test taxonomy');

insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('a1'), pg_temp.u('02'), 'C on leadership.', now() - interval '1 day'),
  (pg_temp.u('a2'), pg_temp.u('02'), 'C on recipes.', now() - interval '1 day'),
  (pg_temp.u('a3'), pg_temp.u('02'), 'C, hidden later.', now() - interval '1 day'),
  (pg_temp.u('a4'), pg_temp.u('02'), 'C, deleted later.', now() - interval '1 day');
select pg_temp.switch('creator_profiles', true);
do $$
begin
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_set_post_labels(%L::uuid, %L, %L::text[], %L))',
    pg_temp.u('a1'), 'int.career', array['top.leadership', 'top.career_growth'], 'pur.educate')) ? 'error' is false, 'labels set on a1');
  perform pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_set_post_labels(%L::uuid, %L, %L::text[], null))',
    pg_temp.u('a2'), 'int.food', array['top.recipes'])) ? 'error' is false, 'labels set on a2');
  perform pg_temp.q('02', format('select to_jsonb(public.app_set_post_labels(%L::uuid, %L, %L::text[], null))', pg_temp.u('a3'), 'int.food', array['top.recipes']));
  perform pg_temp.q('02', format('select to_jsonb(public.app_set_post_labels(%L::uuid, %L, %L::text[], null))', pg_temp.u('a4'), 'int.food', array['top.recipes']));
end $$;
update social.posts set hidden_at = now() where id = pg_temp.u('a3');
update social.posts set deleted_at = now() where id = pg_temp.u('a4');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('04'), pg_temp.u('02')), (pg_temp.u('02'), pg_temp.u('05'));

-- ===========================================================================
-- 1. Switches
do $$
declare
  f jsonb := pg_temp.q('03', 'select public.app_features()');
  k text;
begin
  foreach k in array array['ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
                           'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions'] loop
    perform pg_temp.ok((select s.enabled from ops.feature_switches s where s.feature = k) is false, k || ' exists and is off');
    perform pg_temp.ok(f -> k = 'false'::jsonb, k || ' is listed in app_features as false');
  end loop;
  perform pg_temp.ok(f ? 'ads' and f ? 'rewards', 'app_features keeps its earlier keys');
  raise notice 'PASS: ux13 groundwork: the ten SP-UX-002 v1.3 switches exist, are off, and app_features lists them as false with its earlier keys kept';
end $$;

-- ===========================================================================
-- 2. Public post topics
do $$
declare
  ids text := format('array[%L, %L, %L, %L]::uuid[]', pg_temp.u('a1'), pg_temp.u('a2'), pg_temp.u('a3'), pg_temp.u('a4'));
  r jsonb;
begin
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_post_topics(' || ids || ')') = '{}'::jsonb, 'post topics are {} while ux13_post_layout is off');
  perform pg_temp.switch('ux13_post_layout', true);
  r := pg_temp.q('03', 'select public.app_post_topics(' || ids || ')');
  perform pg_temp.ok(r -> pg_temp.u('a1')::text = '[{"id": "top.leadership", "label": "Leadership", "interest": "int.career", "interest_label": "Career"},
                                                   {"id": "top.career_growth", "label": "Career growth", "interest": "int.career", "interest_label": "Career"}]'::jsonb,
                     'a1 has its two topics in the creator''s order, with their interest: ' || coalesce(r::text, 'null'));
  perform pg_temp.ok(r -> pg_temp.u('a2')::text -> 0 ->> 'id' = 'top.recipes', 'a2 has its topic');
  perform pg_temp.ok(not (r ? pg_temp.u('a3')::text) and not (r ? pg_temp.u('a4')::text), 'nothing for a hidden or deleted post');
  perform pg_temp.ok(r::text !~ 'pur\.' and r::text !~ 'int\.career"[^}]*"id"', 'never the purpose');
  perform pg_temp.ok(pg_temp.q('04', 'select public.app_post_topics(' || ids || ')') = '{}'::jsonb, 'nothing for a member who blocked the author');
  perform pg_temp.ok(pg_temp.q('05', 'select public.app_post_topics(' || ids || ')') = '{}'::jsonb, 'nothing for a member the author blocked');
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_post_topics((select array_agg(gen_random_uuid()) from generate_series(1, 101)))') ->> 'error' = 'too_many',
                     'more than 100 posts are refused');
  perform pg_temp.ok(pg_temp.q(null, 'select public.app_post_topics(' || ids || ')') ? 'error', 'a visitor cannot call it');
  perform pg_temp.switch('ux13_post_layout', false);
  raise notice 'PASS: ux13 groundwork: app_post_topics gives the creator''s topics (labels, interest, order) only while ux13_post_layout is on, only for posts the caller may see (no block either way, not hidden or deleted), never the purpose; over 100 refused; visitors refused';
end $$;

-- ===========================================================================
-- 3. Member interests
do $$
declare
  n integer;
begin
  -- Nothing was copied when the migration ran without an active version here; the copy is idempotent and additive.
  n := social.member_interests_copy_legacy(taxonomy.active_version());
  perform pg_temp.ok(n >= 3 and (select count(*) from social.member_interest_nodes where member_id in (pg_temp.u('03'), pg_temp.u('04'))) = 3,
                     'the copy adds one interest per legacy topic: ' || n);
  perform pg_temp.ok(social.member_interests_copy_legacy(taxonomy.active_version()) = 0, 'running the copy again adds nothing');
  perform pg_temp.ok((select string_agg(member_id::text || node_id || source, ',' order by member_id, node_id) from social.member_interest_nodes
                      where member_id in (pg_temp.u('03'), pg_temp.u('04')))
                     = pg_temp.u('03')::text || 'int.faithlegacy_copy,' || pg_temp.u('03')::text || 'int.foodlegacy_copy,' || pg_temp.u('04')::text || 'int.moneylegacy_copy',
                     'the copied interests');
  perform pg_temp.ok((select count(*) from social.member_interest_nodes where node_id = 'int.faith' and consented_at is not null) = 0,
                     'a copied high-sensitivity interest carries no consent');
  perform pg_temp.ok((select count(*) from (select user_id, topic, added_at from social.member_topics except select * from snap) d) = 0
                     and (select count(*) from social.member_topics) = (select count(*) from snap), 'social.member_topics is unchanged');
  perform pg_temp.ok(not exists (select 1 from pg_trigger where tgrelid = 'social.member_topics'::regclass and not tgisinternal), 'no trigger on the old table');
  -- A legacy topic added later is copied when the copy is rerun, and a member's own choice is never replaced.
  insert into social.member_interest_nodes (member_id, node_id, source) values (pg_temp.u('05'), 'int.money', 'member');
  insert into social.member_topics (user_id, topic) values (pg_temp.u('05'), 'food'), (pg_temp.u('05'), 'money');
  perform pg_temp.ok(social.member_interests_copy_legacy(taxonomy.active_version()) = 1, 'the rerun adds only the new legacy topic');
  perform pg_temp.ok((select count(*) from social.member_interest_nodes where member_id = pg_temp.u('05')) = 2, 'the rerun gave the member food and kept money');
  perform pg_temp.ok((select source from social.member_interest_nodes where member_id = pg_temp.u('05') and node_id = 'int.money') = 'member', 'a member''s own choice is kept');
  -- Row-level security: own rows only, no direct writes.
  perform pg_temp.ok(pg_temp.q('03', 'select jsonb_agg(node_id) from social.member_interest_nodes') ? 'error', 'a member cannot read the table directly');
  perform pg_temp.ok((select c.relrowsecurity from pg_class c where c.oid = 'social.member_interest_nodes'::regclass)
                     and not has_table_privilege('authenticated', 'social.member_interest_nodes', 'select,insert,update,delete')
                     and not has_table_privilege('anon', 'social.member_interest_nodes', 'select'), 'row-level security on, no grant to members or visitors');
  perform pg_temp.ok(pg_temp.q('03', format('insert into social.member_interest_nodes (member_id, node_id) values (%L, ''int.money'') returning to_jsonb(node_id)', pg_temp.u('03'))) ? 'error',
                     'a member cannot write interests directly');
  perform pg_temp.ok(pg_temp.q('03', format('delete from social.member_interest_nodes where member_id = %L returning to_jsonb(node_id)', pg_temp.u('03'))) ? 'error',
                     'a member cannot delete interests directly');
  perform pg_temp.ok(pg_temp.q(null, 'select jsonb_agg(node_id) from social.member_interest_nodes') ? 'error', 'a visitor reads nothing');
  raise notice 'PASS: ux13 groundwork: member interests are copied additively and idempotently from legacy topics (no consent assumed), the old table is unchanged and carries no trigger, a rerun adds only new legacy topics and keeps a member''s own choice; members and visitors cannot read or write the table directly (server functions only)';
end $$;

-- ===========================================================================
-- 4. Feedback types and statuses
do $$
declare
  r jsonb;
  first_id uuid;
  later_id uuid;
begin
  perform pg_temp.ok(pg_temp.q('03', format('select to_jsonb(public.app_feedback_submit(''bug'', ''home'', ''The feed stopped loading today.'', %L))', gen_random_uuid())) ->> 'error' = 'invalid_category',
                     'a new type is refused while ux13_feedback is off');
  perform pg_temp.ok(pg_temp.q('03', 'select to_jsonb(count(*)) from public.app_my_feedback()') ->> 'error' = 'not_available', 'my feedback is not available while off');
  r := pg_temp.q('03', format('select to_jsonb(public.app_feedback_submit(''problem'', ''home'', ''An old style report of a problem.'', %L))', gen_random_uuid()));
  perform pg_temp.ok(not (r ? 'error'), 'the old types still work: ' || r::text);
  first_id := (r #>> '{}')::uuid;
  update ops.feedback set created_at = now() - interval '1 hour' where id = first_id;  -- one transaction: make it truly earlier
  perform pg_temp.ok(pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_set_status(%L, ''accepted''))', first_id)) ->> 'error' = 'invalid_status',
                     'a new status is refused while off');

  perform pg_temp.switch('ux13_feedback', true);
  r := pg_temp.q('03', format('select to_jsonb(public.app_feedback_submit(''bug'', ''home'', ''The feed stopped loading today.'', %L))', gen_random_uuid()));
  perform pg_temp.ok(not (r ? 'error'), 'a new type works when on: ' || r::text);
  later_id := (r #>> '{}')::uuid;
  perform pg_temp.q('04', format('select to_jsonb(public.app_feedback_submit(''general'', ''other'', ''Someone else''''s note here.'', %L))', gen_random_uuid()));
  r := pg_temp.q('03', 'select jsonb_agg(jsonb_build_array(type, status) order by created_at, type) from public.app_my_feedback()');
  perform pg_temp.ok(r = '[["bug", "new"], ["bug", "new"]]'::jsonb, 'my feedback lists only my own, the old type shown as its new name: ' || r::text);
  perform pg_temp.ok(pg_temp.q('03', 'select jsonb_agg(f) from public.app_my_feedback() f')::text !~ 'note|history|submitter', 'never notes, history or submitter');

  perform pg_temp.ok(not (pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_set_status(%L, ''verified''))', first_id)) ? 'error'), 'a new status works when on');
  perform pg_temp.ok(pg_temp.q('03', format('select to_jsonb(status) from public.app_my_feedback() where id = %L', first_id)) = '"verified"'::jsonb, 'the member sees the new status');
  perform pg_temp.ok(pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_set_status(%L, ''linked''))', later_id)) ->> 'error' = 'invalid_status',
                     'linked is set only through the link function');
  perform pg_temp.ok(pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_set_status(%L, ''recognised''))', first_id)) ->> 'error' = 'invalid_status',
                     'recognised is set only with a recognition award');
  update ops.feedback set status = 'recognised' where id = first_id;
  perform pg_temp.ok(pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_set_status(%L, ''accepted''))', first_id)) ->> 'error' = 'recognised_use_reversal',
                     'a recognised submission leaves recognised only through the reversal');
  perform pg_temp.ok((select status = 'recognised' from ops.feedback where id = first_id), 'and its status is unchanged');
  update ops.feedback set status = 'verified' where id = first_id;
  perform pg_temp.ok(pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_link(%L, %L))', first_id, later_id)) ? 'error', 'an earlier submission cannot link to a later one');
  perform pg_temp.ok(pg_temp.q('03', format('select to_jsonb(public.app_founder_feedback_link(%L, %L))', later_id, first_id)) ? 'error', 'a member cannot link');
  perform pg_temp.ok(not (pg_temp.q('01', format('select to_jsonb(public.app_founder_feedback_link(%L, %L))', later_id, first_id)) ? 'error'), 'the founder links a later duplicate');
  perform pg_temp.ok((select status = 'linked' and duplicate_of = first_id from ops.feedback where id = later_id), 'linked with duplicate_of');
  perform pg_temp.ok((select count(*) from ops.feedback_actions where feedback_id = later_id and to_status = 'linked') = 1, 'the link is recorded');
  perform pg_temp.switch('ux13_feedback', false);
  raise notice 'PASS: ux13 groundwork: new feedback types and statuses only while ux13_feedback is on (old ones unchanged); my feedback lists only the caller''s own items under the new names, never notes; duplicates link to the earlier submission, founder only, recorded';
end $$;

-- ===========================================================================
-- 5. Recognition awards
do $$
begin
  perform pg_temp.ok((select count(*) from sim.recognition_awards) = 0, 'no recognition award is recorded (the award path is behind feedback_recognition, off)');
  perform pg_temp.ok(pg_temp.q('03', 'select to_jsonb(count(*)) from sim.recognition_awards') ? 'error', 'a member cannot read the award record');
  perform pg_temp.ok(pg_temp.q('01', 'select to_jsonb(count(*)) from sim.recognition_awards') ? 'error', 'nor can the founder directly');
  -- The point rule arrives with S6 (20270126400000, tested in 810); without it, the groundwork adds none.
  perform pg_temp.ok(to_regprocedure('sim.feedback_recognition_points(uuid)') is not null
                     or not exists (select 1 from sim.point_rules where action = 'feedback_recognition'), 'no point rule is added by the groundwork');
  raise notice 'PASS: ux13 groundwork: the recognition award record exists, is empty, and is closed to members; no point rule is added';
end $$;

rollback;
