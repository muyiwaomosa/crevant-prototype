-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 stream A, migration
-- 20270104200000: the creator profile store (CR-03 to CR-06), behind the
-- creator_profiles switch (created off). One transaction, rolled back.
--
-- Proves: while the switch is off nothing is read or stored (clearing still
-- works); sections are active taxonomy ids of the right kind; background is
-- always self-declared and can never be marked verified; faith and values,
-- or personal experience in a sensitive subject, needs a consent wording id;
-- the description is one paragraph of plain text, at most 200 characters
-- (20270108000000), that can't claim verification; everything is private
-- until the creator shows it; only subjects and purposes can be shown
-- (outcomes, the description and background stay private for now, and
-- sharing intents are never shown: 20270108000000), and others see only what
-- was shown, and nothing of a member who
-- isn't visible to them; clearing and account deletion remove it all and
-- leave social.creator_topics alone; the setter is rate limited.
--
--   A = ...05100002 creator   B = 0003 viewer   C = 0004 (blocks B)
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000510' || n)::uuid $$;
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
  return r;
end;
$$;
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select coalesce(string_agg(x ->> 'id', ',' order by x ->> 'id'), '') from jsonb_array_elements(p) x;
$$;
create function pg_temp.set(p_who text, p_json text) returns jsonb language sql as $$
  select pg_temp.call(p_who, 'select public.app_set_creator_profile(' || quote_literal(p_json) || '::jsonb)');
$$;
create function pg_temp.set_err(p_who text, p_json text) returns text language sql as $$
  select coalesce(pg_temp.call_err(p_who, 'select public.app_set_creator_profile(' || quote_literal(p_json) || '::jsonb)'), '');
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'creator-' || n || '@example.test', now(), '{}' from unnest(array['0002', '0003', '0004']) n;
reset role;
update public.profiles p set username = 'creator_' || n, display_name = 'Creator ' || n from unnest(array['0002', '0003', '0004']) n where p.id = pg_temp.u(n);
select ops.grant_member_access(pg_temp.u(n), 'fan', 'creator-test') from unnest(array['0002', '0003', '0004']) n;
insert into social.creator_topics (user_id, topic) values (pg_temp.u('0002'), 'food');

\o
-- ===========================================================================
-- 1. The switch is off.
do $$
declare
  v jsonb;
begin
  if (select enabled from ops.feature_switches where feature = 'creator_profiles') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature = 'creator_profiles') then
    raise exception 'FAIL: creator profile: the creator_profiles switch is not created off';
  end if;
  insert into social.creator_profile_settings (user_id, background_description, subjects_public) values (pg_temp.u('0002'), 'Stored earlier', true);
  v := pg_temp.call('0002', 'select public.app_my_creator_profile()');
  if (v ->> 'available')::boolean or v ->> 'description' is not null then
    raise exception 'FAIL: creator profile: the own read is not empty while the switch is off: %', v;
  end if;
  v := pg_temp.call('0003', format('select public.app_creator_profile(%L)', pg_temp.u('0002')));
  if (v ->> 'available')::boolean or v ->> 'description' is not null then
    raise exception 'FAIL: creator profile: the public read is not empty while the switch is off: %', v;
  end if;
  if pg_temp.set_err('0002', '{"description": "Hello"}') !~ 'creator_profile_unavailable' then
    raise exception 'FAIL: creator profile: a profile was stored while the switch is off';
  end if;
  if pg_temp.call_err('0002', 'select public.app_clear_creator_profile()') is not null then
    raise exception 'FAIL: creator profile: clearing is refused while the switch is off';
  end if;
  if exists (select 1 from social.creator_profile_settings where user_id = pg_temp.u('0002')) then
    raise exception 'FAIL: creator profile: clearing does not work while the switch is off';
  end if;
  update ops.feature_switches set enabled = true where feature = 'creator_profiles';
  if pg_temp.set_err('0002', '{"description": "Hello"}') !~ 'creator_profile_unavailable' then
    raise exception 'FAIL: creator profile: a profile was stored without an active taxonomy';
  end if;
  raise notice 'PASS: creator profile: creator_profiles is created off; while it is off the own and public reads are empty and nothing is stored, while clearing still works; without an active taxonomy nothing is stored';
