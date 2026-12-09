-- TEST ONLY (throwaway databases). SP-UX-002 v1.3 — Engagement & Experience Update, S4 topics, My Interests and
-- Discover (20270126300000). One transaction, rolled back. Proves:
--   * three topics (AC-4.6-3, AC-4.1-3): with ux13_three_topics off, exactly as before (2 topics beneath one subject,
--     a third or a cross-subject topic refused); on, up to 3 topics from any subjects, the first topic's interest
--     is the subject (primary), a 4th is refused, a given subject must be the first topic's, the legacy topic must
--     still agree, an inactive topic is refused; earlier 1 and 2 topic posts stay valid; the public tags show all
--     three in order; the event record holds 3;
--   * My Interests (AC-2.1-2 to 5): refused while ux13_my_interests is off; switching it on copies the legacy
--     interests once (no consent assumed); reads and writes only the caller's own rows; "All of" an interest keeps
--     only the interest; a topic does not store its interest; a high-sensitivity pick needs consent (asked once per
--     area, stored as consented_at); the suggestions preference is stored per member (default on); social.member_topics
--     follows by legacy slug; invalid and too many picks refused; rate limited; visitors and direct table access refused;
--   * Discover (AC-3.5, AC-5-3): refused while ux13_discover is off; the catalog of interests and topics with
--     synonyms; topic and interest pages by topic id (visible posts only: no block either way, never hidden, deleted
--     or muted; an interest page includes its subject, its topics and its legacy topic), paged, unknown ids refused;
--     Popular Posts by unique viewers with kind filters, never the caller's own; one search across creators, topics
--     (synonyms: "soccer" finds Football (Soccer)) and posts, blocked members never found.
--
--   F 01 founder   C 02 creator   M 03 member   B 04 member who blocks C   X 05 second creator
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d14000' || n)::uuid $$;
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
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.labels(m text, post text, subject text, topics text[]) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_set_post_labels(%L::uuid, %L, %L::text[], null)', pg_temp.u(post), subject, topics));
$$;
create function pg_temp.rows(m text, sql text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select coalesce(jsonb_agg(to_jsonb(r)), ''[]''::jsonb) from (%s) r', sql));
$$;
create function pg_temp.ids(r jsonb) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'id' order by o), '{}') from jsonb_array_elements(r) with ordinality e(x, o);
$$;
create function pg_temp.set_interests(m text, nodes text[], consent boolean, sugg boolean) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_set_my_interests(%L::text[], %L, %L)', nodes, consent, sugg));
$$;
create function pg_temp.mine(m text) returns text[] language sql as $$
  select coalesce(array_agg(node_id order by node_id), '{}') from social.member_interest_nodes where member_id = pg_temp.u(m);
$$;
create function pg_temp.legacy(m text) returns text[] language sql as $$
  select coalesce(array_agg(topic order by topic), '{}') from social.member_topics where user_id = pg_temp.u(m);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'ux13s4-' || n || '@example.test', now() - interval '10 days', '{}'
from unnest(array['01', '02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'ux13s4_' || right(id::text, 2), display_name = 'Topic Tester ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05']) n);
update public.profiles set display_name = 'Grace Mensah' where id = pg_temp.u('02');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('ux13s4-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ux13s4-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ux13s4-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'ux13 s4 test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'ux13 s4 test: none required');

-- M's legacy interests exist before My Interests is switched on (as in Production).
delete from social.member_interest_nodes where member_id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05']) n);
insert into social.member_topics (user_id, topic) values (pg_temp.u('03'), 'food'), (pg_temp.u('03'), 'faith'), (pg_temp.u('04'), 'money');

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "ux13-s4-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"},
    {"id": "int.sports", "kind": "interest", "label": "Sports", "legacy_slug": "sports"},
    {"id": "int.faith", "kind": "interest", "label": "Faith & Spirituality", "legacy_slug": "faith", "sensitivity": "high"},
    {"id": "int.career", "kind": "interest", "label": "Career & work", "status": "proposed"},
    {"id": "top.recipes", "kind": "topic", "parent": "int.food", "label": "Home cooking & recipes", "synonyms": ["baking"]},
    {"id": "top.african", "kind": "topic", "parent": "int.food", "label": "African cuisine"},
    {"id": "top.budgeting", "kind": "topic", "parent": "int.money", "label": "Budgeting"},
    {"id": "top.football", "kind": "topic", "parent": "int.sports", "label": "Football (Soccer)", "synonyms": ["soccer"]},
    {"id": "top.prayer", "kind": "topic", "parent": "int.faith", "label": "Prayer", "sensitivity": "high"},
    {"id": "top.leadership", "kind": "topic", "parent": "int.career", "label": "Leadership"},
    {"id": "top.old", "kind": "topic", "parent": "int.food", "label": "Old topic", "status": "deprecated"},
    {"id": "pur.educate", "kind": "purpose", "label": "Educate"}
  ],
  "mappings": []}$j$, 'test', 'ux13 s4 test taxonomy'), 'test', 'ux13 s4 test taxonomy');

