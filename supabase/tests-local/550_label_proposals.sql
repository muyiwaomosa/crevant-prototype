-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 B2 (20270109000000):
-- creator correction proposals behind the label_proposals switch (created
-- off). One transaction, rolled back.
--
--   F = ...0b550001 founder   A = 0002 author   O = 0003 another member
\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b55' || n)::uuid $$;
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
create function pg_temp.post(n text, author text, body text) returns void language sql as $$
  insert into social.posts (id, author_id, body) values (pg_temp.u(n), pg_temp.u(author), body);
$$;
-- Propose as the author: the answer, or the error text.
create function pg_temp.propose(m text, p text, facet text, node text, replaces bigint default null, note text default null) returns jsonb language sql as $$
  select pg_temp.call_as(m, format('select public.app_propose_post_label(%L::uuid, %L, %L, %s, %L)', pg_temp.u(p), facet, node,
                                   coalesce(replaces::text, 'null'), note));
$$;
create function pg_temp.decide(id bigint, decision text, reason text, ack boolean default false) returns jsonb language sql as $$
  select pg_temp.call_as('0001', format('select public.app_founder_label_proposal_decide(%s, %L, %L, %L::boolean)', id, decision, reason, ack));
$$;
create function pg_temp.rules(limits jsonb) returns jsonb language sql as $$
  select pg_temp.call_as('0001', format('select public.app_founder_set_classifier_rules(%L::jsonb, %L::jsonb, %L)',
                                        (select eligibility from intel.settings), limits, 'proposal test limits'));
$$;
create function pg_temp.limits(changes jsonb) returns jsonb language sql as $$
  select pg_temp.rules('{"version": "prop-test", "per_hour": 100, "per_day": 100, "per_post_day": 100, "pending_max": 100, "rejected_cooldown_days": 30,
                         "throttle_after_rejections": 100, "throttle_window_days": 30, "throttled_per_day": 100}'::jsonb || changes);
$$;
-- Everything a proposal must never change: the posts (Discover and ads read topic), and every rewards,
-- points, eligibility and advertising row.
create function pg_temp.elsewhere() returns text language plpgsql as $$
declare
  t record;
  n bigint;
  acc text := md5(coalesce((select string_agg(p.id::text || coalesce(p.topic::text, '') || coalesce(p.body, '') || coalesce(p.edited_at::text, '') || coalesce(p.deleted_at::text, ''), ',' order by p.id)
                            from social.posts p), ''));
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('sim', 'ads') order by 1, 2 loop
    execute format('select count(*) from %I.%I', t.schemaname, t.tablename) into n;
    acc := acc || ',' || t.tablename || ':' || n;
  end loop;
  return md5(acc);
end;
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'lp-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003']) n;
reset role;
update public.profiles p set username = 'lp_' || n, display_name = 'Lp ' || n from unnest(array['0001', '0002', '0003']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'lp-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'lp-test') from unnest(array['0002', '0003']) n;

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "lp-1", "source": {},
  "nodes": [
    {"id": "int.stories", "kind": "interest", "label": "Stories"},
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "top.celebrations", "kind": "topic", "parent": "int.stories", "label": "Celebrations"},
    {"id": "top.career_growth", "kind": "topic", "parent": "int.career", "label": "Career growth"},
    {"id": "top.faith_spirituality", "kind": "topic", "parent": "int.stories", "label": "Faith", "sensitivity": "high"},
    {"id": "top.brand_deals", "kind": "topic", "parent": "int.career", "label": "Brand deals", "attributes": {"commercial": true}},
    {"id": "top.old_topic", "kind": "topic", "parent": "int.stories", "label": "Old", "status": "deprecated"},
    {"id": "pur.express", "kind": "purpose", "label": "Express"},
    {"id": "pur.equip", "kind": "purpose", "label": "Equip"},
    {"id": "prb.career_stagnation", "kind": "problem", "label": "Career stagnation"},
    {"id": "cap.networking", "kind": "capability", "label": "Networking"},
    {"id": "out.career_progress", "kind": "outcome", "label": "Career progress"},
    {"id": "per.personal_experience", "kind": "perspective", "label": "Personal experience"}
  ],
  "mappings": [
    {"from": "cap.networking", "relation": "maps_to", "to": "top.career_growth"},
    {"from": "out.career_progress", "relation": "needs", "to": "cap.networking"}
  ]}$j$, 'test', 'proposal test taxonomy'), 'test', 'proposal test taxonomy');

