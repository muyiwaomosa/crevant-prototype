-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 B2 (20270109000000): direct
-- outcomes and capabilities behind classification_outcomes, derived
-- candidates and the founder's comparison, the real provider gate, typed
-- segments in the claim, the input slots, the classifier rules and the most
-- protective sensitivity tier. One transaction, rolled back.
--
--   F = ...0b555001 founder   A = 5002 author   O = 5003 another member
\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000b555' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.call_as(m text, sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  if m = 'service' then
    set local role service_role;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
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
create function pg_temp.complete(j jsonb, labels jsonb) returns text language sql as $$
  select pg_temp.call_as('service', format('select to_jsonb(public.svc_classify_complete(%s, %L, %L::jsonb))', j->>'id', j->>'lease',
           jsonb_build_object('content_hash', j->>'content_hash', 'taxonomy_version', j->>'taxonomy_version', 'provider', 'stub',
                              'model', 'stub-keyword-v1', 'outcome', 'labelled', 'decision', 'accepted', 'reasons', '[]'::jsonb,
                              'labels', labels)::text)) #>> '{}';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'hy-' || n || '@example.test', now(), '{}' from unnest(array['5001', '5002', '5003']) n;
reset role;
update public.profiles p set username = 'hy_' || n, display_name = 'Hy ' || n from unnest(array['5001', '5002', '5003']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('5001') where id;
select ops.grant_member_access(pg_temp.u('5001'), 'founder', 'hy-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'hy-test') from unnest(array['5002', '5003']) n;

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "hy-1", "source": {},
  "nodes": [
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "int.stories", "kind": "interest", "label": "Stories"},
    {"id": "top.career_growth", "kind": "topic", "parent": "int.career", "label": "Career growth", "synonyms": ["promotion", "network"]},
    {"id": "top.celebrations", "kind": "topic", "parent": "int.stories", "label": "Celebrations"},
    {"id": "top.faith_spirituality", "kind": "topic", "parent": "int.stories", "label": "Faith", "sensitivity": "high"},
    {"id": "pur.equip", "kind": "purpose", "label": "Equip"},
    {"id": "cap.networking", "kind": "capability", "label": "Networking"},
    {"id": "cap.old_skill", "kind": "capability", "label": "Old", "status": "deprecated"},
    {"id": "out.career_progress", "kind": "outcome", "label": "Career progress"},
    {"id": "per.personal_experience", "kind": "perspective", "label": "Personal experience"}
  ],
  "mappings": [
    {"from": "cap.networking", "relation": "maps_to", "to": "top.career_growth"},
    {"from": "out.career_progress", "relation": "needs", "to": "cap.networking"}
  ]}$j$, 'test', 'hybrid test taxonomy'), 'test', 'hybrid test taxonomy');

-- ===========================================================================
-- 1. Switches created off; the input slots held off; outcomes and capabilities only behind their switch.
do $$
declare
  s jsonb;
