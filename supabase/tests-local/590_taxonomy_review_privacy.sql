-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 round 3, stream T,
-- migration 20270112000000. One transaction, rolled back.
--
-- Proves, on a fixture taxonomy:
--   1. delegated review is off (switch created off) and only an appointed
--      delegate may use it; the founder appoints with a reason;
--   2. a delegate decides only STANDARD mappings, recorded as delegate:<id>
--      with role, batch and reason (in taxonomy.changes and the review
--      records); elevated and high are refused (escalate_to_founder) and
--      unchanged; an escalation takes a mapping out of use; a founder's
--      decision is never overturned; the founder reads every review with its
--      role; an ended appointment stops;
--   3. pending mappings stay excluded: never in app_taxonomy, the server read
--      or a member's Discover targets;
--   4. Trust and intimacy and cultural community: in the taxonomy with their
--      tiers, the Ask purpose with its member wording (never goal eligible,
--      offered to the classifier); a high sensitivity aspiration needs express
--      consent even under a standard life area, and withdrawing removes it;
--      never inferred from behaviour; a high sensitivity topic never becomes
--      a creator-level signal, even for a creator who opted in (P18);
--   5. Discover settings: turning behavioural personalisation off (or
--      clearing it while on) is on the deletion register, member id only;
--      the restore step turns it off again;
--   6. the access copy holds the Discover settings, focus areas, consents
--      and P18 decisions whatever the switches, and is the member's own;
--   7. (integration 3) a consent-required aspiration is never offered through
--      a broader life area or domain selection without consent.
--
--   F 0001 founder   D 0002 delegate   M 0003 member   X 0004 member   C 0005 creator
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000590' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.call(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_who), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute p_sql into v;
  exception when others then
    v := to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return v;
end;
$$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.v() returns bigint language sql as $$ select id from taxonomy.versions where release = 'tr-test-1' $$;
create function pg_temp.review(p_who text, m text[], p_decision text, p_reason text, p_batch text default null) returns jsonb language sql as $$
  select pg_temp.call(p_who, format('select public.app_taxonomy_delegate_review_mapping(%s, %L, %L, %L, %L, %L, %L)',
                                    pg_temp.v(), m[1], m[2], m[3], p_decision, p_reason, p_batch));
$$;
create function pg_temp.status(m text[]) returns text language sql as $$
  select review_status from taxonomy.mappings where version_id = pg_temp.v() and from_id = m[1] and relation = m[2] and to_id = m[3];
$$;
create function pg_temp.served(m text[]) returns boolean language sql as $$
  select exists (select 1 from taxonomy.usable_mappings() u where (u.from_id, u.relation, u.to_id) = (m[1], m[2], m[3]));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'tr-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003', '0004', '0005']) n;
reset role;
update public.profiles p set username = 'tr_' || n, display_name = 'Tr ' || n from unnest(array['0001', '0002', '0003', '0004', '0005']) n
where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'tr-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'tr-test') from unnest(array['0002', '0003', '0004', '0005']) n;

-- The fixture: Community (standard) with Belonging (elevated) and the cultural
-- community aspiration (high); Relationships (high) with Trust and closeness
-- (high); Trust & intimacy (high) and Cultural communities (elevated).
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "tr-test-1", "source": {},
  "nodes": [
    {"id": "dim.community", "kind": "dimension", "label": "Community"},
    {"id": "dim.relationships", "kind": "dimension", "label": "Relationships", "sensitivity": "high"},
    {"id": "dom.community.belonging", "kind": "domain", "parent": "dim.community", "label": "Belonging", "sensitivity": "elevated"},
    {"id": "dom.relationships.marriage", "kind": "domain", "parent": "dim.relationships", "label": "Marriage", "sensitivity": "high"},
    {"id": "goal.community.belonging.culture", "kind": "focus_area", "parent": "dom.community.belonging", "label": "Connect with my cultural community", "sensitivity": "high", "intention_type": "explore"},
    {"id": "goal.community.belonging.local", "kind": "focus_area", "parent": "dom.community.belonging", "label": "Get to know my neighbours", "intention_type": "explore"},
    {"id": "goal.relationships.marriage.trust", "kind": "focus_area", "parent": "dom.relationships.marriage", "label": "Build trust and closeness", "sensitivity": "high", "intention_type": "improve"},
    {"id": "out.belonging", "kind": "outcome", "label": "Belonging"},
    {"id": "out.deeper_connection", "kind": "outcome", "label": "Deeper connection"},
    {"id": "cap.social_skills", "kind": "capability", "label": "Social skills"},
    {"id": "cap.building_trust", "kind": "capability", "label": "Building trust"},
    {"id": "int.community", "kind": "interest", "label": "Community & giving back"},
    {"id": "int.relationships", "kind": "interest", "label": "Relationships & dating", "sensitivity": "elevated"},
    {"id": "top.local_community", "kind": "topic", "parent": "int.community", "label": "Local community"},
    {"id": "top.cultural_communities", "kind": "topic", "parent": "int.community", "label": "Cultural communities", "sensitivity": "elevated"},
    {"id": "top.intimacy", "kind": "topic", "parent": "int.relationships", "label": "Trust & intimacy", "sensitivity": "high"},
    {"id": "pur.connect", "kind": "purpose", "label": "Connect", "attributes": {"goal_eligible": false}},
    {"id": "pur.ask", "kind": "purpose", "label": "Ask", "member_label": "Asking for ideas or help", "attributes": {"goal_eligible": false}},
    {"id": "per.personal_experience", "kind": "perspective", "label": "Personal experience"}
  ],
  "mappings": [
    {"from": "dim.community", "relation": "explores", "to": "top.local_community"},
    {"from": "goal.community.belonging.local", "relation": "leads_to", "to": "out.belonging"},
    {"from": "cap.social_skills", "relation": "maps_to", "to": "top.local_community", "status": "proposed_active"},
    {"from": "out.belonging", "relation": "needs", "to": "cap.social_skills", "status": "pending_human_review", "review_reason": "fixture: an ordinary mapping waiting"},
    {"from": "cap.social_skills", "relation": "maps_to", "to": "top.cultural_communities", "status": "proposed_active", "sensitivity": "elevated"},
    {"from": "goal.community.belonging.culture", "relation": "leads_to", "to": "out.belonging"},
    {"from": "goal.relationships.marriage.trust", "relation": "leads_to", "to": "out.deeper_connection"},
    {"from": "cap.building_trust", "relation": "maps_to", "to": "top.intimacy"}
  ]}$j$, 'test', 'stream T test taxonomy'), 'test', 'stream T test taxonomy');

