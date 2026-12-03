-- SP-MVP-EXT-001 round 2, stream A2: Needs Matrix v0.2 structure, member
-- preferences, creator profile privacy and P18 (founder direction of Dec 3,
-- second message, sections 2, 3 and 5). FOUNDATIONS ONLY: held from member
-- Production (supabase/members-held-migrations.txt), every new capability
-- behind a switch created OFF, no member-facing wording approved. Design and
-- reasons: docs/sp-mvp-ext-001/A2-PREFERENCES-AND-PRIVACY.md.
--
--   1. Two switches, OFF: member_preferences (the optional introduction and
--      the lifted legacy interest limits) and observed_summary_consent (P18
--      opt-in to the observed creator summary).
--   2. Taxonomy (Needs Matrix v0.2), generic columns, tolerant of v0.1:
--        taxonomy.nodes.intention_type     overcome, improve, achieve or
--                                          explore; aspirations (focus areas)
--                                          only; INTERNAL (never returned to
--                                          members, never stored about one)
--        (read from the node or from its attributes, as the tx-0.2 seeds
--        carry it; both are validated)
--        taxonomy.mappings.strength        the seed's word (tx-0.2: core,
--                                          strong, supporting; null when not
--                                          stated, as in v0.1); any weights
--                                          are illustrative, never stored
--        taxonomy.mappings.context_condition  when a mapping applies (a mode
--                                          such as same_dimension,
--                                          topic_overlap or unconditional,
--                                          lists of node ids such as topics,
--                                          also_dimensions, requires_any, and
--                                          a note), so a shared capability
--                                          alone never makes unrelated
--                                          content relevant
--        taxonomy.mappings.attributes      the seed's other mapping fields
--                                          (introduced_in, review_reason, the
--                                          declared sensitivity)
--        taxonomy.mappings.review_status   proposed_active (ordinary, proposed
--                                          under delegated authority, in use),
--                                          pending_human_review (not in use),
--                                          active (a recorded human reviewer)
--                                          or retired (not in use)
--        taxonomy.mappings.high_sensitivity  computed on load from either end
--                                          (or the seed's flag): such a
--                                          mapping is never proposed_active
--                                          and never active without
--                                          reviewed_by (constraint)
--      The seed's mapping status is the review status; mappings the loader
--      withholds from an older schema (source.withheld_mappings: pending or
--      retired) are loaded here with their status, so they are recorded but
--      never served. Loads never record a review; taxonomy.review_mapping (owner, founder
--      function) does, in taxonomy.changes (action review). Members read only
--      mappings in use; taxonomy.usable_mappings() is the server's (stream D).
--   3. Member preferences (focus store): focus.member_introduction, the
--      optional multi-select introduction (learn_explore, connect,
--      create_share), changeable at any time, granting nothing and never a
--      creator or consumer type; behind member_preferences (and focus_areas).
--      In the member's access copy (app_my_focus), cleared with the rest, on
--      the deletion register (kind focus_areas) and cleared again by
--      ops.reapply_focus_deletions. Limits: taxonomy.selection_limit(list):
--      focus areas and creator lists 200 (a technical safeguard), at most
--      three current priorities (they weight, never exclude); the legacy 17
--      interests (5) and posting topics (3) lift to 200 only while
--      member_preferences is on. Selecting an aspiration stores the node id
--      and nothing else: no problem, no intention type.
--   4. Creator profile (P16, P17): the background description is at most 200
--      characters (from 280; no data exists anywhere: 20270104200000 is held
--      and its switch off; the migration refuses rather than cut text if it
--      finds any longer). Declared subjects and content purposes stay a
--      per-field display choice, private by default; background items, the
--      background description and intended outcomes are always private for
--      now (constraints; the setter refuses not_displayable); intent
--      selections (sharing intents, the focus intents, the introduction) are
--      never shown, so the public purposes are the purpose ids only.
--   5. P18: signals.observed_summary_consents, append-only opt-in and
--      withdrawal history per scope (recommendation_signal, public_display),
--      with the consent wording version and time; kept until the account goes.
--      Withdrawal always works and is on the deletion register (kind
--      creator_signals; ops.reapply_creator_signal_withdrawals withdraws again
--      after a restore). signals.observed_summary_allowed(member) is
--      what stream D reads: false unless every switch is on and the creator
--      opted in. The observed summary itself stays visible to the creator
--      and the founder only and now reports the opt-in state; high
--      sensitivity topics stay withheld from it (a creator-level aggregate),
--      while the creator still reviews every label on each own post
--      (app_my_post_labels, unchanged).

-- ---------------------------------------------------------------------------
-- 1. The switches, off (widened from the list in force).

do $$
declare
  v_list text[];
  f text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  foreach f in array array['member_preferences', 'observed_summary_consent'] loop
    if not (f = any (v_list)) then
      v_list := v_list || f;
    end if;
  end loop;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('member_preferences', false), ('observed_summary_consent', false);

-- ---------------------------------------------------------------------------
-- 2. Taxonomy: intention types, mapping strength, context and review.

alter table taxonomy.nodes
  add column intention_type text check (intention_type in ('overcome', 'improve', 'achieve', 'explore')),
  add constraint nodes_intention_kind check (intention_type is null or kind = 'focus_area');
comment on column taxonomy.nodes.intention_type is 'Needs Matrix v0.2: the internal intention type of an aspiration (focus area): overcome, improve, achieve or explore. Internal only: never returned to members and never stored about a member; selecting an aspiration is never evidence of a problem. Changes only in a new release.';

-- The shape of a context condition (node ids are resolved by the loader):
-- an object whose entries are a note (1 to 300 characters), a word (such as
-- the mode), or a list of 1 to 50 node ids (topics, also_dimensions,
-- requires_any, requires_all, excludes_any, ...).
create function taxonomy.valid_context(p_context jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  e record;
begin
  if p_context is null then
    return true;
  end if;
  if pg_catalog.jsonb_typeof(p_context) <> 'object' or p_context = '{}'::jsonb then
    return false;
  end if;
  for e in select * from pg_catalog.jsonb_each(p_context) loop
    if e.key !~ '^[a-z][a-z_]{1,39}$' then
      return false;
    elsif e.key = 'note' then
      if pg_catalog.jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') not between 1 and 300 then
        return false;
      end if;
    elsif pg_catalog.jsonb_typeof(e.value) = 'string' then
      if (e.value #>> '{}') !~ '^[a-z][a-z_]{1,39}$' then
        return false;
      end if;
    elsif pg_catalog.jsonb_typeof(e.value) = 'array' then
      if pg_catalog.jsonb_array_length(e.value) not between 1 and 50
         or exists (select 1 from pg_catalog.jsonb_array_elements(e.value) x
                    where pg_catalog.jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$') then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;
comment on function taxonomy.valid_context(jsonb) is 'Whether a mapping''s context condition is well formed: an object of words (such as mode: same_dimension, topic_overlap or unconditional), lists of 1 to 50 node ids (such as topics, also_dimensions, requires_any) and an optional note (at most 300 characters). Server use only.';
revoke all on function taxonomy.valid_context(jsonb) from public, anon, authenticated;

alter table taxonomy.mappings
  add column strength text check (strength ~ '^[a-z][a-z_]{1,19}$'),
  add column context_condition jsonb check (taxonomy.valid_context(context_condition)),
  add column review_status text not null default 'proposed_active'
    check (review_status in ('proposed_active', 'pending_human_review', 'active', 'retired')),
  add column high_sensitivity boolean not null default false,
  add column reviewed_by text check (reviewed_by is null or (char_length(reviewed_by) between 2 and 120 and reviewed_by ~ '\S'
                                                           and reviewed_by !~ '[\u0001-\u001F\u007F-\u009F]')),
  add column reviewed_at timestamptz,
  add column attributes jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(attributes) = 'object');
alter table taxonomy.mappings alter column review_status drop default;
comment on column taxonomy.mappings.strength is 'Needs Matrix v0.2: how strongly the relation holds, in the seed''s words (tx-0.2: core, strong, supporting); null when the seed does not say (v0.1). Weights are illustrative and never stored here.';
comment on column taxonomy.mappings.attributes is 'The seed''s other mapping fields (introduced_in, review_reason, declared sensitivity), kept so nothing is lost. Never returned to members.';
comment on column taxonomy.mappings.context_condition is 'Needs Matrix v0.2: when the mapping applies (requires_any, requires_all, excludes_any node ids of the same version, and a note); null applies always. A shared capability alone must not make unrelated content relevant.';
comment on column taxonomy.mappings.review_status is 'proposed_active (an ordinary mapping proposed under delegated authority; in use), pending_human_review (not in use), active (confirmed by the recorded human reviewer; in use) or retired (not in use). Set on load (never active), changed only by taxonomy.review_mapping.';
comment on column taxonomy.mappings.high_sensitivity is 'True when either end is of high sensitivity, or the seed marks the mapping so. Such a mapping is never proposed_active and becomes active only with a recorded human reviewer.';
comment on column taxonomy.mappings.reviewed_by is 'The human reviewer recorded by taxonomy.review_mapping (required for active). Never set by a load.';

-- Mappings loaded before this migration: a high-sensitivity one waits for review.
alter table taxonomy.mappings disable trigger mappings_guard;
update taxonomy.mappings m
set high_sensitivity = true, review_status = 'pending_human_review'
where exists (select 1 from taxonomy.nodes n where n.version_id = m.version_id and n.id in (m.from_id, m.to_id) and n.sensitivity = 'high');
alter table taxonomy.mappings enable trigger mappings_guard;

alter table taxonomy.mappings
  add constraint mappings_review_pair check ((reviewed_by is null) = (reviewed_at is null)),
  add constraint mappings_active_reviewed check (review_status <> 'active' or reviewed_by is not null),
  add constraint mappings_high_review check (not high_sensitivity or review_status <> 'proposed_active');
create index mappings_by_review on taxonomy.mappings (version_id, review_status);

-- On insert: high sensitivity from either end, and the default review status.
create function taxonomy.mapping_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.high_sensitivity := coalesce(new.high_sensitivity, false)
    or exists (select 1 from taxonomy.nodes n where n.version_id = new.version_id and n.id in (new.from_id, new.to_id) and n.sensitivity = 'high');
  if new.review_status is null then
    new.review_status := case when new.high_sensitivity then 'pending_human_review' else 'proposed_active' end;
  end if;
  return new;
end;
$$;
revoke all on function taxonomy.mapping_defaults() from public, anon, authenticated;
create trigger mappings_defaults before insert on taxonomy.mappings for each row execute function taxonomy.mapping_defaults();

-- The guard: nodes keep their intention type; a mapping changes in place only in its review.
create or replace function taxonomy.guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'taxonomy % rows are never removed', tg_table_name;
  end if;
  if tg_table_name = 'nodes' then
    if (new.version_id, new.id, new.kind, new.parent_id, new.sensitivity, new.legacy_slug, new.sort_order, new.attributes, new.intention_type)
       is distinct from (old.version_id, old.id, old.kind, old.parent_id, old.sensitivity, old.legacy_slug, old.sort_order, old.attributes, old.intention_type) then
      raise exception 'a taxonomy node''s id, kind, parent, sensitivity, slug, order, attributes and intention type change only in a new release';
    end if;
  elsif tg_table_name = 'versions' then
    if (new.id, new.release, new.source, new.loaded_at, new.loaded_by) is distinct from (old.id, old.release, old.source, old.loaded_at, old.loaded_by) then
      raise exception 'a taxonomy version''s release and source never change';
    end if;
  else
    if (new.version_id, new.from_id, new.relation, new.to_id, new.strength, new.context_condition, new.high_sensitivity, new.attributes)
       is distinct from (old.version_id, old.from_id, old.relation, old.to_id, old.strength, old.context_condition, old.high_sensitivity, old.attributes) then
      raise exception 'taxonomy mappings never change in place, except their review';
    end if;
  end if;
  return new;
end;
$$;

-- The change record takes reviews (widened from the list in force). Integration 2: named mapping_review, not
-- review, so the held value never reads as a use of an ordinary word in a pushed migration (hold rule R2).
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'taxonomy.changes'::regclass and c.conname = 'changes_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('load' = any (v_list)) then
    raise exception 'the taxonomy change actions could not be read';
  end if;
  if not ('mapping_review' = any (v_list)) then
    v_list := v_list || 'mapping_review'::text;
  end if;
  alter table taxonomy.changes drop constraint changes_action_check;
  execute pg_catalog.format('alter table taxonomy.changes add constraint changes_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- The loader, as 20270104000000 with: a node's intention_type (on the node or
-- in its attributes); a mapping's strength, context (or context_condition),
-- review_status (or the seed's status; never active: a load records no
-- review), sensitivity ('high' marks it so) and other fields (attributes);
-- the mappings an older loader withholds (source.withheld_mappings) loaded
-- with their status; the context's node ids must resolve; the same mapping
-- twice with different attributes is refused.
create or replace function taxonomy.load_version(p_payload jsonb, p_actor text, p_reason text)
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
  v_all jsonb;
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
  -- Every mapping: those given, and those an older loader withheld (pending or retired), with their status.
  if coalesce(pg_catalog.jsonb_typeof(p_payload #> '{source,withheld_mappings}'), 'array') <> 'array' then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'source.withheld_mappings is a list.';
  end if;
  v_all := coalesce(p_payload -> 'mappings', '[]'::jsonb)
           || coalesce((select pg_catalog.jsonb_agg(case when pg_catalog.jsonb_typeof(w) = 'object' and coalesce(w ->> 'review_status', w ->> 'status') is null
                                                         then w || '{"review_status": "pending_human_review"}'::jsonb else w end)
                        from pg_catalog.jsonb_array_elements(p_payload #> '{source,withheld_mappings}') w), '[]'::jsonb);
  if pg_catalog.jsonb_array_length(v_all) > 20000 then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'At most 20000 mappings.';
  end if;
  -- A mapping is an object; the same one twice must say the same thing.
  select pg_catalog.string_agg(d.k, ', ') into v_bad
  from (select concat_ws(' ', m ->> 'from', m ->> 'relation', m ->> 'to') as k
        from pg_catalog.jsonb_array_elements(v_all) m
        where pg_catalog.jsonb_typeof(m) = 'object'
        group by 1
        having count(distinct pg_catalog.jsonb_build_array(m -> 'strength', coalesce(m -> 'context', m -> 'context_condition'),
                                                            coalesce(m -> 'review_status', m -> 'status'), m -> 'sensitivity')) > 1) d;
  if v_bad is not null
     or exists (select 1 from pg_catalog.jsonb_array_elements(v_all) m where pg_catalog.jsonb_typeof(m) <> 'object') then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'Mappings given twice with different attributes, or not objects: ' || pg_catalog.left(coalesce(v_bad, ''), 400);
  end if;

  insert into taxonomy.versions (release, source, loaded_by)
  values (v_release, coalesce(case when pg_catalog.jsonb_typeof(p_payload -> 'source') = 'object' then p_payload -> 'source' end, '{}'::jsonb), p_actor)
  returning id into v_id;

  -- Constraint violations (kind, tiers, lengths, parents, merges, intention types, review) fail the whole load.
  begin
    insert into taxonomy.nodes (version_id, id, kind, parent_id, label, member_label, description, synonyms, sensitivity, status,
                                merged_into, legacy_slug, sort_order, attributes, intention_type)
    select v_id, x ->> 'id', x ->> 'kind', nullif(x ->> 'parent', ''),
           taxonomy.clean_text(x ->> 'label', 120), taxonomy.clean_text(x ->> 'member_label', 160), taxonomy.clean_text(x ->> 'description', 500),
           coalesce(array(select distinct taxonomy.clean_text(s, 80) from pg_catalog.jsonb_array_elements_text(coalesce(x -> 'synonyms', '[]'::jsonb)) s
                          where taxonomy.clean_text(s, 80) is not null order by 1), '{}'),
           coalesce(x ->> 'sensitivity', 'standard'), coalesce(x ->> 'status', 'active'), nullif(x ->> 'merged_into', ''),
           nullif(x ->> 'legacy_slug', ''),
           coalesce(case when x ->> 'sort_order' ~ '^-?[0-9]{1,9}$' then (x ->> 'sort_order')::integer end, (o - 1)::integer),
           coalesce(x -> 'attributes', '{}'::jsonb),
           nullif(coalesce(x ->> 'intention_type', x #>> '{attributes,intention_type}'), '')
    from pg_catalog.jsonb_array_elements(p_payload -> 'nodes') with ordinality as e(x, o);
    insert into taxonomy.mappings (version_id, from_id, relation, to_id, strength, context_condition, review_status, high_sensitivity, attributes)
    select distinct on (m ->> 'from', m ->> 'relation', m ->> 'to')
           v_id, m ->> 'from', m ->> 'relation', m ->> 'to', nullif(m ->> 'strength', ''),
           case when pg_catalog.jsonb_typeof(coalesce(m -> 'context', m -> 'context_condition')) = 'null' then null
                else coalesce(m -> 'context', m -> 'context_condition') end,
           nullif(coalesce(m ->> 'review_status', m ->> 'status'), ''), coalesce(m ->> 'sensitivity' = 'high', false),
           m - array['from', 'relation', 'to', 'strength', 'context', 'context_condition', 'review_status', 'status', 'review']
    from pg_catalog.jsonb_array_elements(v_all) m
    order by m ->> 'from', m ->> 'relation', m ->> 'to';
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
  -- Every node a context condition names is a node of this version.
  select pg_catalog.string_agg(distinct m.from_id || ' ' || m.relation || ' ' || m.to_id || ': ' || (x #>> '{}'), ', ') into v_bad
  from taxonomy.mappings m
  cross join lateral pg_catalog.jsonb_each(m.context_condition) e
  cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(e.value) = 'array' then e.value else '[]'::jsonb end) x
  where m.version_id = v_id and not exists (select 1 from taxonomy.nodes n where n.version_id = v_id and n.id = (x #>> '{}'));
  if v_bad is not null then
    raise exception 'invalid_taxonomy' using errcode = 'P0001', detail = 'Context conditions naming unknown nodes: ' || pg_catalog.left(v_bad, 400);
  end if;

  select count(*) into v_nodes from taxonomy.nodes where version_id = v_id;
  select count(*) into v_maps from taxonomy.mappings where version_id = v_id;
  insert into taxonomy.changes (version_id, action, after, reason, changed_by)
  values (v_id, 'load', pg_catalog.jsonb_build_object('release', v_release, 'nodes', v_nodes, 'mappings', v_maps,
                                                      'pending_human_review', (select count(*) from taxonomy.mappings where version_id = v_id
                                                                                and review_status = 'pending_human_review'),
                                                      'source', (select v.source from taxonomy.versions v where v.id = v_id)),
          v_reason, p_actor);
  return v_id;
end;
$$;
comment on function taxonomy.load_version(jsonb, text, text) is 'Loads a whole taxonomy release (scripts/taxonomy/load.mjs output, v0.1 or v0.2) as a draft version, after validating ids, kinds, parents, merges, legacy slugs, intention types and mappings (strength, context condition, review status; never active, a load records no review; high-sensitivity mappings wait for human review); recorded with the reason. Owner only.';

-- A mapping's review: the decision, the human reviewer (required for
-- active) and the reason, recorded in taxonomy.changes.
create function taxonomy.review_mapping(p_version bigint, p_from text, p_relation text, p_to text, p_decision text, p_reviewer text,
                                        p_actor text, p_reason text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_reviewer text := taxonomy.clean_text(p_reviewer, 120);
  v_status text;
  v_old taxonomy.mappings;
begin
  if p_actor is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_decision is null or p_decision not in ('proposed_active', 'pending_human_review', 'active', 'retired') then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'The decision is proposed_active, pending_human_review, active or retired.';
  end if;
  if p_decision = 'active' and (v_reviewer is null or char_length(v_reviewer) < 2) then
    raise exception 'reviewer_required' using errcode = 'P0001', detail = 'A mapping becomes active only with a recorded human reviewer.';
  end if;
  select v.status into v_status from taxonomy.versions v where v.id = p_version for update;
  if v_status is null or v_status = 'retired' then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Only a draft or the active version can be reviewed.';
  end if;
  select m.* into v_old from taxonomy.mappings m
  where m.version_id = p_version and m.from_id = p_from and m.relation = p_relation and m.to_id = p_to for update;
  if v_old.from_id is null then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'No such mapping in this version.';
  end if;
  if v_old.high_sensitivity and p_decision = 'proposed_active' then
    raise exception 'human_review_required' using errcode = 'P0001', detail = 'A high-sensitivity mapping is used only once a human reviewer makes it active.';
  end if;
  update taxonomy.mappings
  set review_status = p_decision,
      reviewed_by = case when p_decision in ('active', 'retired') then v_reviewer end,
      reviewed_at = case when p_decision in ('active', 'retired') and v_reviewer is not null then pg_catalog.now() end
  where version_id = p_version and from_id = p_from and relation = p_relation and to_id = p_to;
  insert into taxonomy.changes (version_id, node_id, action, before, after, reason, changed_by)
  values (p_version, p_from, 'mapping_review',
          pg_catalog.jsonb_build_object('mapping', pg_catalog.jsonb_build_array(p_from, p_relation, p_to), 'review_status', v_old.review_status,
                                        'reviewed_by', v_old.reviewed_by),
          pg_catalog.jsonb_build_object('mapping', pg_catalog.jsonb_build_array(p_from, p_relation, p_to), 'review_status', p_decision,
                                        'reviewed_by', case when p_decision in ('active', 'retired') then v_reviewer end,
                                        'high_sensitivity', v_old.high_sensitivity),
          v_reason, p_actor);
end;
$$;
comment on function taxonomy.review_mapping(bigint, text, text, text, text, text, text, text) is 'Records a decision on one mapping of a draft or the active version: proposed_active (ordinary mappings only), pending_human_review, active (requires a human reviewer, recorded) or retired; with the reason, in taxonomy.changes. Owner only.';
revoke all on function taxonomy.review_mapping(bigint, text, text, text, text, text, text, text) from public, anon, authenticated, service_role;

-- The mappings in use (server, stream D): the active version's mappings that
-- are proposed_active or active, between active nodes.
create function taxonomy.usable_mappings()
returns table (from_id text, relation text, to_id text, strength text, context_condition jsonb, high_sensitivity boolean, review_status text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.from_id, m.relation, m.to_id, m.strength, m.context_condition, m.high_sensitivity, m.review_status
  from taxonomy.mappings m
  join taxonomy.nodes f on f.version_id = m.version_id and f.id = m.from_id and f.status = 'active'
  join taxonomy.nodes t on t.version_id = m.version_id and t.id = m.to_id and t.status = 'active'
  where m.version_id = taxonomy.active_version() and m.review_status in ('proposed_active', 'active');
$$;
comment on function taxonomy.usable_mappings() is 'The mappings in use: those of the active taxonomy version that are proposed_active (ordinary) or active (human reviewed), between active nodes, with strength and context condition. A context condition must hold for the mapping to apply. Server use only (stream D).';
revoke all on function taxonomy.usable_mappings() from public, anon, authenticated;
grant execute on function taxonomy.usable_mappings() to service_role;

-- The member read, as 20270104000000, with only mappings in use.
create or replace function public.app_taxonomy()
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
                          where m.version_id = v_version and m.review_status in ('proposed_active', 'active')), '[]'::jsonb));
end;
$$;
comment on function public.app_taxonomy() is 'The active taxonomy version for signed-in members (SP-MVP-EXT-001 foundations): its release, active nodes (never problems, never intention types) and the mappings in use between them (never pending review or retired). Reference data, no personal data. available is false and the lists empty while no version is active or neither the focus_areas nor the creator_profiles switch is on.';

-- Founder: one version's mappings with their review, and the review itself.
create function public.app_founder_taxonomy_mappings(p_version bigint, p_review_status text default null)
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
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'from', m.from_id, 'relation', m.relation, 'to', m.to_id, 'strength', m.strength, 'context', m.context_condition,
                     'review_status', m.review_status, 'high_sensitivity', m.high_sensitivity, 'reviewed_by', m.reviewed_by,
                     'reviewed_at', m.reviewed_at, 'attributes', m.attributes)
                   order by m.high_sensitivity desc, m.review_status, m.from_id, m.relation, m.to_id)
                   from taxonomy.mappings m
                   where m.version_id = p_version and (p_review_status is null or m.review_status = p_review_status)), '[]'::jsonb);
end;
$$;
comment on function public.app_founder_taxonomy_mappings(bigint, text) is 'Founder: the mappings of one taxonomy version with strength, context condition, review status (optionally only one), high sensitivity and the recorded reviewer; high-sensitivity first.';

create function public.app_founder_taxonomy_review_mapping(p_version bigint, p_from text, p_relation text, p_to text, p_decision text,
                                                            p_reviewer text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform taxonomy.review_mapping(p_version, p_from, p_relation, p_to, p_decision,
                                  coalesce(nullif(pg_catalog.btrim(coalesce(p_reviewer, '')), ''), 'founder:' || v_uid::text),
                                  'founder:' || v_uid::text, p_reason);
end;
$$;
comment on function public.app_founder_taxonomy_review_mapping(bigint, text, text, text, text, text, text) is 'Founder: records a review decision on one mapping (proposed_active for ordinary mappings, pending_human_review, active or retired) with the human reviewer (the founder unless a designated reviewer is named) and a reason.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_founder_taxonomy_mappings(bigint, text)',
                           'public.app_founder_taxonomy_review_mapping(bigint, text, text, text, text, text, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Member preferences.

-- The list limits in one place. Technical safeguards, not product values:
-- 200 for the taxonomy lists; the founder's "up to three current priorities";
-- the legacy 17-interest lists keep 5 and 3 until member_preferences is on.
create function taxonomy.selection_limit(p_list text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case p_list
    when 'priorities' then 3
    when 'interests' then case when ops.feature_on('member_preferences') then 200 else 5 end
    when 'posting_topics' then case when ops.feature_on('member_preferences') then 200 else 3 end
    else 200 end;
$$;
comment on function taxonomy.selection_limit(text) is 'How many items a member may choose: 200 (a technical safeguard) for focus areas and creator profile lists; at most 3 current priorities; the legacy interests (5) and posting topics (3) lift to 200 while the member_preferences switch is on. Server use only.';
revoke all on function taxonomy.selection_limit(text) from public, anon, authenticated;

create table focus.member_introduction (
  member_id  uuid not null references public.profiles (id) on delete cascade,
  choice     text not null check (choice in ('learn_explore', 'connect', 'create_share')),
  chosen_at  timestamptz not null default pg_catalog.now(),
  primary key (member_id, choice)
);
comment on table focus.member_introduction is 'The optional introduction (any of learn and explore, connect with people, create and share). Changeable at any time; never a creator or consumer type; grants and refuses nothing. Private.';
alter table focus.member_introduction enable row level security;
revoke all on table focus.member_introduction from public, anon, authenticated, service_role;
create trigger member_introduction_register after delete on focus.member_introduction
referencing old table as gone for each statement execute function focus.register_removal();

-- Everything stored about one member here, now with the introduction.
create or replace function focus.member_view(p_member uuid, p_available boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when not p_available then
    pg_catalog.jsonb_build_object('available', false, 'intents', '[]'::jsonb, 'selections', '[]'::jsonb, 'consents', '[]'::jsonb,
                                  'personalisation_paused', false, 'introduction', '[]'::jsonb)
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
    'personalisation_paused', coalesce((select st.personalisation_paused from focus.member_settings st where st.member_id = p_member), false),
    'introduction', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('choice', t.choice, 'chosen_at', t.chosen_at)
                                                          order by pg_catalog.array_position(array['learn_explore', 'connect', 'create_share'], t.choice))
                              from focus.member_introduction t where t.member_id = p_member), '[]'::jsonb))
  end;
$$;
comment on function focus.member_view(uuid, boolean) is 'Everything the focus store holds about one member (intents, focus areas with priority, consent records with times and wording versions, the pause, the optional introduction), with current labels. Never a problem or an intention type. Server use only, by the owner-only member functions.';

create function public.app_set_member_introduction(p_choices text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ids text[] := coalesce(array(select distinct x from unnest(coalesce(p_choices, '{}'::text[])) x where x is not null), '{}');
begin
  if not ops.feature_on('member_preferences') or not ops.feature_on('focus_areas') then
    raise exception 'focus_unavailable' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_ids) x where x not in ('learn_explore', 'connect', 'create_share')) then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'Choose any of learn_explore, connect and create_share.';
  end if;
  perform social.content_rate_check(v_uid, array['focus_setting'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'focus_setting');
  delete from focus.member_introduction where member_id = v_uid and not (choice = any (v_ids));
  insert into focus.member_introduction (member_id, choice) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  return focus.member_view(v_uid, true);
end;
$$;
comment on function public.app_set_member_introduction(text[]) is 'Replaces the signed-in member''s optional introduction: any of learn_explore, connect and create_share (none allowed). Changeable at any time; never a creator or consumer type and never restricts what the member can do. Refused (focus_unavailable) while member_preferences or focus_areas is off. 60 changes an hour. Own data only.';

-- Focus areas, as 20270104100000 with at most 200 and at most three priorities.
create or replace function public.app_set_focus_areas(p_selections jsonb)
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
  if pg_catalog.jsonb_typeof(v_items) <> 'array' or pg_catalog.jsonb_array_length(v_items) > taxonomy.selection_limit('focus_areas')
     or exists (select 1 from pg_catalog.jsonb_array_elements(v_items) x
                where pg_catalog.jsonb_typeof(x) <> 'object' or pg_catalog.jsonb_typeof(x -> 'id') is distinct from 'string'
                   or coalesce(pg_catalog.jsonb_typeof(x -> 'priority'), 'boolean') not in ('boolean', 'null'))
     or (select count(*) <> count(distinct x ->> 'id') from pg_catalog.jsonb_array_elements(v_items) x) then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'A list of focus areas, each once.';
  end if;
  -- Current priorities weight what the member sees; they never exclude the rest.
  if (select count(*) from pg_catalog.jsonb_array_elements(v_items) x where x -> 'priority' = 'true'::jsonb) > taxonomy.selection_limit('priorities') then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'At most three current priorities.';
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
comment on function public.app_set_focus_areas(jsonb) is 'Replaces the signed-in member''s focus areas: active taxonomy dimension, domain or focus area (aspiration) ids, at most 200 (a technical safeguard), of which at most three are current priorities (they weight, never exclude). Only the ids are stored: never a problem or an intention type. Under a high-tier dimension, refused (consent_required) without an active consent. Removed ones are deleted. Refused while the focus_areas switch is off. 60 changes an hour. Own data only.';

create or replace function public.app_clear_my_focus()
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
  delete from focus.member_introduction where member_id = v_uid;
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$$;
comment on function public.app_clear_my_focus() is 'Deletes everything the focus store holds about the signed-in member: intents, focus areas, consent records, the pause and the introduction. Works whatever the switch. Own data only.';

create or replace function ops.reapply_focus_deletions(p_events jsonb, p_backup_at timestamptz)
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
  delete from focus.member_introduction where member_id = any (v_members);
  insert into focus.member_settings (member_id, personalisation_paused)
  select p.id, true from public.profiles p where p.id = any (v_members)
  on conflict (member_id) do update set personalisation_paused = true, changed_at = pg_catalog.now();
  get diagnostics v_cleared = row_count;
  return pg_catalog.jsonb_build_object('members_cleared', v_cleared);
end;
$$;
comment on function ops.reapply_focus_deletions(jsonb, timestamptz) is 'Recovery only (founder, SQL editor): for each focus_areas register event after the backup, removes that member''s focus answers, consents and introduction again and pauses their personalisation.';

-- The legacy interests (17 slugs) and posting topics: the same functions,
-- with the limit read from taxonomy.selection_limit (5 and 3 while
-- member_preferences is off, as before).
create or replace function public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_identity text := nullif(lower(pg_catalog.btrim(coalesce(p_identity, ''))), '');
  v_bio text := nullif(pg_catalog.regexp_replace(coalesce(p_bio, ''), '^\s+|\s+$', '', 'g'), '');
  v_reason text := nullif(pg_catalog.regexp_replace(coalesce(p_follow_reason, ''), '^\s+|\s+$', '', 'g'), '');
  v_topics text[];
  v_onboarded boolean;
  v_limit integer := taxonomy.selection_limit('interests');
begin
  if v_identity is not null and v_identity not in ('creator', 'fan', 'both') then
    raise exception 'invalid_identity' using errcode = 'P0001', detail = 'Choose creator, fan or both.';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'bio_too_long' using errcode = 'P0001', detail = 'Keep your bio to 160 characters.';
  end if;
  if v_reason is not null and char_length(v_reason) > 140 then
    raise exception 'follow_reason_too_long' using errcode = 'P0001', detail = 'Keep this to 140 characters.';
  end if;
  if (v_bio is not null and v_bio ~ '[\u0001-\u001F\u007F-\u009F]')
     or (v_reason is not null and v_reason ~ '[\u0001-\u001F\u007F-\u009F]') then
    raise exception 'invalid_text' using errcode = 'P0001', detail = 'Use a single paragraph without special characters.';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_topics
  from unnest(coalesce(p_topics, '{}')) x where x is not null;
  if cardinality(v_topics) > v_limit then
    raise exception 'too_many_topics' using errcode = 'P0001', detail = pg_catalog.format('Choose up to %s interests.', v_limit);
  end if;
  if exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.topics t where t.slug = x and t.active)) then
    raise exception 'unknown_topic' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;

  v_onboarded := exists (select 1 from social.profile_details d where d.user_id = v_uid and d.onboarded_at is not null);

  -- The details row first: its row lock serialises concurrent saves by the
  -- same member, so the interests can never exceed the limit.
  insert into social.profile_details as d (user_id, identity, bio, follow_reason, onboarded_at)
  values (v_uid, v_identity, v_bio, v_reason, pg_catalog.now())
  on conflict (user_id) do update
    set identity = excluded.identity, bio = excluded.bio, follow_reason = excluded.follow_reason,
        onboarded_at = coalesce(d.onboarded_at, excluded.onboarded_at), updated_at = pg_catalog.now();

  delete from social.member_topics m where m.user_id = v_uid and m.topic <> all (v_topics);
  insert into social.member_topics (user_id, topic)
  select v_uid, x from unnest(v_topics) x
  on conflict do nothing;

  -- The first time setup is done (saved or skipped): follow the official
  -- account, as the setup screen says, and receive the welcome post (20261225000000).
  if not v_onboarded then
    perform social.official_onboarding_follow(v_uid);
  end if;
end;
$$;
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5, or 200 while member_preferences is on) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post.';

create or replace function public.app_set_creator_topics(p_topics text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_topics text[] := coalesce((select array_agg(distinct pg_catalog.btrim(t)) from unnest(coalesce(p_topics, '{}')) t
                               where pg_catalog.btrim(t) <> ''), '{}');
begin
  if cardinality(v_topics) > taxonomy.selection_limit('posting_topics') then
    raise exception 'too_many_posting_topics' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_topics) t where not exists (select 1 from social.topics s where s.slug = t and s.active)) then
    raise exception 'invalid_posting_topic' using errcode = 'P0001';
  end if;
  delete from social.creator_topics where user_id = v_uid and topic <> all (v_topics);
  insert into social.creator_topics (user_id, topic) select v_uid, t from unnest(v_topics) t on conflict do nothing;
  return (select coalesce(array_agg(c.topic order by s.sort_order), '{}') from social.creator_topics c
          join social.topics s on s.slug = c.topic where c.user_id = v_uid);
end;
$$;
comment on function public.app_set_creator_topics(text[]) is 'Sets what the member posts about (at most 3 active topics, or 200 while member_preferences is on). Optional; never restricts anything.';

do $$
begin
  revoke all on function public.app_set_member_introduction(text[]) from public, anon;
  grant execute on function public.app_set_member_introduction(text[]) to authenticated;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Creator profile privacy (P16, P17).

-- 200 characters. No text is ever cut: a longer stored description stops the migration.
do $$
begin
  if exists (select 1 from social.creator_profile_settings where char_length(background_description) > 200) then
    raise exception 'a stored background description is longer than 200 characters: ask the creator to shorten it before applying 20270108000000';
  end if;
end $$;
do $$
declare
  c text;
begin
  for c in select conname from pg_catalog.pg_constraint
           where conrelid = 'social.creator_profile_settings'::regclass and contype = 'c'
             and pg_catalog.pg_get_constraintdef(oid) ~ 'background_description' loop
    execute pg_catalog.format('alter table social.creator_profile_settings drop constraint %I', c);
  end loop;
end $$;
alter table social.creator_profile_settings add constraint creator_profile_settings_background_description_check check (
  background_description is null or (char_length(background_description) between 1 and 200 and background_description ~ '\S'
                                     and background_description !~ '[\u0001-\u001F\u007F-\u009F]'));

-- Background items, the background description and intended outcomes are always private for now.
update social.creator_profile_settings set outcomes_public = false, description_public = false, updated_at = pg_catalog.now()
where outcomes_public or description_public;
update social.creator_background set is_public = false where is_public;
alter table social.creator_profile_settings
  add constraint creator_profile_settings_private_for_now check (not outcomes_public and not description_public);
alter table social.creator_background add constraint creator_background_private_for_now check (not is_public);
comment on table social.creator_profile_settings is 'A creator''s short background description in their own words (at most 200 characters, one paragraph of plain text; display only, never used for matching) and what they chose to show: purposes and subjects are each private until made public; outcomes and the description are always private for now (P16, P17). No row means all private. Written only through public.app_set_creator_profile.';

-- The view: others see only shown subjects and purpose ids (never intent selections).
create or replace function taxonomy.creator_profile_view(p_member uuid, p_public_only boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with st as (
    select coalesce(s.purposes_public, false) as purposes_public, coalesce(s.subjects_public, false) as subjects_public,
           s.background_description
    from (select 1) one left join social.creator_profile_settings s on s.user_id = p_member
  )
  select pg_catalog.jsonb_build_object(
    'available', true,
    'purposes', case when p_public_only and not st.purposes_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.purpose_id, 'label', n.label) order by n.sort_order nulls last, c.purpose_id)
                from social.creator_purposes c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.purpose_id
                where c.user_id = p_member
                  and (not p_public_only or (coalesce(n.status, 'deprecated') <> 'deprecated' and n.kind = 'purpose'))), '[]'::jsonb) end,
    'subjects', case when p_public_only and not st.subjects_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.node_id, 'kind', c.kind, 'label', n.label) order by c.kind, n.sort_order nulls last, c.node_id)
                from social.creator_subjects c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.node_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    -- Always private for now: never in the public view.
    'outcomes', case when p_public_only then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.outcome_id,
                                                                          'label', coalesce(n.attributes ->> 'creator_label', n.label))
                                            order by n.sort_order nulls last, c.outcome_id)
                from social.creator_outcomes c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.outcome_id
                where c.user_id = p_member), '[]'::jsonb) end,
    'background', case when p_public_only then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(
                         pg_catalog.jsonb_build_object('type', b.background_type, 'type_label', t.label, 'subject', b.subject_id,
                                                       'subject_label', sn.label, 'self_declared', b.self_declared,
                                                       'verified', b.verified_at is not null, 'public', b.is_public,
                                                       'consent_text_id', b.consent_text_id, 'consented_at', b.consented_at,
                                                       'added_at', b.added_at)
                         order by t.sort_order nulls last, b.background_type, b.subject_id nulls first)
                from social.creator_background b
                left join taxonomy.nodes t on t.version_id = taxonomy.active_version() and t.id = b.background_type
                left join taxonomy.nodes sn on sn.version_id = taxonomy.active_version() and sn.id = b.subject_id
                where b.user_id = p_member), '[]'::jsonb) end,
    'description', case when p_public_only then null else st.background_description end,
    'visibility', case when p_public_only then null else
      pg_catalog.jsonb_build_object('purposes', st.purposes_public, 'subjects', st.subjects_public, 'outcomes', false, 'description', false,
                                    'always_private', pg_catalog.jsonb_build_array('outcomes', 'description', 'background')) end)
  from st;
