-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 Wave 2 (20270117000000):
-- creator post labels and the D4 flag reconciliation. One transaction,
-- rolled back. Fixtures prove (founder approval Dec 5, 2026):
--   * switched off (creator_profiles): no choices, setting refused;
--   * any subject on its own, proposed subjects included, no topic needed;
--     up to 2 topics beneath it, 1 purpose; nothing else; clearing works;
--   * the author's own live visible post only, in good standing, never the
--     official account; hidden or deleted posts carry nothing;
--   * labels never write the post: the legacy topic is still set only by
--     app_set_post_topic (the app calls it first for a legacy subject); a
--     subject that disagrees with the stored topic is refused; the edit
--     history is untouched;
--   * suggestions come only from the creator's own declarations and assign
--     nothing; another member's aspirations, focus and topics never appear;
--   * the founder's rejection stands (never added back) and removes the
--     label from Discover;
--   * the rate limit, and every change recorded with ids only;
--   * Discover For you ranks a post whose only subject is a creator subject
--     (no legacy topic), with goal_discover on and every classification
--     switch off, and stops when goal_discover is off;
--   * no member record changes, and points, loyalty and rewards are
--     untouched; AI labels are never replaced;
--   * D4: reading-v1 in force, loyalty-eb2-a approved and not in force, the
--     founder's command puts it in force, roles unchanged.
--
--   F 0001 founder   C 0002 creator   M 0003 member   O 0004 official account
--   R 0005 restricted creator   X 0006 another creator
\set ON_ERROR_STOP on
begin;

update social.posts set deleted_at = now()
 where deleted_at is null and hidden_at is null and author_id::text not like '00000000-0000-4000-8000-00000c50%';

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c50' || n)::uuid $$;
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
create function pg_temp.post(n text, author text, topic text) returns void language sql as $$
  insert into social.posts (id, author_id, body, topic, created_at) values (pg_temp.u(n), pg_temp.u(author), 'Post ' || n, topic, now() - interval '1 day');
$$;
-- Set labels as a member: the answer, or the error text.
create function pg_temp.set(m text, post text, subject text, topics text[], purpose text) returns jsonb language sql as $$
  select pg_temp.call_as(m, format('select public.app_set_post_labels(%L::uuid, %L, %L::text[], %L)', pg_temp.u(post), subject, topics, purpose));
$$;
create function pg_temp.err(r jsonb) returns text language sql as $$
  select case when jsonb_typeof(r) = 'string' then r #>> '{}' end;
$$;
create function pg_temp.creator_labels(post text) returns text language sql as $$
  select coalesce(string_agg(x.facet || ':' || x.node_id || ':' || coalesce(x.role, '-'), ',' order by x.facet, x.role, x.node_id), '')
  from intel.post_labels x where x.post_id = pg_temp.u(post) and x.source = 'creator' and x.review_state = 'accepted';
$$;
create function pg_temp.feed(m text) returns jsonb language sql as $$
  select pg_temp.call_as(m, 'select public.app_discover_for_you(30)');
$$;
create function pg_temp.item(f jsonb, n text) returns jsonb language sql as $$
  select e.x from jsonb_array_elements(f -> 'items') e(x) where e.x ->> 'id' = pg_temp.u(n)::text;
$$;
-- Every member record a label must never change, and points, loyalty and rewards.
create function pg_temp.member_state() returns text language sql as $$
  select concat_ws('|',
    (select count(*) from focus.member_selections), (select count(*) from focus.member_consents), (select count(*) from focus.member_settings),
    (select count(*) from focus.member_intents), (select count(*) from social.member_topics), (select count(*) from social.creator_subjects),
    (select count(*) from social.creator_topics), (select count(*) from social.creator_purposes), (select count(*) from social.creator_outcomes),
    (select count(*) from discover.member_settings),
    (select count(*) || ':' || coalesce(sum(points), 0) from sim.points_ledger),
    (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
    (select count(*) from sim.reading_qualifications), (select config_version from sim.loyalty_settings where id));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'cpl-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006']) n;
reset role;
update public.profiles p set username = 'cpl_' || substr(p.id::text, 33), display_name = 'Cpl ' || substr(p.id::text, 33)
where p.id::text like '00000000-0000-4000-8000-00000c50%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'cpl-test');
select ops.grant_member_access(p.id, 'fan', 'cpl-test') from public.profiles p
where p.id::text like '00000000-0000-4000-8000-00000c50%' and p.id <> pg_temp.u('0001');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0003', '0004', '0005', '0006']) n
on conflict do nothing;
-- The official account (a single row; an earlier test may have set it up): 0004 for this test, rolled back.
insert into social.official_account (user_id, set_up_by) values (pg_temp.u('0004'), 'test')
on conflict (id) do update set user_id = excluded.user_id, set_up_by = excluded.set_up_by;