select pg_temp.post('0a01', '0002', 'Ten years at my job today and I finally got the promotion');
select pg_temp.post('0a02', '0002', 'How I rebuilt my network after a career change');
select pg_temp.post('0a03', '0003', 'Our family picnic by the lake');
select pg_temp.post('0a04', '0002', 'A post the author will delete');
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
select pg_temp.u(p), intel.content_hash(intel.classifier_input(pg_temp.u(p))), f, n, 'explicit', 0.9, 'ai', 'accepted', 'lp-1'
from (values ('0a01', 'topic', 'top.celebrations'), ('0a01', 'purpose', 'pur.express'), ('0a03', 'topic', 'top.celebrations')) v(p, f, n);
create temp table ids (k text primary key, v bigint);
insert into ids select 'ai_topic', id from intel.post_labels where post_id = pg_temp.u('0a01') and facet = 'topic';
insert into ids select 'other_topic', id from intel.post_labels where post_id = pg_temp.u('0a03') and facet = 'topic';
create temp table baseline as select pg_temp.elsewhere() as h;

-- ===========================================================================
-- 1. Created off: refused while either switch is off; the defaults are versioned and unapproved.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'label_proposals') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'label_proposals') <> 'migration'
     or (select enabled from ops.feature_switches where feature = 'content_classification') then
    raise exception 'FAIL: proposals: the switches were not created off';
  end if;
  if (select proposal_limits ->> 'version' from intel.settings) <> 'prop-0.1-unapproved'
     or (select (proposal_limits ->> 'per_hour')::int from intel.settings) <> 5 then
    raise exception 'FAIL: proposals: the default limits are not the versioned unapproved configuration';
  end if;
  if pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth') #>> '{}' !~ 'unavailable'
     or pg_temp.call_as('0002', 'select public.app_my_label_proposals()') <> '[]'::jsonb then
    raise exception 'FAIL: proposals: available with everything off';
  end if;
  perform pg_temp.switch('content_classification', true);
  if pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth') #>> '{}' !~ 'unavailable'
     or pg_temp.call_as('0002', 'select public.app_my_label_proposals()') <> '[]'::jsonb then
    raise exception 'FAIL: proposals: available with label_proposals off';
  end if;
  perform pg_temp.switch('content_classification', false);
  perform pg_temp.switch('label_proposals', true);
  if pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth') #>> '{}' !~ 'unavailable' then
    raise exception 'FAIL: proposals: available with content_classification off';
  end if;
  perform pg_temp.switch('content_classification', true);
  raise notice 'PASS: proposals: created off; refused and empty unless both switches are on; default limits versioned and unapproved';
end $$;

-- ===========================================================================
-- 2. Only the author, only active controlled ids, never perspectives or commercial attributes.
do $$
begin
  if pg_temp.limits('{}') #>> '{}' ~ 'ERROR' then
    raise exception 'FAIL: proposals: the founder could not set the limits';
  end if;
  if pg_temp.propose('0003', '0a01', 'topic', 'top.career_growth') #>> '{}' !~ 'not_found'
     or pg_temp.call_as('0002', format('select public.app_propose_post_label(%L::uuid, ''topic'', ''top.career_growth'')', pg_temp.u('0a03'))) #>> '{}' !~ 'not_found' then
    raise exception 'FAIL: proposals: a member proposed for someone else''s post';
  end if;
  if pg_temp.propose('0002', '0a01', 'perspective', 'per.personal_experience') #>> '{}' !~ 'not_proposable'
     or pg_temp.propose('0002', '0a01', 'interest', 'int.career') #>> '{}' !~ 'not_proposable'
     or pg_temp.propose('0002', '0a01', 'topic', 'top.brand_deals') #>> '{}' !~ 'not_proposable' then
    raise exception 'FAIL: proposals: a perspective, an interest or a commercial attribute was accepted';
  end if;
  if pg_temp.propose('0002', '0a01', 'topic', 'top.made_up') #>> '{}' !~ 'invalid_label'
     or pg_temp.propose('0002', '0a01', 'topic', 'top.old_topic') #>> '{}' !~ 'invalid_label'
     or pg_temp.propose('0002', '0a01', 'topic', 'pur.equip') #>> '{}' !~ 'invalid_label'
     or pg_temp.propose('0002', '0a01', 'topic', 'free text label') #>> '{}' !~ 'invalid_label' then
    raise exception 'FAIL: proposals: an unknown, deprecated, wrong-facet or free-text label was accepted';
  end if;
  if pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth', (select v from ids where k = 'other_topic')) #>> '{}' !~ 'invalid_replacement'
     or pg_temp.propose('0002', '0a01', 'purpose', 'pur.equip', (select v from ids where k = 'ai_topic')) #>> '{}' !~ 'invalid_replacement' then
    raise exception 'FAIL: proposals: replaced another post''s label, or a label of another facet';
  end if;
  if pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth', null, repeat('x', 201)) #>> '{}' !~ 'note_invalid'
     or pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth', null, 'bad' || chr(7) || 'note') #>> '{}' !~ 'note_invalid' then
    raise exception 'FAIL: proposals: an over-long or control-character note was accepted';
  end if;
  if pg_temp.propose('0002', '0a01', 'topic', 'top.celebrations') #>> '{}' !~ 'already_labelled' then
    raise exception 'FAIL: proposals: proposed a label the post already has';
  end if;
  if exists (select 1 from intel.label_proposals) then
    raise exception 'FAIL: proposals: a refused proposal was stored';
  end if;
  raise notice 'PASS: proposals: the author''s own live post only; active controlled ids of the right facet only; no perspectives, interests, commercial attributes or free text; replacements of the post''s own AI labels only';