$$;
comment on function taxonomy.creator_profile_view(uuid, boolean) is 'A creator''s declared profile (CR-03 to CR-06) with current wording; with p_public_only, only the subjects and purpose ids the creator chose to show (never sharing intents, background, description or outcomes, which are private for now). Server use only, by the creator profile functions.';

-- The setter, as 20270104200000 with: lists up to 200; the description up
-- to 200 characters; outcomes, description and background never shown.
create or replace function public.app_set_creator_profile(p_profile jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint := taxonomy.active_version();
  v_key text;
  v_ids text[];
  v_desc text;
  v_vis jsonb;
  b jsonb;
  v_type text;
  v_subject text;
  v_consent text;
  v_needs boolean;
  v_old jsonb;
begin
  if not ops.feature_on('creator_profiles') or v_version is null then
    raise exception 'creator_profile_unavailable' using errcode = 'P0001';
  end if;
  if p_profile is null or pg_catalog.jsonb_typeof(p_profile) <> 'object' or p_profile = '{}'::jsonb then
    raise exception 'invalid_creator_profile' using errcode = 'P0001';
  end if;
  for v_key in select pg_catalog.jsonb_object_keys(p_profile) loop
    if v_key not in ('purposes', 'subjects', 'outcomes', 'background', 'description', 'visibility') then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Unknown section: ' || v_key;
    end if;
    if v_key in ('purposes', 'subjects', 'outcomes', 'background')
       and (pg_catalog.jsonb_typeof(p_profile -> v_key) <> 'array'
            or pg_catalog.jsonb_array_length(p_profile -> v_key) > taxonomy.selection_limit('creator_lists')) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'At most 200 in ' || v_key;
    end if;
  end loop;
  -- Outcomes, the description and background are private for now (P16, P17): nothing can show them.
  if p_profile ? 'visibility' and pg_catalog.jsonb_typeof(p_profile -> 'visibility') = 'object'
     and ((p_profile -> 'visibility') -> 'outcomes' = 'true'::jsonb or (p_profile -> 'visibility') -> 'description' = 'true'::jsonb) then
    raise exception 'not_displayable' using errcode = 'P0001', detail = 'Intended outcomes and the background description stay private for now.';
  end if;
  if p_profile ? 'background' and pg_catalog.jsonb_typeof(p_profile -> 'background') = 'array'
     and exists (select 1 from pg_catalog.jsonb_array_elements(p_profile -> 'background') x
                 where pg_catalog.jsonb_typeof(x) = 'object' and x -> 'public' = 'true'::jsonb) then
    raise exception 'not_displayable' using errcode = 'P0001', detail = 'Background stays private for now.';
  end if;
  perform social.content_rate_check(v_uid, array['creator_profile'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'creator_profile');

  if p_profile ? 'purposes' then
    v_ids := array(select distinct x from pg_catalog.jsonb_array_elements_text(p_profile -> 'purposes') x);
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = x and n.status = 'active'
                 and n.kind in ('sharing_intent', 'purpose'))) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed purposes.';
    end if;
    delete from social.creator_purposes where user_id = v_uid and not (purpose_id = any (v_ids));
    insert into social.creator_purposes (user_id, purpose_id) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  end if;

  if p_profile ? 'subjects' then
    v_ids := array(select distinct x from pg_catalog.jsonb_array_elements_text(p_profile -> 'subjects') x);
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = x and n.status = 'active'
                 and n.kind in ('interest', 'topic'))) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed subjects.';
    end if;
    delete from social.creator_subjects where user_id = v_uid and not (node_id = any (v_ids));
    insert into social.creator_subjects (user_id, node_id, kind)
    select v_uid, n.id, n.kind from taxonomy.nodes n where n.version_id = v_version and n.id = any (v_ids)
    on conflict do nothing;
  end if;

  if p_profile ? 'outcomes' then
    v_ids := array(select distinct x from pg_catalog.jsonb_array_elements_text(p_profile -> 'outcomes') x);
    -- Offered to creators only where the seed says so (creator_selectable); stored whatever purposes are chosen.
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = x and n.status = 'active'
                 and n.kind = 'outcome' and coalesce(n.attributes -> 'creator_selectable', 'true'::jsonb) = 'true'::jsonb)) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed outcomes.';
    end if;
    delete from social.creator_outcomes where user_id = v_uid and not (outcome_id = any (v_ids));
    insert into social.creator_outcomes (user_id, outcome_id) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  end if;

  if p_profile ? 'background' then
    -- Items kept as they were keep their consent time and when they were added.
    v_old := coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(o)) from social.creator_background o where o.user_id = v_uid), '[]'::jsonb);
    delete from social.creator_background where user_id = v_uid;
    for b in select x from pg_catalog.jsonb_array_elements(p_profile -> 'background') x loop
      if pg_catalog.jsonb_typeof(b) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(b) k where k not in ('type', 'subject', 'public', 'consent_text_id'))
         or coalesce(pg_catalog.jsonb_typeof(b -> 'public'), 'boolean') not in ('boolean', 'null') then
        raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'A background is a type, an optional subject, whether it is shown, and any consent.';
      end if;
      v_type := b ->> 'type';
      v_subject := nullif(b ->> 'subject', '');
      v_consent := nullif(b ->> 'consent_text_id', '');
      if not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = v_type and n.status = 'active'
                     and n.kind = 'background_type')
         or (v_subject is not null and not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = v_subject
                                                   and n.status = 'active' and n.kind in ('interest', 'topic'))) then
        raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed backgrounds and subjects.';
      end if;
      -- Faith and values, or personal experience in an elevated or high subject: only with consent (09 section 15.3).
      v_needs := (select n.sensitivity = 'high' from taxonomy.nodes n where n.version_id = v_version and n.id = v_type)
                 or (v_type = 'bkg.personal_experience' and v_subject is not null
                     and (select n.sensitivity in ('elevated', 'high') from taxonomy.nodes n where n.version_id = v_version and n.id = v_subject));
      if v_needs and (v_consent is null or v_consent !~ '^[a-z0-9][a-z0-9._-]{2,63}$') then
        raise exception 'consent_required' using errcode = 'P0001', detail = v_type;
      end if;
      if not v_needs then
        v_consent := null;
      end if;
      begin
        insert into social.creator_background (user_id, background_type, subject_id, is_public, consent_text_id, consented_at, added_at)
        select v_uid, v_type, v_subject, false, v_consent,
               case when v_consent is not null
                    then coalesce((select (o ->> 'consented_at')::timestamptz from pg_catalog.jsonb_array_elements(v_old) o
                                   where o ->> 'background_type' = v_type and o ->> 'subject_id' is not distinct from v_subject
                                     and o ->> 'consent_text_id' = v_consent), pg_catalog.now()) end,
               coalesce((select (o ->> 'added_at')::timestamptz from pg_catalog.jsonb_array_elements(v_old) o
                         where o ->> 'background_type' = v_type and o ->> 'subject_id' is not distinct from v_subject), pg_catalog.now());
      exception when unique_violation or check_violation then
        raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Each background type and subject once, of the supported types.';
      end;
    end loop;
  end if;

  if p_profile ? 'description' or p_profile ? 'visibility' then
    insert into social.creator_profile_settings (user_id) values (v_uid) on conflict do nothing;
  end if;
  if p_profile ? 'description' then
    if pg_catalog.jsonb_typeof(p_profile -> 'description') not in ('string', 'null') then
      raise exception 'invalid_creator_profile' using errcode = 'P0001';
    end if;
    v_desc := nullif(pg_catalog.regexp_replace(coalesce(p_profile ->> 'description', ''), '^\s+|\s+$', '', 'g'), '');
    if v_desc is not null and (char_length(v_desc) > 200 or v_desc ~ '[\u0001-\u001F\u007F-\u009F]') then
      raise exception 'description_invalid' using errcode = 'P0001', detail = 'One paragraph of plain text, at most 200 characters.';
    end if;
    -- Nothing on Splitpost is verified (CR-12): the field can't claim it is.
    if v_desc ~* '\mverified\M|certified by splitpost' then
      raise exception 'description_claims_verification' using errcode = 'P0001', detail = 'Splitpost doesn''t verify anyone, so the description can''t say verified.';
    end if;
    update social.creator_profile_settings set background_description = v_desc, updated_at = pg_catalog.now() where user_id = v_uid;
  end if;
  if p_profile ? 'visibility' then
    v_vis := p_profile -> 'visibility';
    if pg_catalog.jsonb_typeof(v_vis) <> 'object'
       or exists (select 1 from pg_catalog.jsonb_each(v_vis) e
                  where e.key not in ('purposes', 'subjects', 'outcomes', 'description') or pg_catalog.jsonb_typeof(e.value) <> 'boolean') then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Visibility is shown or not for purposes and subjects.';
    end if;
    update social.creator_profile_settings
    set purposes_public = coalesce((v_vis ->> 'purposes')::boolean, purposes_public),
        subjects_public = coalesce((v_vis ->> 'subjects')::boolean, subjects_public),
        updated_at = pg_catalog.now()
    where user_id = v_uid;
  end if;
  return taxonomy.creator_profile_view(v_uid, false);