end $$;

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "creator-test",
  "nodes": [
    {"id": "dim.purpose_faith", "kind": "dimension", "label": "Purpose and faith", "sensitivity": "high"},
    {"id": "int.food", "kind": "interest", "label": "Food", "legacy_slug": "food"},
    {"id": "top.cooking", "kind": "topic", "parent": "int.food", "label": "Cooking"},
    {"id": "int.health", "kind": "interest", "label": "Health", "sensitivity": "elevated"},
    {"id": "int.old", "kind": "interest", "label": "Old", "status": "deprecated", "merged_into": "int.food"},
    {"id": "out.confidence", "kind": "outcome", "label": "Feel more confident", "attributes": {"creator_label": "Help people feel more confident"}},
    {"id": "out.private", "kind": "outcome", "label": "Private outcome", "attributes": {"creator_selectable": false}},
    {"id": "pur.inspire", "kind": "purpose", "label": "Inspire"},
    {"id": "shr.teach", "kind": "sharing_intent", "label": "Teach what I know", "sort_order": 1},
    {"id": "fmt.video", "kind": "format", "label": "Video"},
    {"id": "bkg.professional", "kind": "background_type", "label": "Professional"},
    {"id": "bkg.personal_experience", "kind": "background_type", "label": "Personal experience", "sensitivity": "elevated"},
    {"id": "bkg.faith_values", "kind": "background_type", "label": "Faith and values", "sensitivity": "high"},
    {"id": "bkg.hobbies_creative", "kind": "background_type", "label": "Hobbies and creative"}
  ]}$j$, 'test', 'creator test taxonomy'), 'test', 'creator test taxonomy');

-- ===========================================================================
-- 2. Sections: the right kinds only, replaced section by section.
do $$
declare
  v jsonb;
  r text;
begin
  v := pg_temp.set('0002', '{"purposes": ["shr.teach", "pur.inspire"], "subjects": ["int.food", "top.cooking"], "outcomes": ["out.confidence"]}');
  if not (v ->> 'available')::boolean or pg_temp.ids(v -> 'purposes') <> 'pur.inspire,shr.teach' or pg_temp.ids(v -> 'subjects') <> 'int.food,top.cooking'
     or pg_temp.ids(v -> 'outcomes') <> 'out.confidence' or v -> 'outcomes' -> 0 ->> 'label' <> 'Help people feel more confident'
     or v -> 'visibility' <> '{"purposes": false, "subjects": false, "outcomes": false, "description": false, "always_private": ["outcomes", "description", "background"]}' then
    raise exception 'FAIL: creator profile: the sections were not stored as chosen, all private: %', v;
  end if;
  for r in select unnest(array['{"purposes": ["fmt.video"]}', '{"purposes": ["shr.unknown"]}', '{"subjects": ["dim.purpose_faith"]}',
                               '{"subjects": ["int.old"]}', '{"outcomes": ["out.private"]}', '{"outcomes": ["int.food"]}', '{"purposes": "shr.teach"}',
                               '{"mood": []}', '{}', '[]', '{"visibility": {"purposes": "yes"}}', '{"visibility": {"background": true}}',
                               '{"description": 5}']) loop
    if pg_temp.set_err('0002', r) !~ 'invalid_creator_profile' then
      raise exception 'FAIL: creator profile: % was accepted', r;
    end if;
  end loop;
  if pg_temp.set_err('0002', (select jsonb_build_object('subjects', jsonb_agg('int.food'::text)) from generate_series(1, 201))::text) !~ 'invalid_creator_profile' then
    raise exception 'FAIL: creator profile: more than 200 subjects were accepted';
  end if;
  v := pg_temp.set('0002', '{"subjects": ["top.cooking"]}');
  if pg_temp.ids(v -> 'subjects') <> 'top.cooking' or pg_temp.ids(v -> 'purposes') <> 'pur.inspire,shr.teach' or pg_temp.ids(v -> 'outcomes') <> 'out.confidence' then
    raise exception 'FAIL: creator profile: setting one section changed another: %', v;
  end if;
  if (select count(*) from social.creator_topics where user_id = pg_temp.u('0002')) <> 1 then
    raise exception 'FAIL: creator profile: social.creator_topics was changed';
  end if;
  raise notice 'PASS: creator profile: purposes (sharing intents or purposes), subjects (interests or topics) and outcomes (creator-selectable only, with the creator wording) are stored private; other kinds, deprecated, unknown, malformed and more than 200 refused; a section given replaces only that section; social.creator_topics is untouched';