\o
-- ===========================================================================
-- 1. Off, and only for appointed delegates.
do $$
declare
  v jsonb;
begin
  if (select enabled from ops.feature_switches where feature = 'taxonomy_delegated_review') is distinct from false then
    raise exception 'FAIL: delegated review: taxonomy_delegated_review is not created off';
  end if;
  if pg_temp.call('0002', format('select public.app_founder_taxonomy_set_delegate(%L, true, %L)', pg_temp.u('0002'), 'I appoint myself')) #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: delegated review: a member appointed a delegate';
  end if;
  if pg_temp.call('0001', format('select public.app_founder_taxonomy_set_delegate(%L, true, %L)', pg_temp.u('0002'), 'short')) #>> '{}' !~ 'reason_required' then
    raise exception 'FAIL: delegated review: an appointment without a reason was accepted';
  end if;
  v := pg_temp.call('0001', format('select public.app_founder_taxonomy_set_delegate(%L, true, %L)', pg_temp.u('0002'), 'Reviews standard mappings for the pilot'));
  perform pg_temp.call('0001', format('select public.app_founder_taxonomy_set_delegate(%L, true, %L)', pg_temp.u('0002'), 'Appointed twice by mistake'));
  if jsonb_array_length(v) <> 1 or v -> 0 ->> 'scope' <> 'standard' or v -> 0 ->> 'member_id' <> pg_temp.u('0002')::text
     or (select count(*) from taxonomy.review_delegates) <> 1 then
    raise exception 'FAIL: delegated review: the appointment is not recorded once with the standard scope: %', v;
  end if;
  if pg_temp.review('0002', array['out.belonging', 'needs', 'cap.social_skills'], 'active', 'Plainly needed for belonging') #>> '{}' !~ 'delegated_review_unavailable'
     or pg_temp.status(array['out.belonging', 'needs', 'cap.social_skills']) <> 'pending_human_review' then
    raise exception 'FAIL: delegated review: a delegate decided while the switch is off';
  end if;
  perform pg_temp.switch('taxonomy_delegated_review', true);
  if pg_temp.review('0003', array['out.belonging', 'needs', 'cap.social_skills'], 'active', 'Plainly needed for belonging') #>> '{}' !~ 'not_a_delegate' then
    raise exception 'FAIL: delegated review: a member who is not a delegate decided';
  end if;
  if has_table_privilege('authenticated', 'taxonomy.review_delegates', 'SELECT') or has_table_privilege('authenticated', 'taxonomy.mapping_review_records', 'SELECT')
     or has_function_privilege('authenticated', 'taxonomy.mapping_is_standard(bigint, text, text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)', 'EXECUTE') then
    raise exception 'FAIL: delegated review: the records or the server check are reachable by members or visitors';
  end if;
  raise notice 'PASS: delegated review: created off (delegated_review_unavailable); only the founder appoints, with a reason, once; a member who is not a delegate is refused (not_a_delegate); records are owner only';
end $$;

-- ===========================================================================
-- 2. Standard only, recorded as a delegate; sensitive ones escalate.
do $$
declare
  v jsonb;
  s1 text[] := array['cap.social_skills', 'maps_to', 'top.local_community'];
  s2 text[] := array['out.belonging', 'needs', 'cap.social_skills'];
  e1 text[] := array['cap.social_skills', 'maps_to', 'top.cultural_communities'];
  h1 text[] := array['goal.community.belonging.culture', 'leads_to', 'out.belonging'];
  h2 text[] := array['cap.building_trust', 'maps_to', 'top.intimacy'];
  h3 text[] := array['goal.relationships.marriage.trust', 'leads_to', 'out.deeper_connection'];
  d text := 'delegate:' || (select id from taxonomy.review_delegates)::text;
