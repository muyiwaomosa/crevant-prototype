-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 round 2, stream A2,
-- migration 20270108000000: the Needs Matrix v0.2 structure in the taxonomy
-- and the member preferences. One transaction, rolled back.
--
-- Proves: a v0.2 release loads intention types (aspirations only) and mapping
-- strength, context conditions and review status, and a v0.1 release still
-- loads; a high-sensitivity mapping waits for human review and becomes active
-- only with a recorded reviewer (founder only, with a reason, recorded);
-- members and the server see only mappings in use and never an intention
-- type; the optional introduction is off until both switches are on, is any
-- of three choices, changeable, grants nothing, is in the access copy, and is
-- cleared and registered like the rest; at most three current priorities;
-- choosing an aspiration stores the id only, never a problem; the legacy
-- limits stay 5 and 3 until member_preferences is on, then 200; off after on
-- (20270116000000, O2) a member keeps and can save with what they stored, can
-- remove items, and cannot add beyond 5 and 3.
--
--   F = ...05400001 founder   A = 0002   B = 0003
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000540' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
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
  return coalesce(r, '');
end;
$$;
-- A load as the SQL editor would run it; '' when it loads, else the error.
create function pg_temp.load_err(p jsonb) returns text language sql as $$
  select coalesce(pg_temp.detail(format('select taxonomy.load_version(%L::jsonb, ''test'', ''a2 load test'')', p)), '');
$$;
create function pg_temp.intro(p_view jsonb) returns text language sql as $$
  select coalesce(string_agg(x.e ->> 'choice', ',' order by x.o), '') from jsonb_array_elements(p_view -> 'introduction') with ordinality x(e, o);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'prefs-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003']) n;
reset role;
update public.profiles p set username = 'prefs_' || n, display_name = 'Prefs ' || n from unnest(array['0001', '0002', '0003']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'prefs-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'prefs-test') from unnest(array['0002', '0003']) n;

-- A v0.2 release: aspirations with intention types; mappings with strength,
-- context and review; one to a high-sensitivity problem, one marked high.
create temporary table v02 as select $j${
  "release": "a2-v02",
  "nodes": [
    {"id": "dim.career", "kind": "dimension", "label": "Career", "sensitivity": "elevated"},
    {"id": "dim.relationships", "kind": "dimension", "label": "Relationships", "sensitivity": "high"},
    {"id": "dom.career.growth", "kind": "domain", "parent": "dim.career", "label": "Growth"},
    {"id": "dom.relationships.marriage", "kind": "domain", "parent": "dim.relationships", "label": "Marriage", "sensitivity": "high"},
    {"id": "goal.career.growth.promoted", "kind": "focus_area", "parent": "dom.career.growth", "label": "Advance my career", "intention_type": "achieve"},
    {"id": "goal.career.growth.explore", "kind": "focus_area", "parent": "dom.career.growth", "label": "Explore new paths", "intention_type": "explore"},
    {"id": "goal.relationships.marriage.prepare", "kind": "focus_area", "parent": "dom.relationships.marriage", "label": "Prepare for marriage", "sensitivity": "elevated", "intention_type": "improve"},
    {"id": "prb.career_stagnation", "kind": "problem", "label": "Career stagnation"},
    {"id": "prb.recurring_conflict", "kind": "problem", "label": "Recurring conflict", "sensitivity": "high"},
    {"id": "out.career_progress", "kind": "outcome", "label": "Career progress"},
    {"id": "cap.leadership", "kind": "capability", "label": "Leadership"},
    {"id": "cap.communication", "kind": "capability", "label": "Communication"},
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "int.family", "kind": "interest", "label": "Family"},
    {"id": "top.leading_teams", "kind": "topic", "parent": "int.career", "label": "Leading teams"},
    {"id": "top.marriage", "kind": "topic", "parent": "int.family", "label": "Marriage", "sensitivity": "high"},
    {"id": "top.workplace", "kind": "topic", "parent": "int.career", "label": "Workplace"}
  ],
  "mappings": [
    {"from": "goal.career.growth.promoted", "relation": "leads_to", "to": "out.career_progress", "strength": "strong"},
    {"from": "goal.career.growth.promoted", "relation": "addresses", "to": "prb.career_stagnation", "strength": "weak"},
    {"from": "goal.relationships.marriage.prepare", "relation": "addresses", "to": "prb.recurring_conflict"},
    {"from": "out.career_progress", "relation": "needs", "to": "cap.leadership", "strength": "moderate"},
    {"from": "cap.leadership", "relation": "maps_to", "to": "top.leading_teams", "strength": "strong"},
    {"from": "cap.communication", "relation": "maps_to", "to": "top.workplace", "strength": "moderate",
     "context": {"requires_any": ["int.career"], "note": "Only with career content"}},
    {"from": "cap.communication", "relation": "maps_to", "to": "top.leading_teams", "sensitivity": "high", "review_status": "pending_human_review"},
    {"from": "cap.leadership", "relation": "maps_to", "to": "top.workplace", "review_status": "retired"},
    {"from": "cap.leadership", "relation": "maps_to", "to": "top.leading_teams", "strength": "strong"}
  ]}$j$::jsonb as p;