-- The fixture taxonomy mirrors tx-0.2's shape: subjects with and without a legacy slug, a proposed subject (as
-- relationships, career, growth, community and stories are in tx-0.2), a deprecated and a commercial one.
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "cpl-test-1", "source": {},
  "nodes": [
    {"id": "dim.career", "kind": "dimension", "label": "Career"},
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "int.stories", "kind": "interest", "label": "Stories", "status": "proposed"},
    {"id": "int.relationships", "kind": "interest", "label": "Relationships", "status": "proposed", "sensitivity": "elevated"},
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"},
    {"id": "int.faith", "kind": "interest", "label": "Faith", "legacy_slug": "faith", "sensitivity": "high"},
    {"id": "int.old", "kind": "interest", "label": "Old", "status": "deprecated"},
    {"id": "int.deals", "kind": "interest", "label": "Deals", "attributes": {"commercial": true}},
    {"id": "top.career_growth", "kind": "topic", "parent": "int.career", "label": "Career growth"},
    {"id": "top.leadership", "kind": "topic", "parent": "int.career", "label": "Leadership"},
    {"id": "top.interviews", "kind": "topic", "parent": "int.career", "label": "Interviews"},
    {"id": "top.retired", "kind": "topic", "parent": "int.career", "label": "Retired", "status": "proposed"},
    {"id": "top.recipes", "kind": "topic", "parent": "int.food", "label": "Recipes"},
    {"id": "top.communication", "kind": "topic", "parent": "int.relationships", "label": "Communication"},
    {"id": "pur.educate", "kind": "purpose", "label": "Educate"},
    {"id": "pur.inspire", "kind": "purpose", "label": "Inspire"},
    {"id": "pur.connect", "kind": "purpose", "label": "Connect"},
    {"id": "pur.later", "kind": "purpose", "label": "Later", "status": "proposed"},
    {"id": "si.teach", "kind": "sharing_intent", "label": "Teach", "attributes": {"purposes": ["pur.educate"]}}
  ],
  "mappings": [
    {"from": "dim.career", "relation": "explores", "to": "top.career_growth"}
  ]}$j$, 'test', 'creator post labels test taxonomy'), 'test', 'creator post labels test taxonomy');

select pg_temp.post('0a01', '0002', null);      -- C, no topic
select pg_temp.post('0a02', '0002', 'food');    -- C, legacy topic food
select pg_temp.post('0a03', '0002', null);      -- C, for the rate limit
select pg_temp.post('0a04', '0002', null);      -- C, hidden later
select pg_temp.post('0a05', '0002', null);      -- C, stories only
select pg_temp.post('0a06', '0002', null);      -- C, deleted later
select pg_temp.post('0b01', '0004', null);      -- the official account
select pg_temp.post('0c01', '0005', null);      -- restricted
select pg_temp.post('0d01', '0006', null);      -- X
select pg_temp.post('0d02', '0006', null);      -- X, no labels (never in For you)
set constraints all immediate;
-- R is restricted after posting.
insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('0005'), 'restriction', 'spam', now() + interval '7 days');

-- C declared what they share about; M (and C, as a member) declared aspirations and member topics, which must never
-- reach a label or a suggestion.
insert into social.creator_subjects (user_id, node_id, kind) values (pg_temp.u('0002'), 'top.leadership', 'topic'), (pg_temp.u('0002'), 'int.stories', 'interest');
insert into social.creator_topics (user_id, topic) values (pg_temp.u('0002'), 'food');
insert into social.creator_purposes (user_id, purpose_id) values (pg_temp.u('0002'), 'si.teach');
insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0002'), 'dim.career', 'dimension', 'dim.career'),
  (pg_temp.u('0003'), 'dim.career', 'dimension', 'dim.career');
insert into social.member_topics (user_id, topic) values (pg_temp.u('0002'), 'money'), (pg_temp.u('0003'), 'faith');
-- An AI label the creator's labels must never replace.
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
values (pg_temp.u('0a01'), repeat('a', 64), 'topic', 'top.interviews', 'implied', 0.9, 'ai', 'accepted', 'cpl-test-1');