begin
  if pg_temp.review('0002', s2, 'active', 'too short') #>> '{}' !~ 'reason_required'
     or pg_temp.review('0002', s2, 'approve', 'An ordinary mapping, plainly right') #>> '{}' !~ 'invalid_request'
     or pg_temp.review('0002', s2, 'active', 'An ordinary mapping, plainly right', 'not a batch!') #>> '{}' !~ 'invalid_request'
     or pg_temp.status(s2) <> 'pending_human_review' then
    raise exception 'FAIL: delegated review: a decision without a proper reason, decision or batch was accepted';
  end if;
  -- Sensitive: refused and unchanged, nothing recorded.
  foreach v in array array[pg_temp.review('0002', e1, 'active', 'Cultural communities looks fine to me'),
                           pg_temp.review('0002', h1, 'active', 'Cultural belonging looks fine to me'),
                           pg_temp.review('0002', h2, 'active', 'Trust maps to intimacy, approve'),
                           pg_temp.review('0002', h3, 'retired', 'Trust and closeness, retire'),
                           pg_temp.review('0002', h2, 'escalated', 'Escalating a high one myself')] loop
    if v #>> '{}' !~ 'escalate_to_founder' then
      raise exception 'FAIL: delegated review: an elevated or high mapping was decided by a delegate: %', v;
    end if;
  end loop;
  if pg_temp.status(e1) <> 'proposed_active' or pg_temp.status(h1) <> 'pending_human_review' or pg_temp.status(h2) <> 'pending_human_review'
     or pg_temp.status(h3) <> 'pending_human_review' or exists (select 1 from taxonomy.mapping_review_records) then
    raise exception 'FAIL: delegated review: a refused decision changed a mapping or was recorded';
  end if;
  -- Standard: decided and recorded as the delegate.
  v := pg_temp.review('0002', s2, 'active', 'An ordinary mapping, plainly right', 'T-B99');
  if v ->> 'review_status' <> 'active' or v ->> 'reviewer' <> d or pg_temp.status(s2) <> 'active'
     or (select reviewed_by from taxonomy.mappings where version_id = pg_temp.v() and (from_id, relation, to_id) = (s2[1], s2[2], s2[3])) <> d
     or not exists (select 1 from taxonomy.changes c where c.action = 'mapping_review' and c.changed_by = d
                    and c.after -> 'mapping' = to_jsonb(s2) and c.reason = 'An ordinary mapping, plainly right')
     or not exists (select 1 from taxonomy.mapping_review_records r where r.reviewer_role = 'delegate' and r.decision = 'active'
                    and r.prior_status = 'pending_human_review' and r.new_status = 'active' and r.batch = 'T-B99' and (r.from_id, r.relation, r.to_id) = (s2[1], s2[2], s2[3])) then
    raise exception 'FAIL: delegated review: a standard decision is not recorded as the delegate with role, batch and reason: %', v;
  end if;
  if not pg_temp.served(s2) then
    raise exception 'FAIL: delegated review: a mapping a delegate made active is not in use';
  end if;
  -- An escalation takes an ordinary mapping out of use until the founder decides.
  v := pg_temp.review('0002', s1, 'escalated', 'Not sure local community is the right topic');
  if v ->> 'review_status' <> 'pending_human_review' or pg_temp.served(s1)
     or not exists (select 1 from taxonomy.mapping_review_records r where r.decision = 'escalated' and r.prior_status = 'proposed_active'
                    and r.new_status = 'pending_human_review' and (r.from_id, r.relation, r.to_id) = (s1[1], s1[2], s1[3])) then
    raise exception 'FAIL: delegated review: an escalation did not take the mapping out of use: %', v;
  end if;
  -- The founder decides; a delegate never overturns it.
  v := pg_temp.call('0001', format('select to_jsonb(true) from public.app_founder_taxonomy_review_mapping(%s, %L, %L, %L, %L, null, %L)',
                                   pg_temp.v(), s1[1], s1[2], s1[3], 'pending_human_review', 'Founder keeps it pending for now'));
  if v <> 'true'::jsonb then
    raise exception 'FAIL: delegated review: the founder could not record a decision: %', v;
  end if;
  if pg_temp.review('0002', s1, 'active', 'Approving after the founder looked') #>> '{}' !~ 'founder_decided' or pg_temp.status(s1) <> 'pending_human_review' then
    raise exception 'FAIL: delegated review: a delegate overturned the founder''s decision';
  end if;
  v := pg_temp.call('0001', format('select public.app_founder_taxonomy_review_records(%s)', pg_temp.v()));
  if jsonb_array_length(v) <> 3
     or not exists (select 1 from jsonb_array_elements(v) e where e.value ->> 'reviewer_role' = 'founder' and e.value ->> 'reviewer' ~ '^founder:')
     or (select count(*) from jsonb_array_elements(v) e where e.value ->> 'reviewer_role' = 'delegate' and e.value ->> 'reviewer' = d) <> 2
     or pg_temp.call('0003', format('select public.app_founder_taxonomy_review_records(%s)', pg_temp.v())) #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: delegated review: the founder''s list does not show every review with its role, or a member read it: %', v;
  end if;
  -- An ended appointment stops at once; the records stay.
  perform pg_temp.call('0001', format('select public.app_founder_taxonomy_set_delegate(%L, false, %L)', pg_temp.u('0002'), 'Pilot review round finished'));
  if pg_temp.review('0002', s2, 'retired', 'Retiring after my appointment ended') #>> '{}' !~ 'not_a_delegate'
     or (select count(*) from taxonomy.mapping_review_records) <> 2 then
    raise exception 'FAIL: delegated review: an ended delegate still decides, or the records were lost';
  end if;
  begin
    delete from taxonomy.mapping_review_records;
    raise exception 'FAIL: delegated review: the review records can be deleted';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  raise notice 'PASS: delegated review: a delegate decides standard mappings only, recorded as % (taxonomy.changes and the review records, with role, batch and reason); elevated and high are refused (escalate_to_founder) and unchanged; an escalation takes a mapping out of use; the founder''s decision is never overturned (founder_decided); the founder reads every review with its role; an ended appointment stops at once; records are append-only', d;