\o
-- ===========================================================================
-- 1. Loading v0.2 (and v0.1): intention types, strength, context, review.
do $$
declare
  p jsonb := (select p from v02);
  e text;
  v bigint;
begin
  -- What is refused, each on its own copy, changing nothing.
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad1"'), '{nodes,0,intention_type}', '"achieve"'));
  if e !~ 'invalid_taxonomy' then raise exception 'FAIL: a2 taxonomy: an intention type on a dimension was accepted (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad2"'), '{nodes,4,intention_type}', '"fix"'));
  if e !~ 'invalid_taxonomy' then raise exception 'FAIL: a2 taxonomy: an unknown intention type was accepted (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad3"'), '{mappings,0,review_status}', '"active"'));
  if e !~ 'invalid_taxonomy' then raise exception 'FAIL: a2 taxonomy: a load recorded an active (human reviewed) mapping (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad4"'), '{mappings,2,review_status}', '"proposed_active"'));
  if e !~ 'invalid_taxonomy' then raise exception 'FAIL: a2 taxonomy: a high-sensitivity mapping was proposed active (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad5"'), '{mappings,5,context}', '{"requires_any": ["int.nowhere"]}'));
  if e !~ 'Context conditions naming unknown nodes' then raise exception 'FAIL: a2 taxonomy: a context naming an unknown node was accepted (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad6"'), '{mappings,5,context}', '{"when": "Always!"}'));
  if e !~ 'invalid_taxonomy' then raise exception 'FAIL: a2 taxonomy: a malformed context was accepted (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad7"'), '{mappings,8,strength}', '"weak"'));
  if e !~ 'different attributes' then raise exception 'FAIL: a2 taxonomy: the same mapping twice with different strengths was accepted (%)', e; end if;
  e := pg_temp.load_err(jsonb_set(jsonb_set(p, '{release}', '"a2-bad8"'), '{mappings,0,strength}', '"Huge strength"'));
  if e !~ 'invalid_taxonomy' then raise exception 'FAIL: a2 taxonomy: an unknown strength was accepted (%)', e; end if;
  if exists (select 1 from taxonomy.versions where release like 'a2-bad%') then
    raise exception 'FAIL: a2 taxonomy: a refused load left a version behind';
  end if;

  v := taxonomy.load_version(p, 'test', 'a2 v0.2 test taxonomy');
  if (select intention_type from taxonomy.nodes where version_id = v and id = 'goal.career.growth.promoted') <> 'achieve'
     or (select count(*) from taxonomy.mappings where version_id = v) <> 8 then
    raise exception 'FAIL: a2 taxonomy: the v0.2 release did not load its intention types, or the identical duplicate was not collapsed';
  end if;
  if (select string_agg(from_id || '>' || to_id || ':' || review_status || ':' || high_sensitivity || ':' || coalesce(strength, '-'), ' ' order by from_id, to_id)
      from taxonomy.mappings where version_id = v)
     <> 'cap.communication>top.leading_teams:pending_human_review:true:- cap.communication>top.workplace:proposed_active:false:moderate '
        'cap.leadership>top.leading_teams:proposed_active:false:strong cap.leadership>top.workplace:retired:false:- '
        'goal.career.growth.promoted>out.career_progress:proposed_active:false:strong goal.career.growth.promoted>prb.career_stagnation:proposed_active:false:weak '
        'goal.relationships.marriage.prepare>prb.recurring_conflict:pending_human_review:true:- out.career_progress>cap.leadership:proposed_active:false:moderate' then
    raise exception 'FAIL: a2 taxonomy: review status, sensitivity or strength not as loaded: %',
      (select string_agg(from_id || '>' || to_id || ':' || review_status || ':' || high_sensitivity, ' ' order by from_id, to_id) from taxonomy.mappings where version_id = v);
  end if;
  if (select context_condition ->> 'note' from taxonomy.mappings where version_id = v and from_id = 'cap.communication' and to_id = 'top.workplace') <> 'Only with career content'
     or (select (after ->> 'pending_human_review')::integer from taxonomy.changes where version_id = v and action = 'load') <> 2 then
    raise exception 'FAIL: a2 taxonomy: the context condition or the pending count was not recorded';
  end if;
  -- In place, only the review changes.
  if coalesce(pg_temp.detail(format('update taxonomy.mappings set strength = ''weak'' where version_id = %s and from_id = ''cap.leadership''', v)), '') !~ 'except their review'
     or coalesce(pg_temp.detail(format('update taxonomy.nodes set intention_type = ''overcome'' where version_id = %s and id = ''goal.career.growth.promoted''', v)), '') !~ 'intention type'
     or coalesce(pg_temp.detail(format('update taxonomy.mappings set review_status = ''active'' where version_id = %s and from_id = ''goal.relationships.marriage.prepare''', v)), '') !~ 'mappings_active_reviewed' then
    raise exception 'FAIL: a2 taxonomy: a mapping or intention type changed in place, or a mapping became active without a reviewer';
  end if;
  -- v0.1 still loads: no intention types, no mapping attributes.
  perform taxonomy.load_version('{"release": "a2-v01", "nodes": [{"id": "dim.x", "kind": "dimension", "label": "X"},
      {"id": "top.y", "kind": "topic", "label": "Y"}], "mappings": [{"from": "dim.x", "relation": "explores", "to": "top.y"}]}'::jsonb, 'test', 'a2 v0.1 test');
  if (select review_status from taxonomy.mappings m join taxonomy.versions x on x.id = m.version_id where x.release = 'a2-v01') <> 'proposed_active' then
    raise exception 'FAIL: a2 taxonomy: a v0.1 release does not load';
  end if;
  perform taxonomy.activate_version(v, 'test', 'a2 activate');
  raise notice 'PASS: a2 taxonomy: v0.2 loads intention types (aspirations only, the four types) and mapping strength, context and review; a load never records a review; high sensitivity (either end, or marked) waits for human review; unknown context nodes, malformed contexts, conflicting duplicates and unknown strengths are refused; only the review changes in place; v0.1 still loads';
