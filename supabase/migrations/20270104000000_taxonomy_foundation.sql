-- SP-MVP-EXT-001 stream A, EXT-WP1 (HM-02): the taxonomy foundation.
-- FOUNDATIONS ONLY (docs/sp-mvp-ext-001/02-REQUIREMENT-ASSESSMENT.md sections
-- 1.14 and 1.15). The structure is founder approved for preparatory work; the
-- seed content (decision EXT-D01), its wording and its sensitivity tiers are
-- NOT approved, so no version is loaded or activated here: the founder loads
-- one with public.app_founder_taxonomy_load (scripts/taxonomy/load.mjs turns
-- the JSON seeds into that call) and activates it when approved.
--
-- Independent of the migrations held from member Production and of the other
-- SP-MVP-EXT-001 streams: it creates only new objects in a new schema, plus
-- member and founder functions with new names. It changes no switch, no
-- existing function and no existing table. social.topics (the 17 interests)
-- is untouched: an interest node names its legacy slug and the slug must be
-- one of social.topics (a foreign key), so the old and new lists map by slug.
--
--   1. Schema taxonomy, reference data only (no member data): server code may
--      read it (service_role), members only through the read function below.
--   2. taxonomy.versions: one row per loaded release, draft, active (at most
--      one) or retired. taxonomy.nodes: every node of a version with its
--      stable id (the same id in two versions is the same concept), kind,
--      parent, labels, synonyms, sensitivity tier (standard, elevated, high),
--      status (active, proposed, deprecated; a deprecated node may name the
--      node it was merged into), the legacy interest slug, and any extra
--      fields of the seed kept as attributes. taxonomy.mappings: versioned
--      many to many relations between nodes (goal to problem and outcome,
--      outcome to capability, capability to topic, dimension to topic, ...).
--      taxonomy.changes: every load, activation, retirement and edit, with
--      its reason and who made it. Append-only.
--   3. Server helpers: the active version, a node of it, the dimension a node
--      belongs to. Used by the focus store and the creator profile store.
--   4. The loader (owner only, also callable from the SQL editor): validates
--      a whole release (ids, kinds, parents, merges, slugs, mappings) and
--      stores it as a draft. Activation: the draft becomes active, the
--      previous active version retired; refused if the draft drops a node id
--      the active version has (ids are stable: deprecate, never delete).
--      Edits: wording (label, member label, description), synonyms and status
--      (with merged_into) of one node of a draft or active version, with a
--      recorded reason. Kind, parent, sensitivity and slug never change in
--      place: they change only in a new release.
--   5. public.app_taxonomy(): the active version for signed-in members
--      (reference data, no personal data). Empty while neither the
--      focus_areas nor the creator_profiles switch is on (both are created
--      off by 20270104100000 and 20270104200000). Problems are never returned
--      to members (needs matrix rule: they exist only to match content).
--   6. Founder functions: list versions, read one in full, read its change
--      history, load, activate, edit. Each recorded with a reason.

-- ---------------------------------------------------------------------------
-- 1. The schema.

create schema taxonomy;
comment on schema taxonomy is 'SP-MVP-EXT-001 taxonomy: versioned reference data (dimensions, domains, focus areas, problems, outcomes, capabilities, topics, interests, purposes, formats, perspectives, intents, sharing intents, creator background types, questions). No member data. Members read it only through public.app_taxonomy().';
revoke all on schema taxonomy from public, anon, authenticated;
grant usage on schema taxonomy to service_role;
alter default privileges in schema taxonomy revoke all on tables from public, anon, authenticated;
alter default privileges in schema taxonomy revoke all on sequences from public, anon, authenticated;
alter default privileges in schema taxonomy revoke all on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Versions, nodes, mappings and the change history.