end;
$$;
comment on function public.app_set_creator_profile(jsonb) is 'Replaces the sections given of the signed-in member''s creator profile (purposes, subjects, outcomes, background, description, visibility); sections not given are kept. Active taxonomy ids only; at most 200 per list; the description at most 200 characters; only subjects and purposes can be shown (outcomes, the description and background stay private for now: not_displayable); background is always self-declared and never verified; faith and values, or personal experience in an elevated or high subject, needs a consent wording id. Refused while the creator_profiles switch is off. 60 changes an hour. Own data only.';

-- ---------------------------------------------------------------------------
-- 5. P18: opt-in to the observed creator summary.

create schema signals;
comment on schema signals is 'SP-MVP-EXT-001 P18: creators'' permissions for creator-level signals (the observed creator summary). PRIVATE: members reach their own rows only through public.app_*observed_summary_consent; the server reads one answer, signals.observed_summary_allowed(member) (stream D). Never read by ads, rewards or insights.';
revoke all on schema signals from public, anon, authenticated, service_role;
grant usage on schema signals to service_role;
alter default privileges in schema signals revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema signals revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema signals revoke all on functions from public, anon, authenticated, service_role;

create table signals.observed_summary_consents (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  scope            text not null check (scope in ('recommendation_signal', 'public_display')),
  action           text not null check (action in ('opt_in', 'withdraw')),
  consent_text_id  text check (consent_text_id is null or consent_text_id ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  source           text not null default 'member' check (source in ('member', 'restore')),
  recorded_at      timestamptz not null default pg_catalog.now(),
  constraint observed_summary_consents_wording check ((action = 'opt_in') = (consent_text_id is not null)),
  constraint observed_summary_consents_member_opts_in check (action = 'withdraw' or source = 'member')
);
create index observed_summary_consents_latest on signals.observed_summary_consents (user_id, scope, id desc);
comment on table signals.observed_summary_consents is 'P18: a creator''s opt-ins to, and withdrawals from, the use of their observed creator summary (as a creator-level recommendation signal, or for public display), with the consent wording version and time. Append-only history; the latest row per scope is the state. Deleted only with the account. Written only through public.app_set_observed_summary_consent (and the restore function).';
alter table signals.observed_summary_consents enable row level security;
revoke all on table signals.observed_summary_consents from public, anon, authenticated, service_role;
revoke all on sequence signals.observed_summary_consents_id_seq from public, anon, authenticated, service_role;

create function signals.consents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Rows go only with the account (the cascade runs once the profile is gone).
  if tg_op = 'DELETE' and not exists (select 1 from public.profiles p where p.id = old.user_id) then
    return old;
  end if;
  raise exception 'observed_summary_consents is append-only';
end;
$$;
revoke all on function signals.consents_guard() from public, anon, authenticated;
create trigger observed_summary_consents_guard before update or delete on signals.observed_summary_consents
for each row execute function signals.consents_guard();
create trigger observed_summary_consents_no_truncate before truncate on signals.observed_summary_consents
for each statement execute function ops.history_append_only();

-- The deletion register takes creator_signals (widened from the lists in force).
do $$
declare
  v_kinds text[];
begin
  v_kinds := array(select m[1] from pg_catalog.regexp_matches(
                     (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                      where c.conrelid = 'ops.deletion_register'::regclass and c.conname = 'deletion_register_kind_check'),
                     '''([a-z_]+)''', 'g') m);
  if not ('account' = any (v_kinds)) or not ('focus_areas' = any (v_kinds)) then
    raise exception 'the deletion register kinds could not be read';
  end if;
  if not ('creator_signals' = any (v_kinds)) then
    v_kinds := v_kinds || 'creator_signals'::text;
  end if;
  alter table ops.deletion_register drop constraint deletion_register_kind_check;
  execute pg_catalog.format('alter table ops.deletion_register add constraint deletion_register_kind_check check (kind in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_kinds) with ordinality as l(x, o)));
end $$;

create function signals.register_withdrawal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.action = 'withdraw' and new.source = 'member' then
    insert into ops.deletion_register (kind, target_id, event) values ('creator_signals', new.user_id, 'changed');
  end if;
  return null;
end;
$$;
comment on function signals.register_withdrawal() is 'Writes the member id (only) to the deletion register when a creator withdraws an observed summary opt-in, so a backup restore cannot bring the opt-in back.';
revoke all on function signals.register_withdrawal() from public, anon, authenticated;
create trigger observed_summary_consents_register after insert on signals.observed_summary_consents
for each row execute function signals.register_withdrawal();

-- Whether a member's latest decision for a scope is an opt-in.
create function signals.consent_state(p_member uuid, p_scope text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.action = 'opt_in' from signals.observed_summary_consents c
                   where c.user_id = p_member and c.scope = p_scope order by c.id desc limit 1), false);
$$;
comment on function signals.consent_state(uuid, text) is 'Whether the member''s latest observed summary decision for the scope is an opt-in (false when none). Server use only.';
revoke all on function signals.consent_state(uuid, text) from public, anon, authenticated;

-- What stream D reads: may this creator's observed summary be used as a
-- creator-level recommendation signal? False unless every switch is on and
-- the creator opted in. Never says anything about sensitive topics: those
-- are withheld from the summary itself.
create function signals.observed_summary_allowed(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member is not null
     and ops.feature_on('observed_summary_consent') and ops.feature_on('content_classification') and ops.feature_on('creator_profiles')
     and signals.consent_state(p_member, 'recommendation_signal');
$$;
comment on function signals.observed_summary_allowed(uuid) is 'P18, for stream D: true only when the observed_summary_consent, content_classification and creator_profiles switches are on and the creator''s latest decision is an opt-in to the recommendation signal. Individual public posts are classified and discovered separately. Server use only.';
revoke all on function signals.observed_summary_allowed(uuid) from public, anon, authenticated;
grant execute on function signals.observed_summary_allowed(uuid) to service_role;

-- The member's own decisions: the state per scope and the whole history (their access copy).
create function signals.consent_view(p_member uuid, p_available boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'available', p_available,
    'recommendation_signal', signals.consent_state(p_member, 'recommendation_signal'),
    'public_display', signals.consent_state(p_member, 'public_display'),
    'history', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                  'scope', c.scope, 'action', c.action, 'consent_text_id', c.consent_text_id, 'source', c.source,
                                  'recorded_at', c.recorded_at) order by c.id)
                         from signals.observed_summary_consents c where c.user_id = p_member), '[]'::jsonb));