-- Only this test's posts are live.
update social.posts set deleted_at = now() where deleted_at is null and author_id::text not like '00000000-0000-4000-8000-0000d14000%';
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('a1'), pg_temp.u('02'), 'Sunday jollof and the derby after.', null, now() - interval '1 day'),
  (pg_temp.u('a2'), pg_temp.u('02'), 'Two food topics.', null, now() - interval '2 days'),
  (pg_temp.u('a3'), pg_temp.u('02'), 'Four topics, refused.', null, now() - interval '3 days'),
  (pg_temp.u('a4'), pg_temp.u('02'), 'Money first, legacy money.', 'money', now() - interval '4 days'),
  (pg_temp.u('a5'), pg_temp.u('02'), 'Legacy food topic only.', 'food', now() - interval '5 days'),
  (pg_temp.u('a6'), pg_temp.u('02'), 'Hidden recipes later.', null, now() - interval '6 days'),
  (pg_temp.u('a7'), pg_temp.u('02'), 'Deleted recipes later.', null, now() - interval '6 days'),
  (pg_temp.u('b1'), pg_temp.u('05'), 'X on recipes, muted by M.', null, now() - interval '1 hour'),
  (pg_temp.u('c1'), pg_temp.u('03'), 'M on budgeting soccer kits.', null, now() - interval '2 hours');
select pg_temp.switch('creator_profiles', true);

-- ===========================================================================
-- 1. Three topics
do $$
declare
  r jsonb;