end $$;

-- ===========================================================================
-- 3. A proposal is pending: nothing else changes until the founder decides.
do $$
declare
  r jsonb;
  labels_before text := (select string_agg(id || facet || node_id || source || review_state, ',' order by id) from intel.post_labels);
begin
  r := pg_temp.propose('0002', '0a01', 'topic', 'top.career_growth', (select v from ids where k = 'ai_topic'), 'It is about my promotion');
  if r ->> 'status' <> 'pending' or r ->> 'about' <> 'content' or r ->> 'replaces_node' <> 'top.celebrations' or r ->> 'sensitivity' <> 'standard'
     or r -> 'history' -> 0 ->> 'event' <> 'proposed' or r ? 'decided_by' or r ? 'decision_reason' or r ? 'proposer_id' then
    raise exception 'FAIL: proposals: the proposal answer is wrong: %', r;
  end if;
  insert into ids values ('p_topic', (r ->> 'id')::bigint);
  if (select string_agg(id || facet || node_id || source || review_state, ',' order by id) from intel.post_labels) <> labels_before then
    raise exception 'FAIL: proposals: a pending proposal changed the labels';
  end if;
  if pg_temp.propose('0002', '0a01', 'topic', 'top.faith_spirituality') #>> '{}' !~ 'proposal_pending' then
    raise exception 'FAIL: proposals: a second pending proposal for the same post and facet was accepted';
  end if;
  r := pg_temp.propose('0002', '0a02', 'capability', 'cap.networking');
  if r ->> 'status' <> 'pending' or r ->> 'facet' <> 'capability' then
    raise exception 'FAIL: proposals: a capability could not be proposed: %', r;
  end if;
  insert into ids values ('p_cap', (r ->> 'id')::bigint);
  if jsonb_array_length(pg_temp.call_as('0002', 'select public.app_my_label_proposals()')) <> 2
     or jsonb_array_length(pg_temp.call_as('0002', format('select public.app_my_label_proposals(%L::uuid)', pg_temp.u('0a02')))) <> 1
     or pg_temp.call_as('0003', 'select public.app_my_label_proposals()') <> '[]'::jsonb then
    raise exception 'FAIL: proposals: a member sees someone else''s proposals, or not their own';
  end if;
  if pg_temp.call_as('0002', 'select public.app_founder_label_proposals(20)') #>> '{}' !~ 'not_founder'
     or pg_temp.call_as('0002', format('select public.app_founder_label_proposal_decide(%s, ''accept'', ''mine'')', (select v from ids where k = 'p_topic'))) #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: proposals: a member can review or decide';
  end if;
  r := pg_temp.call_as('0001', 'select public.app_founder_label_proposals(20)');
  if jsonb_array_length(r) <> 2 or r -> 0 ->> 'stale' <> 'false' or r -> 0 ->> 'text' !~ 'promotion'
     or (r -> 0 -> 'proposer_30_days' ->> 'proposed')::int <> 2
     or not exists (select 1 from intel.admin_events where action = 'proposals_viewed') then
    raise exception 'FAIL: proposals: the founder''s review list is wrong or not recorded: %', r;
  end if;
  raise notice 'PASS: proposals: pending until decided (labels unchanged), one per post and facet, about the content; the author sees only their own; only the founder reviews (recorded)';
