-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 stream A, migration
-- 20270104000000: the taxonomy foundation. One transaction, rolled back at
-- the end, so nothing here stays.
--
-- Proves: only the founder loads, activates and edits, each with a reason
-- recorded in the append-only history; a release is validated as a whole
-- (ids, kinds, parents, cycles, merges, legacy slugs, mappings) and loads as
-- a draft that nobody sees; activation retires the previous version and is
-- refused when the draft drops a stable id; edits change only wording,
-- synonyms and status; members read only the active version (never
-- problems, never deprecated or proposed nodes) and only while focus_areas
-- or creator_profiles is on; nothing is reachable directly; social.topics is
-- untouched.
--
--   F = ...05000001 founder   M = 0002 member
\set ON_ERROR_STOP on
\o /dev/null

begin;

create temp table topics_before as select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) as fp from social.topics t;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000500' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm || coalesce(' ' || nullif(pg_catalog.current_setting('crevant.none', true), ''), '');
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon;
-- The detail of an error, for the validation cases.
create function pg_temp.detail(sql text) returns text language plpgsql as $$
declare
  d text;
begin
  execute sql;
  return null;
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlerrm || ': ' || coalesce(d, '');
end;
$$;
grant execute on function pg_temp.detail(text) to authenticated, anon;
create function pg_temp.call(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_who), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql into v;
  reset role;
  return v;
end;
$$;
create function pg_temp.call_err(p_who text, p_sql text) returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_who), 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := pg_temp.detail(p_sql);
  reset role;
  return r;
end;
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'tax-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002']) n;
reset role;
update public.profiles p set username = 'tax_' || n, display_name = 'Tax ' || n from unnest(array['0001', '0002']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'tax-test');
select ops.grant_member_access(pg_temp.u('0002'), 'fan', 'tax-test');

-- A small release in the loader's format (scripts/taxonomy/load.mjs).
create temp table tx (name text primary key, payload jsonb);
grant select on tx to authenticated;
insert into tx values ('v1', $j${
  "release": "test-1", "source": {"files": [{"name": "test.json", "sha256": "00"}]},
  "nodes": [
    {"id": "dim.relationships", "kind": "dimension", "label": "Relationships", "member_label": "Relationships", "sensitivity": "high", "sort_order": 10},
    {"id": "dim.career", "kind": "dimension", "label": "Career & work", "sensitivity": "elevated", "sort_order": 20},
    {"id": "dom.relationships.marriage", "kind": "domain", "parent": "dim.relationships", "label": "Marriage", "sensitivity": "high"},
    {"id": "dom.career.growth", "kind": "domain", "parent": "dim.career", "label": "Growth", "sensitivity": "elevated"},
    {"id": "goal.relationships.marriage.communicate", "kind": "focus_area", "parent": "dom.relationships.marriage", "label": "Communicate better", "sensitivity": "elevated"},
    {"id": "goal.career.growth.promoted", "kind": "focus_area", "parent": "dom.career.growth", "label": "Get promoted", "sensitivity": "elevated"},
    {"id": "prb.conflict", "kind": "problem", "label": "Recurring conflict", "sensitivity": "high", "attributes": {"member_facing": false}},
    {"id": "out.communication", "kind": "outcome", "label": "Healthier communication", "sensitivity": "elevated", "attributes": {"creator_selectable": true, "creator_label": "Help people talk"}},
    {"id": "cap.listening", "kind": "capability", "label": "Active listening", "synonyms": ["listening well"]},
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.relationships", "kind": "interest", "label": "Relationships", "status": "proposed", "sensitivity": "elevated"},
    {"id": "top.cooking", "kind": "topic", "parent": "int.food", "label": "Cooking", "synonyms": ["recipes", "  recipes ", "baking"]},
    {"id": "top.old_cooking", "kind": "topic", "parent": "int.food", "label": "Old cooking", "status": "deprecated", "merged_into": "top.cooking"},
    {"id": "pur.educate", "kind": "purpose", "label": "Educate"},
    {"id": "itn.learn_grow", "kind": "intent", "label": "Learn and grow"},
    {"id": "shr.teaching", "kind": "sharing_intent", "label": "Teaching", "attributes": {"asks_creator_outcomes": true}},
    {"id": "bkg.faith_values", "kind": "background_type", "label": "Faith and personal values", "sensitivity": "high"}
  ],
  "mappings": [
    {"from": "goal.relationships.marriage.communicate", "relation": "addresses", "to": "prb.conflict"},
    {"from": "goal.relationships.marriage.communicate", "relation": "leads_to", "to": "out.communication"},
    {"from": "out.communication", "relation": "needs", "to": "cap.listening"},
    {"from": "cap.listening", "relation": "maps_to", "to": "top.cooking"},
    {"from": "shr.teaching", "relation": "serves", "to": "pur.educate"},
    {"from": "shr.teaching", "relation": "serves", "to": "pur.educate"}
  ]}$j$);

