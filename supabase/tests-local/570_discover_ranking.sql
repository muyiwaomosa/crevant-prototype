-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 stream D (20270111000000):
-- the intentional Discover ranking behind the goal_discover switch. One
-- transaction, rolled back. Fixtures prove: switched off answers nothing;
-- no declarations fall back to today's Discover; contextual relevance (a
-- shared capability alone never makes content relevant); labels count only
-- accepted and with shadow mode off; priorities rank, never exclude;
-- sensitive separation (consent, pause, generic explanations, behavioural
-- never infers faith); cold start fairness; creator subjects (public only)
-- and observed creator topics only with the P18 opt-in; perspectives;
-- rewards and popularity never move rank; Home and today's Discover are
-- untouched; the founder's versioned configuration.
--
--   F 0001 founder   M 0002 member   N 0003 member with no declarations
--   Cc 0010 career creator (established)   Cm 0011 marriage creator   Cn 0012 new creator
--   Cf 0013 food   Cp 0014 money (established)   Cx 0015 faith   Ct 0016 tech   Cl 0017 communication only
--   Cq 0018 money (established)   Ch 0030 followed by M   Fr 0031 followed by M   O 0040 to 0049 other members
\set ON_ERROR_STOP on
begin;

-- Posts left by earlier tests in the same database would compete for the
-- ranked places; inside this rolled-back transaction only the fixtures' posts are live.
update social.posts set deleted_at = now()
 where deleted_at is null and hidden_at is null and author_id::text not like '00000000-0000-4000-8000-00000b57%';

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b57' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.call_as(m text, sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute sql into r;
  exception when others then
    r := pg_catalog.to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return r;
end;
$$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.post(n text, author text, topic text, ago interval) returns void language sql as $$
  insert into social.posts (id, author_id, body, topic, created_at) values (pg_temp.u(n), pg_temp.u(author), 'Post ' || n, topic, now() - ago);
$$;
create function pg_temp.label(n text, facet text, node text, state text default 'accepted') returns void language sql as $$
  insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
  values (pg_temp.u(n), repeat('a', 64), facet, node, 'explicit', 0.95, 'ai', state, 'dr-test-1');
$$;
create function pg_temp.feed(m text) returns jsonb language sql as $$
  select pg_temp.call_as(m, 'select public.app_discover_for_you(30)');
$$;
create function pg_temp.pos(f jsonb, n text) returns integer language sql as $$
  select e.o::integer from jsonb_array_elements(f -> 'items') with ordinality e(x, o) where e.x ->> 'id' = pg_temp.u(n)::text;
$$;
create function pg_temp.item(f jsonb, n text) returns jsonb language sql as $$
  select e.x from jsonb_array_elements(f -> 'items') e(x) where e.x ->> 'id' = pg_temp.u(n)::text;
$$;
create function pg_temp.ids(f jsonb) returns text language sql as $$
  select coalesce(string_agg(e.x ->> 'id', ',' order by e.o), '') from jsonb_array_elements(f -> 'items') with ordinality e(x, o);
$$;
create function pg_temp.home(m text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) into r from public.app_home_feed_page('all', null, null, 20) h;
  reset role;
  return r;
end;
$$;
create function pg_temp.today(m text) returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select coalesce(string_agg(f.id::text || ':' || f.tier || ':' || f.reason, ',' order by f.o), '') into r
  from public.app_discover_feed(null, 30) with ordinality f(id, author_id, author_username, author_display_name, body, created_at, like_count,
       comment_count, liked_by_me, author_in_my_clique, is_mine, media, topic, topic_label, reason, tier, o);
  reset role;
  return r;
end;
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'dr-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0010', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0030', '0031',
                  '0040', '0041', '0042', '0043', '0044', '0045', '0046', '0047', '0048', '0049']) n;
reset role;
update public.profiles p set username = 'dr_' || substr(p.id::text, 33), display_name = 'Dr ' || substr(p.id::text, 33)
where p.id::text like '00000000-0000-4000-8000-00000b57%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'dr-test');
select ops.grant_member_access(p.id, 'fan', 'dr-test') from public.profiles p
where p.id::text like '00000000-0000-4000-8000-00000b57%' and p.id <> pg_temp.u('0001');