end $$;

-- ===========================================================================
-- 2. The review: founder only, a reason, a recorded human reviewer.
do $$
declare
  v bigint := taxonomy.active_version();
  q text;
begin
  q := format('select public.app_founder_taxonomy_review_mapping(%s, ''goal.relationships.marriage.prepare'', ''addresses'', ''prb.recurring_conflict'', ''active'', null, ''reviewed by the founder'')', v);
  if pg_temp.call_err('0002', q) !~ 'not_founder' then
    raise exception 'FAIL: a2 review: a member reviewed a mapping';
  end if;
  if pg_temp.call_err('0001', replace(q, 'reviewed by the founder', 'x')) !~ 'reason_required'
     or pg_temp.call_err('0001', replace(q, '''active''', '''proposed_active''')) !~ 'human_review_required'
     or pg_temp.call_err('0001', replace(q, '''active''', '''live''')) !~ 'invalid_request' then
    raise exception 'FAIL: a2 review: a review without a reason, a high-sensitivity mapping proposed active, or an unknown decision was accepted';
  end if;
  if coalesce(pg_temp.detail(format('select taxonomy.review_mapping(%s, ''goal.relationships.marriage.prepare'', ''addresses'', ''prb.recurring_conflict'', ''active'', null, ''test'', ''no reviewer'')', v)), '') !~ 'reviewer_required' then
    raise exception 'FAIL: a2 review: a mapping became active with no reviewer';
  end if;
  if (select review_status from taxonomy.mappings where version_id = v and to_id = 'prb.recurring_conflict') <> 'pending_human_review' then
    raise exception 'FAIL: a2 review: a refused review changed the mapping';
  end if;
  perform pg_temp.call('0001', format('select to_jsonb(public.app_founder_taxonomy_review_mapping(%s, ''cap.communication'', ''maps_to'', ''top.leading_teams'', ''active'', ''Designated reviewer A'', ''reviewed with the safety lead''))', v));
  perform pg_temp.call('0001', replace(replace(q, 'select public', 'select to_jsonb(public'), 'founder'')', 'founder''))'));
  if (select reviewed_by from taxonomy.mappings where version_id = v and to_id = 'prb.recurring_conflict') <> 'founder:' || pg_temp.u('0001')
     or (select reviewed_by from taxonomy.mappings where version_id = v and from_id = 'cap.communication' and to_id = 'top.leading_teams') <> 'Designated reviewer A'
     or (select count(*) from taxonomy.changes where version_id = v and action = 'mapping_review' and changed_by = 'founder:' || pg_temp.u('0001')) <> 2
     or (select after ->> 'review_status' from taxonomy.changes where version_id = v and action = 'mapping_review' order by id desc limit 1) <> 'active' then
    raise exception 'FAIL: a2 review: the reviewer or the review record is missing';
  end if;
  -- The founder's list, high sensitivity first.
  if (pg_temp.call('0001', format('select public.app_founder_taxonomy_mappings(%s)', v)) -> 0 ->> 'high_sensitivity')::boolean is distinct from true
     or jsonb_array_length(pg_temp.call('0001', format('select public.app_founder_taxonomy_mappings(%s, ''retired'')', v))) <> 1
     or pg_temp.call_err('0002', format('select public.app_founder_taxonomy_mappings(%s)', v)) !~ 'not_founder' then
    raise exception 'FAIL: a2 review: the founder''s mapping list is wrong or open to members';
  end if;
  raise notice 'PASS: a2 review: founder only, with a reason; a high-sensitivity mapping is never proposed active and becomes active only with a human reviewer (the founder or a named designated reviewer), recorded in the change history';