end $$;

-- ===========================================================================
-- 3. Background: self-declared, never verified, consent where sensitive.
do $$
declare
  v jsonb;
  t0 text;
begin
  if pg_temp.set_err('0002', '{"background": [{"type": "bkg.professional", "subject": "top.cooking", "public": true}]}') !~ 'not_displayable' then
    raise exception 'FAIL: creator profile: a background item was shown';
  end if;
  v := pg_temp.set('0002', '{"background": [{"type": "bkg.professional", "subject": "top.cooking", "public": false}, {"type": "bkg.hobbies_creative"},
                                            {"type": "bkg.personal_experience", "subject": "int.food", "consent_text_id": "ignored-v1"}]}');
  if jsonb_array_length(v -> 'background') <> 3
     or exists (select 1 from jsonb_array_elements(v -> 'background') x where not (x ->> 'self_declared')::boolean or (x ->> 'verified')::boolean)
     or exists (select 1 from social.creator_background where user_id = pg_temp.u('0002') and consent_text_id is not null)
     or exists (select 1 from social.creator_background where user_id = pg_temp.u('0002') and is_public) then
    raise exception 'FAIL: creator profile: background items were not stored self-declared, unverified, private, without needless consent: %', v;
  end if;
  if pg_temp.set_err('0002', '{"background": [{"type": "bkg.faith_values"}]}') !~ 'consent_required: bkg\.faith_values'
     or pg_temp.set_err('0002', '{"background": [{"type": "bkg.personal_experience", "subject": "int.health"}]}') !~ 'consent_required: bkg\.personal_experience'
     or pg_temp.set_err('0002', '{"background": [{"type": "bkg.faith_values", "consent_text_id": "No"}]}') !~ 'consent_required' then
    raise exception 'FAIL: creator profile: faith and values, or personal experience in a sensitive subject, was stored without consent';
  end if;
  for t0 in select unnest(array['{"background": [{"type": "bkg.verified"}]}', '{"background": [{"type": "bkg.professional", "verified": true}]}',
                                '{"background": [{"type": "bkg.professional", "self_declared": false}]}', '{"background": [{"type": "bkg.professional", "subject": "dim.purpose_faith"}]}',
                                '{"background": [{"type": "bkg.professional"}, {"type": "bkg.professional"}]}', '{"background": ["bkg.professional"]}',
                                '{"background": [{"type": "bkg.professional", "public": "yes"}]}']) loop
    if pg_temp.set_err('0002', t0) !~ 'invalid_creator_profile' then
      raise exception 'FAIL: creator profile: % was accepted', t0;
    end if;
  end loop;
  v := pg_temp.set('0002', '{"background": [{"type": "bkg.professional", "subject": "top.cooking"},
                                            {"type": "bkg.faith_values", "consent_text_id": "creator-faith-v1"}]}');
  t0 := (select consented_at::text from social.creator_background where user_id = pg_temp.u('0002') and background_type = 'bkg.faith_values');
  if t0 is null or (select consent_text_id from social.creator_background where user_id = pg_temp.u('0002') and background_type = 'bkg.faith_values') <> 'creator-faith-v1'
     or exists (select 1 from social.creator_background where user_id = pg_temp.u('0002') and background_type = 'bkg.hobbies_creative') then
    raise exception 'FAIL: creator profile: the consented background was not recorded with its wording and time, or the list was not replaced';
  end if;
  -- Nothing can mark a background verified or not self-declared, not even a direct write.
  begin
    update social.creator_background set verified_at = now() where user_id = pg_temp.u('0002');
    raise exception 'FAIL: creator profile: a background was marked verified';
  exception when check_violation then null;
  end;
  begin
    update social.creator_background set self_declared = false where user_id = pg_temp.u('0002');
    raise exception 'FAIL: creator profile: a background was marked not self-declared';
  exception when check_violation then null;
  end;
  begin
    update social.creator_background set is_public = true where user_id = pg_temp.u('0002');
    raise exception 'FAIL: creator profile: a background was made public by a direct write';
  exception when check_violation then null;
  end;
  raise notice 'PASS: creator profile: background items are seed types with an optional subject, always private for now (not_displayable, refused even by a direct write), always self-declared and never verified (refused even by a direct write); faith and values, or personal experience in an elevated or high subject, is refused (consent_required) without a consent wording id and then stores it with the time; consent is not stored where not needed';