-- The fixture taxonomy: careers explores career growth, leadership and
-- entrepreneurship (so the career and money interests are its context);
-- active listening maps to communication (relationships) and workplace
-- relationships (career): communication is a shared capability topic
-- OUTSIDE the career context.
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "dr-test-1", "source": {},
  "nodes": [
    {"id": "dim.career", "kind": "dimension", "label": "Career"},
    {"id": "dim.relationships", "kind": "dimension", "label": "Relationships", "sensitivity": "high"},
    {"id": "dim.purpose_faith", "kind": "dimension", "label": "Purpose and faith", "sensitivity": "high"},
    {"id": "dom.career.growth", "kind": "domain", "parent": "dim.career", "label": "Growth"},
    {"id": "dom.relationships.marriage", "kind": "domain", "parent": "dim.relationships", "label": "Marriage"},
    {"id": "goal.career.promotion", "kind": "focus_area", "parent": "dom.career.growth", "label": "Grow at work"},
    {"id": "goal.relationships.communicate", "kind": "focus_area", "parent": "dom.relationships.marriage", "label": "Communicate"},
    {"id": "out.career_progress", "kind": "outcome", "label": "Career progress"},
    {"id": "out.healthy_communication", "kind": "outcome", "label": "Healthy communication"},
    {"id": "cap.active_listening", "kind": "capability", "label": "Active listening"},
    {"id": "cap.leading", "kind": "capability", "label": "Leading"},
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"},
    {"id": "int.relationships", "kind": "interest", "label": "Relationships", "sensitivity": "elevated"},
    {"id": "int.family", "kind": "interest", "label": "Family", "legacy_slug": "family", "sensitivity": "elevated"},
    {"id": "int.faith", "kind": "interest", "label": "Faith", "legacy_slug": "faith", "sensitivity": "high"},
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "top.career_growth", "kind": "topic", "parent": "int.career", "label": "Career growth"},
    {"id": "top.leadership", "kind": "topic", "parent": "int.career", "label": "Leadership"},
    {"id": "top.workplace_relationships", "kind": "topic", "parent": "int.career", "label": "Workplace relationships"},
    {"id": "top.entrepreneurship", "kind": "topic", "parent": "int.money", "label": "Entrepreneurship"},
    {"id": "top.communication", "kind": "topic", "parent": "int.relationships", "label": "Communication"},
    {"id": "top.marriage", "kind": "topic", "parent": "int.relationships", "label": "Marriage", "sensitivity": "elevated"},
    {"id": "top.faith_spirituality", "kind": "topic", "parent": "int.faith", "label": "Faith & spirituality", "sensitivity": "high"},
    {"id": "per.professional", "kind": "perspective", "label": "Professional"},
    {"id": "per.faith_based", "kind": "perspective", "label": "Faith based"}
  ],
  "mappings": [
    {"from": "dim.career", "relation": "explores", "to": "top.career_growth"},
    {"from": "dim.career", "relation": "explores", "to": "top.leadership"},
    {"from": "dim.career", "relation": "explores", "to": "top.entrepreneurship"},
    {"from": "dim.relationships", "relation": "explores", "to": "top.communication"},
    {"from": "dim.relationships", "relation": "explores", "to": "top.marriage"},
    {"from": "dim.purpose_faith", "relation": "explores", "to": "top.faith_spirituality"},
    {"from": "goal.career.promotion", "relation": "leads_to", "to": "out.career_progress"},
    {"from": "goal.relationships.communicate", "relation": "leads_to", "to": "out.healthy_communication"},
    {"from": "out.career_progress", "relation": "needs", "to": "cap.active_listening"},
    {"from": "out.career_progress", "relation": "needs", "to": "cap.leading"},
    {"from": "out.healthy_communication", "relation": "needs", "to": "cap.active_listening"},
    {"from": "cap.active_listening", "relation": "maps_to", "to": "top.communication"},
    {"from": "cap.active_listening", "relation": "maps_to", "to": "top.workplace_relationships"},
    {"from": "cap.leading", "relation": "maps_to", "to": "top.leadership"}
  ]}$j$, 'test', 'discover ranking test taxonomy'), 'test', 'discover ranking test taxonomy');
-- Integration 2: a mapping touching a high-sensitivity node waits for human review (20270108000000) and Discover
-- uses only mappings in use, so the fixture records a human reviewer for them (section 7b proves pending is unused).
select taxonomy.review_mapping(m.version_id, m.from_id, m.relation, m.to_id, 'active', 'Test reviewer', 'test', 'Reviewed for the discover ranking test')
from taxonomy.mappings m where m.version_id = taxonomy.active_version() and m.review_status = 'pending_human_review';