create table taxonomy.versions (
  id            bigint generated always as identity primary key,
  release       text not null unique check (release ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  status        text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  source        jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(source) = 'object'),
  loaded_at     timestamptz not null default pg_catalog.now(),
  loaded_by     text not null,
  activated_at  timestamptz,
  retired_at    timestamptz,
  constraint versions_dates check (
    (status = 'draft' and activated_at is null and retired_at is null)
    or (status = 'active' and activated_at is not null and retired_at is null)
    or (status = 'retired' and activated_at is not null and retired_at is not null))
);
create unique index versions_one_active on taxonomy.versions ((true)) where status = 'active';
comment on table taxonomy.versions is 'Taxonomy releases: draft (loaded, not used), active (at most one, what members and server code use) or retired. Source: what the loader reported about the seed files. Changed only by the taxonomy functions.';
alter table taxonomy.versions enable row level security;
revoke all on table taxonomy.versions from public, anon, authenticated;
grant select on table taxonomy.versions to service_role;

create table taxonomy.nodes (
  version_id   bigint not null references taxonomy.versions (id),
  id           text not null check (id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(id) <= 120),
  kind         text not null check (kind in ('dimension', 'domain', 'focus_area', 'problem', 'outcome', 'capability', 'topic',
                                             'interest', 'purpose', 'format', 'perspective', 'intent', 'sharing_intent',
                                             'background_type', 'question')),
  parent_id    text,
  label        text not null check (char_length(label) between 1 and 120 and label ~ '\S' and label !~ '[\u0001-\u001F\u007F-\u009F]'),
  member_label text check (member_label is null or (char_length(member_label) between 1 and 160 and member_label ~ '\S'
                                                     and member_label !~ '[\u0001-\u001F\u007F-\u009F]')),
  description  text check (description is null or (char_length(description) between 1 and 500 and description !~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]')),
  synonyms     text[] not null default '{}' check (pg_catalog.cardinality(synonyms) <= 50 and pg_catalog.array_position(synonyms, null) is null),
  sensitivity  text not null default 'standard' check (sensitivity in ('standard', 'elevated', 'high')),
  status       text not null default 'active' check (status in ('active', 'proposed', 'deprecated')),
  merged_into  text,
  legacy_slug  text references social.topics (slug),
  sort_order   integer not null default 0,
  attributes   jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(attributes) = 'object'),
  primary key (version_id, id),
  constraint nodes_parent foreign key (version_id, parent_id) references taxonomy.nodes (version_id, id) deferrable initially deferred,
  constraint nodes_merged foreign key (version_id, merged_into) references taxonomy.nodes (version_id, id) deferrable initially deferred,
  constraint nodes_not_own_parent check (parent_id is distinct from id),
  constraint nodes_merge check (merged_into is null or (status = 'deprecated' and merged_into <> id)),
  constraint nodes_slug_kind check (legacy_slug is null or kind = 'interest'),
  unique (version_id, legacy_slug)
);
create index nodes_by_parent on taxonomy.nodes (version_id, parent_id);
create index nodes_by_kind on taxonomy.nodes (version_id, kind, sort_order);
comment on table taxonomy.nodes is 'Every node of a taxonomy version. The id is stable across versions (the same id is the same concept); a node is deprecated (optionally merged into another), never removed from a later version. legacy_slug maps an interest node to social.topics. attributes keeps any other field of the seed. Changed only by the taxonomy functions.';
alter table taxonomy.nodes enable row level security;
revoke all on table taxonomy.nodes from public, anon, authenticated;
grant select on table taxonomy.nodes to service_role;

create table taxonomy.mappings (
  version_id bigint not null,
  from_id    text not null,
  relation   text not null check (relation ~ '^[a-z][a-z_]{1,39}$'),
  to_id      text not null,
  primary key (version_id, from_id, relation, to_id),
  constraint mappings_from foreign key (version_id, from_id) references taxonomy.nodes (version_id, id),
  constraint mappings_to foreign key (version_id, to_id) references taxonomy.nodes (version_id, id),
  constraint mappings_not_self check (from_id <> to_id)
);
create index mappings_by_target on taxonomy.mappings (version_id, to_id, relation);
comment on table taxonomy.mappings is 'Versioned many to many relations between nodes of one version (for example a focus area addresses a problem and leads to an outcome; an outcome needs capabilities; a capability maps to topics). Loaded with the version; never edited in place.';
alter table taxonomy.mappings enable row level security;
revoke all on table taxonomy.mappings from public, anon, authenticated;
grant select on table taxonomy.mappings to service_role;

