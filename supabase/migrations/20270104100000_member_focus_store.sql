-- SP-MVP-EXT-001 stream A, EXT-WP1 (ON-01, ON-02, CR-02): the private member
-- focus store. FOUNDATIONS ONLY, BUILT INACTIVE behind the focus_areas
-- switch, created OFF. No screen asks for any of this yet; the question
-- wording, the consent wording and the privacy notice lines are NOT approved
-- (docs/sp-mvp-ext-001/09-PRIVACY-GOVERNANCE-RISK.md sections 3 to 6 and
-- 15.2; decisions P2, P8, P9, P23). What is built is what any answer needs:
-- private storage, owner-only functions, consent records, deletion.
--
-- Independent of the migrations held from member Production and of the
-- other SP-MVP-EXT-001 streams: new objects in a new schema; it widens the
-- switch list, the content action names and the deletion register's kinds
-- from whatever they are when it runs (so the order of migrations never
-- matters), and changes no existing function.
--
--   1. Switch focus_areas, OFF. Only the founder changes it (recorded).
--   2. Schema focus, PRIVATE: no grants to anon, authenticated or
--      service_role (server code, the advertising, classification and
--      insight paths included, can't read it; only the owner functions
--      below can). Tables, all keyed to the member, all deleted with the
--      account (on delete cascade):
--        member_intents     the answers to "What brings you to Splitpost?"
--                           (taxonomy intent ids, multi-select, CR-02)
--        member_selections  focus areas: taxonomy dimension, domain or focus
--                           area ids, each with an optional priority flag
--                           (priorities rank, never exclude: any number)
--        member_consents    one record per consent to a sensitive dimension:
--                           which dimension, which consent wording version
--                           (an id such as focus-consent-health-v1), when,
--                           and when it ended (withdrawn or superseded)
--        member_settings    personalisation paused or not
--      Ids, never words: a selection is (member, node id, priority). No
--      free text, no change history, only the time of the last change.
--   3. A dimension needs consent when its tier is high (Health, Finances,
--      Purpose & Faith, Relationships in the seed): no selection under it is
--      stored without an active consent, and withdrawing deletes them.
--   4. Deletion register: kind focus_areas, event changed, the member id only
--      (never which item: the register is drained to provider logs). Written
--      in the same transaction whenever a member's answers are removed or
--      personalisation is paused. ops.reapply_focus_deletions (founder, SQL
--      editor, after a restore) clears those members' answers again and
--      pauses their personalisation, so a removed answer never comes back
--      (09 section 4.3). ops.reapply_deletions is unchanged and skips these
--      events; the same events file goes to both.
--   5. Owner-only member functions (own data only, no member id taken):
--        app_my_focus()                         everything stored about the
--                                               member here (also their
--                                               self-service access copy, 09 G5)
--        app_set_focus_intents(text[])          replaces the intent answers
--        app_set_focus_areas(jsonb)             replaces the focus areas
--        app_remove_focus_area(text)            removes one
--        app_grant_focus_consent(text, text)    records a consent
--        app_withdraw_focus_consent(text)       ends it, deletes that dimension's selections
--        app_clear_my_focus()                   deletes everything here
--        app_set_focus_paused(boolean)          pauses or resumes personalisation
--      While the switch is off the read returns nothing and the setters and
--      consent refuse (focus_unavailable); removing, withdrawing, clearing
--      and pausing always work, because they only take data away.
--
-- Nothing else reads the focus schema: check 060 fails the build if any
-- function outside this list (Discover, Home, ads, classification, creator
-- insights or profiles included) mentions it. Discover's use comes later,
-- with its own decision (FR-01) and its own migration.

-- ---------------------------------------------------------------------------
-- 1. The switch, off. The list is widened from its current definition.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('focus_areas' = any (v_list)) then
    v_list := v_list || 'focus_areas'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('focus_areas', false);