-- Posts (Discover looks back 30 days).
select pg_temp.post('0c01', '0010', 'learning', interval '25 days');
select pg_temp.post('0c02', '0010', 'learning', interval '22 days');
select pg_temp.post('0c03', '0010', 'learning', interval '18 days');
select pg_temp.post('0c04', '0010', 'learning', interval '2 days');     -- workplace relationships + communication
select pg_temp.post('0c05', '0010', 'learning', interval '2 days');     -- leadership
select pg_temp.post('0d01', '0011', 'family', interval '2 days');       -- communication + marriage
select pg_temp.post('0e01', '0017', 'learning', interval '2 days');     -- communication only
select pg_temp.post('0f01', '0012', 'money', interval '10 days');       -- the new creator's first post
select pg_temp.post('0a01', '0013', 'food', interval '2 days');
select pg_temp.post('0b01', '0016', 'tech', interval '2 days');
select pg_temp.post('0b02', '0015', 'faith', interval '2 days');        -- faith & spirituality
select pg_temp.post('0a11', '0014', 'money', interval '1 day');
select pg_temp.post('0a12', '0014', 'money', interval '36 hours');
select pg_temp.post('0a13', '0014', 'money', interval '26 days');
select pg_temp.post('0a14', '0014', 'money', interval '25 days');
select pg_temp.post('0a21', '0018', 'money', interval '1 day');
select pg_temp.post('0a22', '0018', 'money', interval '36 hours');
select pg_temp.post('0a23', '0018', 'money', interval '27 days');
select pg_temp.post('0a24', '0018', 'money', interval '26 days');
select pg_temp.post('0e11', '0030', null, interval '3 days');
select pg_temp.post('0e12', '0030', null, interval '1 day');
insert into social.follows (follower_id, creator_id) values (pg_temp.u('0002'), pg_temp.u('0030')), (pg_temp.u('0002'), pg_temp.u('0031')),
  (pg_temp.u('0002'), pg_temp.u('0040'));
-- Two people M follows repost the same post: Home shows it once.
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0031'), pg_temp.u('0c01'), now() - interval '20 hours'),
  (pg_temp.u('0040'), pg_temp.u('0c01'), now() - interval '10 hours');
set constraints all immediate;

create temporary table snap (k text primary key, v text);
insert into snap values ('home', pg_temp.home('0002')::text), ('today', pg_temp.today('0002')), ('today_n', pg_temp.today('0003'));

-- ===========================================================================
-- 1. Switched off: no items; turning things on is refused; nothing stored.
do $$
declare
  f jsonb := pg_temp.feed('0002');
begin
  if (f ->> 'available')::boolean is distinct from false or jsonb_array_length(f -> 'items') <> 0 then
    raise exception 'FAIL: discover ranking: answered while goal_discover is off: %', f;
  end if;
  if pg_temp.call_as('0002', 'select public.app_set_discover_ranking_settings(true, ''{}'')') #>> '{}' !~ 'discover_ranking_unavailable'
     or pg_temp.call_as('0002', 'select public.app_set_discover_ranking_settings(false, ''{per.professional}'')') #>> '{}' !~ 'discover_ranking_unavailable' then
    raise exception 'FAIL: discover ranking: behavioural or perspectives turned on while switched off';
  end if;
  if (pg_temp.call_as('0002', 'select public.app_set_discover_ranking_settings(false, ''{}'')') ->> 'behavioural')::boolean is distinct from false
     or (pg_temp.call_as('0002', 'select public.app_discover_ranking_settings()') ->> 'available')::boolean is distinct from false then
    raise exception 'FAIL: discover ranking: turning off did not work while switched off';
  end if;
  raise notice 'PASS: discover ranking: switched off: no items, nothing can be turned on, turning off still works';
end $$;

-- ===========================================================================
-- 2. No declarations: today's Discover, unchanged (fallback).
select pg_temp.switch('goal_discover', true);
do $$
declare
  f jsonb := pg_temp.feed('0003');
begin
  if f ->> 'mode' <> 'fallback' or (f ->> 'approved')::boolean or f ->> 'config_version' <> 'dr-0.1'
     or (select string_agg((e.x ->> 'id') || ':' || (e.x ->> 'tier') || ':' || (e.x ->> 'reason'), ',' order by e.o)
         from jsonb_array_elements(f -> 'items') with ordinality e(x, o)) is distinct from (select v from snap where k = 'today_n')
     or jsonb_array_length(f -> 'items') = 0
     or exists (select 1 from jsonb_array_elements(f -> 'items') e(x) where e.x -> 'explanation' ->> 'kind' <> 'fallback') then
    raise exception 'FAIL: discover ranking: with no declarations the answer is not today''s Discover: %', f;
  end if;
  -- Context anchors alone, or perspectives alone, are not declarations.
  if discover.has_signals('[{"key": "int.money", "kind": "interest", "route": "context", "w": 0}]'::jsonb) then
    raise exception 'FAIL: discover ranking: a context anchor alone counts as a declaration';
  end if;
  raise notice 'PASS: discover ranking: no declarations: today''s Discover word for word (mode fallback, config dr-0.1 unapproved)';
end $$;

-- ===========================================================================
-- 3. Contextual relevance. M wants to grow at work (a focus area). Labels on,
--    shadow mode off.
select pg_temp.switch('focus_areas', true);
select pg_temp.switch('content_classification', true);
select pg_temp.switch('creator_profiles', true);
insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0002'), 'goal.career.promotion', 'focus_area', 'dim.career');
select pg_temp.label('0c04', 'topic', 'top.workplace_relationships');
select pg_temp.label('0c04', 'topic', 'top.communication');
select pg_temp.label('0c05', 'topic', 'top.leadership');
select pg_temp.label('0d01', 'topic', 'top.communication');
select pg_temp.label('0d01', 'topic', 'top.marriage');
select pg_temp.label('0e01', 'topic', 'top.communication');
select pg_temp.label('0b02', 'topic', 'top.faith_spirituality');
update intel.settings set shadow_mode = true where id;