create temporary table snap (k text primary key, v text);
insert into snap values ('state', pg_temp.member_state()),
  ('edits', (select count(*)::text from social.post_edits)),
  ('ad_categories', (select md5(coalesce((select string_agg(to_jsonb(c)::text, ',' order by to_jsonb(c)::text) from ads.categories c), '') || coalesce((select string_agg(to_jsonb(t)::text, ',' order by t.slug) from social.topics t), ''))));

-- ===========================================================================
-- 1. Switched off: no choices, setting refused.
do $$
declare
  o jsonb := pg_temp.call_as('0002', 'select public.app_post_label_options()');
begin
  if (o ->> 'available')::boolean is distinct from false or jsonb_array_length(o -> 'subjects') <> 0
     or pg_temp.call_as('0002', format('select public.app_post_creator_labels(%L::uuid)', pg_temp.u('0a01'))) <> 'null'::jsonb then
    raise exception 'FAIL: creator post labels: choices offered while creator_profiles is off: %', o;
  end if;
  if pg_temp.err(pg_temp.set('0002', '0a01', 'int.career', null, null)) !~ '^ERROR: post_labels_unavailable$' or pg_temp.creator_labels('0a01') <> '' then
    raise exception 'FAIL: creator post labels: labels set while creator_profiles is off';
  end if;
  raise notice 'PASS: creator post labels: switched off: no choices, nothing set';
end $$;

select pg_temp.switch('creator_profiles', true);

-- ===========================================================================
-- 2. The choices: every selectable subject (proposed included, never deprecated or commercial), active topics beneath
--    them, active purposes; suggestions from C's own declarations only; nothing preselected.
do $$
declare
  o jsonb := pg_temp.call_as('0002', 'select public.app_post_label_options()');
  subj text := (select string_agg(e ->> 'id', ',' order by e ->> 'id') from jsonb_array_elements(o -> 'subjects') e);
  tops text := (select string_agg(e ->> 'id', ',' order by e ->> 'id') from jsonb_array_elements(o -> 'topics') e);
  purs text := (select string_agg(e ->> 'id', ',' order by e ->> 'id') from jsonb_array_elements(o -> 'purposes') e);
  sug text := o -> 'suggested' ->> 'subjects';
begin
  if (o ->> 'available')::boolean is distinct from true or o ->> 'release' <> 'cpl-test-1'
     or subj <> 'int.career,int.faith,int.food,int.money,int.relationships,int.stories'
     or tops <> 'top.career_growth,top.communication,top.interviews,top.leadership,top.recipes'
     or purs <> 'pur.connect,pur.educate,pur.inspire' then
    raise exception 'FAIL: creator post labels: the choices are wrong: % / % / %', subj, tops, purs;
  end if;
  -- C declared top.leadership (so career), stories, and the legacy creator topic food; purposes through si.teach.
  if (select string_agg(x, ',' order by x) from jsonb_array_elements_text(o -> 'suggested' -> 'subjects') x) <> 'int.career,int.food,int.stories'
     or o -> 'suggested' -> 'topics' <> '["top.leadership"]'::jsonb or o -> 'suggested' -> 'purposes' <> '["pur.educate"]'::jsonb then
    raise exception 'FAIL: creator post labels: suggestions are not exactly the creator''s own declarations: %', o -> 'suggested';
  end if;
  -- C's own aspiration (career focus) and member topic (money) are not declarations: money is not suggested.
  if sug ~ 'int.money' or o::text ~ 'dim\.career' then
    raise exception 'FAIL: creator post labels: a member aspiration or member topic reached the suggestions';
  end if;
  if pg_temp.call_as('0002', format('select public.app_post_creator_labels(%L::uuid)', pg_temp.u('0a01'))) <> '{"subject": null, "topics": [], "purpose": null}'::jsonb then
    raise exception 'FAIL: creator post labels: something is preselected: %', pg_temp.call_as('0002', format('select public.app_post_creator_labels(%L::uuid)', pg_temp.u('0a01')));
  end if;
  -- M declared nothing as a creator: nothing is suggested, and M's faith member topic never appears.
  o := pg_temp.call_as('0003', 'select public.app_post_label_options()');
  if o -> 'suggested' <> '{"subjects": [], "topics": [], "purposes": []}'::jsonb then
    raise exception 'FAIL: creator post labels: a member with no creator declarations got suggestions: %', o;
  end if;
  -- Another member's post: its labels are never shown.
  if pg_temp.call_as('0003', format('select public.app_post_creator_labels(%L::uuid)', pg_temp.u('0a01'))) <> 'null'::jsonb then
    raise exception 'FAIL: creator post labels: another member''s post labels were shown';
  end if;
  if has_function_privilege('anon', 'public.app_post_label_options()', 'execute') or has_function_privilege('anon', 'public.app_post_creator_labels(uuid)', 'execute')
     or pg_temp.call_as('0000', 'select public.app_post_label_options()')::text !~ 'ERROR' then
    raise exception 'FAIL: creator post labels: anon can read the choices';
  end if;
  raise notice 'PASS: creator post labels: every selectable subject (proposed included, never deprecated or commercial), active topics and purposes; suggestions are exactly the creator''s own declarations, never aspirations or member topics; nothing preselected; never another member''s labels';