end $$;

-- ===========================================================================
-- 3. What members and the server read: mappings in use, no intention types.
do $$
declare
  t jsonb;
  s text;
begin
  update ops.feature_switches set enabled = true where feature = 'focus_areas';
  t := pg_temp.call('0002', 'select public.app_taxonomy()');
  s := (select string_agg((m ->> 'from') || '>' || (m ->> 'to'), ' ' order by m ->> 'from', m ->> 'to') from jsonb_array_elements(t -> 'mappings') m);
  if s <> 'cap.communication>top.leading_teams cap.communication>top.workplace cap.leadership>top.leading_teams goal.career.growth.promoted>out.career_progress out.career_progress>cap.leadership'
     or t::text ~ 'intention|achieve|prb\.|strength|review' then
    raise exception 'FAIL: a2 reads: members see mappings not in use, problems or internal fields: % / %', s, t;
  end if;
  s := (select string_agg(from_id || '>' || to_id, ' ' order by from_id, to_id) from taxonomy.usable_mappings());
  if s <> 'cap.communication>top.leading_teams cap.communication>top.workplace cap.leadership>top.leading_teams goal.career.growth.promoted>out.career_progress goal.career.growth.promoted>prb.career_stagnation goal.relationships.marriage.prepare>prb.recurring_conflict out.career_progress>cap.leadership' then
    raise exception 'FAIL: a2 reads: the server''s mappings in use are wrong: %', s;
  end if;
  if pg_temp.call_err('0002', 'select count(*) from taxonomy.usable_mappings()') !~ 'permission denied' then
    raise exception 'FAIL: a2 reads: a member called the server''s mapping read';
  end if;
  raise notice 'PASS: a2 reads: members see only mappings in use between active non-problem nodes, with no intention type, strength or review; the server reads the mappings in use (proposed active or reviewed active), with context; members cannot call it';