-- Shadow mode on: labels are ignored, so the learning posts are not relevant.
do $$
declare
  f jsonb := pg_temp.feed('0002');
begin
  if f ->> 'mode' <> 'ranked' or (pg_temp.item(f, '0c04') ->> 'tier')::integer <> 2 or (pg_temp.item(f, '0c05') ->> 'tier')::integer <> 2
     or (pg_temp.item(f, '0a11') ->> 'tier')::integer <> 1 then
    raise exception 'FAIL: discover ranking: labels counted in shadow mode (or the money context did not): %', f;
  end if;
  raise notice 'PASS: discover ranking: shadow mode on: labels never count (only the author''s own topic does)';
end $$;

update intel.settings set shadow_mode = false where id;
-- A label in review never counts, even with shadow mode off.
update intel.post_labels set review_state = 'needs_review' where post_id = pg_temp.u('0c05');
do $$
begin
  if (pg_temp.item(pg_temp.feed('0002'), '0c05') ->> 'tier')::integer <> 2 then
    raise exception 'FAIL: discover ranking: a label in review counted';
  end if;
  raise notice 'PASS: discover ranking: only accepted (or confirmed) labels count';
end $$;
update intel.post_labels set review_state = 'accepted' where post_id = pg_temp.u('0c05');

insert into snap values ('today_after', pg_temp.today('0002'));
do $$
declare
  f jsonb := pg_temp.feed('0002');
  i4 jsonb := pg_temp.item(f, '0c04');
  i5 jsonb := pg_temp.item(f, '0c05');
begin
  -- In context: workplace relationships (a career topic reached through active listening).
  if (i4 ->> 'tier')::integer <> 1 or i4 ->> 'source' <> 'aspiration'
     or i4 -> 'explanation' ->> 'text' <> 'Because you''re into Workplace relationships'
     or not (i4 -> 'signals' ? 'capability') then
    raise exception 'FAIL: discover ranking: the in-context post is not relevant, or communication was not counted beside its anchor: %', i4;
  end if;
  if (i5 ->> 'tier')::integer <> 1 or i5 -> 'explanation' ->> 'text' <> 'Because you''re into Leadership' then
    raise exception 'FAIL: discover ranking: leadership is not relevant to a career aspiration: %', i5;
  end if;
  -- The context rule: communication (shared capability) on a marriage post, or alone, is never relevant to a career aspiration.
  -- Both stay exploration (tier 2, never a relevance route). Their creators are both new, so the daily creator rotation
  -- (md5 of the author and the UTC day) decides which of the two equal posts takes the cold-start exploration slot:
  -- 'cold_start' or 'explore', never a relevance source.
  if (pg_temp.item(f, '0d01') ->> 'tier')::integer <> 2 or (pg_temp.item(f, '0e01') ->> 'tier')::integer <> 2
     or pg_temp.item(f, '0d01') ->> 'source' not in ('explore', 'cold_start')
     or pg_temp.item(f, '0e01') ->> 'source' not in ('explore', 'cold_start') then
    raise exception 'FAIL: discover ranking: a shared capability alone made content relevant: % %', pg_temp.item(f, '0d01'), pg_temp.item(f, '0e01');
  end if;
  if exists (select 1 from jsonb_array_elements(f -> 'items') e(x) where e.x ->> 'tier' = '1' and e.x -> 'signals' ? 'capability'
             and not (e.x -> 'signals' ?| array['aspiration', 'dimension', 'dimension_interest', 'declared_interest'])) then
    raise exception 'FAIL: discover ranking: an item is relevant by a capability alone';
  end if;
  -- The best matches come first; no scores reach the member.
  if pg_temp.pos(f, '0c05') <> 1 or pg_temp.pos(f, '0c04') <> 2 or f::text ~ '"score"' then
    raise exception 'FAIL: discover ranking: the order is not by relevance, or scores leak: %', pg_temp.ids(f);
  end if;
  -- Today's Discover is unchanged by the switch, the focus area and the labels.
  if (select v from snap where k = 'today_after') is distinct from (select v from snap where k = 'today') then
    raise exception 'FAIL: discover ranking: today''s Discover changed';
  end if;
  raise notice 'PASS: discover ranking: contextual relevance: a career aspiration finds workplace relationships and leadership; communication counts only beside a career anchor, never on a marriage post or alone; today''s Discover unchanged';
end $$;

-- ===========================================================================
-- 4. Fair exposure: at most 2 per creator, exploration at position 7, and a
--    cold-start creator's relevant post at position 5 (it would rank lower).
do $$
declare
  f jsonb := pg_temp.feed('0002');
  i jsonb := pg_temp.item(f, '0f01');