create table taxonomy.changes (
  id          bigint generated always as identity primary key,
  version_id  bigint not null references taxonomy.versions (id),
  node_id     text,
  action      text not null check (action in ('load', 'activate', 'retire', 'edit')),
  before      jsonb,
  after       jsonb,
  reason      text not null check (char_length(reason) between 3 and 500),
  changed_by  text not null,
  changed_at  timestamptz not null default pg_catalog.now()
);
create index changes_by_version on taxonomy.changes (version_id, id);
comment on table taxonomy.changes is 'Every taxonomy load, activation, retirement and node edit, with the values before and after, the reason and who made it. Append-only.';
alter table taxonomy.changes enable row level security;
revoke all on table taxonomy.changes from public, anon, authenticated;
create trigger changes_no_update
before update or delete on taxonomy.changes
for each row execute function ops.history_append_only();
create trigger changes_no_truncate
before truncate on taxonomy.changes
for each statement execute function ops.history_append_only();

-- Versions are never deleted, and a node keeps its identity: only its
-- wording, synonyms and status change in place (through taxonomy.edit_node).
create function taxonomy.guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'taxonomy % rows are never removed', tg_table_name;
  end if;
  if tg_table_name = 'nodes' then
    if (new.version_id, new.id, new.kind, new.parent_id, new.sensitivity, new.legacy_slug, new.sort_order, new.attributes)
       is distinct from (old.version_id, old.id, old.kind, old.parent_id, old.sensitivity, old.legacy_slug, old.sort_order, old.attributes) then
      raise exception 'a taxonomy node''s id, kind, parent, sensitivity, slug, order and attributes change only in a new release';
    end if;
  elsif tg_table_name = 'versions' then
    if (new.id, new.release, new.source, new.loaded_at, new.loaded_by) is distinct from (old.id, old.release, old.source, old.loaded_at, old.loaded_by) then
      raise exception 'a taxonomy version''s release and source never change';
    end if;
  else
    raise exception 'taxonomy mappings never change in place';
  end if;
  return new;
end;
$$;
revoke all on function taxonomy.guard() from public, anon, authenticated;
create trigger versions_guard before update or delete on taxonomy.versions for each row execute function taxonomy.guard();
create trigger versions_no_truncate before truncate on taxonomy.versions for each statement execute function taxonomy.guard();
create trigger nodes_guard before update or delete on taxonomy.nodes for each row execute function taxonomy.guard();
create trigger nodes_no_truncate before truncate on taxonomy.nodes for each statement execute function taxonomy.guard();
create trigger mappings_guard before update or delete on taxonomy.mappings for each row execute function taxonomy.guard();
create trigger mappings_no_truncate before truncate on taxonomy.mappings for each statement execute function taxonomy.guard();

-- ---------------------------------------------------------------------------
-- 3. Server helpers (no member calls them directly).

create function taxonomy.active_version()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select v.id from taxonomy.versions v where v.status = 'active';
$$;
comment on function taxonomy.active_version() is 'The id of the active taxonomy version, or null when none is active. Server use only.';

-- A node of the active version (null fields when there is none).
create function taxonomy.active_node(p_id text)
returns taxonomy.nodes
language sql
stable
security definer
set search_path = ''
as $$
  select n.* from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = p_id;
$$;
comment on function taxonomy.active_node(text) is 'One node of the active taxonomy version (all fields null when it has no such node). Server use only.';

-- The dimension a node belongs to in the active version: itself, or the
-- nearest dimension up its parents (a focus area's domain's dimension).
create function taxonomy.dimension_of(p_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select n.id, n.kind, n.parent_id, 0 as depth
    from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = p_id
    union all
    select n.id, n.kind, n.parent_id, u.depth + 1
    from up u join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = u.parent_id
    where u.kind <> 'dimension' and u.depth < 10
  )
  select u.id from up u where u.kind = 'dimension' order by u.depth limit 1;