end $$;

-- ===========================================================================
-- 4. The description.
do $$
declare
  v jsonb;
  r text;
begin
  v := pg_temp.set('0002', format('{"description": %s}', to_jsonb('  I cook for a big family on a budget.  '::text)));
  if v ->> 'description' <> 'I cook for a big family on a budget.' then
    raise exception 'FAIL: creator profile: the description was not stored trimmed: %', v;
  end if;
  if pg_temp.set_err('0002', format('{"description": %s}', to_jsonb(repeat('a', 201)))) !~ 'description_invalid'
     or pg_temp.set_err('0002', format('{"description": %s}', to_jsonb(E'Line one\nLine two'::text))) !~ 'description_invalid'
     or pg_temp.set_err('0002', '{"description": "A verified nutritionist"}') !~ 'description_claims_verification'
     or pg_temp.set_err('0002', '{"description": "Certified by Splitpost"}') !~ 'description_claims_verification' then
    raise exception 'FAIL: creator profile: an invalid description was accepted';
  end if;
  if pg_temp.set_err('0002', format('{"description": %s}', to_jsonb(repeat('a', 200)))) <> '' then
    raise exception 'FAIL: creator profile: a 200 character description was refused';
  end if;
  v := pg_temp.set('0002', '{"description": "Unverifiable claims aside, I cook."}');
  if v ->> 'description' is null then
    raise exception 'FAIL: creator profile: a word containing verified was refused';
  end if;
  v := pg_temp.set('0002', '{"description": "   "}');
  if v ->> 'description' is not null then
    raise exception 'FAIL: creator profile: a blank description was not cleared';
  end if;
  perform pg_temp.set('0002', '{"description": "I cook for a big family on a budget."}');
  raise notice 'PASS: creator profile: the description is trimmed, one paragraph of plain text up to 200 characters (201 and line breaks refused), can''t claim verification, and blank clears it';
end $$;

-- ===========================================================================
-- 5. What others see.
do $$
declare
  v jsonb;
  q text := format('select public.app_creator_profile(%L)', pg_temp.u('0002'));
begin
  v := pg_temp.call('0003', q);
  if not (v ->> 'available')::boolean or v -> 'purposes' <> '[]' or v -> 'subjects' <> '[]' or v -> 'outcomes' <> '[]' or v ->> 'description' is not null
     or v ? 'visibility' or v -> 'background' <> '[]' then
    raise exception 'FAIL: creator profile: others see more than nothing: %', v;
  end if;
  if pg_temp.set_err('0002', '{"visibility": {"subjects": true, "description": true}}') !~ 'not_displayable'
     or pg_temp.set_err('0002', '{"visibility": {"outcomes": true}}') !~ 'not_displayable' then
    raise exception 'FAIL: creator profile: the description or outcomes were shown';
  end if;
  perform pg_temp.set('0002', '{"visibility": {"subjects": true, "description": false}}');
  v := pg_temp.call('0003', q);
  if pg_temp.ids(v -> 'subjects') <> 'top.cooking' or v ->> 'description' is not null or v -> 'purposes' <> '[]' or v -> 'outcomes' <> '[]' then
    raise exception 'FAIL: creator profile: others do not see exactly the shown subjects: %', v;
  end if;
  perform pg_temp.set('0002', '{"visibility": {"purposes": true, "subjects": false}}');
  v := pg_temp.call('0003', q);
  -- Shown purposes are the content purposes only: sharing intents (intent selections) stay private.
  if pg_temp.ids(v -> 'purposes') <> 'pur.inspire' or v -> 'outcomes' <> '[]' or v -> 'subjects' <> '[]'
     or v ->> 'description' is not null or v -> 'background' <> '[]' then
    raise exception 'FAIL: creator profile: visibility was not changed one section at a time, or an intent selection was shown: %', v;
  end if;
  -- Blocked either way, or hidden under report: nothing.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0002'), pg_temp.u('0004'));
  v := pg_temp.call('0004', q);
  if v -> 'purposes' <> '[]' or v -> 'background' <> '[]' or v ->> 'description' is not null then
    raise exception 'FAIL: creator profile: a blocked member sees the profile';
  end if;
  insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('0002'), now())
  on conflict (user_id) do update set hidden_at = now();
  v := pg_temp.call('0003', q);
  if v -> 'purposes' <> '[]' or v -> 'background' <> '[]' or v ->> 'description' is not null then
    raise exception 'FAIL: creator profile: a profile hidden under report is shown';
  end if;
  update social.profile_details set hidden_at = null where user_id = pg_temp.u('0002');
  -- The creator's own read is never limited, and another member's own read is their own.
  v := pg_temp.call('0002', 'select public.app_my_creator_profile()');
  if pg_temp.ids(v -> 'subjects') <> 'top.cooking' or jsonb_array_length(v -> 'background') <> 2 or v ->> 'description' is null
     or pg_temp.ids(v -> 'purposes') <> 'pur.inspire,shr.teach' then
    raise exception 'FAIL: creator profile: the creator''s own read is limited';
  end if;
  if pg_temp.call('0003', 'select public.app_my_creator_profile()') -> 'purposes' <> '[]' then
    raise exception 'FAIL: creator profile: another member''s own read shows A''s profile';
  end if;
  if coalesce(pg_temp.call_err('0003', 'select count(*)::text::jsonb from social.creator_background'), '') !~ 'permission denied'
     or has_function_privilege('anon', 'public.app_creator_profile(uuid)', 'EXECUTE') then
    raise exception 'FAIL: creator profile: the tables or the public read are reachable directly or by visitors';
  end if;
  raise notice 'PASS: creator profile: others see only the subjects and content purposes the creator showed (never background, the description, outcomes or sharing intents, which cannot be shown: not_displayable), one section at a time; nothing for a blocked member or a profile hidden under report; the creator''s own read is complete; the tables can''t be read directly and visitors call nothing';