begin
  if exists (select 1 from jsonb_array_elements(f -> 'items') e(x) group by e.x ->> 'author_id' having count(*) > 2) then
    raise exception 'FAIL: discover ranking: more than two posts of one creator';
  end if;
  if (f -> 'items' -> 6 ->> 'tier')::integer <> 2 then
    raise exception 'FAIL: discover ranking: position 7 is not exploration: %', pg_temp.ids(f);
  end if;
  if pg_temp.pos(f, '0f01') <> 5 or i ->> 'source' <> 'cold_start' or i -> 'explanation' ->> 'text' <> 'New creator in Money & business'
     or i -> 'explanation' ->> 'kind' <> 'new_creator' then
    raise exception 'FAIL: discover ranking: the cold-start creator did not get the fair-exposure place: % %', pg_temp.pos(f, '0f01'), i;
  end if;
  -- Deterministic.
  if pg_temp.ids(f) <> pg_temp.ids(pg_temp.feed('0002')) then
    raise exception 'FAIL: discover ranking: two reads differ';
  end if;
  raise notice 'PASS: discover ranking: at most two per creator, exploration at position 7, the new creator''s post at position 5 ("New creator in ..."), deterministic';
end $$;

-- Without the cold-start place (a founder version), the same post ranks lower: the place is what moved it.
do $$
declare
  p jsonb := (select c.params from discover.ranking_config c where c.version = 'dr-0.1');
  r jsonb;
begin
  r := pg_temp.call_as('0002', 'select public.app_founder_discover_ranking_propose(''dr-9.1'', ''{}''::jsonb, ''test version'')');
  if r #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: discover ranking: a member proposed a version: %', r;
  end if;
  r := pg_temp.call_as('0001', format('select public.app_founder_discover_ranking_propose(''dr-9.1'', %L::jsonb, ''test version'')',
                                      (p || '{"w_explore": 9}'::jsonb)::text));
  if r #>> '{}' !~ 'invalid_parameters' then
    raise exception 'FAIL: discover ranking: an out of range parameter was accepted: %', r;
  end if;
  r := pg_temp.call_as('0001', format('select public.app_founder_discover_ranking_propose(''dr-9.1'', %L::jsonb, ''test version'')',
                                      (p - 'w_explore')::text));
  if r #>> '{}' !~ 'invalid_parameters' then
    raise exception 'FAIL: discover ranking: a version without every parameter was accepted';
  end if;
  r := pg_temp.call_as('0001', format('select public.app_founder_discover_ranking_propose(''dr-9.1'', %L::jsonb, ''no cold start place'')',
                                      (p || '{"cold_start_every": 0}'::jsonb)::text));
  if r #>> '{}' ~ 'ERROR' or (select status from discover.ranking_config where version = 'dr-9.1') <> 'draft' then
    raise exception 'FAIL: discover ranking: a valid version was not stored as a draft: %', r;
  end if;
  r := pg_temp.call_as('0001', 'select public.app_founder_discover_ranking_activate(''dr-9.1'', false, ''test the cold start place'')');
  if (select status from discover.ranking_config where version = 'dr-0.1') <> 'retired' or (select status from discover.ranking_config where version = 'dr-9.1') <> 'active' then
    raise exception 'FAIL: discover ranking: activation did not retire the previous version: %', r;
  end if;
  if pg_temp.pos(pg_temp.feed('0002'), '0f01') <= 5 or pg_temp.feed('0002') ->> 'config_version' <> 'dr-9.1' then
    raise exception 'FAIL: discover ranking: without the cold-start place the new creator still ranks at %', pg_temp.pos(pg_temp.feed('0002'), '0f01');
  end if;
  begin
    update discover.ranking_config set params = params || '{"w_explore": 1}' where version = 'dr-9.1';
    raise exception 'FAIL: discover ranking: a version''s parameters changed in place';
  exception when others then
    if sqlerrm ~ 'FAIL' then raise; end if;
  end;
  raise notice 'PASS: discover ranking: founder versions (members refused, every parameter within bounds, drafts, activation retires the previous, parameters immutable); without the cold-start place the new creator ranks below 5';
end $$;
-- Back to dr-0.1 (as a new version with the same values).
insert into discover.ranking_config (version, params, reason, created_by) select 'dr-0.2', params, 'test restore', 'test' from discover.ranking_config where version = 'dr-0.1';
update discover.ranking_config set status = 'retired', retired_at = now() where status = 'active';
update discover.ranking_config set status = 'active', activated_at = now(), activated_by = 'test', activation_reason = 'test restore' where version = 'dr-0.2';

-- ===========================================================================
-- 5. Rewards and popularity never move rank: likes, saves, reposts and
--    follows by other members, comments, and ledger points for the creators.
insert into snap values ('rank', pg_temp.ids(pg_temp.feed('0002')));
insert into social.likes (user_id, post_id) select pg_temp.u(n), pg_temp.u(p) from unnest(array['0041', '0042', '0043', '0044', '0045', '0046', '0047', '0048', '0049']) n,
  unnest(array['0a22', '0a24', '0b01', '0e01']) p;