end $$;

-- ===========================================================================
-- 3. Setting: any subject on its own, proposed included; topics beneath it; one purpose; validation.
do $$
declare
  r jsonb;
begin
  -- A proposed subject alone, no topic.
  r := pg_temp.set('0002', '0a05', 'int.stories', null, null);
  if r <> '{"subject": "int.stories", "topics": [], "purpose": null}'::jsonb or pg_temp.creator_labels('0a05') <> 'interest:int.stories:primary' then
    raise exception 'FAIL: creator post labels: a proposed subject alone was not accepted: %', r;
  end if;
  -- Subject, two topics in the chosen order (the first is primary), a purpose.
  r := pg_temp.set('0002', '0a01', 'int.career', array['top.leadership', 'top.career_growth', 'top.leadership'], 'pur.educate');
  if r <> '{"subject": "int.career", "topics": ["top.leadership", "top.career_growth"], "purpose": "pur.educate"}'::jsonb
     or pg_temp.creator_labels('0a01') <> 'interest:int.career:primary,purpose:pur.educate:primary,topic:top.leadership:primary,topic:top.career_growth:secondary'
     or pg_temp.call_as('0002', format('select public.app_post_creator_labels(%L::uuid)', pg_temp.u('0a01'))) <> r
     or pg_temp.call_as('0003', format('select public.app_post_creator_labels(%L::uuid)', pg_temp.u('0a01'))) <> 'null'::jsonb then
    raise exception 'FAIL: creator post labels: subject, topics and purpose not stored and shown back as chosen (to the author only): % / %', r, pg_temp.creator_labels('0a01');
  end if;
  if exists (select 1 from intel.post_labels x where x.post_id = pg_temp.u('0a01') and x.source = 'creator'
             and (x.evidence <> 'explicit' or x.confidence is not null or x.model is not null or x.taxonomy_version <> 'cpl-test-1'
                  or x.content_hash <> intel.content_hash(intel.classifier_input(x.post_id)))) then
    raise exception 'FAIL: creator post labels: a creator label has the wrong provenance';
  end if;
  -- The subject follows from the first topic when none is given.
  if pg_temp.set('0002', '0a03', null, array['top.recipes'], null) <> '{"subject": "int.food", "topics": ["top.recipes"], "purpose": null}'::jsonb then
    raise exception 'FAIL: creator post labels: the subject did not follow from the topic';
  end if;
  -- Refusals, each changing nothing.
  if pg_temp.err(pg_temp.set('0002', '0a01', 'int.career', array['top.leadership', 'top.career_growth', 'top.interviews'], null)) !~ '^ERROR: too_many_post_topics$'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.career', array['top.recipes'], null)) !~ 'topic_not_in_subject'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.career', array['top.retired'], null)) !~ 'invalid_label'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.old', null, null)) !~ 'invalid_label'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.deals', null, null)) !~ 'invalid_label'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'top.leadership', null, null)) !~ 'invalid_label'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.career', null, 'pur.later')) !~ 'invalid_label'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.career', null, 'si.teach')) !~ 'invalid_label'
     or pg_temp.err(pg_temp.set('0002', '0a01', 'int.nothing', null, null)) !~ 'invalid_label' then
    raise exception 'FAIL: creator post labels: an invalid label was not refused';
  end if;
  if pg_temp.creator_labels('0a01') <> 'interest:int.career:primary,purpose:pur.educate:primary,topic:top.leadership:primary,topic:top.career_growth:secondary' then
    raise exception 'FAIL: creator post labels: a refusal changed the labels';
  end if;
  -- The AI label is untouched.
  if not exists (select 1 from intel.post_labels x where x.post_id = pg_temp.u('0a01') and x.source = 'ai' and x.node_id = 'top.interviews' and x.review_state = 'accepted') then
    raise exception 'FAIL: creator post labels: an AI label was replaced';
  end if;
  raise notice 'PASS: creator post labels: any subject on its own (proposed included), up to 2 topics beneath it in the chosen order, 1 purpose, accepted directly as explicit creator labels; invalid, deprecated, commercial, proposed topics or purposes and too many topics refused; AI labels untouched';