\o
-- ===========================================================================
-- 1. Only the founder: members get not_founder, visitors nothing.
do $$
declare
  f text;
begin
  foreach f in array array['select public.app_founder_taxonomy_versions()', 'select public.app_founder_taxonomy_version(1)',
                           'select public.app_founder_taxonomy_changes(null)',
                           'select public.app_founder_taxonomy_load((select payload from tx where name = ''v1''), ''member try'')::text::jsonb',
                           'select public.app_founder_taxonomy_activate(1, ''member try'')::text::jsonb',
                           'select public.app_founder_taxonomy_edit(1, ''dim.career'', ''{"label": "x"}'', ''member try'')::text::jsonb'] loop
    if coalesce(pg_temp.call_err('0002', f), '') !~ 'not_founder' then
      raise exception 'FAIL: taxonomy: a member ran %', f;
    end if;
  end loop;
  if exists (select 1 from taxonomy.versions) then
    raise exception 'FAIL: taxonomy: a member''s attempt left a version';
  end if;
  -- Nothing reachable directly, by members or the service key's writes.
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0002'), 'role', 'authenticated')::text, true);
  if has_schema_privilege('authenticated', 'taxonomy', 'USAGE') or has_schema_privilege('anon', 'taxonomy', 'USAGE')
     or has_table_privilege('service_role', 'taxonomy.nodes', 'INSERT,UPDATE,DELETE')
     or has_function_privilege('service_role', 'taxonomy.load_version(jsonb, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'taxonomy.load_version(jsonb, text, text)', 'EXECUTE') then
    raise exception 'FAIL: taxonomy: members, visitors or the service key can reach the tables or the loader directly';
  end if;
  raise notice 'PASS: taxonomy: only the founder lists, reads, loads, activates and edits; members and visitors reach nothing directly';
end $$;

-- ===========================================================================
-- 2. Validation: a bad release changes nothing.
do $$
declare
  v jsonb := (select payload from tx where name = 'v1');
  r text;
  c record;
begin
  for c in select * from (values
      ('no reason', jsonb_build_object('p', v), '', 'reason_required'),
      ('no nodes', jsonb_build_object('p', jsonb_set(v, '{nodes}', '[]')), 'ok', 'invalid_taxonomy'),
      ('a bad release name', jsonb_build_object('p', jsonb_set(v, '{release}', '"Test One"')), 'ok', 'invalid_taxonomy'),
      ('a malformed id', jsonb_build_object('p', jsonb_set(v, '{nodes,0,id}', '"Dim Relationships"')), 'ok', 'Malformed nodes'),
      ('a duplicate id', jsonb_build_object('p', jsonb_set(v, '{nodes,1,id}', '"dim.relationships"')), 'ok', 'Duplicate node ids'),
      ('an unknown kind', jsonb_build_object('p', jsonb_set(v, '{nodes,0,kind}', '"planet"')), 'ok', 'nodes_kind_check'),
      ('an unknown tier', jsonb_build_object('p', jsonb_set(v, '{nodes,0,sensitivity}', '"secret"')), 'ok', 'nodes_sensitivity_check'),
      ('an unknown status', jsonb_build_object('p', jsonb_set(v, '{nodes,0,status}', '"gone"')), 'ok', 'nodes_status_check'),
      ('a missing parent', jsonb_build_object('p', jsonb_set(v, '{nodes,2,parent}', '"dim.nowhere"')), 'ok', 'nodes_parent'),
      ('a parent cycle', jsonb_build_object('p', jsonb_set(jsonb_set(v, '{nodes,0,parent}', '"dom.relationships.marriage"'), '{nodes,0,kind}', '"dimension"')), 'ok', 'cycle'),
      ('a slug that is not an interest of social.topics', jsonb_build_object('p', jsonb_set(v, '{nodes,9,legacy_slug}', '"cooking"')), 'ok', 'Legacy slugs'),
      ('a slug on a topic', jsonb_build_object('p', jsonb_set(v, '{nodes,11,legacy_slug}', '"music"')), 'ok', 'nodes_slug_kind'),
      ('a merge into nothing', jsonb_build_object('p', jsonb_set(v, '{nodes,12,merged_into}', '"top.nowhere"')), 'ok', 'nodes_merged'),
      ('a merge of an active node', jsonb_build_object('p', jsonb_set(v, '{nodes,12,status}', '"active"')), 'ok', 'nodes_merge'),
      ('a mapping to nothing', jsonb_build_object('p', jsonb_set(v, '{mappings,0,to}', '"prb.nowhere"')), 'ok', 'mappings_to'),
      ('a malformed relation', jsonb_build_object('p', jsonb_set(v, '{mappings,0,relation}', '"Addresses!"')), 'ok', 'relation_check'),
      ('an overlong label', jsonb_build_object('p', jsonb_set(v, '{nodes,0,label}', to_jsonb(repeat('x', 121)))), 'ok', 'label_check')
    ) as t(what, args, reason, want) loop
    r := pg_temp.call_err('0001', format('select public.app_founder_taxonomy_load(%L::jsonb, %L)::text::jsonb', c.args -> 'p',
                                         case when c.reason = 'ok' then 'validation test' else c.reason end));
    if coalesce(r, '') !~ c.want then
      raise exception 'FAIL: taxonomy: % was not refused as % (%)', c.what, c.want, r;
    end if;
  end loop;
  if exists (select 1 from taxonomy.versions) or exists (select 1 from taxonomy.nodes) or exists (select 1 from taxonomy.changes) then
    raise exception 'FAIL: taxonomy: a refused load left something behind';
  end if;
  raise notice 'PASS: taxonomy: a release without a reason, nodes or a valid name, or with a malformed or duplicate id, unknown kind, tier or status, a missing parent, a cycle, a slug outside social.topics or on a non-interest, a bad merge or mapping, is refused as a whole';
end $$;

-- ===========================================================================
-- 3. Load: a draft, recorded, invisible to members.
do $$
declare
  v_id bigint;
  t jsonb;
begin
  v_id := (pg_temp.call('0001', 'select to_jsonb(public.app_founder_taxonomy_load((select payload from tx where name = ''v1''), ''first seed for review''))'))::text::bigint;
  if (select status from taxonomy.versions where id = v_id) <> 'draft' or (select release from taxonomy.versions where id = v_id) <> 'test-1'
     or (select loaded_by from taxonomy.versions where id = v_id) <> 'founder:' || pg_temp.u('0001')
     or (select count(*) from taxonomy.nodes where version_id = v_id) <> 17
     or (select count(*) from taxonomy.mappings where version_id = v_id) <> 5
     or (select synonyms from taxonomy.nodes where version_id = v_id and id = 'top.cooking') <> array['baking', 'recipes']
     or (select attributes from taxonomy.nodes where version_id = v_id and id = 'out.communication') <> '{"creator_selectable": true, "creator_label": "Help people talk"}'::jsonb
     or (select legacy_slug from taxonomy.nodes where version_id = v_id and id = 'int.food') <> 'food'
     or (select sensitivity from taxonomy.nodes where version_id = v_id and id = 'cap.listening') <> 'standard'
     or not exists (select 1 from taxonomy.changes where version_id = v_id and action = 'load' and reason = 'first seed for review'
                    and (after ->> 'nodes')::int = 17 and changed_by = 'founder:' || pg_temp.u('0001')) then
    raise exception 'FAIL: taxonomy: the load did not store the release as a recorded draft';
  end if;
  if coalesce(pg_temp.call_err('0001', 'select public.app_founder_taxonomy_load((select payload from tx where name = ''v1''), ''again'')::text::jsonb'), '') !~ 'release_exists' then
    raise exception 'FAIL: taxonomy: the same release loaded twice';
  end if;
  -- Members: nothing while both switches are off, and nothing from a draft even when one is on.
  t := pg_temp.call('0002', 'select public.app_taxonomy()');
  if (t ->> 'available')::boolean or jsonb_array_length(t -> 'nodes') <> 0 then
    raise exception 'FAIL: taxonomy: members read the taxonomy while the switches are off: %', t;
  end if;
  update ops.feature_switches set enabled = true where feature = 'focus_areas';
  t := pg_temp.call('0002', 'select public.app_taxonomy()');
  if (t ->> 'available')::boolean or jsonb_array_length(t -> 'nodes') <> 0 then
    raise exception 'FAIL: taxonomy: members read a draft';
  end if;
  raise notice 'PASS: taxonomy: a load stores the whole release as a draft (nodes, mappings once each, tidy synonyms, extra fields kept, slugs mapped), recorded with its reason; the same release can''t load twice; members see nothing from a draft or while both switches are off';
end $$;

-- ===========================================================================
-- 4. Activation, the member read, stable ids.
do $$
declare
  v1 bigint := (select id from taxonomy.versions where release = 'test-1');
  v2 bigint;
  v3 bigint;
  t jsonb;
  ids text[];
begin
  if coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_activate(%s, %L)::text::jsonb', v1, '')), '') !~ 'reason_required' then
    raise exception 'FAIL: taxonomy: activation without a reason';
  end if;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_activate(%s, %L)::text)', v1, 'approved for the test'));
  if taxonomy.active_version() is distinct from v1 or (select status from taxonomy.versions where id = v1) <> 'active' then
    raise exception 'FAIL: taxonomy: activation did not make the draft active';
  end if;
  if coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_activate(%s, %L)::text::jsonb', v1, 'again')), '') !~ 'not_a_draft' then
    raise exception 'FAIL: taxonomy: an active version was activated again';
  end if;
  t := pg_temp.call('0002', 'select public.app_taxonomy()');
  ids := array(select x ->> 'id' from jsonb_array_elements(t -> 'nodes') x order by 1);
  if not (t ->> 'available')::boolean or t ->> 'release' <> 'test-1'
     or 'prb.conflict' = any (ids) or 'top.old_cooking' = any (ids) or 'int.relationships' = any (ids)
     or cardinality(ids) <> 14
     or exists (select 1 from jsonb_array_elements(t -> 'mappings') m where m ->> 'to' = 'prb.conflict')
     or jsonb_array_length(t -> 'mappings') <> 4
     or exists (select 1 from jsonb_array_elements(t -> 'nodes') x where x ? 'attributes' or x ? 'status') then
    raise exception 'FAIL: taxonomy: the member read is not the active, member-facing nodes only: %', ids;
  end if;
  -- The same read with only creator_profiles on.
  update ops.feature_switches set enabled = false where feature = 'focus_areas';
  update ops.feature_switches set enabled = true where feature = 'creator_profiles';
  if not (pg_temp.call('0002', 'select public.app_taxonomy()') ->> 'available')::boolean then
    raise exception 'FAIL: taxonomy: the creator_profiles switch alone does not open the read';
  end if;
  -- Server helpers.
  if taxonomy.dimension_of('goal.relationships.marriage.communicate') <> 'dim.relationships' or taxonomy.dimension_of('dim.career') <> 'dim.career'
     or taxonomy.dimension_of('top.cooking') is not null or (taxonomy.active_node('int.food')).legacy_slug <> 'food' then
    raise exception 'FAIL: taxonomy: the server helpers are wrong';
  end if;

  -- A release that drops a stable id is refused; one that deprecates it is accepted.
  v2 := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_load(%L::jsonb, %L))',
           jsonb_set((select payload from tx where name = 'v1'), '{release}', '"test-2"') #- '{nodes,16}', 'drops faith background')))::text::bigint;
  if coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_activate(%s, %L)::text::jsonb', v2, 'try')), '') !~ 'node_missing.*bkg\.faith_values' then
    raise exception 'FAIL: taxonomy: a release dropping a stable id was activated';
  end if;
  v3 := (pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_load(%L::jsonb, %L))',
           jsonb_set(jsonb_set((select payload from tx where name = 'v1'), '{release}', '"test-3"'), '{nodes,16,status}', '"deprecated"'),
           'deprecates faith background')))::text::bigint;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_activate(%s, %L)::text)', v3, 'second release'));
  if taxonomy.active_version() is distinct from v3 or (select status from taxonomy.versions where id = v1) <> 'retired'
     or (select retired_at from taxonomy.versions where id = v1) is null or (select status from taxonomy.versions where id = v2) <> 'draft'
     or (select count(*) from taxonomy.changes where version_id = v1 and action = 'retire' and reason = 'second release') <> 1
     or (select count(*) from taxonomy.changes where version_id = v3 and action = 'activate' and (after ->> 'replaces')::bigint = v1) <> 1 then
    raise exception 'FAIL: taxonomy: the second activation did not retire the first, recorded';
  end if;
  if exists (select 1 from jsonb_array_elements(pg_temp.call('0002', 'select public.app_taxonomy()') -> 'nodes') x where x ->> 'id' = 'bkg.faith_values') then
    raise exception 'FAIL: taxonomy: members read a deprecated node';
  end if;
  raise notice 'PASS: taxonomy: activation needs a reason, makes a draft active and retires the previous version (both recorded); members read only active member-facing nodes (no problems, proposed or deprecated nodes, attributes or statuses) with either switch on; a release dropping a stable id is refused, deprecating it is fine';