end $$;

-- ===========================================================================
-- 3. Pending mappings stay excluded.
do $$
declare
  v jsonb;
  t jsonb;
begin
  perform pg_temp.switch('focus_areas', true);
  v := pg_temp.call('0003', 'select public.app_taxonomy()');
  if exists (select 1 from jsonb_array_elements(v -> 'mappings') e
             where (e.value ->> 'from', e.value ->> 'relation', e.value ->> 'to') in
                   (('goal.community.belonging.culture', 'leads_to', 'out.belonging'), ('cap.building_trust', 'maps_to', 'top.intimacy'),
                    ('goal.relationships.marriage.trust', 'leads_to', 'out.deeper_connection'), ('cap.social_skills', 'maps_to', 'top.local_community'))) then
    raise exception 'FAIL: pending mappings: the member read serves a pending mapping';
  end if;
  if exists (select 1 from taxonomy.usable_mappings() u join taxonomy.mappings m on m.version_id = pg_temp.v()
             and (m.from_id, m.relation, m.to_id) = (u.from_id, u.relation, u.to_id) where m.review_status not in ('proposed_active', 'active')) then
    raise exception 'FAIL: pending mappings: the server read serves a pending mapping';
  end if;
  -- A member with consent who chose the cultural aspiration: its pending route gives Discover nothing.
  perform pg_temp.call('0003', 'select public.app_grant_focus_consent(''dim.community'', ''focus-consent-community-v1'')');
  perform pg_temp.call('0003', 'select public.app_set_focus_areas(''[{"id": "goal.community.belonging.culture"}]''::jsonb)');
  if not exists (select 1 from focus.member_selections where member_id = pg_temp.u('0003') and node_id = 'goal.community.belonging.culture') then
    raise exception 'FAIL: pending mappings: the fixture selection was not stored';
  end if;
  t := discover.member_targets(pg_temp.u('0003'));
  if exists (select 1 from jsonb_array_elements(t) e where e.value ->> 'route' in ('aspiration', 'capability')) then
    raise exception 'FAIL: pending mappings: Discover reached a topic through a pending mapping: %', t;
  end if;
  perform pg_temp.call('0003', 'select public.app_clear_my_focus()');
  raise notice 'PASS: pending mappings: never in app_taxonomy, the server read (taxonomy.usable_mappings) or a member''s Discover targets, also after a delegate''s escalation';
end $$;

-- ===========================================================================
-- 4. Trust and intimacy and cultural community: kept, protected, never inferred.
do $$
declare
  v jsonb;
  s jsonb := taxonomy.classifier_snapshot();