end $$;

-- ===========================================================================
-- 4. Ownership, standing, the official account, hidden and deleted posts.
do $$
begin
  if pg_temp.err(pg_temp.set('0003', '0a01', 'int.food', null, null)) !~ 'not_found'
     or pg_temp.err(pg_temp.set('0005', '0c01', 'int.career', null, null)) !~ '^ERROR: post_labels_not_allowed$'
     or pg_temp.err(pg_temp.set('0004', '0b01', 'int.career', null, null)) !~ '^ERROR: post_labels_not_allowed$'
     or pg_temp.call_as('0000', format('select public.app_set_post_labels(%L::uuid, ''int.career'', null, null)', pg_temp.u('0a01')))::text !~ 'ERROR' then
    raise exception 'FAIL: creator post labels: another member, a restricted member, the official account or nobody set labels';
  end if;
  if exists (select 1 from intel.post_labels x where x.post_id in (pg_temp.u('0b01'), pg_temp.u('0c01')))
     or pg_temp.creator_labels('0a01') !~ '^interest:int.career' then
    raise exception 'FAIL: creator post labels: a refused caller changed labels';
  end if;
  -- Hidden by a moderator: refused, and its labels carry nothing (deleted with the post).
  perform pg_temp.set('0002', '0a04', 'int.career', null, null);
  update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.u('0a04');
  if pg_temp.err(pg_temp.set('0002', '0a04', 'int.food', null, null)) !~ 'not_found'
     or exists (select 1 from intel.post_labels x where x.post_id = pg_temp.u('0a04'))
     or exists (select 1 from intel.creator_label_events e where e.post_id = pg_temp.u('0a04'))
     or exists (select 1 from discover.creator_subjects(array[pg_temp.u('0a04')], taxonomy.active_version())) then
    raise exception 'FAIL: creator post labels: a hidden post kept or took labels';
  end if;
  perform pg_temp.set('0002', '0a06', 'int.stories', null, null);
  update social.posts set deleted_at = now() where id = pg_temp.u('0a06');
  if pg_temp.err(pg_temp.set('0002', '0a06', 'int.career', null, null)) !~ 'not_found'
     or exists (select 1 from intel.creator_label_events e where e.post_id = pg_temp.u('0a06')) then
    raise exception 'FAIL: creator post labels: a deleted post kept its labels or events';
  end if;
  raise notice 'PASS: creator post labels: only the author''s own live visible post, in good standing, never the official account; hidden and deleted posts carry nothing';
end $$;