begin
  if exists (select 1 from ops.feature_switches where feature in ('classification_outcomes', 'classification_real_provider')
             and (enabled or updated_by <> 'migration')) then
    raise exception 'FAIL: hybrid: the outcome or real provider switch was not created off';
  end if;
  if (select input_slots from intel.settings) <> '{"transcript": false, "media": false}'::jsonb
     or (select eligibility ->> 'version' from intel.settings) <> 'elig-0.1-unapproved' then
    raise exception 'FAIL: hybrid: the input slots are not off, or the eligibility rule is not the versioned unapproved default';
  end if;
  begin
    update intel.settings set input_slots = '{"transcript": true, "media": false}' where id;
    raise exception 'FAIL: hybrid: an input slot was turned on without a migration';
  exception when check_violation then
    null;
  end;
  s := taxonomy.classifier_snapshot();
  if s -> 'facets' -> 'outcome' <> '[]'::jsonb or s -> 'facets' -> 'capability' <> '[]'::jsonb or s -> 'allowed_with_topics' <> '{}'::jsonb
     or s -> 'facets' -> 'topic' <> '["top.career_growth", "top.celebrations", "top.faith_spirituality"]'::jsonb then
    raise exception 'FAIL: hybrid: outcomes or capabilities offered with the switch off: %', s;
  end if;
  perform pg_temp.switch('classification_outcomes', true);
  s := taxonomy.classifier_snapshot();
  if s -> 'facets' -> 'outcome' <> '["out.career_progress"]'::jsonb or s -> 'facets' -> 'capability' <> '["cap.networking"]'::jsonb
     or s -> 'allowed_with_topics' <> '{"cap.networking": ["top.career_growth"], "out.career_progress": ["top.career_growth"]}'::jsonb then
    raise exception 'FAIL: hybrid: the snapshot with the switch on is wrong: %', s;
  end if;
  perform pg_temp.switch('classification_outcomes', false);
  raise notice 'PASS: hybrid: switches created off; input slots held off by the database; active outcomes and capabilities (with their mapped topics) offered only while classification_outcomes is on';
end $$;

-- ===========================================================================
-- 2. The gate: an external provider needs its switch and shadow mode, the stub does not.
do $$
declare
  g jsonb;
begin
  perform pg_temp.switch('content_classification', true);
  -- Caps above whatever earlier local tests already spent today and this month.
  update intel.settings set daily_cap_usd = coalesce((select sum(cost_micro_usd) from intel.spend_ledger where day = (now() at time zone 'utc')::date), 0) / 1000000.0 + 1,
         monthly_cap_usd = coalesce((select sum(cost_micro_usd) from intel.spend_ledger), 0) / 1000000.0 + 100 where id;
  create temp table caps as select daily_cap_usd from intel.settings;
  g := intel.gate(0);
  if g ->> 'state' <> 'ok' or (g -> 'settings' ->> 'real_provider_switch')::boolean or not (g -> 'settings' ->> 'caps_set')::boolean
     or g -> 'settings' -> 'input_slots' <> '{"transcript": false, "media": false}'::jsonb or g -> 'settings' -> 'eligibility' ->> 'version' is null
     or (g -> 'settings' ->> 'outcomes_switch')::boolean then
    raise exception 'FAIL: hybrid: the stub gate is wrong: %', g;
  end if;
  update intel.settings set provider = 'anthropic', model = 'claude-haiku-5-5' where id;
  if intel.gate(0) ->> 'state' <> 'real_provider_off' then
    raise exception 'FAIL: hybrid: an external provider passed the gate with its switch off: %', intel.gate(0);
  end if;
  if (pg_temp.call_as('service', 'select public.svc_classify_claim(10)') ->> 'state') <> 'real_provider_off' then
    raise exception 'FAIL: hybrid: the claim did not refuse an external provider with its switch off';
  end if;
  perform pg_temp.switch('classification_real_provider', true);
  update intel.settings set shadow_mode = false where id;
  if intel.gate(0) ->> 'state' <> 'shadow_required' then
    raise exception 'FAIL: hybrid: an external provider passed the gate outside shadow mode: %', intel.gate(0);
  end if;
  update intel.settings set shadow_mode = true, daily_cap_usd = null where id;
  if intel.gate(0) ->> 'state' <> 'caps_not_set' then
    raise exception 'FAIL: hybrid: an external provider passed the gate without caps: %', intel.gate(0);
  end if;
  update intel.settings set daily_cap_usd = (select daily_cap_usd from caps) where id;
  -- 20270114000000: an external provider also needs its prices (tests-local 601 covers the refusal).
  update intel.settings set price_input_per_mtok_usd = 0.1, price_output_per_mtok_usd = 0.5 where id;
  if intel.gate(0) ->> 'state' <> 'ok' or not (intel.gate(0) -> 'settings' ->> 'real_provider_switch')::boolean then
    raise exception 'FAIL: hybrid: an external provider with its switch, caps and shadow mode was refused: %', intel.gate(0);
  end if;
  perform pg_temp.switch('classification_real_provider', false);
  update intel.settings set provider = 'stub', model = 'stub-keyword-v1', price_input_per_mtok_usd = 0, price_output_per_mtok_usd = 0 where id;
  raise notice 'PASS: hybrid: an external provider is refused unless classification_real_provider is on, the caps are set and labels stay in shadow mode; the worker is told all three';