begin
  -- Off: exactly as before.
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a1', null, array['top.recipes', 'top.african', 'top.football'])) ~ 'too_many_post_topics',
                     'off: a third topic is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a1', null, array['top.recipes', 'top.football'])) ~ 'topic_not_in_subject',
                     'off: a topic under another subject is refused');
  r := pg_temp.labels('02', 'a2', 'int.food', array['top.recipes', 'top.african']);
  perform pg_temp.ok(r ? 'error' is false and r -> 'topics' = '["top.recipes", "top.african"]'::jsonb, 'off: two topics beneath one subject');

  perform pg_temp.switch('ux13_three_topics', true);
  r := pg_temp.labels('02', 'a1', null, array['top.recipes', 'top.football', 'top.budgeting']);
  perform pg_temp.ok(r ? 'error' is false and r ->> 'subject' = 'int.food'
                     and r -> 'topics' = '["top.recipes", "top.football", "top.budgeting"]'::jsonb,
                     'on: three topics from three subjects; the subject is the first topic''s interest: ' || r::text);
  perform pg_temp.ok((select string_agg(x.facet || ':' || x.node_id || ':' || x.role, ',' order by x.facet, x.role, x.node_id)
                      from intel.post_labels x where x.post_id = pg_temp.u('a1') and x.source = 'creator')
                     = 'interest:int.food:primary,topic:top.recipes:primary,topic:top.budgeting:secondary,topic:top.football:secondary',
                     'on: the first topic is primary, the others secondary, the subject is stored once');
  perform pg_temp.ok((select e.topics from intel.creator_label_events e where e.post_id = pg_temp.u('a1') order by e.id desc limit 1)
                     = array['top.recipes', 'top.football', 'top.budgeting'], 'on: the event record holds the three topics');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a3', null, array['top.recipes', 'top.football', 'top.budgeting', 'top.african'])) ~ 'too_many_post_topics',
                     'on: a 4th topic is refused');
  perform pg_temp.ok((select count(*) from intel.post_labels x where x.post_id = pg_temp.u('a3')) = 0, 'on: a refused 4th topic writes nothing');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a3', 'int.sports', array['top.recipes', 'top.football'])) ~ 'topic_not_in_subject',
                     'on: a given subject must be the first topic''s');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a4', null, array['top.recipes', 'top.budgeting'])) ~ 'subject_mismatch',
                     'on: the subject must still agree with the post''s legacy topic');
  r := pg_temp.labels('02', 'a4', null, array['top.budgeting', 'top.recipes']);
  perform pg_temp.ok(r ->> 'subject' = 'int.money', 'on: a money-first post with the legacy topic money is accepted');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a3', null, array['top.old'])) ~ 'invalid_label', 'on: a deprecated topic cannot be chosen');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a3', null, array['int.food'])) ~ 'invalid_label', 'on: an interest is not a topic');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('03', 'a3', null, array['top.recipes'])) ~ 'not_found', 'on: never another member''s post');
  -- Earlier posts stay valid; the public tags show the three in order.
  perform pg_temp.switch('ux13_post_layout', true);
  r := pg_temp.q('03', format('select public.app_post_topics(array[%L, %L]::uuid[])', pg_temp.u('a1'), pg_temp.u('a2')));
  perform pg_temp.ok(pg_temp.ids(r -> pg_temp.u('a1')::text) = array['top.recipes', 'top.football', 'top.budgeting']
                     and pg_temp.ids(r -> pg_temp.u('a2')::text) = array['top.recipes', 'top.african'],
                     'public tags: three in the creator''s order, and the earlier two-topic post unchanged: ' || r::text);
  -- Off again: the limits of before.
  perform pg_temp.switch('ux13_three_topics', false);
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a3', null, array['top.recipes', 'top.african', 'top.recipes', 'top.football'])) ~ 'too_many_post_topics',
                     'off again: a third topic is refused');
  raise notice 'PASS: ux13 S4: three topics only while ux13_three_topics is on (any subjects, the first topic''s interest is the subject, a 4th refused, the legacy topic still agrees, deprecated topics refused); off, exactly as before; earlier posts stay valid and the public tags show three in order';
end $$;

-- Topic page fixtures: labels on more posts (switch on for the cross-subject one), then hide, delete, mute, block.
select pg_temp.switch('ux13_three_topics', true);
do $$
begin
  perform pg_temp.ok(pg_temp.labels('02', 'a6', null, array['top.recipes']) ? 'error' is false, 'a6 labelled');
  perform pg_temp.ok(pg_temp.labels('02', 'a7', null, array['top.recipes']) ? 'error' is false, 'a7 labelled');
  perform pg_temp.ok(pg_temp.labels('05', 'b1', null, array['top.recipes']) ? 'error' is false, 'b1 labelled');
  perform pg_temp.ok(pg_temp.labels('03', 'c1', null, array['top.budgeting', 'top.football']) ? 'error' is false, 'm1 labelled');