-- The setters share the hourly limit log of saves and reposts
-- (social.content_rate_check) under their own name, widened from the list in force.
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'social.content_actions'::regclass and c.conname = 'content_actions_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('save' = any (v_list)) then
    raise exception 'the content action names could not be read';
  end if;
  if not ('focus_setting' = any (v_list)) then
    v_list := v_list || 'focus_setting'::text;
  end if;
  alter table social.content_actions drop constraint content_actions_action_check;
  execute pg_catalog.format('alter table social.content_actions add constraint content_actions_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- ---------------------------------------------------------------------------
-- 2. The private schema and its tables.

create schema focus;
comment on schema focus is 'SP-MVP-EXT-001 member focus store: intents, focus areas, consents and the personalisation pause. PRIVATE: no role but the owner can use it; members reach their own rows only through the public.app_*focus* functions. Never read by ads, classification, creator insights, creator profiles, Home or Discover (check 060).';
revoke all on schema focus from public, anon, authenticated, service_role;
alter default privileges in schema focus revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema focus revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema focus revoke all on functions from public, anon, authenticated, service_role;

create table focus.member_intents (
  member_id  uuid not null references public.profiles (id) on delete cascade,
  intent_id  text not null check (intent_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(intent_id) <= 120),
  chosen_at  timestamptz not null default pg_catalog.now(),
  primary key (member_id, intent_id)
);
comment on table focus.member_intents is 'The member''s answers to "What brings you to Splitpost?" (taxonomy intent ids, multi-select). Only chooses which optional questions come next; grants nothing and is never read by ranking, eligibility, rewards or ads. Private.';

create table focus.member_selections (
  member_id     uuid not null references public.profiles (id) on delete cascade,
  node_id       text not null check (node_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(node_id) <= 120),
  kind          text not null check (kind in ('dimension', 'domain', 'focus_area')),
  dimension_id  text not null check (dimension_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(dimension_id) <= 120),
  is_priority   boolean not null default false,
  updated_at    timestamptz not null default pg_catalog.now(),
  primary key (member_id, node_id)
);
create index member_selections_by_dimension on focus.member_selections (member_id, dimension_id);
comment on table focus.member_selections is 'The member''s focus areas: taxonomy dimension, domain or focus area ids, the dimension each belongs to (for consent), and a priority flag (any number; priorities rank, never exclude). Sensitive. Private.';

create table focus.member_consents (
  id               bigint generated always as identity primary key,
  member_id        uuid not null references public.profiles (id) on delete cascade,
  dimension_id     text not null check (dimension_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(dimension_id) <= 120),
  consent_text_id  text not null check (consent_text_id ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  granted_at       timestamptz not null default pg_catalog.now(),
  ended_at         timestamptz,
  ended_reason     text check (ended_reason in ('withdrawn', 'superseded')),
  constraint member_consents_ended check ((ended_at is null) = (ended_reason is null))
);
create unique index member_consents_one_active on focus.member_consents (member_id, dimension_id) where ended_at is null;
comment on table focus.member_consents is 'Express consents to sensitive dimensions: which dimension, which consent wording version, when granted and when ended (withdrawn by the member, or superseded by a consent to newer wording). Private.';

create table focus.member_settings (
  member_id               uuid primary key references public.profiles (id) on delete cascade,
  personalisation_paused  boolean not null default false,
  changed_at              timestamptz not null default pg_catalog.now()
);
comment on table focus.member_settings is 'Whether the member paused personalisation from their focus areas. No row means not paused. Private.';

do $$
declare
  t text;
begin
  foreach t in array array['focus.member_intents', 'focus.member_selections', 'focus.member_consents', 'focus.member_settings'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated, service_role', t);
  end loop;
end $$;
revoke all on sequence focus.member_consents_id_seq from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Consent tier.

create function focus.needs_consent(p_dimension text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select n.sensitivity = 'high' from taxonomy.nodes n
                   where n.version_id = taxonomy.active_version() and n.id = p_dimension and n.kind = 'dimension'), true);
$$;
comment on function focus.needs_consent(text) is 'Whether selections under a dimension need express consent: its tier in the active taxonomy is high (or it is unknown). Server use only.';

-- ---------------------------------------------------------------------------
-- 4. The deletion register.

do $$
declare
  v_kinds text[];
  v_events text[];
begin
  v_kinds := array(select m[1] from pg_catalog.regexp_matches(
                     (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                      where c.conrelid = 'ops.deletion_register'::regclass and c.conname = 'deletion_register_kind_check'),
                     '''([a-z_]+)''', 'g') m);
  v_events := array(select m[1] from pg_catalog.regexp_matches(
                      (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                       where c.conrelid = 'ops.deletion_register'::regclass and c.conname = 'deletion_register_event_check'),
                      '''([a-z_]+)''', 'g') m);
  if not ('account' = any (v_kinds)) or not ('deleted' = any (v_events)) then
    raise exception 'the deletion register kinds could not be read';
  end if;
  if not ('focus_areas' = any (v_kinds)) then
    v_kinds := v_kinds || 'focus_areas'::text;
  end if;
  if not ('changed' = any (v_events)) then
    v_events := v_events || 'changed'::text;
  end if;
  alter table ops.deletion_register drop constraint deletion_register_kind_check, drop constraint deletion_register_event_check;
  execute pg_catalog.format('alter table ops.deletion_register add constraint deletion_register_kind_check check (kind in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_kinds) with ordinality as l(x, o)));
  execute pg_catalog.format('alter table ops.deletion_register add constraint deletion_register_event_check check (event in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_events) with ordinality as l(x, o)));
end $$;

-- One register row per member per statement that removed something.
create function focus.register_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into ops.deletion_register (kind, target_id, event)
  select distinct 'focus_areas', g.member_id, 'changed' from gone g;
  return null;
end;
$$;
comment on function focus.register_removal() is 'Writes the member id (only) to the deletion register when a member''s focus answers are removed, so a backup restore can remove them again (09 section 4.3).';
create trigger member_intents_register after delete on focus.member_intents
referencing old table as gone for each statement execute function focus.register_removal();
create trigger member_selections_register after delete on focus.member_selections
referencing old table as gone for each statement execute function focus.register_removal();
create trigger member_consents_register after delete on focus.member_consents
referencing old table as gone for each statement execute function focus.register_removal();

create function focus.register_pause()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.personalisation_paused and (tg_op = 'INSERT' or not old.personalisation_paused) then
    insert into ops.deletion_register (kind, target_id, event) values ('focus_areas', new.member_id, 'changed');
  end if;
  return null;
end;
$$;
comment on function focus.register_pause() is 'Writes the member id (only) to the deletion register when a member pauses personalisation, so a backup restore cannot silently resume it.';
create trigger member_settings_register after insert or update of personalisation_paused on focus.member_settings
for each row execute function focus.register_pause();

-- Recovery only (docs/RECOVERY.md; founder, SQL editor, as postgres): for
-- every focus_areas event after the backup, clears that member's answers
-- again and pauses their personalisation (what changed is never logged, so
-- the safe answer is to ask again). Takes the same events file as
-- ops.reapply_deletions, which skips these events.
create function ops.reapply_focus_deletions(p_events jsonb, p_backup_at timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_members uuid[];
  v_cleared integer := 0;
begin
  if p_backup_at is null or p_events is null or pg_catalog.jsonb_typeof(p_events) <> 'array' then
    raise exception 'reapply_focus_deletions needs the events (a JSON array) and the backup time';
  end if;
  v_members := array(
    select distinct (x ->> 'target_id')::uuid
    from pg_catalog.jsonb_array_elements(p_events) x
    where x ->> 'kind' = 'focus_areas' and coalesce(x ->> 'change', x ->> 'event') = 'changed'
      and (x ->> 'occurred_at')::timestamptz > p_backup_at);
  delete from focus.member_selections where member_id = any (v_members);
  delete from focus.member_intents where member_id = any (v_members);
  delete from focus.member_consents where member_id = any (v_members);
  insert into focus.member_settings (member_id, personalisation_paused)
  select p.id, true from public.profiles p where p.id = any (v_members)
  on conflict (member_id) do update set personalisation_paused = true, changed_at = pg_catalog.now();
  get diagnostics v_cleared = row_count;
  return pg_catalog.jsonb_build_object('members_cleared', v_cleared);
end;
$$;
comment on function ops.reapply_focus_deletions(jsonb, timestamptz) is 'Recovery only (founder, SQL editor): for each focus_areas register event after the backup, removes that member''s focus answers and consents again and pauses their personalisation.';
revoke all on function ops.reapply_focus_deletions(jsonb, timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The owner-only member functions.

-- Everything stored about one member here, with the current wording.
create function focus.member_view(p_member uuid, p_available boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when not p_available then
    pg_catalog.jsonb_build_object('available', false, 'intents', '[]'::jsonb, 'selections', '[]'::jsonb, 'consents', '[]'::jsonb,
                                  'personalisation_paused', false)
  else pg_catalog.jsonb_build_object(
    'available', true,
    'intents', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', i.intent_id, 'chosen_at', i.chosen_at,
                                                                                    'label', n.label)
                                                      order by n.sort_order nulls last, i.intent_id)
                         from focus.member_intents i
                         left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = i.intent_id
                         where i.member_id = p_member), '[]'::jsonb),
    'selections', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                     'id', s.node_id, 'kind', s.kind, 'dimension', s.dimension_id, 'priority', s.is_priority,
                                     'updated_at', s.updated_at, 'label', coalesce(n.member_label, n.label),
                                     'status', coalesce(n.status, 'unknown'), 'merged_into', n.merged_into)
                                   order by s.dimension_id, s.kind, s.node_id)
                            from focus.member_selections s
                            left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = s.node_id
                            where s.member_id = p_member), '[]'::jsonb),
    'consents', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                   'dimension', c.dimension_id, 'consent_text_id', c.consent_text_id, 'granted_at', c.granted_at,
                                   'ended_at', c.ended_at, 'ended_reason', c.ended_reason)
                                 order by c.granted_at, c.id)
                          from focus.member_consents c where c.member_id = p_member), '[]'::jsonb),
    'personalisation_paused', coalesce((select st.personalisation_paused from focus.member_settings st where st.member_id = p_member), false))
  end;