insert into social.saves (member_id, post_id) select pg_temp.u(n), pg_temp.u('0a22') from unnest(array['0041', '0042', '0043', '0044']) n;
insert into social.reposts (reposter_id, post_id) select pg_temp.u(n), pg_temp.u('0a24') from unnest(array['0045', '0046', '0047']) n;
insert into social.follows (follower_id, creator_id) select pg_temp.u(n), pg_temp.u('0018') from unnest(array['0041', '0042', '0043', '0044', '0045']) n;
insert into social.comments (post_id, author_id, body) select pg_temp.u('0a22'), pg_temp.u(n), 'A thoughtful comment on this post, really' from unnest(array['0046', '0047']) n;
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id)
select pg_temp.u('0018'), 'test_award', 5000, true, 'pending_review', 'dr-test', 'dr-test-' || n, pg_temp.u('0018'), pg_temp.u('0a22')
from generate_series(1, 3) n;
do $$
begin
  if pg_temp.ids(pg_temp.feed('0002')) <> (select v from snap where k = 'rank') then
    raise exception 'FAIL: discover ranking: likes, saves, reposts, follows, comments or points moved the ranking';
  end if;
  raise notice 'PASS: discover ranking: likes, saves, reposts, follows and comments by others, and points for the creator, never move the order';
end $$;

-- ===========================================================================
-- 6. Priorities rank, never exclude.
insert into social.member_topics (user_id, topic) values (pg_temp.u('0002'), 'food');
do $$
declare
  f jsonb;
  before integer;
begin
  f := pg_temp.feed('0002');
  before := pg_temp.pos(f, '0a01');
  if (pg_temp.item(f, '0a01') ->> 'tier')::integer <> 1 or pg_temp.item(f, '0a01') -> 'explanation' ->> 'text' <> 'Because you''re into Food & cooking' then
    raise exception 'FAIL: discover ranking: a declared interest is not relevant: %', pg_temp.item(f, '0a01');
  end if;
  update focus.member_selections set is_priority = true where member_id = pg_temp.u('0002');
  f := pg_temp.feed('0002');
  if (pg_temp.item(f, '0a01') ->> 'tier')::integer <> 1 or pg_temp.pos(f, '0a01') < before
     or pg_temp.pos(f, '0c05') > 2 or pg_temp.pos(f, '0c04') > 2 then
    raise exception 'FAIL: discover ranking: a priority excluded or lifted the wrong post: % (was %)', pg_temp.ids(f), before;
  end if;
  raise notice 'PASS: discover ranking: a declared interest is relevant; a priority ranks the career posts higher and never excludes food';
end $$;

-- ===========================================================================
-- 7. Sensitive separation.
-- A sensitive dimension without consent is never used (a leftover row, as the setters refuse it).
-- From 20270112000000 the store itself refuses such a row (member_selections_high_consent); it is set
-- aside for this one insert so the ranking's own check is still proven.
do $$
begin
  if exists (select 1 from pg_trigger where tgname = 'member_selections_high_consent' and tgrelid = 'focus.member_selections'::regclass) then
    alter table focus.member_selections disable trigger member_selections_high_consent;
  end if;
end $$;
insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0002'), 'dim.relationships', 'dimension', 'dim.relationships');
do $$
begin
  if exists (select 1 from pg_trigger where tgname = 'member_selections_high_consent' and tgrelid = 'focus.member_selections'::regclass) then
    alter table focus.member_selections enable trigger member_selections_high_consent;
  end if;
end $$;
do $$
begin
  if discover.member_targets(pg_temp.u('0002')) @> '[{"dim": "dim.relationships"}]'::jsonb
     or (pg_temp.item(pg_temp.feed('0002'), '0d01') ->> 'tier')::integer <> 2 then
    raise exception 'FAIL: discover ranking: a sensitive dimension was used without consent';
  end if;
  raise notice 'PASS: discover ranking: a sensitive dimension without consent is never used';
end $$;
insert into focus.member_consents (member_id, dimension_id, consent_text_id) values (pg_temp.u('0002'), 'dim.relationships', 'focus-consent-test-v1'),
  (pg_temp.u('0002'), 'dim.purpose_faith', 'focus-consent-test-v1');
insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0002'), 'dim.purpose_faith', 'dimension', 'dim.purpose_faith');
do $$
declare
  f jsonb := pg_temp.feed('0002');
  x jsonb := pg_temp.item(f, '0b02');
begin
  if (pg_temp.item(f, '0d01') ->> 'tier')::integer <> 1 then
    raise exception 'FAIL: discover ranking: with consent the relationships dimension is not used';
  end if;
  -- A high-sensitivity match is never named, even to the member.
  -- (The faith creator is also new, so either generic wording may apply.)
  if (x ->> 'tier')::integer <> 1 or x -> 'explanation' ->> 'text' not in ('Picked for what matters to you', 'New creator on Splitpost')
     or x -> 'explanation' ->> 'label' is not null or x ->> 'reason' ~* 'faith' then
    raise exception 'FAIL: discover ranking: a high-sensitivity explanation names it: %', x;
  end if;
  raise notice 'PASS: discover ranking: with consent sensitive dimensions count, and a high-sensitivity match is explained generically';