end $$;
update social.posts set hidden_at = now() where id = pg_temp.u('a6');
update social.posts set deleted_at = now() where id = pg_temp.u('a7');
insert into social.mutes (member_id, creator_id) values (pg_temp.u('03'), pg_temp.u('05'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('04'), pg_temp.u('02'));

-- ===========================================================================
-- 2. My Interests
do $$
declare
  r jsonb;
  n integer;
begin
  -- Off: nothing.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select public.app_my_interests()')) ~ 'not_available', 'off: reading is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.set_interests('03', array['int.food'], false, null)) ~ 'not_available', 'off: saving is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select public.app_topic_catalog()')) ~ 'not_available', 'off: the catalog is refused');
  perform pg_temp.ok(pg_temp.mine('03') = '{}', 'off: nothing is copied yet');

  -- Switched on (any path): the legacy interests are copied once, without consent.
  perform pg_temp.switch('ux13_my_interests', true);
  perform pg_temp.ok(pg_temp.mine('03') = array['int.faith', 'int.food'] and pg_temp.mine('04') = array['int.money'],
                     'switching on copies the legacy interests: ' || array_to_string(pg_temp.mine('03'), ','));
  perform pg_temp.ok((select bool_and(m.source = 'legacy_copy' and m.consented_at is null) from social.member_interest_nodes m
                      where m.member_id = pg_temp.u('03')), 'the copy assumes no consent');
  r := pg_temp.q('03', 'select public.app_my_interests()');
  perform pg_temp.ok((r ->> 'available')::boolean and (r ->> 'suggestions_on')::boolean
                     and (select array_agg(x ->> 'id' order by x ->> 'id') from jsonb_array_elements(r -> 'nodes') x) = array['int.faith', 'int.food']
                     and (select bool_and(not (x ->> 'consented')::boolean) from jsonb_array_elements(r -> 'nodes') x),
                     'reading: the caller''s own picks, consent shown, suggestions on by default: ' || r::text);
  perform pg_temp.ok(pg_temp.ids(pg_temp.q('05', 'select public.app_my_interests()') -> 'nodes') = '{}', 'reading: never another member''s');

  -- "All of" an interest keeps only the interest; a topic does not store its interest; the legacy table follows.
  r := pg_temp.set_interests('03', array['int.food', 'top.recipes', 'top.leadership', 'int.faith'], false, null);
  perform pg_temp.ok(r ? 'error' is false and pg_temp.mine('03') = array['int.faith', 'int.food', 'top.leadership'],
                     'saving: All of Food keeps the interest only, Leadership is stored without Career: ' || r::text);
  perform pg_temp.ok(pg_temp.legacy('03') = array['faith', 'food'], 'dual write: the legacy interests follow by legacy slug');
  r := pg_temp.set_interests('03', array['top.recipes', 'top.budgeting'], false, null);
  perform pg_temp.ok(pg_temp.mine('03') = array['top.budgeting', 'top.recipes'] and pg_temp.legacy('03') = array['food', 'money'],
                     'dual write: a topic keeps its interest''s legacy slug, removed interests leave: ' || array_to_string(pg_temp.legacy('03'), ','));
  perform pg_temp.ok(pg_temp.mine('04') = array['int.money'] and pg_temp.legacy('04') = array['money'], 'another member is untouched');

  -- A sensitive (high) pick needs consent, asked once per area.
  r := pg_temp.set_interests('03', array['top.recipes', 'top.prayer'], false, null);
  perform pg_temp.ok(pg_temp.err(r) ~ 'consent_required' and pg_temp.mine('03') = array['top.budgeting', 'top.recipes'],
                     'consent: a high pick without consent is refused and nothing changes');
  r := pg_temp.set_interests('03', array['top.recipes', 'top.prayer'], true, null);
  perform pg_temp.ok(r ? 'error' is false and (select m.consented_at is not null from social.member_interest_nodes m
                                               where m.member_id = pg_temp.u('03') and m.node_id = 'top.prayer'),
                     'consent: with consent the pick is stored with consented_at');
  perform pg_temp.ok((select m.consented_at is null from social.member_interest_nodes m where m.member_id = pg_temp.u('03') and m.node_id = 'top.recipes'),
                     'consent: a standard pick carries no consent');
  r := pg_temp.set_interests('03', array['top.recipes', 'top.prayer', 'int.faith'], false, null);
  perform pg_temp.ok(r ? 'error' is false and pg_temp.mine('03') = array['int.faith', 'top.recipes'],
                     'consent: asked once per area; All of Faith then needs none and replaces Prayer: ' || r::text);
  perform pg_temp.ok((select m.consented_at is not null from social.member_interest_nodes m where m.member_id = pg_temp.u('03') and m.node_id = 'int.faith'),
                     'consent: a sensitive pick added later carries its area''s consent');
  r := pg_temp.set_interests('04', array['int.money', 'int.faith'], false, null);
  perform pg_temp.ok(pg_temp.err(r) ~ 'consent_required', 'consent: another member is asked for their own');

  -- The suggestions preference, per member.
  r := pg_temp.set_interests('03', array['top.recipes', 'int.faith'], false, false);
  perform pg_temp.ok(r ? 'error' is false and not (r ->> 'suggestions_on')::boolean
                     and (select not s.suggestions_on from social.member_interest_settings s where s.member_id = pg_temp.u('03')),
                     'suggestions: switched off and stored for the member');
  perform pg_temp.ok((pg_temp.q('04', 'select public.app_my_interests()') ->> 'suggestions_on')::boolean, 'suggestions: another member keeps the default');
  r := pg_temp.set_interests('03', array['top.recipes', 'int.faith'], false, null);
  perform pg_temp.ok(not (r ->> 'suggestions_on')::boolean, 'suggestions: null keeps the stored value');

  -- Refusals.
  perform pg_temp.ok(pg_temp.err(pg_temp.set_interests('03', array['top.old'], false, null)) ~ 'invalid_interest', 'a deprecated topic is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.set_interests('03', array['pur.educate'], false, null)) ~ 'invalid_interest', 'a purpose is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.set_interests('03', array['int.nope'], false, null)) ~ 'invalid_interest', 'an unknown id is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.set_interests('03', array(select 'top.x' || g from generate_series(1, 101) g), false, null)) ~ 'too_many_interests',
                     'more than 100 picks are refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, 'select public.app_my_interests()')) ~ 'permission denied', 'visitors cannot read');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, 'select public.app_set_my_interests(''{}''::text[])')) ~ 'permission denied', 'visitors cannot save');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select count(*)::int::text::jsonb from social.member_interest_settings')) ~ 'permission denied',
                     'members cannot read the preference table directly');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select count(*)::int::text::jsonb from social.member_interest_nodes')) ~ 'permission denied',
                     'members cannot read the interests table directly');

  -- Rate limited (60 changes an hour, shared with the other settings); a save that changes nothing is not counted.
  n := (select count(*) from social.content_actions a where a.member_id = pg_temp.u('03') and a.action = 'interests_setting');
  perform pg_temp.ok(n > 0, 'every change is counted');
  perform pg_temp.set_interests('03', array['top.recipes', 'int.faith'], false, false);
  perform pg_temp.ok((select count(*) from social.content_actions a where a.member_id = pg_temp.u('03') and a.action = 'interests_setting') = n,
                     'a save that changes nothing is not counted');
  insert into social.content_actions (member_id, action) select pg_temp.u('03'), 'interests_setting' from generate_series(1, 60);
  perform pg_temp.ok(pg_temp.err(pg_temp.set_interests('03', array['top.recipes'], false, null)) ~ 'rate_limited', 'over 60 changes an hour are refused');
  perform pg_temp.ok(pg_temp.mine('03') = array['int.faith', 'top.recipes'], 'a refused save changes nothing');

  -- Off again: refused, the rows are kept.
  perform pg_temp.switch('ux13_my_interests', false);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select public.app_my_interests()')) ~ 'not_available', 'off again: refused');
  perform pg_temp.ok(pg_temp.mine('03') = array['int.faith', 'top.recipes'], 'off again: the member''s picks are kept');
  raise notice 'PASS: ux13 S4: My Interests only while ux13_my_interests is on; switching on copies legacy interests once; the caller''s own rows only; All of an interest, topics without their interest, consent once per area for sensitive picks (consented_at), the suggestions preference per member, legacy interests kept in step; invalid, too many, visitors, direct access and over-limit saves refused';