$$;
comment on function taxonomy.dimension_of(text) is 'The dimension a node belongs to in the active version (itself if it is one), or null. Server use only.';

do $$
declare
  f text;
begin
  foreach f in array array['taxonomy.active_version()', 'taxonomy.active_node(text)', 'taxonomy.dimension_of(text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
    execute pg_catalog.format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Load, activate, edit. Owner only (the founder functions below call
-- them; the founder may also run them in the SQL editor as postgres).

create function taxonomy.clean_text(p_value text, p_max integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_value is null then null
              else nullif(pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(p_value, '\s+', ' ', 'g')), p_max + 1), '') end;
$$;
revoke all on function taxonomy.clean_text(text, integer) from public, anon, authenticated;

-- p_payload, as scripts/taxonomy/load.mjs writes it:
--   {"release": "tx-0.1", "source": {...},
--    "nodes": [{"id", "kind", "parent", "label", "member_label", "description",
--               "synonyms", "sensitivity", "status", "merged_into", "legacy_slug",
--               "sort_order", "attributes"}, ...],
--    "mappings": [{"from", "relation", "to"}, ...]}
-- Unknown keys are ignored. Returns the new draft version's id.
create function taxonomy.load_version(p_payload jsonb, p_actor text, p_reason text)
returns bigint
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_release text := p_payload ->> 'release';
  v_id bigint;
  v_bad text;
  v_nodes integer;
  v_maps integer;