$$;
comment on function focus.member_view(uuid, boolean) is 'Everything the focus store holds about one member (intents, focus areas with priority, consent records with times and wording versions, the pause), with current labels. Server use only, by the owner-only member functions.';

do $$
declare
  f text;
begin
  foreach f in array array['focus.needs_consent(text)', 'focus.member_view(uuid, boolean)', 'focus.register_removal()', 'focus.register_pause()'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;

create function public.app_my_focus()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$$;
comment on function public.app_my_focus() is 'The signed-in member''s own focus store (SP-MVP-EXT-001 foundations): intents, focus areas with priority and current wording, every consent record (dimension, wording version, granted, ended), and the personalisation pause. Their self-service copy of this data. Empty with available false while the focus_areas switch is off. Own data only; nobody else, the founder included, can read it.';

create function public.app_set_focus_intents(p_intents text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ids text[] := coalesce(array(select distinct x from unnest(coalesce(p_intents, '{}'::text[])) x where x is not null), '{}');
begin
  if not ops.feature_on('focus_areas') or taxonomy.active_version() is null then
    raise exception 'focus_unavailable' using errcode = 'P0001';
  end if;
  if pg_catalog.cardinality(v_ids) > 10
     or exists (select 1 from unnest(v_ids) x
                where not exists (select 1 from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = x
                                  and n.kind = 'intent' and n.status = 'active')) then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'Choose from the listed answers.';
  end if;
  perform social.content_rate_check(v_uid, array['focus_setting'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'focus_setting');
  delete from focus.member_intents where member_id = v_uid and not (intent_id = any (v_ids));
  insert into focus.member_intents (member_id, intent_id) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  return focus.member_view(v_uid, true);
end;
$$;
comment on function public.app_set_focus_intents(text[]) is 'Replaces the signed-in member''s answers to "What brings you to Splitpost?" (active taxonomy intent ids, any number of the listed ones, none allowed). Grants nothing. Refused while the focus_areas switch is off. 60 changes an hour. Own data only.';

-- p_selections: [{"id": "<node id>", "priority": true|false}, ...], the whole set.
create function public.app_set_focus_areas(p_selections jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint := taxonomy.active_version();
  v_items jsonb := coalesce(p_selections, '[]'::jsonb);
  v_ids text[];
  v_kinds text[];
  v_dims text[];
  v_prio boolean[];
  v_missing text;
begin
  if not ops.feature_on('focus_areas') or v_version is null then
    raise exception 'focus_unavailable' using errcode = 'P0001';
  end if;
  if pg_catalog.jsonb_typeof(v_items) <> 'array' or pg_catalog.jsonb_array_length(v_items) > 100
     or exists (select 1 from pg_catalog.jsonb_array_elements(v_items) x
                where pg_catalog.jsonb_typeof(x) <> 'object' or pg_catalog.jsonb_typeof(x -> 'id') is distinct from 'string'
                   or coalesce(pg_catalog.jsonb_typeof(x -> 'priority'), 'boolean') not in ('boolean', 'null'))
     or (select count(*) <> count(distinct x ->> 'id') from pg_catalog.jsonb_array_elements(v_items) x) then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'A list of focus areas, each once.';
  end if;
  select coalesce(array_agg(x ->> 'id' order by o), '{}'), coalesce(array_agg(n.kind order by o), '{}'),
         coalesce(array_agg(taxonomy.dimension_of(n.id) order by o), '{}'),
         coalesce(array_agg(coalesce((x ->> 'priority')::boolean, false) order by o), '{}')
    into v_ids, v_kinds, v_dims, v_prio
  from pg_catalog.jsonb_array_elements(v_items) with ordinality as e(x, o)
  left join taxonomy.nodes n on n.version_id = v_version and n.id = x ->> 'id' and n.status = 'active'
                            and n.kind in ('dimension', 'domain', 'focus_area');
  if pg_catalog.array_position(v_kinds, null) is not null or pg_catalog.array_position(v_dims, null) is not null then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'Choose from the listed focus areas.';
  end if;
  -- No selection under a sensitive dimension without an active consent to it.
  select pg_catalog.string_agg(distinct d, ', ') into v_missing
  from unnest(v_dims) d
  where focus.needs_consent(d)
    and not exists (select 1 from focus.member_consents c where c.member_id = v_uid and c.dimension_id = d and c.ended_at is null);
  if v_missing is not null then
    raise exception 'consent_required' using errcode = 'P0001', detail = v_missing;
  end if;
  perform social.content_rate_check(v_uid, array['focus_setting'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'focus_setting');
  delete from focus.member_selections s where s.member_id = v_uid and not (s.node_id = any (v_ids));
  insert into focus.member_selections as s (member_id, node_id, kind, dimension_id, is_priority)
  select v_uid, w.node_id, w.kind, w.dimension_id, w.is_priority from unnest(v_ids, v_kinds, v_dims, v_prio) as w(node_id, kind, dimension_id, is_priority)
  on conflict (member_id, node_id) do update
    set is_priority = excluded.is_priority, kind = excluded.kind, dimension_id = excluded.dimension_id, updated_at = pg_catalog.now()
    where (s.is_priority, s.kind, s.dimension_id) is distinct from (excluded.is_priority, excluded.kind, excluded.dimension_id);
  return focus.member_view(v_uid, true);
end;
$$;
comment on function public.app_set_focus_areas(jsonb) is 'Replaces the signed-in member''s focus areas: active taxonomy dimension, domain or focus area ids, each with an optional priority flag (any number may be priorities), at most 100. Under a high-tier dimension, refused (consent_required) without an active consent. Removed ones are deleted. Refused while the focus_areas switch is off. 60 changes an hour. Own data only.';

create function public.app_remove_focus_area(p_node text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  delete from focus.member_selections where member_id = v_uid and node_id = p_node;
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$$;
comment on function public.app_remove_focus_area(text) is 'Deletes one of the signed-in member''s focus areas at once. Works whatever the switch (it only removes). Own data only.';

create function public.app_grant_focus_consent(p_dimension text, p_consent_text text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_current text;
begin
  if not ops.feature_on('focus_areas') or taxonomy.active_version() is null then
    raise exception 'focus_unavailable' using errcode = 'P0001';
  end if;
  if p_consent_text is null or p_consent_text !~ '^[a-z0-9][a-z0-9._-]{2,63}$'
     or not exists (select 1 from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = p_dimension
                    and n.kind = 'dimension' and n.status = 'active') then
    raise exception 'invalid_focus' using errcode = 'P0001';
  end if;
  perform social.content_rate_check(v_uid, array['focus_setting'], 60);
  select c.consent_text_id into v_current from focus.member_consents c
  where c.member_id = v_uid and c.dimension_id = p_dimension and c.ended_at is null for update;
  if v_current is distinct from p_consent_text then
    insert into social.content_actions (member_id, action) values (v_uid, 'focus_setting');
    update focus.member_consents set ended_at = pg_catalog.now(), ended_reason = 'superseded'
    where member_id = v_uid and dimension_id = p_dimension and ended_at is null;
    insert into focus.member_consents (member_id, dimension_id, consent_text_id) values (v_uid, p_dimension, p_consent_text);
  end if;
  return focus.member_view(v_uid, true);
end;
$$;
comment on function public.app_grant_focus_consent(text, text) is 'Records the signed-in member''s express consent to a dimension, with the version id of the consent wording they saw and the time. Consenting again to newer wording supersedes the earlier record (kept). Refused while the focus_areas switch is off. Own data only.';

create function public.app_withdraw_focus_consent(p_dimension text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  update focus.member_consents set ended_at = pg_catalog.now(), ended_reason = 'withdrawn'
  where member_id = v_uid and dimension_id = p_dimension and ended_at is null;
  delete from focus.member_selections where member_id = v_uid and dimension_id = p_dimension;
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$$;
comment on function public.app_withdraw_focus_consent(text) is 'Withdraws the signed-in member''s consent to a dimension (the record keeps when) and deletes every focus area under it in the same transaction. Works whatever the switch. Own data only.';

create function public.app_clear_my_focus()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  delete from focus.member_selections where member_id = v_uid;
  delete from focus.member_intents where member_id = v_uid;
  delete from focus.member_consents where member_id = v_uid;
  delete from focus.member_settings where member_id = v_uid;
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$$;
comment on function public.app_clear_my_focus() is 'Deletes everything the focus store holds about the signed-in member: intents, focus areas, consent records and the pause. Works whatever the switch. Own data only.';

create function public.app_set_focus_paused(p_paused boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_paused is null then
    raise exception 'invalid_focus' using errcode = 'P0001';
  end if;
  insert into focus.member_settings as st (member_id, personalisation_paused) values (v_uid, p_paused)
  on conflict (member_id) do update set personalisation_paused = excluded.personalisation_paused, changed_at = pg_catalog.now()
    where st.personalisation_paused is distinct from excluded.personalisation_paused;
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$$;
comment on function public.app_set_focus_paused(boolean) is 'Pauses or resumes the use of the signed-in member''s focus areas for personalisation; nothing is deleted. Stored whatever the switch (pausing only protects). Own data only.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_my_focus()', 'public.app_set_focus_intents(text[])', 'public.app_set_focus_areas(jsonb)',
                           'public.app_remove_focus_area(text)', 'public.app_grant_focus_consent(text, text)',
                           'public.app_withdraw_focus_consent(text)', 'public.app_clear_my_focus()', 'public.app_set_focus_paused(boolean)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