begin
  if (select sensitivity from taxonomy.nodes where version_id = pg_temp.v() and id = 'top.intimacy') <> 'high'
     or (select sensitivity from taxonomy.nodes where version_id = pg_temp.v() and id = 'goal.community.belonging.culture') <> 'high'
     or (select sensitivity from taxonomy.nodes where version_id = pg_temp.v() and id = 'top.cultural_communities') = 'standard'
     or not exists (select 1 from taxonomy.mappings where version_id = pg_temp.v() and to_id = 'top.intimacy' and high_sensitivity and review_status = 'pending_human_review') then
    raise exception 'FAIL: sensitive nodes: tiers or the pending state of their mappings are wrong';
  end if;
  -- The Ask purpose: offered to the classifier, member wording, never goal eligible.
  v := pg_temp.call('0003', 'select public.app_taxonomy()');
  if not (s -> 'facets' -> 'purpose' ? 'pur.ask')
     or not exists (select 1 from jsonb_array_elements(v -> 'nodes') e where e.value ->> 'id' = 'pur.ask' and e.value ->> 'member_label' = 'Asking for ideas or help') then
    raise exception 'FAIL: Ask: not offered to the classifier or not labelled for members';
  end if;
  -- A high aspiration under a standard life area needs consent; the ordinary one beside it does not.
  v := pg_temp.call('0004', 'select public.app_set_focus_areas(''[{"id": "goal.community.belonging.culture"}]''::jsonb)');
  if v #>> '{}' !~ 'consent_required' or exists (select 1 from focus.member_selections where member_id = pg_temp.u('0004')) then
    raise exception 'FAIL: sensitive nodes: the cultural community aspiration was stored without consent: %', v;
  end if;
  begin
    insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0004'), 'goal.community.belonging.culture', 'focus_area', 'dim.community');
    raise exception 'FAIL: sensitive nodes: a direct write stored the cultural community aspiration without consent';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  v := pg_temp.call('0004', 'select public.app_set_focus_areas(''[{"id": "goal.community.belonging.local"}]''::jsonb)');
  if jsonb_typeof(v) <> 'object' then
    raise exception 'FAIL: sensitive nodes: an ordinary aspiration needed consent: %', v;
  end if;
  if pg_temp.call('0004', 'select public.app_set_focus_areas(''[{"id": "goal.relationships.marriage.trust"}]''::jsonb)') #>> '{}' !~ 'consent_required' then
    raise exception 'FAIL: sensitive nodes: Build trust and closeness was stored without consent';
  end if;
  perform pg_temp.call('0004', 'select public.app_grant_focus_consent(''dim.community'', ''focus-consent-community-v1'')');
  v := pg_temp.call('0004', 'select public.app_set_focus_areas(''[{"id": "goal.community.belonging.culture"}, {"id": "goal.community.belonging.local"}]''::jsonb)');
  if (select count(*) from focus.member_selections where member_id = pg_temp.u('0004')) <> 2 then
    raise exception 'FAIL: sensitive nodes: with consent the cultural community aspiration was refused: %', v;
  end if;
  perform pg_temp.call('0004', 'select public.app_withdraw_focus_consent(''dim.community'')');
  if exists (select 1 from focus.member_selections where member_id = pg_temp.u('0004') and node_id = 'goal.community.belonging.culture') then
    raise exception 'FAIL: sensitive nodes: withdrawing consent left the cultural community aspiration';
  end if;
  -- Never inferred from behaviour: behavioural interests are legacy slugs on the inference allowlist only,
  -- and neither interest has one; family, faith and wellness are never on it.
  if exists (select 1 from taxonomy.nodes where version_id = pg_temp.v() and id in ('int.community', 'int.relationships') and legacy_slug is not null)
     or social.discover_inferable_topics() && array['family', 'faith', 'wellness'] then
    raise exception 'FAIL: sensitive nodes: relationships, community or a sensitive slug could be learned from behaviour';
  end if;
  -- Never a creator-level signal: a creator who opted in (P18) with three Trust & intimacy posts.
  perform pg_temp.switch('content_classification', true);
  perform pg_temp.switch('creator_profiles', true);
  perform pg_temp.switch('observed_summary_consent', true);
  update intel.settings set shadow_mode = false where id;
  insert into social.posts (id, author_id, body) select pg_temp.u('0a0' || n), pg_temp.u('0005'), 'Post ' || n from unnest(array['1', '2', '3', '4', '5', '6']) n;
  -- Three posts on Trust & intimacy, and (the control) three on local community.
  insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
  select pg_temp.u('0a0' || n), repeat('a', 64), 'topic', case when n::int <= 3 then 'top.intimacy' else 'top.local_community' end,
         'explicit', 0.95, 'ai', 'accepted', 'tr-test-1'
  from unnest(array['1', '2', '3', '4', '5', '6']) n;
  perform pg_temp.call('0005', 'select public.app_set_observed_summary_consent(''recommendation_signal'', true, ''observed-signal-v1'')');
  if not signals.observed_summary_allowed(pg_temp.u('0005')) then
    raise exception 'FAIL: sensitive nodes: the fixture creator is not opted in';
  end if;
  if not exists (select 1 from discover.creator_observed_topics(array[pg_temp.u('0005')], pg_temp.v(), 1) o where o.node_id = 'top.local_community') then
    raise exception 'FAIL: sensitive nodes: the control topic is not a creator-level signal, so the check below proves nothing';
  end if;
  if exists (select 1 from discover.creator_observed_topics(array[pg_temp.u('0005')], pg_temp.v(), 1) o where o.node_id = 'top.intimacy') then
    raise exception 'FAIL: sensitive nodes: Trust & intimacy became a creator-level signal';
  end if;
  v := pg_temp.call('0005', 'select public.app_observed_creator_profile()');
  if v::text ~ 'top\.intimacy' or v::text !~ 'top\.local_community' then
    raise exception 'FAIL: sensitive nodes: Trust & intimacy appears in the creator''s observed summary: %', v;
  end if;
  perform pg_temp.call('0005', 'select public.app_set_observed_summary_consent(''recommendation_signal'', false)');
  update intel.settings set shadow_mode = true where id;
  perform pg_temp.switch('content_classification', false);
  perform pg_temp.switch('creator_profiles', false);
  perform pg_temp.switch('observed_summary_consent', false);
  raise notice 'PASS: sensitive nodes: Trust & intimacy (high) and cultural community (aspiration high, topic elevated) stay in the taxonomy; Ask is offered to the classifier with the member wording "Asking for ideas or help"; a high aspiration needs express consent even under a standard life area (also against a direct write), withdrawing removes it; neither can be learned from behaviour; a high topic is never a creator-level signal or in the observed summary, even with the P18 opt-in';
end $$;

-- ===========================================================================
-- 5. Discover settings and the deletion register.
do $$
declare
  v jsonb;
  n0 bigint := (select count(*) from ops.deletion_register where kind = 'discover_settings');