-- ===========================================================================
-- 5. Legacy topics: labels never write the post; the app sets the legacy topic first (app_set_post_topic, unchanged);
--    a subject that disagrees with the stored topic is refused.
do $$
begin
  if pg_temp.set('0002', '0a03', 'int.food', null, null) <> '{"subject": "int.food", "topics": [], "purpose": null}'::jsonb
     or (select topic from social.posts where id = pg_temp.u('0a03')) is not null then
    raise exception 'FAIL: creator post labels: setting labels wrote the post''s legacy topic';
  end if;
  -- The app's order for a legacy subject: the topic through the existing path, then the labels (unchanged: not recorded).
  perform pg_temp.call_as('0002', format('select to_jsonb(1) from (select public.app_set_post_topic(%L::uuid, ''food'')) x', pg_temp.u('0a03')));
  if (select topic from social.posts where id = pg_temp.u('0a03')) is distinct from 'food'
     or pg_temp.set('0002', '0a03', 'int.food', null, null) <> '{"subject": "int.food", "topics": [], "purpose": null}'::jsonb then
    raise exception 'FAIL: creator post labels: the legacy topic and a matching subject did not go together';
  end if;
  if pg_temp.err(pg_temp.set('0002', '0a02', 'int.money', null, null)) !~ 'subject_mismatch'
     or pg_temp.err(pg_temp.set('0002', '0a02', 'int.career', null, null)) !~ 'subject_mismatch'
     or (select topic from social.posts where id = pg_temp.u('0a02')) <> 'food' then
    raise exception 'FAIL: creator post labels: a different stored topic was overwritten or not refused';
  end if;
  if pg_temp.set('0002', '0a02', 'int.food', array['top.recipes'], 'pur.inspire') <> '{"subject": "int.food", "topics": ["top.recipes"], "purpose": "pur.inspire"}'::jsonb then
    raise exception 'FAIL: creator post labels: the matching subject was refused';
  end if;
  -- A purpose alone (no subject) is fine on a post with a topic.
  if pg_temp.set('0002', '0a02', null, null, 'pur.connect') <> '{"subject": null, "topics": [], "purpose": "pur.connect"}'::jsonb then
    raise exception 'FAIL: creator post labels: a purpose alone was refused';
  end if;
  if (select count(*)::text from social.post_edits) <> (select v from snap where k = 'edits') then
    raise exception 'FAIL: creator post labels: the edit history changed';
  end if;
  -- The old topic RPC still works for older apps.
  perform pg_temp.post('0a07', '0002', null);
  perform pg_temp.call_as('0002', format('select to_jsonb(1) from (select public.app_set_post_topic(%L::uuid, ''money'')) x', pg_temp.u('0a07')));
  if (select topic from social.posts where id = pg_temp.u('0a07')) is distinct from 'money' then
    raise exception 'FAIL: creator post labels: app_set_post_topic no longer works';
  end if;
  raise notice 'PASS: creator post labels: labels never write the post''s legacy topic (app_set_post_topic still sets it, and still works); a subject that disagrees with the stored topic is refused and the topic kept; the edit history is untouched';
end $$;

-- ===========================================================================
-- 6. Clearing, unchanged answers, the record, the rate limit.
do $$
declare
  n bigint;
  i integer;
begin
  n := (select count(*) from intel.creator_label_events);
  perform pg_temp.set('0002', '0a01', 'int.career', array['top.leadership', 'top.career_growth'], 'pur.educate');
  if (select count(*) from intel.creator_label_events) <> n then
    raise exception 'FAIL: creator post labels: an unchanged answer was recorded';
  end if;
  if exists (select 1 from intel.creator_label_events e where e.post_id = pg_temp.u('0a01') and e.author_id <> pg_temp.u('0002'))
     or (select e.subject || ':' || array_to_string(e.topics, '+') || ':' || e.purpose from intel.creator_label_events e
         where e.post_id = pg_temp.u('0a01') order by e.id desc limit 1) <> 'int.career:top.leadership+top.career_growth:pur.educate' then
    raise exception 'FAIL: creator post labels: the change was not recorded with ids';
  end if;
  begin
    update intel.creator_label_events set subject = null;
    raise exception 'FAIL: creator post labels: the record can be changed';
  exception when others then
    if sqlerrm !~ 'append-only' then raise; end if;
  end;
  -- Clearing: everything optional.
  if pg_temp.set('0002', '0a05', null, null, null) <> '{"subject": null, "topics": [], "purpose": null}'::jsonb or pg_temp.creator_labels('0a05') <> '' then
    raise exception 'FAIL: creator post labels: clearing did not work';
  end if;
  -- 10 changes a day on one post.
  n := (select count(*) from intel.creator_label_events e where e.post_id = pg_temp.u('0a03'));
  for i in 1 .. 10 - n loop
    perform pg_temp.set('0002', '0a03', 'int.food', null, case when i % 2 = 0 then 'pur.inspire' else 'pur.connect' end);
  end loop;
  if (select count(*) from intel.creator_label_events e where e.post_id = pg_temp.u('0a03')) <> 10
     or pg_temp.err(pg_temp.set('0002', '0a03', 'int.food', null, 'pur.educate')) !~ 'rate_limited' then
    raise exception 'FAIL: creator post labels: the per-post limit did not hold';
  end if;
  -- 30 changes an hour per author.
  insert into intel.creator_label_events (post_id, author_id, subject, taxonomy_version)
  select pg_temp.u('0a02'), pg_temp.u('0002'), 'int.food', 'cpl-test-1'
  from generate_series(1, 30 - (select count(*) from intel.creator_label_events e where e.author_id = pg_temp.u('0002')));
  perform pg_temp.post('0a08', '0002', null);
  if pg_temp.err(pg_temp.set('0002', '0a08', 'int.career', null, null)) !~ 'rate_limited' or pg_temp.creator_labels('0a08') <> '' then
    raise exception 'FAIL: creator post labels: the per-author limit did not hold';
  end if;
  -- Another author is not limited by C.
  if pg_temp.set('0006', '0d01', 'int.career', array['top.career_growth'], null) <> '{"subject": "int.career", "topics": ["top.career_growth"], "purpose": null}'::jsonb then
    raise exception 'FAIL: creator post labels: one author''s limit held another back';
  end if;
  raise notice 'PASS: creator post labels: clearing works; unchanged answers are not recorded; every change is recorded with ids and the record is append-only; 10 changes a day per post and 30 an hour per author';