end $$;
-- 7b. Integration 2: a mapping pending human review is never served, even with consent.
select taxonomy.review_mapping(taxonomy.active_version(), 'dim.relationships', 'explores', t, 'pending_human_review', null, 'test', 'Back to pending for the test')
from unnest(array['top.communication', 'top.marriage']) t;
do $$
begin
  if (pg_temp.item(pg_temp.feed('0002'), '0d01') ->> 'tier')::integer = 1 then
    raise exception 'FAIL: discover ranking: a mapping pending human review was used';
  end if;
  raise notice 'PASS: discover ranking: a mapping pending human review is never used (integration 2)';
end $$;
select taxonomy.review_mapping(taxonomy.active_version(), 'dim.relationships', 'explores', t, 'active', 'Test reviewer', 'test', 'Reviewed again')
from unnest(array['top.communication', 'top.marriage']) t;
-- Paused, or the focus switch off: no focus area is used.
insert into focus.member_settings (member_id, personalisation_paused) values (pg_temp.u('0002'), true);
do $$
begin
  if discover.member_targets(pg_temp.u('0002')) @> '[{"route": "aspiration"}]'::jsonb
     or (pg_temp.item(pg_temp.feed('0002'), '0c05') ->> 'tier')::integer <> 2 then
    raise exception 'FAIL: discover ranking: focus areas were used while paused';
  end if;
  update focus.member_settings set personalisation_paused = false where member_id = pg_temp.u('0002');
  perform pg_temp.switch('focus_areas', false);
  if discover.member_targets(pg_temp.u('0002')) @> '[{"route": "aspiration"}]'::jsonb then
    raise exception 'FAIL: discover ranking: focus areas were used while focus_areas is off';
  end if;
  perform pg_temp.switch('focus_areas', true);
  raise notice 'PASS: discover ranking: no focus area is used while paused or while focus_areas is off';
end $$;

-- ===========================================================================
-- 8. Behavioural personalisation: off by default; only activity after it is
--    turned on; never faith (or health, or family).
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('0002'), pg_temp.u('0b01'), now() - interval '1 hour');
select pg_temp.post('0b11', '0016', 'tech', interval '3 days');
select pg_temp.post('0b12', '0016', 'tech', interval '3 days');
select pg_temp.post('0b13', '0015', 'faith', interval '3 days');
select pg_temp.post('0b14', '0015', 'faith', interval '3 days');
do $$
declare
  s jsonb;
begin
  s := pg_temp.call_as('0002', 'select public.app_discover_ranking_settings()');
  if (s ->> 'behavioural')::boolean or (s ->> 'available')::boolean is distinct from true or s -> 'learned' <> '[]'::jsonb then
    raise exception 'FAIL: discover ranking: behavioural personalisation is not off by default: %', s;
  end if;
  s := pg_temp.call_as('0002', 'select public.app_set_discover_ranking_settings(true, ''{per.professional}'')');
  if not (s ->> 'behavioural')::boolean or s -> 'perspectives' -> 0 ->> 'id' <> 'per.professional' then
    raise exception 'FAIL: discover ranking: settings not stored: %', s;
  end if;
  if pg_temp.call_as('0002', 'select public.app_set_discover_ranking_settings(true, ''{per.unknown}'')') #>> '{}' !~ 'invalid_discover_setting' then
    raise exception 'FAIL: discover ranking: an unknown perspective was accepted';
  end if;
end $$;
-- Activity after turning it on (saves dated after behavioural_since).
insert into social.saves (member_id, post_id, saved_at)
select pg_temp.u('0002'), pg_temp.u(p), now() + interval '1 minute' from unnest(array['0b11', '0b12', '0b13', '0b14']) p;
do $$
declare
  s jsonb := pg_temp.call_as('0002', 'select public.app_discover_ranking_settings()');
  learned text[] := discover.learned_interests(pg_temp.u('0002'), discover.active_params());
begin
  if learned <> array['tech'] or s -> 'learned' <> jsonb_build_array((select label from social.topics where slug = 'tech')) then
    raise exception 'FAIL: discover ranking: learned % (settings %): faith inferred, or earlier activity used', learned, s;
  end if;
  if (pg_temp.item(pg_temp.feed('0002'), '0b01') ->> 'tier') is not null then
    raise exception 'FAIL: discover ranking: a saved post was shown again';
  end if;
  -- The earlier Discover setting off also stops it.
  insert into social.profile_details (user_id, discover_personalised) values (pg_temp.u('0002'), false)
  on conflict (user_id) do update set discover_personalised = false;
  if pg_catalog.cardinality(discover.learned_interests(pg_temp.u('0002'), discover.active_params())) <> 0 then
    raise exception 'FAIL: discover ranking: learned while Discover personalisation is off';
  end if;
  update social.profile_details set discover_personalised = true where user_id = pg_temp.u('0002');
  raise notice 'PASS: discover ranking: behavioural personalisation off by default; once on, only later activity, never faith; off again in the earlier setting stops it; saved posts are not shown again';