end $$;

-- ===========================================================================
-- 3. The claim carries typed segments: the post's own words only.
insert into social.posts (id, author_id, body) values (pg_temp.u('0a01'), pg_temp.u('5002'), 'Got the promotion after years of building my network');
insert into social.posts (id, author_id, body) values (pg_temp.u('0a02'), pg_temp.u('5002'), 'My network helped me find a new role');
insert into social.posts (id, author_id, body, media_kind) values (pg_temp.u('0a03'), pg_temp.u('5002'), 'Graduation day', 'photo');
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at)
values (pg_temp.u('0aa3'), pg_temp.u('5002'), 'photo', pg_temp.u('5002')::text || '/' || pg_temp.u('0aa3')::text || '.jpg',
        pg_temp.u('5002')::text || '/' || pg_temp.u('0aa3')::text || '-feed.jpg', 'published', 1600, 1067, 300000, 90000, now());
insert into social.post_media (post_id, upload_id, kind, description) values (pg_temp.u('0a03'), pg_temp.u('0aa3'), 'photo', 'Me in a cap and gown');
set constraints all immediate;
set constraints all deferred;
-- Only this file's posts are waiting (earlier local tests may leave jobs behind; rolled back).
update intel.classification_jobs set status = 'done', outcome = 'superseded', lease_token = null, leased_until = null, finished_at = now()
where status in ('queued', 'failed', 'running') and post_id not in (pg_temp.u('0a01'), pg_temp.u('0a02'), pg_temp.u('0a03'));
create temp table claimed as select pg_temp.call_as('service', 'select public.svc_classify_claim(10)') as data;
grant all on claimed to service_role;
do $$
declare
  c jsonb := (select data from claimed);
  j jsonb;
begin
  if c ->> 'state' <> 'ok' or jsonb_array_length(c -> 'jobs') <> 3 then
    raise exception 'FAIL: hybrid: the claim did not lease the three posts: %', c;
  end if;
  for j in select * from jsonb_array_elements(c -> 'jobs') loop
    if (select string_agg(s ->> 'text', E'\n' order by o) from jsonb_array_elements(j -> 'segments') with ordinality t(s, o)) is distinct from j ->> 'input'
       or j::text ~ pg_temp.u('5002')::text then
      raise exception 'FAIL: hybrid: a job''s segments are not exactly its words, or name the author: %', j;
    end if;
  end loop;
  if not exists (select 1 from jsonb_array_elements(c -> 'jobs') x
                 where x -> 'segments' = '[{"kind": "body", "text": "Graduation day"}, {"kind": "photo_description", "text": "Me in a cap and gown"}]'::jsonb) then
    raise exception 'FAIL: hybrid: a photo post''s body and description are not typed segments: %', c;
  end if;
  raise notice 'PASS: hybrid: each claimed job carries its words as typed segments (body, photo description) that join to exactly its input';
end $$;

-- ===========================================================================
-- 4. Direct capabilities are accepted only while offered; derived candidates are never stored.
do $$
declare
  j1 jsonb := (select x from claimed, jsonb_array_elements(data -> 'jobs') x where x ->> 'input' ~ 'promotion');
  j2 jsonb := (select x from claimed, jsonb_array_elements(data -> 'jobs') x where x ->> 'input' ~ 'new role');
  r text;
  d jsonb;