end $$;

-- ===========================================================================
-- 7. Discover For you with every classification switch off: a post whose only subject is a creator subject is ranked;
--    nothing while goal_discover is off; a founder rejection removes it and stands.
select pg_temp.switch('focus_areas', true);
select pg_temp.switch('goal_discover', true);
select pg_temp.switch('content_classification', false);
do $$
declare
  f jsonb := pg_temp.feed('0003');
  it jsonb := pg_temp.item(f, '0d01');
  lab bigint;
begin
  if f ->> 'mode' <> 'ranked' or it is null or (it ->> 'tier')::integer <> 1 or it ->> 'topic' is not null or it ->> 'topic_label' <> 'Career' then
    raise exception 'FAIL: creator post labels: a creator-subject post is not ranked for a matching member with classification off: %', f;
  end if;
  -- D7 (20270118100000): a post with no topic and no subject is eligible as exploration only, explained without a topic.
  if (pg_temp.item(f, '0d02') ->> 'tier')::integer is distinct from 2 or pg_temp.item(f, '0d02') ->> 'source' <> 'explore'
     or pg_temp.item(f, '0d02') ->> 'topic_label' is not null
     or pg_temp.item(f, '0d02') ->> 'reason' not in ('Something new to explore', 'New creator on Splitpost') then
    raise exception 'FAIL: creator post labels: a post with no topic and no subject is not exploration in For you: %', pg_temp.item(f, '0d02');
  end if;
  -- The AI label on 0a01 stays behind the classification switch: 0a01 is M's match through C's own labels only.
  if exists (select 1 from discover.post_labels(array[pg_temp.u('0a01')], taxonomy.active_version()) l where l.node_id = 'top.interviews') then
    raise exception 'FAIL: creator post labels: an AI label was read with classification off';
  end if;
  -- goal_discover off: the ranking reads no creator labels. The subject reader follows creator_profiles (D7,
  -- 20270118100000): it answers with goal_discover off and nothing while creator_profiles is off.
  perform pg_temp.switch('goal_discover', false);
  if exists (select 1 from discover.post_labels(array[pg_temp.u('0d01'), pg_temp.u('0a01')], taxonomy.active_version()))
     or not exists (select 1 from discover.creator_subjects(array[pg_temp.u('0d01')], taxonomy.active_version())) then
    raise exception 'FAIL: creator post labels: the ranking read creator labels while goal_discover is off, or the subject reader did not follow creator_profiles';
  end if;
  perform pg_temp.switch('creator_profiles', false);
  if exists (select 1 from discover.creator_subjects(array[pg_temp.u('0d01')], taxonomy.active_version())) then
    raise exception 'FAIL: creator post labels: creator subjects read while creator_profiles is off';
  end if;
  perform pg_temp.switch('creator_profiles', true);
  perform pg_temp.switch('goal_discover', true);
  -- The founder rejects X's subject through the existing correction path.
  lab := (select x.id from intel.post_labels x where x.post_id = pg_temp.u('0d01') and x.source = 'creator' and x.facet = 'interest');
  perform pg_temp.call_as('0001', format('select to_jsonb(1) from (select public.app_founder_classification_decide(%s, ''reject'', ''test'')) x', lab));
  if (select review_state from intel.post_labels where id = lab) <> 'rejected'
     or exists (select 1 from discover.creator_subjects(array[pg_temp.u('0d01')], taxonomy.active_version())) then
    raise exception 'FAIL: creator post labels: the founder''s rejection did not remove the subject from Discover';
  end if;
  if pg_temp.err(pg_temp.set('0006', '0d01', 'int.career', null, null)) !~ 'label_rejected' then
    raise exception 'FAIL: creator post labels: a rejected label was added back';
  end if;
  raise notice 'PASS: creator post labels: For you ranks a post whose only subject is its creator''s (no legacy topic) with every classification switch off, and a post with neither as exploration (D7); the ranking reads no creator label while goal_discover is off, subjects follow creator_profiles; AI labels keep their gate; the founder''s rejection removes it and stands';