end $$;

-- ===========================================================================
-- 5. Edits: wording, synonyms and status only, recorded; never a retired version.
do $$
declare
  v1 bigint := (select id from taxonomy.versions where release = 'test-1');
  v3 bigint := taxonomy.active_version();
  n integer := (select count(*) from taxonomy.changes);
begin
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text)', v3, 'cap.listening',
                                      '{"label": "  Listening   well ", "synonyms": ["hearing", "empathy", "hearing"], "member_label": null}', 'clearer wording'));
  if (select label from taxonomy.nodes where version_id = v3 and id = 'cap.listening') <> 'Listening well'
     or (select synonyms from taxonomy.nodes where version_id = v3 and id = 'cap.listening') <> array['empathy', 'hearing']
     or not exists (select 1 from taxonomy.changes where version_id = v3 and node_id = 'cap.listening' and action = 'edit' and reason = 'clearer wording'
                    and before ->> 'label' = 'Active listening' and after ->> 'label' = 'Listening well'
                    and before -> 'synonyms' = '["listening well"]'::jsonb) then
    raise exception 'FAIL: taxonomy: a wording and synonym edit was not applied and recorded';
  end if;
  -- Deprecate and merge, then bring back (the merge is cleared).
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text)', v3, 'dom.career.growth',
                                      '{"status": "deprecated"}', 'folded into career'));
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text)', v3, 'top.old_cooking',
                                      '{"status": "active"}', 'back again'));
  if (select status from taxonomy.nodes where version_id = v3 and id = 'dom.career.growth') <> 'deprecated'
     or (select (status, merged_into) from taxonomy.nodes where version_id = v3 and id = 'top.old_cooking') is distinct from ('active'::text, null::text) then
    raise exception 'FAIL: taxonomy: a status edit was not applied';
  end if;
  if coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text::jsonb', v3, 'top.cooking',
                                              '{"status": "deprecated", "merged_into": "int.food"}', 'wrong kind')), '') !~ 'same kind'
     or coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text::jsonb', v3, 'top.cooking',
                                              '{"sensitivity": "standard"}', 'tier')), '') !~ 'Only wording'
     or coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text::jsonb', v3, 'top.cooking',
                                              '{"kind": "interest"}', 'kind')), '') !~ 'Only wording'
     or coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text::jsonb', v3, 'top.cooking',
                                              '{"label": "x"}', '')), '') !~ 'reason_required'
     or coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text::jsonb', v1, 'top.cooking',
                                              '{"label": "x"}', 'retired')), '') !~ 'draft or the active'
     or coalesce(pg_temp.call_err('0001', format('select public.app_founder_taxonomy_edit(%s, %L, %L::jsonb, %L)::text::jsonb', v3, 'top.nowhere',
                                              '{"label": "x"}', 'missing')), '') !~ 'No such node' then
    raise exception 'FAIL: taxonomy: an edit of the kind, tier, a retired version, a missing node, a wrong merge or without a reason was accepted';
  end if;
  if (select count(*) from taxonomy.changes) <> n + 3 then
    raise exception 'FAIL: taxonomy: refused edits were recorded, or applied edits were not';
  end if;
  -- The founder reads every version in full and the history.
  if jsonb_array_length(pg_temp.call('0001', 'select public.app_founder_taxonomy_versions()')) <> 3
     or jsonb_array_length(pg_temp.call('0001', format('select public.app_founder_taxonomy_version(%s)', v3)) -> 'nodes') <> 17
     or not exists (select 1 from jsonb_array_elements(pg_temp.call('0001', format('select public.app_founder_taxonomy_version(%s)', v3)) -> 'nodes') x
                    where x ->> 'id' = 'prb.conflict' and x -> 'attributes' = '{"member_facing": false}')
     or jsonb_array_length(pg_temp.call('0001', 'select public.app_founder_taxonomy_changes(null)')) <> (select count(*) from taxonomy.changes) then
    raise exception 'FAIL: taxonomy: the founder reads are incomplete';
  end if;
  raise notice 'PASS: taxonomy: the founder edits wording (tidied), synonyms (deduplicated) and status (a merge cleared on return), each recorded with the values before and after; kind, tier, retired versions, missing nodes, cross-kind merges and edits without a reason are refused and leave no record; the founder reads every version and the history';