end $$;

-- ===========================================================================
-- 4. The optional introduction.
do $$
declare
  v jsonb;
begin
  if (select enabled from ops.feature_switches where feature = 'member_preferences') is distinct from false
     or (select enabled from ops.feature_switches where feature = 'observed_summary_consent') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature in ('member_preferences', 'observed_summary_consent')) then
    raise exception 'FAIL: a2 introduction: the switches are not created off';
  end if;
  if pg_temp.call_err('0002', 'select public.app_set_member_introduction(array[''connect''])') !~ 'focus_unavailable' then
    raise exception 'FAIL: a2 introduction: stored while member_preferences is off';
  end if;
  update ops.feature_switches set enabled = true where feature = 'member_preferences';
  update ops.feature_switches set enabled = false where feature = 'focus_areas';
  if pg_temp.call_err('0002', 'select public.app_set_member_introduction(array[''connect''])') !~ 'focus_unavailable' then
    raise exception 'FAIL: a2 introduction: stored while focus_areas is off';
  end if;
  update ops.feature_switches set enabled = true where feature = 'focus_areas';
  if pg_temp.call_err('0002', 'select public.app_set_member_introduction(array[''creator''])') !~ 'invalid_focus'
     or pg_temp.call_err('0002', 'select public.app_set_member_introduction(array[''connect'', ''consumer''])') !~ 'invalid_focus' then
    raise exception 'FAIL: a2 introduction: a creator or consumer type was accepted';
  end if;
  v := pg_temp.call('0002', 'select public.app_set_member_introduction(array[''create_share'', ''learn_explore'', ''learn_explore''])');
  if pg_temp.intro(v) <> 'learn_explore,create_share' or pg_temp.intro(pg_temp.call('0002', 'select public.app_my_focus()')) <> 'learn_explore,create_share'
     or exists (select 1 from social.profile_details where user_id = pg_temp.u('0002'))
     or exists (select 1 from social.creator_topics where user_id = pg_temp.u('0002')) then
    raise exception 'FAIL: a2 introduction: not stored as chosen, not in the access copy, or it set a type: %', v;
  end if;
  -- Changeable at any time; a removal reaches the deletion register; none is allowed.
  v := pg_temp.call('0002', 'select public.app_set_member_introduction(array[''connect''])');
  if pg_temp.intro(v) <> 'connect'
     or not exists (select 1 from ops.deletion_register where kind = 'focus_areas' and target_id = pg_temp.u('0002') and event = 'changed') then
    raise exception 'FAIL: a2 introduction: not replaced, or the removal not registered';
  end if;
  if pg_temp.intro(pg_temp.call('0002', 'select public.app_set_member_introduction(array[]::text[])')) <> ''
     or pg_temp.intro(pg_temp.call('0003', 'select public.app_my_focus()')) <> '' then
    raise exception 'FAIL: a2 introduction: could not be emptied, or another member sees it';
  end if;
  -- Cleared with the rest, and cleared again after a restore.
  perform pg_temp.call('0002', 'select public.app_set_member_introduction(array[''connect''])');
  perform pg_temp.call('0002', 'select public.app_clear_my_focus()');
  if exists (select 1 from focus.member_introduction where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: a2 introduction: clearing the focus store left it';
  end if;
  perform pg_temp.call('0003', 'select public.app_set_member_introduction(array[''learn_explore''])');
  perform ops.reapply_focus_deletions(jsonb_build_array(jsonb_build_object('kind', 'focus_areas', 'change', 'changed', 'target_id', pg_temp.u('0003'),
                                                                           'occurred_at', now() + interval '1 second')), now());
  if exists (select 1 from focus.member_introduction where member_id = pg_temp.u('0003')) then
    raise exception 'FAIL: a2 introduction: the restore step did not clear it again';
  end if;
  raise notice 'PASS: a2 introduction: refused until member_preferences and focus_areas are on; any of learn_explore, connect and create_share (never a creator or consumer type, never written elsewhere); changeable and emptied at any time; own only, in the access copy; removals registered; cleared with the focus store and again after a restore';
end $$;

-- ===========================================================================
-- 5. Priorities and aspirations: at most three; an aspiration is its id only.
do $$
declare
  v jsonb;
begin
  if pg_temp.call_err('0002', $q$select public.app_set_focus_areas('[{"id": "dim.career", "priority": true}, {"id": "dom.career.growth", "priority": true},
      {"id": "goal.career.growth.promoted", "priority": true}, {"id": "goal.career.growth.explore", "priority": true}]')$q$) !~ 'At most three current priorities' then
    raise exception 'FAIL: a2 priorities: four current priorities were accepted';
  end if;
  v := pg_temp.call('0002', $q$select public.app_set_focus_areas('[{"id": "dim.career", "priority": true}, {"id": "dom.career.growth", "priority": true},
      {"id": "goal.career.growth.promoted", "priority": true}, {"id": "goal.career.growth.explore"}]')$q$);
  if jsonb_array_length(v -> 'selections') <> 4
     or (select count(*) from jsonb_array_elements(v -> 'selections') x where (x ->> 'priority')::boolean) <> 3 then
    raise exception 'FAIL: a2 priorities: three priorities and one more focus area were not stored: %', v;
  end if;
  -- goal.career.growth.promoted addresses prb.career_stagnation: choosing it records no problem and no intention type.
  if v::text ~ '(prb\.|stagnation|intention|"(achieve|explore|overcome|improve)")'
     or exists (select 1 from focus.member_selections where member_id = pg_temp.u('0002') and node_id !~ '^(dim|dom|goal)\.') then
    raise exception 'FAIL: a2 aspirations: choosing an aspiration recorded a problem or an intention type: %', v;
  end if;
  if pg_temp.call_err('0002', $q$select public.app_set_focus_areas('[{"id": "prb.career_stagnation"}]')$q$) !~ 'invalid_focus' then
    raise exception 'FAIL: a2 aspirations: a problem was chosen';
  end if;
  if pg_temp.call_err('0002', (select format('select public.app_set_focus_areas(%L::jsonb)', jsonb_agg(jsonb_build_object('id', 'x.' || g))) from generate_series(1, 201) g)) !~ 'invalid_focus' then
    raise exception 'FAIL: a2 priorities: more than 200 focus areas were accepted';
  end if;
  raise notice 'PASS: a2 priorities and aspirations: at most three current priorities among any number of focus areas (up to 200); choosing an aspiration stores its id only, never a problem or intention type; a problem cannot be chosen';
end $$;

-- ===========================================================================
-- 6. The legacy limits: 5 interests and 3 posting topics while member_preferences is off, 200 when on.
do $$
declare
  six text := 'array[''food'', ''money'', ''tech'', ''learning'', ''music'', ''film'']';
  four text := 'array[''food'', ''money'', ''tech'', ''learning'']';
  e1 text;
  e2 text;
begin
  update ops.feature_switches set enabled = false where feature = 'member_preferences';
  if pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, null, null, %s))', six)) !~ 'too_many_topics: Choose up to 5 interests'
     or pg_temp.call_err('0003', format('select to_jsonb(public.app_set_creator_topics(%s))', four)) !~ 'too_many_posting_topics' then
    raise exception 'FAIL: a2 legacy limits: more than 5 interests or 3 posting topics were accepted while member_preferences is off';
  end if;
  update ops.feature_switches set enabled = true where feature = 'member_preferences';
  e1 := pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, null, null, %s))', six));
  e2 := pg_temp.call_err('0003', format('select to_jsonb(public.app_set_creator_topics(%s))', four));
  if e1 <> '' or e2 <> ''
     or (select count(*) from social.member_topics where user_id = pg_temp.u('0003')) <> 6
     or (select count(*) from social.creator_topics where user_id = pg_temp.u('0003')) <> 4 then
    raise exception 'FAIL: a2 legacy limits: 6 interests and 4 posting topics were refused while member_preferences is on (% / %)', e1, e2;
  end if;
  if pg_temp.call_err('0003', 'select to_jsonb(public.app_set_creator_topics(array[''nope'']))') !~ 'invalid_posting_topic' then
    raise exception 'FAIL: a2 legacy limits: an unknown posting topic was accepted';
  end if;
  raise notice 'PASS: a2 legacy limits: 5 interests and 3 posting topics while member_preferences is off; generous (200) when on; unknown topics still refused';