end $$;

-- ===========================================================================
-- 9. Creator signals: declared subjects (public only) and observed topics (P18 opt-in only); perspectives.
insert into social.creator_subjects (user_id, node_id, kind) values (pg_temp.u('0010'), 'int.career', 'interest');
select pg_temp.label('0c04', 'perspective', 'per.professional');
select pg_temp.label('0c03', 'topic', 'top.leadership');
do $$
declare
  f jsonb := pg_temp.feed('0002');
begin
  if pg_temp.item(f, '0c04') -> 'signals' ? 'creator_subject' then
    raise exception 'FAIL: discover ranking: a private creator subject was used';
  end if;
  if not (pg_temp.item(f, '0c04') -> 'signals' ? 'perspective') then
    raise exception 'FAIL: discover ranking: the chosen perspective was not used';
  end if;
  if pg_catalog.cardinality(discover.creator_observed_opt_in(array[pg_temp.u('0010')])) <> 0
     or exists (select 1 from jsonb_array_elements(f -> 'items') e(x) where e.x -> 'signals' ? 'creator_observed') then
    raise exception 'FAIL: discover ranking: observed creator topics used without the P18 opt-in';
  end if;
end $$;
insert into social.creator_profile_settings (user_id, subjects_public) values (pg_temp.u('0010'), true);
-- Stream A2's P18 opt-in (signals.observed_summary_allowed): only the career creator opts in, through
-- the member function, with the observed_summary_consent switch on.
select pg_temp.switch('observed_summary_consent', true);
do $$
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u('0010'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.app_set_observed_summary_consent('recommendation_signal', true, 'observed-signal-v1');
  reset role;
end $$;
do $$
declare
  f jsonb := pg_temp.feed('0002');
begin
  if not (pg_temp.item(f, '0c05') -> 'signals' ?& array['creator_subject', 'creator_observed']) then
    raise exception 'FAIL: discover ranking: a public creator subject or an opted-in observed topic was not used: %', pg_temp.item(f, '0c05');
  end if;
  if discover.creator_observed_opt_in(array[pg_temp.u('0010'), pg_temp.u('0014')]) <> array[pg_temp.u('0010')] then
    raise exception 'FAIL: discover ranking: the opt-in boundary returned the wrong creators';
  end if;
  raise notice 'PASS: discover ranking: creator subjects only when public, observed creator topics only after the P18 opt-in, chosen perspectives add to a relevant post';
end $$;
-- Withdrawing removes the creator from the observed signal again.
do $$
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u('0010'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.app_set_observed_summary_consent('recommendation_signal', false, null);
  reset role;
  if pg_catalog.cardinality(discover.creator_observed_opt_in(array[pg_temp.u('0010')])) <> 0 then
    raise exception 'FAIL: discover ranking: a withdrawn P18 opt-in was still used';
  end if;
  raise notice 'PASS: discover ranking: a withdrawn P18 opt-in removes the observed creator topics';
end $$;
select pg_temp.switch('observed_summary_consent', false);

-- ===========================================================================
-- 10. Home is untouched: the same page, chronological, one card per original post.
do $$
declare
  h jsonb := pg_temp.home('0002');
begin
  if h::text is distinct from (select v from snap where k = 'home') then
    raise exception 'FAIL: discover ranking: Home changed';
  end if;
  if (select count(*) from jsonb_array_elements(h) e(x) where e.x ->> 'id' = pg_temp.u('0c01')::text) <> 1
     or exists (select 1 from jsonb_array_elements(h) with ordinality a(x, o) join jsonb_array_elements(h) with ordinality b(y, p) on b.p = a.o + 1
                where (b.y ->> 'activity_at')::timestamptz > (a.x ->> 'activity_at')::timestamptz) then
    raise exception 'FAIL: discover ranking: Home is not chronological with one card per original post: %', h;
  end if;
  raise notice 'PASS: discover ranking: Home is unchanged (chronological, one card per reposted post)';
end $$;

-- ===========================================================================
-- 11. Clearing works whatever the switch; settings go with the account.
select pg_temp.switch('goal_discover', false);
do $$
declare
  r jsonb;
begin
  r := pg_temp.call_as('0002', 'select public.app_clear_discover_ranking_settings()');
  if (r ->> 'behavioural')::boolean is distinct from false
     or exists (select 1 from discover.member_settings where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: discover ranking: clearing did not delete the settings';
  end if;
  raise notice 'PASS: discover ranking: clearing deletes the settings, also while switched off';
end $$;

rollback;