end $$;

-- ===========================================================================
-- 6. Integrity: identity never changes in place; history is append-only; social.topics untouched.
do $$
begin
  if pg_temp.err($q$update taxonomy.nodes set sensitivity = 'standard' where id = 'dim.relationships'$q$) !~ 'change only in a new release'
     or pg_temp.err($q$update taxonomy.nodes set parent_id = null where id = 'dom.career.growth'$q$) !~ 'change only in a new release'
     or pg_temp.err($q$delete from taxonomy.nodes where id = 'top.cooking'$q$) !~ 'never removed'
     or pg_temp.err($q$delete from taxonomy.versions$q$) !~ 'never removed'
     or pg_temp.err($q$update taxonomy.versions set release = 'x'$q$) !~ 'never change'
     or pg_temp.err($q$update taxonomy.mappings set relation = 'x'$q$) !~ 'never change'
     or pg_temp.err($q$update taxonomy.changes set reason = 'x'$q$) !~ 'append-only'
     or pg_temp.err($q$delete from taxonomy.changes$q$) !~ 'append-only' then
    raise exception 'FAIL: taxonomy: node identity, versions, mappings or the history can be changed directly';
  end if;
  if (select md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from social.topics t) <> (select fp from topics_before) then
    raise exception 'FAIL: taxonomy: social.topics changed';
  end if;
  raise notice 'PASS: taxonomy: node identity, versions and mappings never change in place, the history is append-only, and social.topics is untouched';
end $$;

rollback;

do $$
begin
  if exists (select 1 from taxonomy.versions) or exists (select 1 from ops.feature_switches where feature in ('focus_areas', 'creator_profiles') and enabled) then
    raise exception 'FAIL: taxonomy: the test left something behind';
  end if;
end $$;