end $$;

-- ===========================================================================
-- 3. Discover
insert into social.post_views (viewer_id, post_id, basis) values
  (pg_temp.u('01'), pg_temp.u('a2'), 'visible'), (pg_temp.u('04'), pg_temp.u('a2'), 'visible'), (pg_temp.u('05'), pg_temp.u('a2'), 'visible'),
  (pg_temp.u('01'), pg_temp.u('a1'), 'visible'), (pg_temp.u('03'), pg_temp.u('a6'), 'visible'), (pg_temp.u('04'), pg_temp.u('a6'), 'visible'),
  (pg_temp.u('05'), pg_temp.u('a6'), 'visible'), (pg_temp.u('01'), pg_temp.u('a6'), 'visible');
update social.posts set media_kind = 'photo' where id = pg_temp.u('a1');
do $$
declare
  r jsonb;
begin
  -- Off: nothing.
  perform pg_temp.ok(pg_temp.err(pg_temp.rows('03', 'select * from public.app_topic_posts(''top.recipes'')')) ~ 'not_available', 'off: topic pages refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.rows('03', 'select * from public.app_popular_posts()')) ~ 'not_available', 'off: Popular Posts refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select public.app_search_all(''soccer'')')) ~ 'not_available', 'off: search refused');

  perform pg_temp.switch('ux13_discover', true);
  -- The catalog.
  r := pg_temp.q('03', 'select public.app_topic_catalog()');
  perform pg_temp.ok((r ->> 'available')::boolean and pg_temp.ids(r -> 'interests') = array['int.food', 'int.money', 'int.sports', 'int.faith', 'int.career']
                     and pg_temp.ids((select x -> 'topics' from jsonb_array_elements(r -> 'interests') x where x ->> 'id' = 'int.food')) = array['top.recipes', 'top.african']
                     and (select x -> 'topics' -> 0 -> 'synonyms' from jsonb_array_elements(r -> 'interests') x where x ->> 'id' = 'int.sports') = '["soccer"]'::jsonb
                     and (select x ->> 'sensitivity' from jsonb_array_elements(r -> 'interests') x where x ->> 'id' = 'int.faith') = 'high',
                     'catalog: the interests in order with their active topics, synonyms and sensitivity: ' || r::text);

  -- A topic page: labelled, visible posts, newest first; never hidden, deleted or muted.
  r := pg_temp.rows('03', 'select * from public.app_topic_posts(''top.recipes'')');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('a1')::text, pg_temp.u('a2')::text, pg_temp.u('a4')::text],
                     'topic page: the visible recipes posts, newest first (hidden, deleted and muted left out): ' || r::text);
  r := pg_temp.rows('05', 'select * from public.app_topic_posts(''top.recipes'')');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('b1')::text, pg_temp.u('a1')::text, pg_temp.u('a2')::text, pg_temp.u('a4')::text], 'topic page: X sees its own and C''s');
  perform pg_temp.ok(pg_temp.ids(pg_temp.rows('04', 'select * from public.app_topic_posts(''top.recipes'')')) = array[pg_temp.u('b1')::text],
                     'topic page: a blocked author never appears (B blocked C)');
  perform pg_temp.ok(pg_temp.ids(pg_temp.rows('02', 'select * from public.app_topic_posts(''top.recipes'')')) = array[pg_temp.u('b1')::text, pg_temp.u('a1')::text, pg_temp.u('a2')::text, pg_temp.u('a4')::text],
                     'topic page: C sees X (no mute)');
  -- An interest page: its subject, its topics and its legacy topic.
  r := pg_temp.rows('03', 'select * from public.app_topic_posts(''int.food'')');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('a1')::text, pg_temp.u('a2')::text, pg_temp.u('a4')::text, pg_temp.u('a5')::text],
                     'interest page: subject, topics (a4 has recipes second) and the legacy topic: ' || pg_temp.ids(r)::text);
  r := pg_temp.rows('03', 'select * from public.app_topic_posts(''int.sports'')');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('c1')::text, pg_temp.u('a1')::text], 'interest page: a cross-category post appears under each of its topics'' interests');
  -- Paging.
  r := pg_temp.rows('03', format('select * from public.app_topic_posts(''int.food'', %L::timestamptz, %L::uuid, 2)',
                                 (select created_at from social.posts where id = pg_temp.u('a2')), pg_temp.u('a2')));
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('a4')::text, pg_temp.u('a5')::text], 'topic page: the next page starts after the cursor');
  perform pg_temp.ok(pg_temp.err(pg_temp.rows('03', 'select * from public.app_topic_posts(''top.nope'')')) ~ 'unknown_topic', 'topic page: an unknown id is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.rows('03', 'select * from public.app_topic_posts(''pur.educate'')')) ~ 'unknown_topic', 'topic page: a purpose has no page');
  perform pg_temp.ok(pg_temp.rows('03', 'select * from public.app_topic_posts(''top.old'')') = '[]'::jsonb, 'topic page: a deprecated topic still has its page');
  perform pg_temp.ok(pg_temp.err(pg_temp.rows(null, 'select * from public.app_topic_posts(''top.recipes'')')) ~ 'permission denied', 'topic page: visitors refused');

  -- Popular Posts: unique viewers, never own, hidden or muted; kind filters.
  r := pg_temp.rows('03', 'select * from public.app_popular_posts()');
  perform pg_temp.ok(pg_temp.ids(r) = array[pg_temp.u('a2')::text, pg_temp.u('a1')::text, pg_temp.u('a3')::text, pg_temp.u('a4')::text, pg_temp.u('a5')::text],
                     'popular: most viewers first, then newest; never own, hidden (a6), deleted or muted: ' || pg_temp.ids(r)::text);
  perform pg_temp.ok(pg_temp.ids(pg_temp.rows('03', 'select * from public.app_popular_posts(''photo'')')) = array[pg_temp.u('a1')::text], 'popular: photos only');
  perform pg_temp.ok(not (pg_temp.u('a1')::text = any (pg_temp.ids(pg_temp.rows('03', 'select * from public.app_popular_posts(''text'')')))), 'popular: text only');
  perform pg_temp.ok(pg_temp.rows('04', 'select * from public.app_popular_posts()') = '[]'::jsonb or not (pg_temp.u('a2')::text = any (pg_temp.ids(pg_temp.rows('04', 'select * from public.app_popular_posts()')))),
                     'popular: a blocked author never appears');
  perform pg_temp.ok(pg_temp.err(pg_temp.rows('03', 'select * from public.app_popular_posts(''audio'')')) ~ 'invalid_request', 'popular: an unknown kind is refused');
  perform pg_temp.ok(not (r::text ~ 'view'), 'popular: no view counts are returned');

  -- One search.
  r := pg_temp.q('03', 'select public.app_search_all(''soccer'')');
  perform pg_temp.ok(pg_temp.ids(r -> 'topics') = array['top.football'] and r -> 'topics' -> 0 ->> 'interest' = 'int.sports',
                     'search: a synonym finds its topic (soccer finds Football (Soccer)): ' || r::text);
  r := pg_temp.q('03', 'select public.app_search_all(''food'')');
  perform pg_temp.ok(pg_temp.ids(r -> 'topics') = array['int.food'], 'search: an interest by its name');
  r := pg_temp.q('03', 'select public.app_search_all(''grace'')');
  perform pg_temp.ok(pg_temp.ids(r -> 'creators') = array[pg_temp.u('02')::text] and r -> 'creators' -> 0 ? 'followed_by_me', 'search: a creator by name');
  perform pg_temp.ok(pg_temp.q('04', 'select public.app_search_all(''grace'')') -> 'creators' = '[]'::jsonb, 'search: a blocked creator is never found');
  r := pg_temp.q('03', 'select public.app_search_all(''jollof'')');
  perform pg_temp.ok(pg_temp.ids(r -> 'posts') = array[pg_temp.u('a1')::text] and r -> 'posts' -> 0 ? 'author_username', 'search: posts by their words');
  r := pg_temp.q('03', 'select public.app_search_all(''zzzz'')');
  perform pg_temp.ok(r = '{"creators": [], "topics": [], "posts": []}'::jsonb, 'search: no results is three empty lists');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select public.app_search_all(''z'')')) ~ 'invalid_query', 'search: one character is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q(null, 'select public.app_search_all(''soccer'')')) ~ 'permission denied', 'search: visitors refused');
  perform pg_temp.ok(not exists (select 1 from pg_proc p where p.proname = 'app_search_all' and p.prosrc ~ '(member_topics|member_interest|insert into|update |delete from)'),
                     'search: never reads interests and stores nothing');
  -- The catalog with only Discover on.
  perform pg_temp.ok((pg_temp.q('03', 'select public.app_topic_catalog()') ->> 'available')::boolean, 'catalog: available with ux13_discover alone');
  raise notice 'PASS: ux13 S4: Discover only while ux13_discover is on: the catalog with synonyms, topic and interest pages by topic id (visible posts only, paged, unknown ids refused), Popular Posts by unique viewers with kind filters, and one search across creators, topics (synonyms) and posts';
end $$;

rollback;
\o
\echo 'PASS: 800_ux13_topics_interests'