$$;
revoke all on function signals.consent_view(uuid, boolean) from public, anon, authenticated;

create function public.app_my_observed_summary_consent()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return signals.consent_view(v_uid, ops.feature_on('observed_summary_consent'));
end;
$$;
comment on function public.app_my_observed_summary_consent() is 'P18: the signed-in creator''s own decisions on their observed creator summary: whether it may be used as a recommendation signal or displayed publicly, and every opt-in and withdrawal with its wording version and time (their access copy). available says whether opting in is offered (observed_summary_consent switch). Own data only.';

create function public.app_set_observed_summary_consent(p_scope text, p_opt_in boolean, p_consent_text text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_current boolean;
begin
  if p_scope is null or p_scope not in ('recommendation_signal', 'public_display') or p_opt_in is null then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'The scope is recommendation_signal or public_display.';
  end if;
  -- One decision at a time per member.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('observed_consent:' || v_uid::text, 0));
  v_current := signals.consent_state(v_uid, p_scope);
  if p_opt_in then
    if not ops.feature_on('observed_summary_consent') then
      raise exception 'observed_summary_unavailable' using errcode = 'P0001';
    end if;
    if p_consent_text is null or p_consent_text !~ '^[a-z0-9][a-z0-9._-]{2,63}$' then
      raise exception 'invalid_request' using errcode = 'P0001', detail = 'An opt-in names the consent wording version.';
    end if;
    perform social.content_rate_check(v_uid, array['creator_profile'], 60);
    if not v_current then
      insert into social.content_actions (member_id, action) values (v_uid, 'creator_profile');
      insert into signals.observed_summary_consents (user_id, scope, action, consent_text_id) values (v_uid, p_scope, 'opt_in', p_consent_text);
    end if;
  elsif v_current then
    -- Withdrawing always works, whatever the switch.
    insert into signals.observed_summary_consents (user_id, scope, action) values (v_uid, p_scope, 'withdraw');
  end if;
  return signals.consent_view(v_uid, ops.feature_on('observed_summary_consent'));