begin
  perform pg_temp.switch('goal_discover', true);
  v := pg_temp.call('0004', 'select public.app_set_discover_ranking_settings(true, array[''per.personal_experience''])');
  if not (v ->> 'behavioural')::boolean or (select count(*) from ops.deletion_register where kind = 'discover_settings') <> n0 then
    raise exception 'FAIL: discover register: turning behavioural on failed or was registered: %', v;
  end if;
  perform pg_temp.call('0004', 'select public.app_set_discover_ranking_settings(true, array[]::text[])');
  if (select count(*) from ops.deletion_register where kind = 'discover_settings') <> n0 then
    raise exception 'FAIL: discover register: a perspectives change was registered';
  end if;
  perform pg_temp.call('0004', 'select public.app_set_discover_ranking_settings(false, array[]::text[])');
  perform pg_temp.call('0004', 'select public.app_set_discover_ranking_settings(false, array[]::text[])');
  if (select count(*) from ops.deletion_register where kind = 'discover_settings' and target_id = pg_temp.u('0004') and event = 'changed') <> 1
     or (select count(*) from ops.deletion_register where kind = 'discover_settings') <> n0 + 1 then
    raise exception 'FAIL: discover register: turning behavioural off is not registered exactly once (member id only)';
  end if;
  perform pg_temp.switch('goal_discover', false);
  perform pg_temp.call('0004', 'select public.app_clear_discover_ranking_settings()');
  perform pg_temp.switch('goal_discover', true);
  perform pg_temp.call('0004', 'select public.app_set_discover_ranking_settings(true, array[]::text[])');
  perform pg_temp.switch('goal_discover', false);
  perform pg_temp.call('0004', 'select public.app_clear_discover_ranking_settings()');
  if (select count(*) from ops.deletion_register where kind = 'discover_settings' and target_id = pg_temp.u('0004')) <> 2 then
    raise exception 'FAIL: discover register: clearing while behavioural was on (switch off) is not registered';
  end if;
  -- The restore step: a backup brought behavioural back; events after the backup turn it off again, older ones are ignored.
  insert into discover.member_settings (member_id, behavioural, behavioural_since) values (pg_temp.u('0004'), true, now()), (pg_temp.u('0003'), true, now());
  v := ops.reapply_discover_settings_withdrawals(
         jsonb_build_array(jsonb_build_object('id', 1, 'kind', 'discover_settings', 'target_id', pg_temp.u('0004'), 'change', 'changed', 'occurred_at', now()),
                           jsonb_build_object('id', 2, 'kind', 'discover_settings', 'target_id', pg_temp.u('0003'), 'change', 'changed', 'occurred_at', now() - interval '2 days'),
                           jsonb_build_object('id', 3, 'kind', 'focus_areas', 'target_id', pg_temp.u('0003'), 'change', 'changed', 'occurred_at', now())),
         now() - interval '1 day');
  if (v ->> 'behavioural_turned_off')::integer <> 1
     or (select behavioural from discover.member_settings where member_id = pg_temp.u('0004'))
     or not (select behavioural from discover.member_settings where member_id = pg_temp.u('0003')) then
    raise exception 'FAIL: discover register: the restore step did not turn behavioural off for exactly the events after the backup: %', v;
  end if;
  if has_function_privilege('authenticated', 'ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('service_role', 'ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)', 'EXECUTE') then
    raise exception 'FAIL: discover register: the restore step is callable outside the SQL editor';
  end if;
  delete from discover.member_settings where member_id in (pg_temp.u('0003'), pg_temp.u('0004'));
  raise notice 'PASS: discover register: turning behavioural personalisation off, or clearing it while on (switch off too), writes the member id once (kind discover_settings); turning on, perspectives and repeats write nothing; the restore step turns it off again for events after the backup only; owner only';
end $$;

-- ===========================================================================
-- 6. The access copy.
do $$
declare
  v jsonb;
begin
  perform pg_temp.switch('goal_discover', true);
  perform pg_temp.call('0003', 'select public.app_set_discover_ranking_settings(true, array[''per.personal_experience''])');
  perform pg_temp.call('0003', 'select public.app_grant_focus_consent(''dim.community'', ''focus-consent-community-v1'')');
  perform pg_temp.call('0003', 'select public.app_set_focus_areas(''[{"id": "goal.community.belonging.culture", "priority": true}]''::jsonb)');
  perform pg_temp.switch('observed_summary_consent', true);
  perform pg_temp.call('0003', 'select public.app_set_observed_summary_consent(''public_display'', true, ''observed-display-v1'')');
  -- Every switch off: a switch hides a feature, never the member's data.
  perform pg_temp.switch('goal_discover', false);
  perform pg_temp.switch('focus_areas', false);
  perform pg_temp.switch('observed_summary_consent', false);
  v := pg_temp.call('0003', 'select public.app_my_personalisation_copy()');
  if jsonb_typeof(v) <> 'object'
     or not (v -> 'discover_settings' ->> 'stored')::boolean or not (v -> 'discover_settings' ->> 'behavioural')::boolean
     or v -> 'discover_settings' ->> 'behavioural_since' is null
     or v -> 'discover_settings' -> 'perspectives' -> 0 ->> 'id' <> 'per.personal_experience'
     or v -> 'discover_settings' -> 'perspectives' -> 0 ->> 'label' <> 'Personal experience'
     or v -> 'focus' -> 'selections' -> 0 ->> 'id' <> 'goal.community.belonging.culture'
     or not (v -> 'focus' -> 'selections' -> 0 ->> 'priority')::boolean
     or v -> 'focus' -> 'consents' -> 0 ->> 'consent_text_id' <> 'focus-consent-community-v1'
     or v -> 'observed_summary_consent' -> 'history' -> 0 ->> 'consent_text_id' <> 'observed-display-v1'
     or not (v -> 'observed_summary_consent' ->> 'public_display')::boolean
     or v -> 'creator_profile' is null then
    raise exception 'FAIL: access copy: the Discover settings, focus areas, consents or P18 decisions are missing while the switches are off: %', v;
  end if;
  v := pg_temp.call('0004', 'select public.app_my_personalisation_copy()');
  if (v -> 'discover_settings' ->> 'stored')::boolean or v -> 'focus' -> 'selections' <> '[]'::jsonb or v::text ~ 'per\.personal_experience' then
    raise exception 'FAIL: access copy: another member sees the member''s data: %', v;
  end if;
  if has_function_privilege('anon', 'public.app_my_personalisation_copy()', 'EXECUTE') then
    raise exception 'FAIL: access copy: visitors can call it';
  end if;
  raise notice 'PASS: access copy: app_my_personalisation_copy holds the Discover settings (behavioural opt-in and since when, perspectives), focus areas with priorities, consents with wording versions and every P18 decision, with every switch off; each member sees only their own; not for visitors';