end $$;

-- ===========================================================================
-- 4. Accept and reject, with a reason; full history; no effect beyond the labels.
do $$
declare
  r jsonb;
  v_new bigint;
begin
  if pg_temp.decide((select v from ids where k = 'p_topic'), 'accept', '') #>> '{}' !~ 'reason_required'
     or pg_temp.decide((select v from ids where k = 'p_topic'), 'maybe', 'unsure') #>> '{}' !~ 'invalid_request' then
    raise exception 'FAIL: proposals: decided without a reason, or with an unknown decision';
  end if;
  r := pg_temp.decide((select v from ids where k = 'p_topic'), 'accept', 'the post is about the promotion');
  if r ->> 'status' <> 'accepted' or r ->> 'label' is null then
    raise exception 'FAIL: proposals: accepting failed: %', r;
  end if;
  v_new := (r ->> 'label')::bigint;
  if not exists (select 1 from intel.post_labels where id = v_new and node_id = 'top.career_growth' and source = 'creator' and review_state = 'confirmed'
                 and taxonomy_version = 'lp-1')
     or (select review_state from intel.post_labels where id = (select v from ids where k = 'ai_topic')) <> 'removed'
     or not exists (select 1 from intel.label_removals where post_id = pg_temp.u('0a01') and facet = 'topic' and node_id = 'top.celebrations') then
    raise exception 'FAIL: proposals: accepting did not confirm the creator label and remove the replaced AI label';
  end if;
  if (select string_agg(event, ',' order by id) from intel.label_proposal_events where proposal_id = (select v from ids where k = 'p_topic')) <> 'proposed,accepted'
     or not exists (select 1 from intel.admin_events where action = 'proposal_accepted' and target = (select v from ids where k = 'p_topic')
                    and reason = 'the post is about the promotion') then
    raise exception 'FAIL: proposals: the acceptance is not in the history and the record';
  end if;
  if pg_temp.decide((select v from ids where k = 'p_topic'), 'reject', 'changed my mind') #>> '{}' !~ 'not_found' then
    raise exception 'FAIL: proposals: a decided proposal was decided again';
  end if;
  r := pg_temp.decide((select v from ids where k = 'p_cap'), 'reject', 'not what the post does');
  if r ->> 'status' <> 'rejected' or r ->> 'label' is not null
     or exists (select 1 from intel.post_labels where post_id = pg_temp.u('0a02')) then
    raise exception 'FAIL: proposals: rejecting wrote a label: %', r;
  end if;
  r := pg_temp.call_as('0002', format('select public.app_my_label_proposals(%L::uuid)', pg_temp.u('0a02')));
  if r -> 0 ->> 'status' <> 'rejected' or r -> 0 -> 'history' -> 1 ->> 'event' <> 'rejected' or r::text ~ 'not what the post does' then
    raise exception 'FAIL: proposals: the author does not see the decision, or sees the founder''s reason: %', r;
  end if;
  if pg_temp.propose('0002', '0a02', 'capability', 'cap.networking') #>> '{}' !~ 'recently_rejected' then
    raise exception 'FAIL: proposals: a rejected proposal was made again within the cooldown';
  end if;
  begin
    update intel.label_proposal_events set reason = 'rewritten' where proposal_id = (select v from ids where k = 'p_topic');
    raise exception 'FAIL: proposals: the history was rewritten';
  exception when others then
    if sqlerrm ~ 'FAIL' then raise; end if;
  end;
  begin
    update intel.label_proposals set status = 'rejected' where id = (select v from ids where k = 'p_topic');
    raise exception 'FAIL: proposals: a decided proposal changed';
  exception when others then
    if sqlerrm ~ 'FAIL' then raise; end if;
  end;
  if pg_temp.elsewhere() <> (select h from baseline) then
    raise exception 'FAIL: proposals: posts, rewards, points, eligibility or advertising rows changed';
  end if;
  raise notice 'PASS: proposals: accepted with a reason (one confirmed creator label, the AI label removed and never written back) or rejected (nothing written); decided once; history append-only; the author sees decisions, not reasons; no effect on posts, Discover, points, rewards, eligibility or advertising';