begin
  if p_actor is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object'
     or pg_catalog.jsonb_typeof(p_payload -> 'nodes') is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_payload -> 'nodes') = 0
     or pg_catalog.jsonb_array_length(p_payload -> 'nodes') > 5000
     or coalesce(pg_catalog.jsonb_typeof(p_payload -> 'mappings'), 'array') <> 'array'
     or pg_catalog.jsonb_array_length(coalesce(p_payload -> 'mappings', '[]'::jsonb)) > 20000
     or v_release is null or v_release !~ '^[a-z0-9][a-z0-9._-]{0,39}$' then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'The payload needs a release name and a non-empty list of nodes.';
  end if;
  if exists (select 1 from taxonomy.versions v where v.release = v_release) then
    raise exception 'release_exists' using errcode = 'P0001', detail = 'A version with this release name is already loaded.';
  end if;
  -- Every node an object with a well formed, unique id; nothing else is assumed yet.
  select pg_catalog.string_agg(coalesce(x ->> 'id', '(no id)'), ', ') into v_bad
  from pg_catalog.jsonb_array_elements(p_payload -> 'nodes') x
  where pg_catalog.jsonb_typeof(x) <> 'object' or coalesce(x ->> 'id', '') !~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$'
     or pg_catalog.jsonb_typeof(coalesce(x -> 'synonyms', '[]'::jsonb)) <> 'array'
     or pg_catalog.jsonb_typeof(coalesce(x -> 'attributes', '{}'::jsonb)) <> 'object';
  if v_bad is not null then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'Malformed nodes: ' || pg_catalog.left(v_bad, 400);
  end if;
  select pg_catalog.string_agg(d.id, ', ') into v_bad
  from (select x ->> 'id' as id from pg_catalog.jsonb_array_elements(p_payload -> 'nodes') x group by 1 having count(*) > 1) d;
  if v_bad is not null then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'Duplicate node ids: ' || pg_catalog.left(v_bad, 400);
  end if;
  select pg_catalog.string_agg(x ->> 'id', ', ') into v_bad
  from pg_catalog.jsonb_array_elements(p_payload -> 'nodes') x
  where x ->> 'legacy_slug' is not null and not exists (select 1 from social.topics t where t.slug = x ->> 'legacy_slug');
  if v_bad is not null then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'Legacy slugs that are not interests (social.topics): ' || pg_catalog.left(v_bad, 400);
  end if;

  insert into taxonomy.versions (release, source, loaded_by)
  values (v_release, coalesce(case when pg_catalog.jsonb_typeof(p_payload -> 'source') = 'object' then p_payload -> 'source' end, '{}'::jsonb), p_actor)
  returning id into v_id;

  -- Constraint violations (kind, tiers, lengths, parents, merges) fail the whole load.
  begin
    insert into taxonomy.nodes (version_id, id, kind, parent_id, label, member_label, description, synonyms, sensitivity, status,
                                merged_into, legacy_slug, sort_order, attributes)
    select v_id, x ->> 'id', x ->> 'kind', nullif(x ->> 'parent', ''),
           taxonomy.clean_text(x ->> 'label', 120), taxonomy.clean_text(x ->> 'member_label', 160), taxonomy.clean_text(x ->> 'description', 500),
           coalesce(array(select distinct taxonomy.clean_text(s, 80) from pg_catalog.jsonb_array_elements_text(coalesce(x -> 'synonyms', '[]'::jsonb)) s
                          where taxonomy.clean_text(s, 80) is not null order by 1), '{}'),
           coalesce(x ->> 'sensitivity', 'standard'), coalesce(x ->> 'status', 'active'), nullif(x ->> 'merged_into', ''),
           nullif(x ->> 'legacy_slug', ''),
           coalesce(case when x ->> 'sort_order' ~ '^-?[0-9]{1,9}$' then (x ->> 'sort_order')::integer end, (o - 1)::integer),
           coalesce(x -> 'attributes', '{}'::jsonb)
    from pg_catalog.jsonb_array_elements(p_payload -> 'nodes') with ordinality as e(x, o);
    insert into taxonomy.mappings (version_id, from_id, relation, to_id)
    select distinct v_id, m ->> 'from', m ->> 'relation', m ->> 'to'
    from pg_catalog.jsonb_array_elements(coalesce(p_payload -> 'mappings', '[]'::jsonb)) m;
    set constraints taxonomy.nodes_parent, taxonomy.nodes_merged immediate;
  exception when check_violation or foreign_key_violation or not_null_violation or unique_violation or string_data_right_truncation then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = pg_catalog.left(sqlerrm, 400);
  end;
  -- Parents form a tree (no cycles): every node reaches a root within 10 steps.
  if exists (
    with recursive up as (
      select n.id as start, n.parent_id, 0 as depth from taxonomy.nodes n where n.version_id = v_id
      union all
      select u.start, n.parent_id, u.depth + 1 from up u join taxonomy.nodes n on n.version_id = v_id and n.id = u.parent_id
      where u.depth < 11
    )
    select 1 from up where parent_id is not null and depth >= 10) then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'The parents form a cycle or are nested deeper than 10 levels.';
  end if;
  -- A merge target is itself not deprecated.
  if exists (select 1 from taxonomy.nodes n join taxonomy.nodes t on t.version_id = n.version_id and t.id = n.merged_into
             where n.version_id = v_id and t.status = 'deprecated') then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'A node is merged into a deprecated node.';
  end if;

  select count(*) into v_nodes from taxonomy.nodes where version_id = v_id;
  select count(*) into v_maps from taxonomy.mappings where version_id = v_id;
  insert into taxonomy.changes (version_id, action, after, reason, changed_by)
  values (v_id, 'load', pg_catalog.jsonb_build_object('release', v_release, 'nodes', v_nodes, 'mappings', v_maps,
                                                      'source', (select v.source from taxonomy.versions v where v.id = v_id)),
          v_reason, p_actor);
  return v_id;
end;
$$;
comment on function taxonomy.load_version(jsonb, text, text) is 'Loads a whole taxonomy release (scripts/taxonomy/load.mjs output) as a draft version, after validating ids, kinds, parents, merges, legacy slugs and mappings; recorded with the reason. Owner only: the founder calls it through public.app_founder_taxonomy_load or the SQL editor.';