end $$;

-- ===========================================================================
-- 7. Integration 3 (defect found by stream T): a consent-required aspiration
-- is never offered through a broader life area or domain selection without
-- consent. A second fixture release where the cultural community aspiration
-- (high) is the ONLY route to one topic (top.heritage_language; every node
-- of tr-test-1 is kept, as activation requires), and its
-- route is marked active in this rolled-back fixture only (what approving
-- batch T-B03 would do; no real mapping is approved).
\o /dev/null
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "tr-test-2", "source": {},
  "nodes": [
    {"id": "dim.community", "kind": "dimension", "label": "Community"},
    {"id": "dom.community.belonging", "kind": "domain", "parent": "dim.community", "label": "Belonging", "sensitivity": "elevated"},
    {"id": "goal.community.belonging.culture", "kind": "focus_area", "parent": "dom.community.belonging", "label": "Connect with my cultural community", "sensitivity": "high", "intention_type": "explore"},
    {"id": "goal.community.belonging.local", "kind": "focus_area", "parent": "dom.community.belonging", "label": "Get to know my neighbours", "intention_type": "explore"},
    {"id": "out.heritage", "kind": "outcome", "label": "Heritage"},
    {"id": "out.neighbourhood", "kind": "outcome", "label": "Neighbourhood"},
    {"id": "cap.heritage_language", "kind": "capability", "label": "Heritage language"},
    {"id": "cap.hosting", "kind": "capability", "label": "Hosting"},
    {"id": "int.community", "kind": "interest", "label": "Community & giving back"},
    {"id": "top.local_events", "kind": "topic", "parent": "int.community", "label": "Local events"},
    {"id": "top.heritage_language", "kind": "topic", "parent": "int.community", "label": "Heritage languages"},
    {"id": "dim.relationships", "kind": "dimension", "label": "Relationships", "sensitivity": "high"},
    {"id": "dom.relationships.marriage", "kind": "domain", "parent": "dim.relationships", "label": "Marriage", "sensitivity": "high"},
    {"id": "goal.relationships.marriage.trust", "kind": "focus_area", "parent": "dom.relationships.marriage", "label": "Build trust and closeness", "sensitivity": "high", "intention_type": "improve"},
    {"id": "out.belonging", "kind": "outcome", "label": "Belonging"},
    {"id": "out.deeper_connection", "kind": "outcome", "label": "Deeper connection"},
    {"id": "cap.social_skills", "kind": "capability", "label": "Social skills"},
    {"id": "cap.building_trust", "kind": "capability", "label": "Building trust"},
    {"id": "int.relationships", "kind": "interest", "label": "Relationships & dating", "sensitivity": "elevated"},
    {"id": "top.local_community", "kind": "topic", "parent": "int.community", "label": "Local community"},
    {"id": "top.cultural_communities", "kind": "topic", "parent": "int.community", "label": "Cultural communities", "sensitivity": "elevated"},
    {"id": "top.intimacy", "kind": "topic", "parent": "int.relationships", "label": "Trust & intimacy", "sensitivity": "high"},
    {"id": "pur.connect", "kind": "purpose", "label": "Connect", "attributes": {"goal_eligible": false}},
    {"id": "pur.ask", "kind": "purpose", "label": "Ask", "member_label": "Asking for ideas or help", "attributes": {"goal_eligible": false}},
    {"id": "per.personal_experience", "kind": "perspective", "label": "Personal experience"}
  ],
  "mappings": [
    {"from": "dim.community", "relation": "explores", "to": "top.local_events"},
    {"from": "goal.community.belonging.local", "relation": "leads_to", "to": "out.neighbourhood"},
    {"from": "out.neighbourhood", "relation": "needs", "to": "cap.hosting"},
    {"from": "cap.hosting", "relation": "maps_to", "to": "top.local_events"},
    {"from": "goal.community.belonging.culture", "relation": "leads_to", "to": "out.heritage"},
    {"from": "out.heritage", "relation": "needs", "to": "cap.heritage_language"},
    {"from": "cap.heritage_language", "relation": "maps_to", "to": "top.heritage_language"}
  ]}$j$, 'test', 'integration 3 fixture'), 'test', 'integration 3 fixture');