end $$;

-- ===========================================================================
-- 8. Privacy and money: no member record, point, loyalty or reward changed; ad categories unchanged.
do $$
begin
  if pg_temp.member_state() <> (select v from snap where k = 'state') then
    raise exception 'FAIL: creator post labels: a member record, points, loyalty or rewards changed: % -> %', (select v from snap where k = 'state'), pg_temp.member_state();
  end if;
  if (select md5(coalesce((select string_agg(to_jsonb(c)::text, ',' order by to_jsonb(c)::text) from ads.categories c), '') || coalesce((select string_agg(to_jsonb(t)::text, ',' order by t.slug) from social.topics t), ''))) <> (select v from snap where k = 'ad_categories') then
    raise exception 'FAIL: creator post labels: ad categories changed';
  end if;
  -- A label of a high-sensitivity subject describes the post only: nothing about the author or any viewer is stored.
  perform pg_temp.post('0a09', '0002', null);
  perform pg_temp.set('0002', '0a09', 'int.faith', null, null);
  if pg_temp.member_state() <> (select v from snap where k = 'state') then
    raise exception 'FAIL: creator post labels: a sensitive subject reached a member record';
  end if;
  raise notice 'PASS: creator post labels: no member focus, aspiration, preference, consent, Discover setting, creator declaration, point, loyalty award, ledger or reading record changed; ad categories unchanged';
end $$;

-- ===========================================================================
-- 9. D4.
do $$
declare
  roles text := (select string_agg(version || ':' || role, ',' order by role) from sim.loyalty_config_roles);
begin
  -- Once 20270118000000 is applied, reading-v3 (founder decision D1) is in force in its place (690_reading_v3.sql).
  if (select rule_version || '|' || updated_by from sim.reading_settings where id) not in ('reading-v1|migration:20270117000000', 'reading-v3|migration:20270118000000')
     or not (select approved from sim.reading_rules where version = 'reading-v1')
     or (select approved from sim.reading_rules where version = 'reading-v0')
     or (sim.reading_rules_current()).version <> (select rule_version from sim.reading_settings where id) then
    raise exception 'FAIL: D4: reading-v1 is not the approved version in force';
  end if;
  if not (select approved from sim.loyalty_configs where version = 'loyalty-eb2-a')
     or (select approved from sim.loyalty_configs where version = 'loyalty-eb2')
     or (select config_version from sim.loyalty_settings where id) = 'loyalty-eb2-a'
     or exists (select 1 from sim.loyalty_config_roles where version = 'loyalty-eb2-a') then
    raise exception 'FAIL: D4: loyalty-eb2-a is not approved, or is in force or designated';
  end if;
  if exists (select 1 from sim.loyalty_emergency e where to_jsonb(e) ->> 'thresholds_approved' = 'true') then
    raise exception 'FAIL: D4: the emergency thresholds were approved';
  end if;
  -- The founder's audited step works: the candidate guard does not concern loyalty-eb2-a.
  perform ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'D4 test: the founder puts the approved EB2 copy in force');
  if (select config_version from sim.loyalty_settings where id) <> 'loyalty-eb2-a'
     or not exists (select 1 from sim.loyalty_control_events c where c.value #>> '{}' = 'loyalty-eb2-a' and c.actor = 'founder')
     or (select string_agg(version || ':' || role, ',' order by role) from sim.loyalty_config_roles) is distinct from roles then
    raise exception 'FAIL: D4: the founder''s command did not put loyalty-eb2-a in force, or changed the roles';
  end if;
  -- The designated candidate still needs its phrase.
  begin
    perform ops.set_loyalty_config('loyalty-eb2', 'founder', 'D4 test: the candidate without its phrase');
    raise exception 'FAIL: D4: the staging candidate went in force without its phrase';
  exception when others then
    if sqlerrm !~ 'confirmation_required' then raise; end if;
  end;
  raise notice 'PASS: D4: reading-v1 (approved) in force; loyalty-eb2-a approved, not in force and not designated; emergency thresholds not approved; the founder''s ops.set_loyalty_config(''loyalty-eb2-a'', ''founder'', ...) puts it in force, roles unchanged; the candidate still needs its phrase';
end $$;

rollback;