create function taxonomy.activate_version(p_version bigint, p_actor text, p_reason text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_status text;
  v_old bigint;
  v_missing text;
begin
  if p_actor is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  -- One activation at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('taxonomy.activate', 0));
  select v.status into v_status from taxonomy.versions v where v.id = p_version for update;
  if v_status is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if v_status <> 'draft' then
    raise exception 'not_a_draft' using errcode = 'P0001', detail = 'Only a draft version can be activated.';
  end if;
  v_old := taxonomy.active_version();
  -- Stable ids: every node of the active version is still there (perhaps deprecated).
  select pg_catalog.string_agg(o.id, ', ' order by o.id) into v_missing
  from taxonomy.nodes o
  where o.version_id = v_old and not exists (select 1 from taxonomy.nodes n where n.version_id = p_version and n.id = o.id);
  if v_missing is not null then
    raise exception 'node_missing' using errcode = 'P0001',
      detail = 'Node ids of the active version are missing from this one (deprecate them instead): ' || pg_catalog.left(v_missing, 400);
  end if;
  if v_old is not null then
    update taxonomy.versions set status = 'retired', retired_at = pg_catalog.now() where id = v_old;
    insert into taxonomy.changes (version_id, action, reason, changed_by) values (v_old, 'retire', v_reason, p_actor);
  end if;
  update taxonomy.versions set status = 'active', activated_at = pg_catalog.now() where id = p_version;
  insert into taxonomy.changes (version_id, action, after, reason, changed_by)
  values (p_version, 'activate', pg_catalog.jsonb_build_object('replaces', v_old), v_reason, p_actor);
end;
$$;
comment on function taxonomy.activate_version(bigint, text, text) is 'Makes a draft taxonomy version the active one and retires the previous active version; refused if the draft lacks a node id the active version has. Recorded with the reason. Owner only.';

