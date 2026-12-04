-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 stream A, migration
-- 20270104100000: the private member focus store, behind the focus_areas
-- switch (created off). One transaction, rolled back at the end.
--
-- Proves: while the switch is off members read nothing and can't store
-- anything, but can always remove, withdraw, clear and pause; setting intents
-- is superseded by app_set_member_introduction (20270116000000: always
-- refused, recorded answers kept); focus areas are active taxonomy ids of the
-- right kind only; priorities
-- never exclude; a high-tier dimension needs a recorded consent (wording
-- version and time) and withdrawing it deletes its selections; every
-- function is own data only and nothing is reachable directly, not even by
-- the service key; removals and pauses reach the deletion register as the
-- member id only, and the recovery function clears them again after a
-- restore; account deletion cascades; the setters are rate limited.
--
--   F = ...05050001 founder   A = 0002   B = 0003   C = 0004 (deleted account)
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000505' || n)::uuid $$;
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
-- The member's selections as "id:priority" text, sorted.
create function pg_temp.sel(p_view jsonb) returns text language sql as $$
  select coalesce(string_agg((x ->> 'id') || ':' || (x ->> 'priority'), ',' order by x ->> 'id'), '') from jsonb_array_elements(p_view -> 'selections') x;
$$;
create function pg_temp.reg(p_who text) returns integer language sql as $$
  select count(*)::integer from ops.deletion_register where kind = 'focus_areas' and target_id = pg_temp.u(p_who) and event = 'changed';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'focus-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003', '0004']) n;
reset role;
update public.profiles p set username = 'focus_' || n, display_name = 'Focus ' || n from unnest(array['0001', '0002', '0003', '0004']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'focus-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'focus-test') from unnest(array['0002', '0003', '0004']) n;

\o
-- ===========================================================================
-- 1. The switch is off: nothing read, nothing stored; taking away always works.
do $$
declare
  v jsonb;
  f text;
begin
  if (select enabled from ops.feature_switches where feature = 'focus_areas') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature = 'focus_areas') then
    raise exception 'FAIL: focus store: the focus_areas switch is not created off';
  end if;
  v := pg_temp.call('0002', 'select public.app_my_focus()');
  if (v ->> 'available')::boolean or v -> 'selections' <> '[]' or v -> 'intents' <> '[]' or v -> 'consents' <> '[]' then
    raise exception 'FAIL: focus store: the read is not empty while the switch is off: %', v;
  end if;
  foreach f in array array['select public.app_set_focus_areas(''[]'')',
                           'select public.app_grant_focus_consent(''dim.relationships'', ''focus-consent-v1'')'] loop
    if coalesce(pg_temp.call_err('0002', f), '') !~ 'focus_unavailable' then
      raise exception 'FAIL: focus store: % was not refused while the switch is off', f;
    end if;
  end loop;
  -- The intents answer is superseded by app_set_member_introduction (20270116000000): refused whatever the switch.
  if coalesce(pg_temp.call_err('0002', 'select public.app_set_focus_intents(array[''itn.learn_grow''])'), '') !~ 'superseded' then
    raise exception 'FAIL: focus store: setting intents was not refused as superseded while the switch is off';
  end if;
  foreach f in array array['select public.app_remove_focus_area(''dim.career'')', 'select public.app_withdraw_focus_consent(''dim.health'')',
                           'select public.app_clear_my_focus()', 'select public.app_set_focus_paused(false)'] loop
    if pg_temp.call_err('0002', f) is not null then
      raise exception 'FAIL: focus store: % does not work while the switch is off', f;
    end if;
  end loop;
  -- Switch on, but no active taxonomy: still nothing can be stored.
  update ops.feature_switches set enabled = true where feature = 'focus_areas';
  if coalesce(pg_temp.call_err('0002', 'select public.app_set_focus_intents(array[''itn.learn_grow''])'), '') !~ 'superseded'
     or coalesce(pg_temp.call_err('0002', 'select public.app_set_focus_areas(''[]'')'), '') !~ 'focus_unavailable'
     or exists (select 1 from focus.member_intents where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: focus store: something was stored without an active taxonomy';
  end if;
  raise notice 'PASS: focus store: focus_areas is created off; while it is off the read is empty and setting focus areas or consent is refused (setting intents is always refused as superseded), while removing, withdrawing, clearing and pausing still work; without an active taxonomy nothing is stored';
end $$;

-- The taxonomy the members choose from (as the founder would load it).
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "focus-test",
  "nodes": [
    {"id": "dim.relationships", "kind": "dimension", "label": "Relationships", "sensitivity": "high"},
    {"id": "dim.career", "kind": "dimension", "label": "Career", "sensitivity": "elevated"},
    {"id": "dim.lifestyle", "kind": "dimension", "label": "Lifestyle"},
    {"id": "dom.relationships.marriage", "kind": "domain", "parent": "dim.relationships", "label": "Marriage", "sensitivity": "high"},
    {"id": "dom.career.growth", "kind": "domain", "parent": "dim.career", "label": "Growth", "sensitivity": "elevated"},
    {"id": "dom.career.old", "kind": "domain", "parent": "dim.career", "label": "Old", "status": "deprecated", "merged_into": "dom.career.growth"},
    {"id": "goal.relationships.marriage.communicate", "kind": "focus_area", "parent": "dom.relationships.marriage", "label": "Communicate better", "sensitivity": "elevated"},
    {"id": "goal.career.growth.promoted", "kind": "focus_area", "parent": "dom.career.growth", "label": "Get promoted", "member_label": "Take on a bigger role"},
    {"id": "goal.career.growth.switch", "kind": "focus_area", "parent": "dom.career.growth", "label": "Change careers"},
    {"id": "prb.conflict", "kind": "problem", "label": "Conflict", "sensitivity": "high"},
    {"id": "int.food", "kind": "interest", "label": "Food", "legacy_slug": "food"},
    {"id": "top.cooking", "kind": "topic", "parent": "int.food", "label": "Cooking"},
    {"id": "itn.learn_grow", "kind": "intent", "label": "Learn and grow", "sort_order": 10},
    {"id": "itn.connect_explore", "kind": "intent", "label": "Connect and explore", "sort_order": 20},
    {"id": "itn.create_share", "kind": "intent", "label": "Create and share", "sort_order": 30},
    {"id": "itn.retired", "kind": "intent", "label": "Retired", "status": "deprecated"}
  ]}$j$, 'test', 'focus test taxonomy'), 'test', 'focus test taxonomy');