end $$;

-- ===========================================================================
-- 5. Sensitivity: the most protective tier needs an acknowledgement.
do $$
declare
  r jsonb;
begin
  r := pg_temp.propose('0002', '0a02', 'topic', 'top.faith_spirituality');
  if r ->> 'sensitivity' <> 'high' then
    raise exception 'FAIL: proposals: a high-sensitivity label was not marked high: %', r;
  end if;
  if pg_temp.decide((r ->> 'id')::bigint, 'accept', 'faith post') #>> '{}' !~ 'sensitive_ack_required' then
    raise exception 'FAIL: proposals: a high-sensitivity proposal was accepted without an acknowledgement';
  end if;
  if pg_temp.decide((r ->> 'id')::bigint, 'accept', 'faith post, reviewed', true) ->> 'status' <> 'accepted' then
    raise exception 'FAIL: proposals: an acknowledged high-sensitivity proposal was not accepted';
  end if;
  -- Overlap: a standard label on a post that already has a high one is high too.
  r := pg_temp.propose('0002', '0a02', 'purpose', 'pur.equip');
  if r ->> 'sensitivity' <> 'high' or pg_temp.decide((r ->> 'id')::bigint, 'accept', 'equip post') #>> '{}' !~ 'sensitive_ack_required' then
    raise exception 'FAIL: proposals: the most protective tier of the post does not apply: %', r;
  end if;
  insert into ids values ('p_overlap', (r ->> 'id')::bigint);
  raise notice 'PASS: proposals: high sensitivity (the label''s or any of the post''s) needs the founder''s explicit acknowledgement';
end $$;

-- ===========================================================================
-- 6. Withdrawing: the author's own pending proposal, at any time; the note is cleared.
do $$
declare
  r jsonb;
begin
  r := pg_temp.propose('0002', '0a01', 'problem', 'prb.career_stagnation', null, 'I felt stuck before');
  if pg_temp.call_as('0003', format('select public.app_withdraw_label_proposal(%s)', r ->> 'id')) #>> '{}' !~ 'not_found' then
    raise exception 'FAIL: proposals: another member withdrew a proposal';
  end if;
  perform pg_temp.switch('label_proposals', false);
  r := pg_temp.call_as('0002', format('select public.app_withdraw_label_proposal(%s)', r ->> 'id'));
  if r ->> 'status' <> 'withdrawn' or r ->> 'note' is not null or r -> 'history' -> 1 ->> 'event' <> 'withdrawn' then
    raise exception 'FAIL: proposals: withdrawing failed while the switch is off, or kept the note: %', r;
  end if;
  if pg_temp.call_as('0002', format('select public.app_withdraw_label_proposal(%s)', r ->> 'id')) #>> '{}' !~ 'not_found' then
    raise exception 'FAIL: proposals: a withdrawn proposal was withdrawn again';
  end if;
  perform pg_temp.switch('label_proposals', true);
  raise notice 'PASS: proposals: the author withdraws their own pending proposal even while switched off; the note is cleared; the history records it';
end $$;

-- ===========================================================================
-- 7. Rate limits and the throttle after repeated rejections.
do $$
declare
  v_today int := (select count(*) from intel.label_proposals where proposer_id = pg_temp.u('0002'));
  v_rejected int := (select count(*) from intel.label_proposals where proposer_id = pg_temp.u('0002') and status = 'rejected');
  r jsonb;