end $$;

-- ===========================================================================
-- 6. Rate limit, clearing, account deletion.
do $$
declare
  v jsonb;
begin
  insert into social.content_actions (member_id, action) select pg_temp.u('0003'), 'creator_profile' from generate_series(1, 60);
  if pg_temp.set_err('0003', '{"description": "Hi"}') !~ 'rate_limited' then
    raise exception 'FAIL: creator profile: the setter is not rate limited';
  end if;
  perform pg_temp.set('0004', '{"purposes": ["shr.teach"], "description": "Mine", "background": [{"type": "bkg.professional"}]}');
  v := pg_temp.call('0002', 'select public.app_clear_creator_profile()');
  if v -> 'purposes' <> '[]' or v -> 'background' <> '[]' or v ->> 'description' is not null
     or exists (select 1 from social.creator_purposes where user_id = pg_temp.u('0002')) or exists (select 1 from social.creator_subjects where user_id = pg_temp.u('0002'))
     or exists (select 1 from social.creator_outcomes where user_id = pg_temp.u('0002')) or exists (select 1 from social.creator_background where user_id = pg_temp.u('0002'))
     or exists (select 1 from social.creator_profile_settings where user_id = pg_temp.u('0002'))
     or (select count(*) from social.creator_topics where user_id = pg_temp.u('0002')) <> 1
     or not exists (select 1 from social.creator_purposes where user_id = pg_temp.u('0004')) then
    raise exception 'FAIL: creator profile: clearing did not delete exactly the creator''s own profile';
  end if;
  delete from auth.users where id = pg_temp.u('0004');
  if exists (select 1 from social.creator_purposes where user_id = pg_temp.u('0004')) or exists (select 1 from social.creator_background where user_id = pg_temp.u('0004'))
     or exists (select 1 from social.creator_profile_settings where user_id = pg_temp.u('0004')) then
    raise exception 'FAIL: creator profile: account deletion left a creator profile';
  end if;
  raise notice 'PASS: creator profile: setting is limited to 60 changes an hour; clearing deletes the whole profile (and only the creator''s own), leaving social.creator_topics; deleting an account deletes its profile';
end $$;

rollback;

do $$
begin
  if exists (select 1 from social.creator_background) or exists (select 1 from social.creator_profile_settings) or exists (select 1 from taxonomy.versions)
     or (select enabled from ops.feature_switches where feature = 'creator_profiles') then
    raise exception 'FAIL: creator profile: the test left something behind';
  end if;
end $$;