-- ===========================================================================
-- 2. Intents: superseded by app_set_member_introduction (20270116000000). Answers an older app recorded are kept
--    and read with their labels; setting them is always refused (superseded) and writes nothing; removing one still
--    reaches the deletion register.
do $$
declare
  v jsonb;
  f text;
  acts bigint := (select count(*) from social.content_actions where member_id = pg_temp.u('0002'));
begin
  -- As an older app recorded them.
  insert into focus.member_intents (member_id, intent_id) values (pg_temp.u('0002'), 'itn.create_share'), (pg_temp.u('0002'), 'itn.learn_grow');
  foreach f in array array['select public.app_set_focus_intents(array[''itn.create_share'', ''itn.learn_grow''])',
                           'select public.app_set_focus_intents(array[''itn.connect_explore''])', 'select public.app_set_focus_intents(array[]::text[])',
                           'select public.app_set_focus_intents(array[''itn.retired''])', 'select public.app_set_focus_intents(array[''dim.career''])',
                           'select public.app_set_focus_intents(array[''creator''])'] loop
    if coalesce(pg_temp.call_err('0002', f), '') !~ 'superseded' then
      raise exception 'FAIL: focus store: % was not refused as superseded', f;
    end if;
  end loop;
  v := pg_temp.call('0002', 'select public.app_my_focus()');
  if not (v ->> 'available')::boolean or (select string_agg(x ->> 'id', ',') from jsonb_array_elements(v -> 'intents') x) <> 'itn.learn_grow,itn.create_share'
     or (v -> 'intents' -> 0 ->> 'label') <> 'Learn and grow'
     or (select count(*) from social.content_actions where member_id = pg_temp.u('0002')) <> acts then
    raise exception 'FAIL: focus store: a superseded call changed the recorded intents, or they are not read as recorded: %', v;
  end if;
  delete from focus.member_intents where member_id = pg_temp.u('0002') and intent_id = 'itn.create_share';
  if pg_temp.reg('0002') <> 1 then
    raise exception 'FAIL: focus store: removing a recorded intent was not registered';
  end if;
  raise notice 'PASS: focus store: setting intents is superseded (always refused, writes nothing, whatever the answers); intents recorded earlier are kept and read with their labels; removing one reaches the deletion register';
end $$;

-- ===========================================================================
-- 3. Focus areas: right kinds only, priorities never exclude, consent for a high-tier dimension.
do $$
declare
  v jsonb;
  r text;