end $$;


-- ===========================================================================
-- 7. O2 (20270116000000): off after on. A list over the limit is refused only when it adds an item the member does
--    not already have stored; keeping or removing stored ones is always allowed, adding beyond the limit is not.
do $$
declare
  six text := 'array[''food'', ''money'', ''tech'', ''learning'', ''music'', ''film'']';
  seven text := 'array[''food'', ''money'', ''tech'', ''learning'', ''music'', ''film'', ''comedy'']';
  swapped text := 'array[''food'', ''money'', ''tech'', ''learning'', ''music'', ''comedy'']';
  five text := 'array[''food'', ''money'', ''tech'', ''learning'', ''music'']';
  e text;
  n integer;
  v text[];
begin
  -- On: any number up to 200, adding included (7 interests, 5 posting topics), then back to 6 and 4.
  update ops.feature_switches set enabled = true where feature = 'member_preferences';
  e := pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, null, null, %s))', seven));
  n := (select count(*) from social.member_topics where user_id = pg_temp.u('0003'));
  e := e || pg_temp.call_err('0003', 'select to_jsonb(public.app_set_creator_topics(array[''food'', ''money'', ''tech'', ''learning'', ''music'']))');
  n := n * 10 + (select count(*) from social.creator_topics where user_id = pg_temp.u('0003'));
  e := e || pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, null, null, %s))', six));
  e := e || pg_temp.call_err('0003', 'select to_jsonb(public.app_set_creator_topics(array[''food'', ''money'', ''tech'', ''learning'']))');
  if e <> '' or n <> 75 then
    raise exception 'FAIL: o2 on: more than the off limits was refused while member_preferences is on (%, %)', e, n;
  end if;

  -- Off, never more than the limit stored (member 0002): up to 5 and 3 accepted, 6 and 4 refused, as before.
  -- (One call per statement: the order of the calls matters, and SQL does not fix the order inside an expression.)
  update ops.feature_switches set enabled = false where feature = 'member_preferences';
  e := pg_temp.call_err('0002', format('select to_jsonb(public.app_set_profile_details(null, null, null, %s))', five));
  if e <> '' then raise exception 'FAIL: o2 off: 5 interests were refused (%)', e; end if;
  if pg_temp.call_err('0002', format('select to_jsonb(public.app_set_profile_details(null, null, null, %s))', six)) !~ 'too_many_topics' then
    raise exception 'FAIL: o2 off: 6 interests were accepted for a member who had 5 stored';
  end if;
  e := pg_temp.call_err('0002', 'select to_jsonb(public.app_set_creator_topics(array[''food'', ''money'', ''tech'']))');
  if e <> '' then raise exception 'FAIL: o2 off: 3 posting topics were refused (%)', e; end if;
  if pg_temp.call_err('0002', 'select to_jsonb(public.app_set_creator_topics(array[''food'', ''money'', ''tech'', ''learning'']))') !~ 'too_many_posting_topics' then
    raise exception 'FAIL: o2 off: 4 posting topics were accepted for a member who had 3 stored';
  end if;

  -- Off after on (member 0003: 6 interests and 4 posting topics stored while on).
  -- Saving the bio with the 6 stored interests unchanged succeeds and keeps them.
  e := pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, ''Still me'', ''For the recipes'', %s))', six));
  if e <> '' or (select bio from social.profile_details where user_id = pg_temp.u('0003')) is distinct from 'Still me'
     or (select count(*) from social.member_topics where user_id = pg_temp.u('0003')) <> 6 then
    raise exception 'FAIL: o2 off after on: saving the details with the 6 stored interests unchanged was refused or changed them (%)', e;
  end if;
  -- Adding a 7th, or swapping one for a new one, is refused and changes nothing.
  if pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, ''x'', null, %s))', seven)) !~ 'too_many_topics: Choose up to 5 interests' then
    raise exception 'FAIL: o2 off after on: a 7th interest was accepted';
  end if;
  if pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, ''x'', null, %s))', swapped)) !~ 'too_many_topics' then
    raise exception 'FAIL: o2 off after on: swapping a stored interest for a new one beyond the limit was accepted';
  end if;
  if (select bio from social.profile_details where user_id = pg_temp.u('0003')) is distinct from 'Still me'
     or (select array_agg(topic order by topic) from social.member_topics where user_id = pg_temp.u('0003')) <> array['film', 'food', 'learning', 'money', 'music', 'tech'] then
    raise exception 'FAIL: o2 off after on: a refused save changed something';
  end if;
  -- Removing one succeeds (5 left); adding one back is then refused (6 with a new one).
  e := pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, ''Still me'', null, %s))', five));
  if e <> '' or (select count(*) from social.member_topics where user_id = pg_temp.u('0003')) <> 5 then
    raise exception 'FAIL: o2 off after on: removing an interest was refused (%)', e;
  end if;
  if pg_temp.call_err('0003', format('select to_jsonb(public.app_set_profile_details(null, ''Still me'', null, %s))', six)) !~ 'too_many_topics' then
    raise exception 'FAIL: o2 off after on: adding an interest back beyond the limit was accepted';
  end if;
  -- Posting topics, the same: the 4 stored kept, a 5th refused, removing one succeeds.
  e := pg_temp.call_err('0003', 'select to_jsonb(public.app_set_creator_topics(array[''tech'', ''food'', ''money'', ''learning'']))');
  if e <> '' then raise exception 'FAIL: o2 off after on: keeping the 4 stored posting topics was refused (%)', e; end if;
  if pg_temp.call_err('0003', 'select to_jsonb(public.app_set_creator_topics(array[''food'', ''money'', ''tech'', ''learning'', ''music'']))') !~ 'too_many_posting_topics'
     or (select count(*) from social.creator_topics where user_id = pg_temp.u('0003')) <> 4 then
    raise exception 'FAIL: o2 off after on: a 5th posting topic was accepted';
  end if;
  e := pg_temp.call_err('0003', 'select to_jsonb(public.app_set_creator_topics(array[''food'', ''money'', ''tech'']))');
  if e <> '' or (select count(*) from social.creator_topics where user_id = pg_temp.u('0003')) <> 3 then
    raise exception 'FAIL: o2 off after on: removing a posting topic was refused (%)', e;
  end if;
  raise notice 'PASS: o2 off after on: with member_preferences off again, a member keeps (and can save with) the interests and posting topics stored while it was on, can remove them, and cannot add beyond 5 and 3; never-over members keep the old limits; on, the generous limits stay';
end $$;

rollback;