begin
  perform pg_temp.limits(jsonb_build_object('per_hour', v_today));
  if pg_temp.propose('0002', '0a04', 'topic', 'top.career_growth') #>> '{}' !~ 'rate_limited' then
    raise exception 'FAIL: proposals: the hourly limit did not hold';
  end if;
  perform pg_temp.limits(jsonb_build_object('per_day', v_today));
  if pg_temp.propose('0002', '0a04', 'topic', 'top.career_growth') #>> '{}' !~ 'rate_limited' then
    raise exception 'FAIL: proposals: the daily limit did not hold';
  end if;
  perform pg_temp.limits(jsonb_build_object('per_post_day', (select count(*) from intel.label_proposals where post_id = pg_temp.u('0a01'))));
  if pg_temp.propose('0002', '0a01', 'problem', 'prb.career_stagnation') #>> '{}' !~ 'rate_limited' then
    raise exception 'FAIL: proposals: the per-post limit did not hold';
  end if;
  perform pg_temp.limits(jsonb_build_object('pending_max', (select count(*) from intel.label_proposals where proposer_id = pg_temp.u('0002') and status = 'pending')));
  if pg_temp.propose('0002', '0a04', 'topic', 'top.career_growth') #>> '{}' !~ 'rate_limited' then
    raise exception 'FAIL: proposals: the pending limit did not hold';
  end if;
  -- Throttled: after this many rejections the daily allowance drops to throttled_per_day.
  perform pg_temp.limits(jsonb_build_object('throttle_after_rejections', v_rejected, 'throttled_per_day', v_today));
  if pg_temp.propose('0002', '0a04', 'topic', 'top.career_growth') #>> '{}' !~ 'rate_limited' then
    raise exception 'FAIL: proposals: repeated rejections did not throttle the member';
  end if;
  perform pg_temp.limits(jsonb_build_object('throttle_after_rejections', v_rejected + 1, 'throttled_per_day', v_today));
  r := pg_temp.propose('0002', '0a04', 'topic', 'top.career_growth');
  if r ->> 'status' <> 'pending' then
    raise exception 'FAIL: proposals: refused below the throttle: %', r;
  end if;
  insert into ids values ('p_deleted', (r ->> 'id')::bigint);
  -- Another member is not affected by the author's record.
  if pg_temp.propose('0003', '0a03', 'purpose', 'pur.express') ->> 'status' <> 'pending' then
    raise exception 'FAIL: proposals: one member''s limits affected another';
  end if;
  raise notice 'PASS: proposals: hourly, daily, per-post and pending limits hold; repeated rejections throttle the member; others unaffected';
end $$;

-- ===========================================================================
-- 8. Stale proposals can only be rejected; deletion takes proposals and their history.
select taxonomy.activate_version(taxonomy.load_version(
  (select jsonb_build_object('release', 'lp-2', 'source', '{}'::jsonb,
          'nodes', jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', n.id, 'kind', n.kind, 'parent', n.parent_id, 'label', n.label,
                                                                  'sensitivity', n.sensitivity, 'status', n.status, 'attributes', n.attributes)))
          , 'mappings', '[]'::jsonb)
   from taxonomy.nodes n where n.version_id = (select id from taxonomy.versions where release = 'lp-1')), 'test', 'second version'), 'test', 'second version');
do $$
declare
  v_overlap bigint := (select v from ids where k = 'p_overlap');
begin
  if pg_temp.call_as('0001', 'select public.app_founder_label_proposals(20)') @? '$[*] ? (@.stale == false)' then
    raise exception 'FAIL: proposals: proposals of an older version are not marked stale';
  end if;
  if pg_temp.decide(v_overlap, 'accept', 'old version', true) #>> '{}' !~ 'stale' then
    raise exception 'FAIL: proposals: a stale proposal was accepted';
  end if;
  if pg_temp.decide(v_overlap, 'reject', 'old version') ->> 'status' <> 'rejected' then
    raise exception 'FAIL: proposals: a stale proposal could not be rejected';
  end if;
  -- Soft deletion (and hiding, which sets deleted_at) removes the post's proposals and their history.
  update social.posts set deleted_at = now() where id = pg_temp.u('0a04');
  if exists (select 1 from intel.label_proposals where post_id = pg_temp.u('0a04'))
     or exists (select 1 from intel.label_proposal_events where proposal_id = (select v from ids where k = 'p_deleted')) then
    raise exception 'FAIL: proposals: a deleted post kept its proposals or their history';
  end if;
end $$;
set role supabase_auth_admin;
delete from auth.users where id = pg_temp.u('0003');
reset role;
do $$
begin
  if exists (select 1 from intel.label_proposals where proposer_id = pg_temp.u('0003') or post_id = pg_temp.u('0a03')) then
    raise exception 'FAIL: proposals: a deleted account kept its proposals';
  end if;
  raise notice 'PASS: proposals: a proposal of an older taxonomy version can only be rejected; deleting the post or the account deletes its proposals and their history';
end $$;

rollback;