begin
  v := pg_temp.call('0002', $q$select public.app_set_focus_areas('[{"id": "dim.career"}, {"id": "goal.career.growth.promoted", "priority": true},
                                                                    {"id": "goal.career.growth.switch", "priority": true}, {"id": "dim.lifestyle", "priority": null}]')$q$);
  if pg_temp.sel(v) <> 'dim.career:false,dim.lifestyle:false,goal.career.growth.promoted:true,goal.career.growth.switch:true'
     or not exists (select 1 from jsonb_array_elements(v -> 'selections') x where x ->> 'id' = 'goal.career.growth.promoted'
                    and x ->> 'label' = 'Take on a bigger role' and x ->> 'dimension' = 'dim.career' and x ->> 'kind' = 'focus_area') then
    raise exception 'FAIL: focus store: focus areas with two priorities were not stored: %', v;
  end if;
  for r in select unnest(array[
      $q$select public.app_set_focus_areas('[{"id": "top.cooking"}]')$q$,
      $q$select public.app_set_focus_areas('[{"id": "prb.conflict"}]')$q$,
      $q$select public.app_set_focus_areas('[{"id": "itn.learn_grow"}]')$q$,
      $q$select public.app_set_focus_areas('[{"id": "dom.career.old"}]')$q$,
      $q$select public.app_set_focus_areas('[{"id": "dim.nowhere"}]')$q$,
      $q$select public.app_set_focus_areas('[{"id": "dim.career"}, {"id": "dim.career"}]')$q$,
      $q$select public.app_set_focus_areas('[{"id": "dim.career", "priority": "yes"}]')$q$,
      $q$select public.app_set_focus_areas('{"id": "dim.career"}')$q$,
      $q$select public.app_set_focus_areas('["dim.career"]')$q$,
      $q$select public.app_set_focus_areas((select jsonb_agg(jsonb_build_object('id', 'dim.career')) from generate_series(1, 101)))$q$]) loop
    if coalesce(pg_temp.call_err('0002', r), '') !~ 'invalid_focus' then
      raise exception 'FAIL: focus store: % was accepted', r;
    end if;
  end loop;
  -- A high-tier dimension: refused without consent, naming the dimension.
  r := pg_temp.call_err('0002', $q$select public.app_set_focus_areas('[{"id": "dim.career"}, {"id": "goal.relationships.marriage.communicate"}]')$q$);
  if coalesce(r, '') !~ 'consent_required: dim\.relationships' then
    raise exception 'FAIL: focus store: a relationships focus area was stored without consent (%)', r;
  end if;
  if pg_temp.sel(pg_temp.call('0002', 'select public.app_my_focus()')) <> 'dim.career:false,dim.lifestyle:false,goal.career.growth.promoted:true,goal.career.growth.switch:true' then
    raise exception 'FAIL: focus store: a refused set changed the stored focus areas';
  end if;
  if coalesce(pg_temp.call_err('0002', $q$select public.app_grant_focus_consent('dim.relationships', 'Consent v1')$q$), '') !~ 'invalid_focus'
     or coalesce(pg_temp.call_err('0002', $q$select public.app_grant_focus_consent('dom.relationships.marriage', 'focus-consent-v1')$q$), '') !~ 'invalid_focus' then
    raise exception 'FAIL: focus store: a malformed consent wording id, or a consent to a domain, was accepted';
  end if;
  v := pg_temp.call('0002', $q$select public.app_grant_focus_consent('dim.relationships', 'focus-consent-relationships-v1')$q$);
  if jsonb_array_length(v -> 'consents') <> 1 or v -> 'consents' -> 0 ->> 'consent_text_id' <> 'focus-consent-relationships-v1'
     or v -> 'consents' -> 0 ->> 'granted_at' is null or v -> 'consents' -> 0 ->> 'ended_at' is not null then
    raise exception 'FAIL: focus store: the consent was not recorded with its wording and time: %', v;
  end if;
  v := pg_temp.call('0002', $q$select public.app_set_focus_areas('[{"id": "dim.career", "priority": true}, {"id": "goal.relationships.marriage.communicate", "priority": true}, {"id": "dom.relationships.marriage"}]')$q$);
  if pg_temp.sel(v) <> 'dim.career:true,dom.relationships.marriage:false,goal.relationships.marriage.communicate:true' then
    raise exception 'FAIL: focus store: the consented set did not replace the earlier one: %', pg_temp.sel(v);
  end if;
  raise notice 'PASS: focus store: focus areas are active dimensions, domains or focus areas only (topics, problems, intents, deprecated, unknown, duplicate, malformed and more than 100 refused, changing nothing); any number may be priorities; a high-tier dimension is refused (consent_required) until a consent with a wording version is recorded; a set replaces the whole list';
end $$;

-- ===========================================================================
-- 4. Owner only; nothing reachable directly, not even by the service key.
do $$
declare
  f text;
begin
  if pg_temp.sel(pg_temp.call('0003', 'select public.app_my_focus()')) <> '' or jsonb_array_length(pg_temp.call('0003', 'select public.app_my_focus()') -> 'consents') <> 0 then
    raise exception 'FAIL: focus store: another member reads A''s focus areas';
  end if;
  perform pg_temp.call('0003', $q$select public.app_remove_focus_area('dim.career')$q$);
  perform pg_temp.call('0003', $q$select public.app_withdraw_focus_consent('dim.relationships')$q$);
  if (select count(*) from focus.member_selections where member_id = pg_temp.u('0002')) <> 3
     or (select count(*) from focus.member_consents where member_id = pg_temp.u('0002') and ended_at is null) <> 1 then
    raise exception 'FAIL: focus store: another member removed A''s focus area or consent';
  end if;
  if coalesce(pg_temp.call_err('0002', 'select count(*)::text::jsonb from focus.member_selections'), '') !~ 'permission denied'
     or has_schema_privilege('service_role', 'focus', 'USAGE') or has_schema_privilege('authenticated', 'focus', 'USAGE')
     or has_schema_privilege('anon', 'focus', 'USAGE')
     or has_table_privilege('service_role', 'focus.member_selections', 'SELECT') then
    raise exception 'FAIL: focus store: the tables are reachable directly';
  end if;
  foreach f in array array['public.app_my_focus()', 'public.app_set_focus_intents(text[])', 'public.app_set_focus_areas(jsonb)',
                           'public.app_remove_focus_area(text)', 'public.app_grant_focus_consent(text, text)', 'public.app_withdraw_focus_consent(text)',
                           'public.app_clear_my_focus()', 'public.app_set_focus_paused(boolean)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') then
      raise exception 'FAIL: focus store: visitors can call %', f;
    end if;
  end loop;
  raise notice 'PASS: focus store: another member reads nothing of A''s and can''t remove A''s focus areas or consent; members and the service key can''t reach the schema; visitors call nothing';
end $$;

-- ===========================================================================
-- 5. Removing, re-consenting, withdrawing, pausing, clearing: all reach the deletion register (member id only).
do $$
declare
  v jsonb;
  n integer := pg_temp.reg('0002');
begin
  v := pg_temp.call('0002', $q$select public.app_remove_focus_area('dom.relationships.marriage')$q$);
  if pg_temp.sel(v) <> 'dim.career:true,goal.relationships.marriage.communicate:true' or pg_temp.reg('0002') <> n + 1 then
    raise exception 'FAIL: focus store: removing one did not delete it at once, registered';
  end if;
  if exists (select 1 from ops.deletion_register r where r.kind = 'focus_areas'
             and (r.target_id <> all (array[pg_temp.u('0002'), pg_temp.u('0003'), pg_temp.u('0004')]) or r.event <> 'changed')) then
    raise exception 'FAIL: focus store: a register row names something other than the member';
  end if;
  -- Consent to newer wording supersedes, keeping the earlier record.
  v := pg_temp.call('0002', $q$select public.app_grant_focus_consent('dim.relationships', 'focus-consent-relationships-v2')$q$);
  if jsonb_array_length(v -> 'consents') <> 2 or v -> 'consents' -> 0 ->> 'ended_reason' <> 'superseded'
     or v -> 'consents' -> 1 ->> 'consent_text_id' <> 'focus-consent-relationships-v2' or v -> 'consents' -> 1 ->> 'ended_at' is not null
     or pg_temp.sel(v) <> 'dim.career:true,goal.relationships.marriage.communicate:true' then
    raise exception 'FAIL: focus store: consenting to newer wording did not supersede the earlier record: %', v;
  end if;
  v := pg_temp.call('0002', $q$select public.app_grant_focus_consent('dim.relationships', 'focus-consent-relationships-v2')$q$);
  if jsonb_array_length(v -> 'consents') <> 2 then
    raise exception 'FAIL: focus store: consenting again to the same wording added a record';
  end if;
  -- Withdrawing deletes that dimension's selections in the same transaction.
  v := pg_temp.call('0002', $q$select public.app_withdraw_focus_consent('dim.relationships')$q$);
  if pg_temp.sel(v) <> 'dim.career:true' or v -> 'consents' -> 1 ->> 'ended_reason' <> 'withdrawn' or pg_temp.reg('0002') <> n + 2 then
    raise exception 'FAIL: focus store: withdrawing did not end the consent and delete its focus areas, registered: %', v;
  end if;
  if coalesce(pg_temp.call_err('0002', $q$select public.app_set_focus_areas('[{"id": "goal.relationships.marriage.communicate"}]')$q$), '') !~ 'consent_required' then
    raise exception 'FAIL: focus store: a relationships focus area was stored after the consent was withdrawn';
  end if;
  -- Pausing is stored and registered; resuming is not a removal.
  v := pg_temp.call('0002', 'select public.app_set_focus_paused(true)');
  if not (v ->> 'personalisation_paused')::boolean or pg_temp.reg('0002') <> n + 3 or pg_temp.sel(v) <> 'dim.career:true' then
    raise exception 'FAIL: focus store: pausing was not stored and registered, or deleted something';
  end if;
  perform pg_temp.call('0002', 'select public.app_set_focus_paused(true)');
  v := pg_temp.call('0002', 'select public.app_set_focus_paused(false)');
  if (v ->> 'personalisation_paused')::boolean or pg_temp.reg('0002') <> n + 3 then
    raise exception 'FAIL: focus store: resuming (or pausing twice) was registered';
  end if;
  if coalesce(pg_temp.call_err('0002', 'select public.app_set_focus_paused(null)'), '') !~ 'invalid_focus' then
    raise exception 'FAIL: focus store: a null pause was accepted';
  end if;
  -- Clear all.
  insert into focus.member_intents (member_id, intent_id) values (pg_temp.u('0002'), 'itn.connect_explore') on conflict do nothing;  -- recorded earlier
  perform pg_temp.call('0002', 'select public.app_set_focus_paused(true)');
  v := pg_temp.call('0002', 'select public.app_clear_my_focus()');
  if pg_temp.sel(v) <> '' or v -> 'intents' <> '[]' or v -> 'consents' <> '[]' or (v ->> 'personalisation_paused')::boolean
     or exists (select 1 from focus.member_intents where member_id = pg_temp.u('0002')) or exists (select 1 from focus.member_selections where member_id = pg_temp.u('0002'))
     or exists (select 1 from focus.member_consents where member_id = pg_temp.u('0002')) or exists (select 1 from focus.member_settings where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: focus store: clearing left something: %', v;
  end if;
  raise notice 'PASS: focus store: removing one deletes it at once; newer consent wording supersedes the earlier record (kept), the same wording adds nothing; withdrawing ends the consent and deletes that dimension''s focus areas, and the dimension then needs consent again; pausing is stored, resuming deletes nothing; clearing deletes intents, focus areas, consent records and the pause; each removal and pause reaches the deletion register as the member id only';
end $$;

-- ===========================================================================
-- 6. After a restore: the recovery function clears registered members again; account deletion cascades.
do $$
declare
  t0 timestamptz := clock_timestamp();
  ev jsonb;
  r jsonb;
begin
  -- B and C have answers; B removes one after the "backup" at t0. C changed nothing since.
  insert into focus.member_intents (member_id, intent_id) values (pg_temp.u('0003'), 'itn.learn_grow');  -- recorded earlier
  perform pg_temp.call('0003', $q$select public.app_set_focus_areas('[{"id": "dim.career"}, {"id": "dim.lifestyle"}]')$q$);
  perform pg_temp.call('0004', $q$select public.app_set_focus_areas('[{"id": "dim.lifestyle"}]')$q$);
  perform pg_temp.call('0003', $q$select public.app_remove_focus_area('dim.lifestyle')$q$);
  -- The logged lines, as scripts/db/recovery/deletion-log-to-events.mjs writes them (only the "backup" restores dim.lifestyle).
  ev := (select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'target_id', r.target_id, 'change', r.event, 'occurred_at', r.occurred_at))
         from ops.deletion_register r where r.kind = 'focus_areas');
  insert into focus.member_selections (member_id, node_id, kind, dimension_id) values (pg_temp.u('0003'), 'dim.lifestyle', 'dimension', 'dim.lifestyle');
  r := ops.reapply_focus_deletions(ev, t0 - interval '1 second');
  if exists (select 1 from focus.member_selections where member_id = pg_temp.u('0003')) or exists (select 1 from focus.member_intents where member_id = pg_temp.u('0003'))
     or not (select personalisation_paused from focus.member_settings where member_id = pg_temp.u('0003'))
     or not exists (select 1 from focus.member_selections where member_id = pg_temp.u('0004')) then
    raise exception 'FAIL: focus store: the recovery did not clear and pause exactly the registered members (%)', r;
  end if;
  -- Events before the backup are skipped; the existing recovery skips focus events.
  perform pg_temp.call('0003', $q$select public.app_set_focus_areas('[{"id": "dim.career"}]')$q$);
  r := ops.reapply_focus_deletions(ev, now() + interval '1 hour');
  if not exists (select 1 from focus.member_selections where member_id = pg_temp.u('0003')) then
    raise exception 'FAIL: focus store: the recovery applied events from before the backup';
  end if;
  r := ops.reapply_deletions(ev, t0 - interval '1 second');
  if (r ->> 'skipped')::int <> jsonb_array_length(ev) or (r ->> 'accounts_deleted')::int <> 0 then
    raise exception 'FAIL: focus store: ops.reapply_deletions did not skip the focus events: %', r;
  end if;
  if has_function_privilege('service_role', 'ops.reapply_focus_deletions(jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('authenticated', 'ops.reapply_focus_deletions(jsonb, timestamptz)', 'EXECUTE') then
    raise exception 'FAIL: focus store: the recovery function is callable by members or the service key';
  end if;
  -- Account deletion cascades.
  insert into focus.member_intents (member_id, intent_id) values (pg_temp.u('0004'), 'itn.learn_grow');  -- recorded earlier
  perform pg_temp.call('0004', 'select public.app_set_focus_paused(true)');
  delete from auth.users where id = pg_temp.u('0004');
  if exists (select 1 from focus.member_selections where member_id = pg_temp.u('0004')) or exists (select 1 from focus.member_intents where member_id = pg_temp.u('0004'))
     or exists (select 1 from focus.member_settings where member_id = pg_temp.u('0004')) or exists (select 1 from focus.member_consents where member_id = pg_temp.u('0004'))
     or not exists (select 1 from ops.deletion_register where kind = 'account' and target_id = pg_temp.u('0004')) then
    raise exception 'FAIL: focus store: account deletion left focus data';
  end if;
  raise notice 'PASS: focus store: after a restore, ops.reapply_focus_deletions clears and pauses exactly the members registered after the backup (earlier events skipped; ops.reapply_deletions skips focus events; neither members nor the service key can call it); deleting an account deletes all its focus data';
end $$;

-- ===========================================================================
-- 7. Rate limit, then the switch turned off again.
do $$
declare
  v jsonb;
begin
  insert into social.content_actions (member_id, action) select pg_temp.u('0003'), 'focus_setting' from generate_series(1, 60);
  if coalesce(pg_temp.call_err('0003', $q$select public.app_set_focus_areas('[{"id": "dim.lifestyle"}]')$q$), '') !~ 'rate_limited'
     or coalesce(pg_temp.call_err('0003', 'select public.app_set_focus_intents(array[''itn.create_share''])'), '') !~ 'superseded' then
    raise exception 'FAIL: focus store: setting focus areas is not rate limited, or setting intents is not refused as superseded';
  end if;
  if pg_temp.call_err('0003', $q$select public.app_remove_focus_area('dim.career')$q$) is not null then
    raise exception 'FAIL: focus store: removing was rate limited';
  end if;
  perform pg_temp.call('0002', $q$select public.app_set_focus_areas('[{"id": "dim.career"}]')$q$);
  update ops.feature_switches set enabled = false where feature = 'focus_areas';
  v := pg_temp.call('0002', 'select public.app_my_focus()');
  if (v ->> 'available')::boolean or v -> 'selections' <> '[]' then
    raise exception 'FAIL: focus store: stored focus areas are read while the switch is off';
  end if;
  perform pg_temp.call('0002', 'select public.app_clear_my_focus()');
  if exists (select 1 from focus.member_selections where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: focus store: clearing did not work while the switch is off';
  end if;
  raise notice 'PASS: focus store: setting is limited to 60 changes an hour (removing is not); with the switch off again stored answers are not read, and clearing still works';
end $$;

rollback;

do $$
begin
  if exists (select 1 from focus.member_selections) or exists (select 1 from focus.member_intents) or exists (select 1 from taxonomy.versions)
     or (select enabled from ops.feature_switches where feature = 'focus_areas') then
    raise exception 'FAIL: focus store: the test left something behind';
  end if;
end $$;