select taxonomy.review_mapping((select id from taxonomy.versions where release = 'tr-test-2'), m[1], m[2], m[3], 'active',
                               'founder:test-fixture', 'test', 'fixture only: as if batch T-B03 were approved')
from (values (array['goal.community.belonging.culture', 'leads_to', 'out.heritage']), (array['goal.community.belonging.local', 'leads_to', 'out.neighbourhood']),
             (array['out.heritage', 'needs', 'cap.heritage_language']), (array['out.neighbourhood', 'needs', 'cap.hosting']),
             (array['cap.heritage_language', 'maps_to', 'top.heritage_language']), (array['cap.hosting', 'maps_to', 'top.local_events']),
             (array['dim.community', 'explores', 'top.local_events'])) x(m)
where (select review_status from taxonomy.mappings where version_id = (select id from taxonomy.versions where release = 'tr-test-2')
       and from_id = m[1] and relation = m[2] and to_id = m[3]) <> 'active';
\o
do $$
declare
  v_ver bigint := (select id from taxonomy.versions where release = 'tr-test-2');
  t jsonb;
  sel text;
  has_heritage boolean;
begin
  perform pg_temp.switch('focus_areas', true);
  if taxonomy.active_version() <> v_ver
     or exists (select 1 from taxonomy.mappings where version_id = v_ver and review_status <> 'active')
     or (select sensitivity from taxonomy.nodes where version_id = v_ver and id = 'goal.community.belonging.culture') <> 'high'
     or focus.needs_consent('dim.community') then
    raise exception 'FAIL: broader selection: the fixture is not as intended (every route active, culture high, Community needs no consent)';
  end if;
  -- The member chooses the whole life area, then the domain: no consent asked (Community is standard).
  foreach sel in array array['dim.community', 'dom.community.belonging'] loop
    perform pg_temp.call('0002', format('select public.app_set_focus_areas(%L::jsonb)', jsonb_build_array(jsonb_build_object('id', sel))));
    if not exists (select 1 from focus.member_selections where member_id = pg_temp.u('0002') and node_id = sel)
       or exists (select 1 from focus.member_consents where member_id = pg_temp.u('0002') and ended_at is null) then
      raise exception 'FAIL: broader selection: the fixture selection % was not stored without consent', sel;
    end if;
    t := discover.member_targets(pg_temp.u('0002'));
    if not exists (select 1 from jsonb_array_elements(t) e where e.value ->> 'key' = 'top.local_events' and e.value ->> 'route' in ('aspiration', 'capability')) then
      raise exception 'FAIL: broader selection: the control (the ordinary aspiration''s topic) is not offered through %, so the check below proves nothing: %', sel, t;
    end if;
    if exists (select 1 from jsonb_array_elements(t) e where e.value ->> 'key' = 'top.heritage_language' and e.value ->> 'route' in ('aspiration', 'capability')) then
      raise exception 'FAIL: broader selection: choosing % offered the cultural community aspiration''s route without consent: %', sel, t;
    end if;
  end loop;
  -- With the express consent, the same broader choice reaches it: the gate is the consent, nothing else.
  perform pg_temp.call('0002', 'select public.app_grant_focus_consent(''dim.community'', ''focus-consent-community-v1'')');
  t := discover.member_targets(pg_temp.u('0002'));
  has_heritage := exists (select 1 from jsonb_array_elements(t) e where e.value ->> 'key' = 'top.heritage_language' and e.value ->> 'route' in ('aspiration', 'capability'));
  if not has_heritage then
    raise exception 'FAIL: broader selection: with consent the aspiration''s route is still missing: %', t;
  end if;
  -- Withdrawing ends it at once (the selection under the life area goes too).
  perform pg_temp.call('0002', 'select public.app_withdraw_focus_consent(''dim.community'')');
  t := discover.member_targets(pg_temp.u('0002'));
  if exists (select 1 from jsonb_array_elements(t) e where e.value ->> 'key' = 'top.heritage_language' and e.value ->> 'route' in ('aspiration', 'capability')) then
    raise exception 'FAIL: broader selection: after withdrawal the aspiration''s route is still offered: %', t;
  end if;
  -- A selection that predates the consent trigger (a direct write with the trigger bypassed) is also not served.
  alter table focus.member_selections disable trigger member_selections_high_consent;
  insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0002'), 'goal.community.belonging.culture', 'focus_area', 'dim.community');
  alter table focus.member_selections enable trigger member_selections_high_consent;
  t := discover.member_targets(pg_temp.u('0002'));
  if exists (select 1 from jsonb_array_elements(t) e where e.value ->> 'key' = 'top.heritage_language' and e.value ->> 'route' in ('aspiration', 'capability')) then
    raise exception 'FAIL: broader selection: a consent-less selection of the aspiration itself was served: %', t;
  end if;
  delete from focus.member_selections where member_id = pg_temp.u('0002');
  perform pg_temp.switch('focus_areas', false);
  raise notice 'PASS: broader selection: choosing Community or Belonging (no consent asked) never offers the cultural community aspiration''s route, even with every mapping on it active; with the express consent the same choice reaches it, withdrawing ends it, and a consent-less selection of the aspiration itself is not served';
end $$;

rollback;