end;
$$;
comment on function public.app_set_observed_summary_consent(text, boolean, text) is 'P18: the signed-in creator opts in to (with the consent wording version) or withdraws from the use of their observed creator summary as a recommendation signal or for public display; recorded with the time, history kept. Opting in is refused (observed_summary_unavailable) while the observed_summary_consent switch is off and rate limited; withdrawing always works. Own data only.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_my_observed_summary_consent()', 'public.app_set_observed_summary_consent(text, boolean, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Recovery only (docs/RECOVERY.md; founder, SQL editor): for every
-- creator_signals event after the backup, records a withdrawal of each scope
-- the member is opted in to again, so a withdrawn opt-in never comes back.
create function ops.reapply_creator_signal_withdrawals(p_events jsonb, p_backup_at timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_members uuid[];
  v_withdrawn integer := 0;
begin
  if p_backup_at is null or p_events is null or pg_catalog.jsonb_typeof(p_events) <> 'array' then
    raise exception 'reapply_creator_signal_withdrawals needs the events (a JSON array) and the backup time';
  end if;
  v_members := array(
    select distinct (x ->> 'target_id')::uuid
    from pg_catalog.jsonb_array_elements(p_events) x
    where x ->> 'kind' = 'creator_signals' and coalesce(x ->> 'change', x ->> 'event') = 'changed'
      and (x ->> 'occurred_at')::timestamptz > p_backup_at);
  insert into signals.observed_summary_consents (user_id, scope, action, source)
  select p.id, s.scope, 'withdraw', 'restore'
  from public.profiles p cross join unnest(array['recommendation_signal', 'public_display']) s(scope)
  where p.id = any (v_members) and signals.consent_state(p.id, s.scope);
  get diagnostics v_withdrawn = row_count;
  return pg_catalog.jsonb_build_object('withdrawals_recorded', v_withdrawn);
end;
$$;
comment on function ops.reapply_creator_signal_withdrawals(jsonb, timestamptz) is 'Recovery only (founder, SQL editor): for each creator_signals register event after the backup, records a withdrawal (source restore) of every observed summary opt-in that member has again.';
revoke all on function ops.reapply_creator_signal_withdrawals(jsonb, timestamptz) from public, anon, authenticated, service_role;

-- The observed creator summary, as 20270106500000 with the P18 state. Still
-- the creator and the founder only, whatever the opt-in; high-sensitivity
-- topics stay withheld (counted only): a creator-level aggregate of sensitive
-- topics reads as a statement about the person. Each own post's labels stay
-- reviewable by the creator one post at a time (content level).
-- Integration 2 (founder direction section 5, "the most protective applicable
-- privacy rule where classifications overlap"): a topic counts for a post at
-- that post's most protective tier, the strictest of the topic's own tier and
-- every live label on the post (any facet, unreviewed ones included; an id the
-- active version does not know counts as high), the rule B2 applies to hybrid
-- labels and proposals (intel.post_sensitivity). A topic seen only on posts
-- whose tier is high is withheld (counted only); a shown topic reports the
-- strictest tier of the posts it is counted on.
create or replace function public.app_observed_creator_profile(p_member uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_target uuid := coalesce(p_member, v_uid);
  v_founder boolean := false;
  v_states text[] := array['accepted', 'confirmed'];
  v_version bigint := taxonomy.active_version();
  v_shadow boolean := coalesce((select s.shadow_mode from intel.settings s where s.id), true);
  v_opt_in text;
  v_consent jsonb;
begin
  if v_target <> v_uid then
    -- Anyone else's observed profile: the founder only (raises not_founder otherwise).
    perform social.current_founder();
    v_founder := true;
  else
    v_founder := exists (select 1 from ops.member_access a where a.user_id = v_uid and a.cohort = 'founder');
  end if;
  -- P18: pending until the observed_summary_consent switch is on, then the creator's own decision.
  if ops.feature_on('observed_summary_consent') then
    v_opt_in := case when signals.consent_state(v_target, 'recommendation_signal') then 'opted_in' else 'not_opted_in' end;
    v_consent := pg_catalog.jsonb_build_object('recommendation_signal', signals.consent_state(v_target, 'recommendation_signal'),
                                               'public_display', signals.consent_state(v_target, 'public_display'));
  else
    v_opt_in := 'pending_p18';
    v_consent := null;
  end if;
  if not ops.feature_on('content_classification') or not ops.feature_on('creator_profiles') or v_version is null then
    return pg_catalog.jsonb_build_object('available', false, 'opt_in', v_opt_in, 'consent', v_consent, 'topics', '[]'::jsonb, 'purposes', '[]'::jsonb);
  end if;
  if v_founder then
    v_states := v_states || 'needs_review'::text;
  end if;
  return (
    with live as (
      select p.id from social.posts p where p.author_id = v_target and p.deleted_at is null
    ),
    post_tier as (
      -- Each live post's most protective tier over all its live labels (3 high, 2 elevated, 1 standard).
      select x.post_id, max(case coalesce(t.sensitivity, 'high') when 'high' then 3 when 'elevated' then 2 else 1 end) as tier
      from intel.post_labels x join live on live.id = x.post_id
      left join taxonomy.nodes t on t.version_id = v_version and t.id = x.node_id
      where x.review_state in ('accepted', 'needs_review', 'confirmed')
      group by x.post_id
    ),
    lab as (
      select x.post_id, x.facet, x.node_id, x.review_state, x.created_at, coalesce(pt.tier, 1) as post_tier
      from intel.post_labels x join live on live.id = x.post_id
      left join post_tier pt on pt.post_id = x.post_id
      where x.facet in ('topic', 'purpose') and x.review_state = any (v_states)
    ),
    eff as (
      select lab.*, n.label, n.sort_order,
             greatest(case n.sensitivity when 'high' then 3 when 'elevated' then 2 else 1 end, lab.post_tier) as tier
      from lab join taxonomy.nodes n on n.version_id = v_version and n.id = lab.node_id and n.status <> 'deprecated'
    ),
    agg as (
      -- Topics count only on posts below high at their most protective tier; purposes as before.
      select e.facet, e.node_id,
             count(distinct e.post_id) filter (where e.facet <> 'topic' or e.tier < 3) as posts,
             max(e.created_at) filter (where e.facet <> 'topic' or e.tier < 3) as last_at,
             coalesce(bool_or(e.review_state = 'needs_review') filter (where e.facet <> 'topic' or e.tier < 3), false) as includes_shadow,
             case when e.facet = 'topic' and count(*) filter (where e.tier < 3) = 0 then 'high'
                  when max(e.tier) filter (where e.tier < 3) = 2 then 'elevated' else 'standard' end as sensitivity,
             e.label, e.sort_order
      from eff e
      group by e.facet, e.node_id, e.label, e.sort_order
    )
    select pg_catalog.jsonb_build_object(
      'available', true,
      'kind', 'observed',
      'opt_in', v_opt_in,
      'consent', v_consent,
      'viewer', case when v_target = v_uid then 'self' else 'founder' end,
      'includes_shadow', v_founder,
      'shadow_mode', v_shadow,
      'live_posts', (select count(*) from live),
      'classified_posts', (select count(distinct lab.post_id) from lab),
      'topics', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.node_id, 'label', a.label, 'posts', a.posts,
                                  'last_at', a.last_at, 'shadow', a.includes_shadow, 'sensitivity', a.sensitivity)
                                  order by a.posts desc, a.sort_order, a.node_id)
                          from agg a where a.facet = 'topic' and a.sensitivity <> 'high'), '[]'::jsonb),
      'purposes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.node_id, 'label', a.label, 'posts', a.posts,
                                    'last_at', a.last_at, 'shadow', a.includes_shadow) order by a.posts desc, a.sort_order, a.node_id)
                            from agg a where a.facet = 'purpose'), '[]'::jsonb),
      'withheld_sensitive_topics', (select count(*) from agg a where a.facet = 'topic' and a.sensitivity = 'high'),
      'sensitive_labels_reviewable', 'per_post',
      'computed_at', pg_catalog.now()));
end;
$$;
comment on function public.app_observed_creator_profile(uuid) is 'CR-07 foundations: what a creator''s live posts are about (topics and purposes from accepted or confirmed labels, counted per post), computed on read. Only the creator (own, p_member null or self) and the founder (any member, also unreviewed shadow labels) get an answer, opted in or not. Never public, never used for ranking, ads, rewards or insights (a recommendation signal only through the P18 opt-in, signals.observed_summary_allowed). Distinct from the declared profile, which it never reads or changes. No problems, perspectives or high-sensitivity topics (counted only; each post''s labels stay reviewable by its author); a topic counts for a post at the post''s most protective tier over all its live labels, so a topic seen only on high-tier posts is withheld too. opt_in: pending_p18 while observed_summary_consent is off, then opted_in or not_opted_in. available false while content_classification or creator_profiles is off or no taxonomy is active.';