begin
  r := pg_temp.complete(j1, '[{"facet": "topic", "id": "top.career_growth", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                              {"facet": "capability", "id": "cap.networking", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"}]');
  if r <> 'stored' or exists (select 1 from intel.post_labels where post_id = pg_temp.u('0a01') and facet = 'capability') then
    raise exception 'FAIL: hybrid: a direct capability was stored while classification_outcomes is off (%)', r;
  end if;
  perform pg_temp.switch('classification_outcomes', true);
  r := pg_temp.complete(j2, '[{"facet": "topic", "id": "top.career_growth", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                              {"facet": "capability", "id": "cap.networking", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                              {"facet": "capability", "id": "cap.old_skill", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"}]');
  if r <> 'stored' or (select string_agg(facet || ':' || node_id || ':' || source, ',' order by facet) from intel.post_labels where post_id = pg_temp.u('0a02'))
       <> 'capability:cap.networking:ai,topic:top.career_growth:ai' then
    raise exception 'FAIL: hybrid: a direct capability was not stored as its own label, or a deprecated one was (%)', r;
  end if;
  d := intel.derived_candidates(pg_temp.u('0a01'));
  if d <> '{"basis": "topic_mapping", "asserted": false, "capabilities": [{"id": "cap.networking", "via_topics": ["top.career_growth"]}],
            "outcomes": [{"id": "out.career_progress", "via_capabilities": ["cap.networking"]}]}'::jsonb then
    raise exception 'FAIL: hybrid: derived candidates are wrong: %', d;
  end if;
  if exists (select 1 from intel.post_labels where post_id = pg_temp.u('0a01') and facet in ('outcome', 'capability')) then
    raise exception 'FAIL: hybrid: derived candidates were stored as labels';
  end if;
  raise notice 'PASS: hybrid: direct capabilities stored distinctly (source ai) only while offered; derived candidates computed on read, never asserted, never stored';
end $$;

-- ===========================================================================
-- 5. The founder's comparison: direct beside derived, recorded, ids only.
do $$
declare
  c jsonb;
  p jsonb;
begin
  if pg_temp.call_as('5002', 'select public.app_founder_outcome_comparison(50)') #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: hybrid: a member read the comparison';
  end if;
  c := pg_temp.call_as('5001', 'select public.app_founder_outcome_comparison(50)');
  p := (select x from jsonb_array_elements(c -> 'posts') x where x ->> 'post_id' = pg_temp.u('0a02')::text);
  if (c -> 'totals' ->> 'posts')::int <> 2 or p -> 'direct' -> 'capabilities' <> '["cap.networking"]'::jsonb
     or p -> 'agree' -> 'capabilities' <> '["cap.networking"]'::jsonb or p -> 'derived' ->> 'asserted' <> 'false'
     or p -> 'direct' -> 'outcomes' <> '[]'::jsonb or (c -> 'totals' ->> 'derived_outcomes')::int <> 2
     or (c -> 'totals' ->> 'capabilities_in_both')::int <> 1 or c::text ~ '(promotion|network helped)' then
    raise exception 'FAIL: hybrid: the comparison is wrong or carries post text: %', c;
  end if;
  if not exists (select 1 from intel.admin_events where action = 'comparison_viewed') then
    raise exception 'FAIL: hybrid: the comparison was not recorded';
  end if;
  perform pg_temp.switch('content_classification', false);
  if pg_temp.call_as('5001', 'select public.app_founder_outcome_comparison(50)') #>> '{}' !~ 'unavailable' then
    raise exception 'FAIL: hybrid: the comparison answered while content_classification is off';
  end if;
  perform pg_temp.switch('content_classification', true);
  raise notice 'PASS: hybrid: the founder compares direct and derived outcomes and capabilities per post (ids only, recorded); members cannot; refused while off';
end $$;