-- p_changes: any of label, member_label, description (text; member_label and
-- description may be null to clear them), synonyms (array of text), status
-- ('active', 'proposed' or 'deprecated') and merged_into (a node id or null).
-- Other keys are refused.
create function taxonomy.edit_node(p_version bigint, p_node text, p_changes jsonb, p_actor text, p_reason text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_status text;
  v_old taxonomy.nodes;
  v_new taxonomy.nodes;
  v_key text;
begin
  if p_actor is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_changes is null or pg_catalog.jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  for v_key in select pg_catalog.jsonb_object_keys(p_changes) loop
    if v_key not in ('label', 'member_label', 'description', 'synonyms', 'status', 'merged_into') then
      raise exception 'invalid_request' using errcode = 'P0001', detail = 'Only wording, synonyms and status can be edited: ' || v_key;
    end if;
  end loop;
  select v.status into v_status from taxonomy.versions v where v.id = p_version for update;
  if v_status is null or v_status = 'retired' then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Only a draft or the active version can be edited.';
  end if;
  select n.* into v_old from taxonomy.nodes n where n.version_id = p_version and n.id = p_node for update;
  if v_old.id is null then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'No such node in this version.';
  end if;
  v_new := v_old;
  if p_changes ? 'label' then
    v_new.label := taxonomy.clean_text(p_changes ->> 'label', 120);
  end if;
  if p_changes ? 'member_label' then
    v_new.member_label := taxonomy.clean_text(p_changes ->> 'member_label', 160);
  end if;
  if p_changes ? 'description' then
    v_new.description := taxonomy.clean_text(p_changes ->> 'description', 500);
  end if;
  if p_changes ? 'synonyms' then
    if pg_catalog.jsonb_typeof(p_changes -> 'synonyms') <> 'array' then
      raise exception 'invalid_request' using errcode = 'P0001', detail = 'Synonyms are a list of words.';
    end if;
    v_new.synonyms := coalesce(array(select distinct taxonomy.clean_text(s, 80) from pg_catalog.jsonb_array_elements_text(p_changes -> 'synonyms') s
                                     where taxonomy.clean_text(s, 80) is not null order by 1), '{}');
  end if;
  if p_changes ? 'status' then
    v_new.status := p_changes ->> 'status';
    if v_new.status is distinct from 'deprecated' then
      v_new.merged_into := null;
    end if;
  end if;
  if p_changes ? 'merged_into' then
    v_new.merged_into := nullif(p_changes ->> 'merged_into', '');
  end if;
  if v_new.merged_into is not null
     and not exists (select 1 from taxonomy.nodes t where t.version_id = p_version and t.id = v_new.merged_into
                     and t.kind = v_old.kind and t.status <> 'deprecated') then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'A node is merged into a node of the same kind that is not deprecated.';
  end if;
  if v_new.status = 'deprecated' and exists (select 1 from taxonomy.nodes c where c.version_id = p_version and c.merged_into = p_node) then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Other nodes are merged into this one.';
  end if;
  if v_new is not distinct from v_old then
    return;
  end if;
  begin
    update taxonomy.nodes
    set label = v_new.label, member_label = v_new.member_label, description = v_new.description, synonyms = v_new.synonyms,
        status = v_new.status, merged_into = v_new.merged_into
    where version_id = p_version and id = p_node;
  exception when check_violation or not_null_violation or foreign_key_violation then
    raise exception 'invalid_request' using errcode = 'P0001', detail = pg_catalog.left(sqlerrm, 400);
  end;
  insert into taxonomy.changes (version_id, node_id, action, before, after, reason, changed_by)
  values (p_version, p_node, 'edit',
          pg_catalog.jsonb_build_object('label', v_old.label, 'member_label', v_old.member_label, 'description', v_old.description,
                                        'synonyms', pg_catalog.to_jsonb(v_old.synonyms), 'status', v_old.status, 'merged_into', v_old.merged_into),
          pg_catalog.jsonb_build_object('label', v_new.label, 'member_label', v_new.member_label, 'description', v_new.description,
                                        'synonyms', pg_catalog.to_jsonb(v_new.synonyms), 'status', v_new.status, 'merged_into', v_new.merged_into),
          v_reason, p_actor);
end;
$$;
comment on function taxonomy.edit_node(bigint, text, jsonb, text, text) is 'Edits the wording, synonyms or status (with merged_into) of one node of a draft or the active taxonomy version, recording the values before and after and the reason. Kind, parent, sensitivity and slug change only in a new release. Owner only.';

revoke all on function taxonomy.load_version(jsonb, text, text) from public, anon, authenticated, service_role;
revoke all on function taxonomy.activate_version(bigint, text, text) from public, anon, authenticated, service_role;
revoke all on function taxonomy.edit_node(bigint, text, jsonb, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. What members may read: the active version, reference data only.

create function public.app_taxonomy()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint;
begin
  v_version := taxonomy.active_version();
  if v_uid is null or v_version is null or not (ops.feature_on('focus_areas') or ops.feature_on('creator_profiles')) then
    return pg_catalog.jsonb_build_object('available', false, 'release', null, 'nodes', '[]'::jsonb, 'mappings', '[]'::jsonb);
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true,
    'release', (select v.release from taxonomy.versions v where v.id = v_version),
    'nodes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                'id', n.id, 'kind', n.kind, 'parent', n.parent_id, 'label', n.label, 'member_label', n.member_label,
                                'description', n.description, 'synonyms', pg_catalog.to_jsonb(n.synonyms), 'sensitivity', n.sensitivity,
                                'legacy_slug', n.legacy_slug, 'sort_order', n.sort_order)
                              order by n.kind, n.sort_order, n.id)
                       from taxonomy.nodes n
                       where n.version_id = v_version and n.status = 'active' and n.kind <> 'problem'), '[]'::jsonb),
    'mappings', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('from', m.from_id, 'relation', m.relation, 'to', m.to_id)
                                                       order by m.from_id, m.relation, m.to_id)
                          from taxonomy.mappings m
                          join taxonomy.nodes f on f.version_id = m.version_id and f.id = m.from_id and f.status = 'active' and f.kind <> 'problem'
                          join taxonomy.nodes t on t.version_id = m.version_id and t.id = m.to_id and t.status = 'active' and t.kind <> 'problem'
                          where m.version_id = v_version), '[]'::jsonb));
end;
$$;
comment on function public.app_taxonomy() is 'The active taxonomy version for signed-in members (SP-MVP-EXT-001 foundations): its release, active nodes (never problems) and the mappings between them. Reference data, no personal data. available is false and the lists empty while no version is active or neither the focus_areas nor the creator_profiles switch is on.';
revoke all on function public.app_taxonomy() from public, anon;
grant execute on function public.app_taxonomy() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Founder functions.

create function public.app_founder_taxonomy_versions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'id', v.id, 'release', v.release, 'status', v.status, 'source', v.source, 'loaded_at', v.loaded_at,
                     'loaded_by', v.loaded_by, 'activated_at', v.activated_at, 'retired_at', v.retired_at,
                     'nodes', (select count(*) from taxonomy.nodes n where n.version_id = v.id),
                     'mappings', (select count(*) from taxonomy.mappings m where m.version_id = v.id))
                   order by v.id desc)
                   from taxonomy.versions v), '[]'::jsonb);
end;
$$;
comment on function public.app_founder_taxonomy_versions() is 'Founder: every loaded taxonomy version, newest first, with its status and counts.';

create function public.app_founder_taxonomy_version(p_version bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if not exists (select 1 from taxonomy.versions v where v.id = p_version) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object(
    'version', (select pg_catalog.to_jsonb(v) from taxonomy.versions v where v.id = p_version),
    'nodes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(n) - 'version_id' order by n.kind, n.sort_order, n.id)
                       from taxonomy.nodes n where n.version_id = p_version), '[]'::jsonb),
    'mappings', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('from', m.from_id, 'relation', m.relation, 'to', m.to_id)
                                                       order by m.from_id, m.relation, m.to_id)
                          from taxonomy.mappings m where m.version_id = p_version), '[]'::jsonb));
end;
$$;
comment on function public.app_founder_taxonomy_version(bigint) is 'Founder: one taxonomy version in full (every node with its status, sensitivity and attributes, and every mapping).';

create function public.app_founder_taxonomy_changes(p_version bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'id', c.id, 'version', c.version_id, 'node', c.node_id, 'action', c.action, 'before', c.before, 'after', c.after,
                     'reason', c.reason, 'changed_by', c.changed_by, 'changed_at', c.changed_at) order by c.id desc)
                   from taxonomy.changes c where p_version is null or c.version_id = p_version), '[]'::jsonb);
end;
$$;
comment on function public.app_founder_taxonomy_changes(bigint) is 'Founder: the taxonomy change history (loads, activations, retirements and edits with reasons), newest first; one version, or all when null.';

create function public.app_founder_taxonomy_load(p_payload jsonb, p_reason text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return taxonomy.load_version(p_payload, 'founder:' || v_uid::text, p_reason);
end;
$$;
comment on function public.app_founder_taxonomy_load(jsonb, text) is 'Founder: loads a taxonomy release (scripts/taxonomy/load.mjs output) as a draft version, with a recorded reason. Returns the version id. Nothing uses a draft.';

create function public.app_founder_taxonomy_activate(p_version bigint, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform taxonomy.activate_version(p_version, 'founder:' || v_uid::text, p_reason);
end;
$$;
comment on function public.app_founder_taxonomy_activate(bigint, text) is 'Founder: makes a draft taxonomy version active (the previous one is retired), with a recorded reason. Refused if it drops a node id of the active version.';

create function public.app_founder_taxonomy_edit(p_version bigint, p_node text, p_changes jsonb, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform taxonomy.edit_node(p_version, p_node, p_changes, 'founder:' || v_uid::text, p_reason);
end;
$$;
comment on function public.app_founder_taxonomy_edit(bigint, text, jsonb, text) is 'Founder: edits one node''s wording, synonyms or status (merged_into) in a draft or the active taxonomy version, with a recorded reason.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_founder_taxonomy_versions()', 'public.app_founder_taxonomy_version(bigint)',
                           'public.app_founder_taxonomy_changes(bigint)', 'public.app_founder_taxonomy_load(jsonb, text)',
                           'public.app_founder_taxonomy_activate(bigint, text)', 'public.app_founder_taxonomy_edit(bigint, text, jsonb, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