-- ===========================================================================
-- 6. The author's labels: about the content, at the most protective tier.
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
values (pg_temp.u('0a02'), intel.content_hash(intel.classifier_input(pg_temp.u('0a02'))), 'topic', 'top.faith_spirituality', 'explicit', 0.9, 'ai', 'needs_review', 'hy-1'),
       (pg_temp.u('0a02'), intel.content_hash(intel.classifier_input(pg_temp.u('0a02'))), 'perspective', 'per.personal_experience', 'explicit', 0.9, 'ai', 'accepted', 'hy-1');
do $$
declare
  l jsonb := pg_temp.call_as('5002', format('select public.app_my_post_labels(%L::uuid)', pg_temp.u('0a02')));
begin
  if jsonb_array_length(l) <> 4 or exists (select 1 from jsonb_array_elements(l) x where x ->> 'about' <> 'content' or x ->> 'sensitivity' <> 'high')
     or exists (select 1 from jsonb_array_elements(l) x where x ->> 'facet' = 'perspective' and (x ->> 'proposable')::boolean)
     or not exists (select 1 from jsonb_array_elements(l) x where x ->> 'facet' = 'capability' and (x ->> 'proposable')::boolean) then
    raise exception 'FAIL: hybrid: the author''s labels are not about the content at the most protective tier: %', l;
  end if;
  if pg_temp.call_as('5003', format('select public.app_my_post_labels(%L::uuid)', pg_temp.u('0a02'))) <> '[]'::jsonb then
    raise exception 'FAIL: hybrid: another member read the author''s labels';
  end if;
  if intel.node_sensitivity('top.unknown_id') <> 'high' or intel.post_sensitivity(pg_temp.u('0a01')) <> 'standard' then
    raise exception 'FAIL: hybrid: an unknown id is not high, or a standard post is not standard';
  end if;
  raise notice 'PASS: hybrid: every label the author sees is about the content, at the post''s most protective tier (an unknown id counts as high); perspectives are never proposable; nobody else sees them';
end $$;

-- ===========================================================================
-- 7. The classifier rules: the founder's, validated, recorded; never the input slots.
do $$
declare
  e jsonb := '{"version": "elig-test", "min_content_words": 3, "min_content_letters": 8, "count_hashtag_words": false, "extra_ignored_words": ["lol"]}';
  l jsonb := (select proposal_limits from intel.settings);
  r jsonb;
begin
  if pg_temp.call_as('5002', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, ''mine'')', e, l)) #>> '{}' !~ 'not_founder'
     or pg_temp.call_as('5001', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, '''')', e, l)) #>> '{}' !~ 'reason_required'
     or pg_temp.call_as('5001', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, ''zero words'')',
                                       e || '{"min_content_words": 0}', l)) #>> '{}' !~ 'invalid_request'
     or pg_temp.call_as('5001', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, ''slots'')',
                                       e || '{"input_slots": {"transcript": true}}', l)) #>> '{}' !~ 'invalid_request'
     or pg_temp.call_as('5001', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, ''negative'')',
                                       e, l || '{"per_hour": -1}')) #>> '{}' !~ 'invalid_request' then
    raise exception 'FAIL: hybrid: the rules accepted a member, no reason, a zero word rule, an input slot or a negative limit';
  end if;
  r := pg_temp.call_as('5001', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, ''stricter rule'')', e, l));
  if (select eligibility from intel.settings) <> e or (intel.gate(0) -> 'settings' -> 'eligibility') <> e
     or not exists (select 1 from intel.admin_events where action = 'rules_changed' and reason = 'stricter rule'
                    and detail -> 'before' -> 'eligibility' ->> 'version' = 'elig-0.1-unapproved' and detail -> 'after' -> 'eligibility' = e) then
    raise exception 'FAIL: hybrid: the rules were not stored, passed to the worker and recorded: %', r;
  end if;
  raise notice 'PASS: hybrid: only the founder changes the eligibility rule and proposal limits, validated and recorded with a reason, and the worker receives them; the input slots are not among them';
end $$;

rollback;
