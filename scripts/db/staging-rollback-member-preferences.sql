-- Staging only: undoes 20270108000000 (SP-MVP-EXT-001 round 2, stream A2:
-- the Needs Matrix v0.2 structure in the taxonomy, the member preferences,
-- creator profile privacy and the P18 opt-in). Never run it against a
-- Production project. Tested locally by
-- scripts/db/rollback-member-preferences-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-preferences.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING MEMBER PREFERENCES' -f ...
--
-- Restores the twelve functions it redefined exactly as 20261225000000 to
-- 20270106500000 left them (definitions and descriptions; their grants never
-- changed), drops its own functions, the introduction table and the signals
-- schema, removes the intention type and the mapping strength, context and
-- review columns, puts back the 280 character description limit and drops
-- the always-private constraints (every stored row is private, so nothing
-- becomes visible), and removes only the names it added to the switch,
-- taxonomy change and deletion register lists, its two switches and the
-- migration record. Every member, taxonomy version, node, mapping, focus
-- answer and creator profile is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, either switch is on or was ever changed (its
-- history is kept), an introduction, an opt-in or withdrawal, a
-- creator_signals register row or a mapping review is recorded, a node has
-- an intention type or a mapping a strength, context, other seed fields or
-- a retired status
-- (they would be lost, or a retired mapping would come back into use), or
-- another function uses an object of 20270108000000.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING MEMBER PREFERENCES' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING MEMBER PREFERENCES';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270108000000')
     or (select count(*) from ops.feature_switches where feature in ('member_preferences', 'observed_summary_consent')) <> 2
     or to_regclass('focus.member_introduction') is null or to_regclass('signals.observed_summary_consents') is null
     or to_regprocedure('public.app_set_member_introduction(text[])') is null
     or to_regprocedure('public.app_set_observed_summary_consent(text, boolean, text)') is null
     or to_regprocedure('taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)') is null
     or to_regprocedure('taxonomy.selection_limit(text)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'taxonomy.mappings'::regclass and attname = 'review_status' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = 'taxonomy.nodes'::regclass and attname = 'intention_type' and not attisdropped) then
    raise exception 'refused: expected objects are missing (20270108000000 member preferences), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270108000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature in ('member_preferences', 'observed_summary_consent') and enabled)
     or exists (select 1 from ops.feature_switch_events where feature in ('member_preferences', 'observed_summary_consent')) then
    raise exception 'refused, nothing changed: the member_preferences or observed_summary_consent switch was changed (its history is kept)';
  end if;
  if exists (select 1 from focus.member_introduction) or exists (select 1 from signals.observed_summary_consents)
     or exists (select 1 from ops.deletion_register where kind = 'creator_signals') then
    raise exception 'refused, nothing changed: introductions, observed summary decisions or their register rows are recorded (they are kept)';
  end if;
  if exists (select 1 from taxonomy.changes where action = 'mapping_review')
     or exists (select 1 from taxonomy.mappings where reviewed_by is not null or strength is not null or context_condition is not null or attributes <> '{}'::jsonb or review_status = 'retired')
     or exists (select 1 from taxonomy.nodes where intention_type is not null) then
    raise exception 'refused, nothing changed: a mapping review, an intention type, or a mapping strength, context or retirement is recorded (it would be lost)';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(array[
                 'taxonomy.valid_context(jsonb)', 'taxonomy.mapping_defaults()', 'taxonomy.guard()', 'taxonomy.load_version(jsonb, text, text)',
                 'taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)', 'taxonomy.usable_mappings()', 'public.app_taxonomy()',
                 'public.app_founder_taxonomy_mappings(bigint, text)', 'public.app_founder_taxonomy_review_mapping(bigint, text, text, text, text, text, text)',
                 'taxonomy.selection_limit(text)', 'focus.member_view(uuid, boolean)', 'public.app_set_member_introduction(text[])',
                 'public.app_set_focus_areas(jsonb)', 'public.app_clear_my_focus()', 'ops.reapply_focus_deletions(jsonb, timestamptz)',
                 'public.app_set_profile_details(text, text, text, text[])', 'public.app_set_creator_topics(text[])',
                 'taxonomy.creator_profile_view(uuid, boolean)', 'public.app_set_creator_profile(jsonb)',
                 'signals.consents_guard()', 'signals.register_withdrawal()', 'signals.consent_state(uuid, text)',
                 'signals.observed_summary_allowed(uuid)', 'signals.consent_view(uuid, boolean)', 'public.app_my_observed_summary_consent()',
                 'public.app_set_observed_summary_consent(text, boolean, text)', 'ops.reapply_creator_signal_withdrawals(jsonb, timestamptz)',
                 'public.app_observed_creator_profile(uuid)']) x)
               and (p.prosrc ~ '(signals\.|focus\.member_introduction|taxonomy\.(valid_context|mapping_defaults|review_mapping|usable_mappings|selection_limit)\M)'
                    or p.prosrc ~ '(app_set_member_introduction|app_(my|set)_observed_summary_consent|app_founder_taxonomy_(mappings|review_mapping)|reapply_creator_signal_withdrawals)\M'
                    or p.prosrc ~ '\m(intention_type|review_status|context_condition|high_sensitivity)\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270108000000';
  end if;
end $$;

lock table ops.feature_switches, ops.deletion_register, taxonomy.mappings, taxonomy.nodes, taxonomy.changes,
           social.creator_profile_settings, social.creator_background in share row exclusive mode;

-- 1. The twelve redefined functions, as before (definitions from a database
--    with every migration up to 20270106500000; create or replace keeps the
--    grants, which never changed).
CREATE OR REPLACE FUNCTION taxonomy.guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION taxonomy.load_version(p_payload jsonb, p_actor text, p_reason text)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.app_taxonomy()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION focus.member_view(p_member uuid, p_available boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.app_set_focus_areas(p_selections jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.app_clear_my_focus()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_member();
begin
  delete from focus.member_selections where member_id = v_uid;
  delete from focus.member_intents where member_id = v_uid;
  delete from focus.member_consents where member_id = v_uid;
  delete from focus.member_settings where member_id = v_uid;
  return focus.member_view(v_uid, ops.feature_on('focus_areas'));
end;
$function$
;

CREATE OR REPLACE FUNCTION ops.reapply_focus_deletions(p_events jsonb, p_backup_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_member();
  v_identity text := nullif(lower(pg_catalog.btrim(coalesce(p_identity, ''))), '');
  v_bio text := nullif(pg_catalog.regexp_replace(coalesce(p_bio, ''), '^\s+|\s+$', '', 'g'), '');
  v_reason text := nullif(pg_catalog.regexp_replace(coalesce(p_follow_reason, ''), '^\s+|\s+$', '', 'g'), '');
  v_topics text[];
  v_onboarded boolean;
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
  if cardinality(v_topics) > 5 then
    raise exception 'too_many_topics' using errcode = 'P0001', detail = 'Choose up to 5 interests.';
  end if;
  if exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.topics t where t.slug = x and t.active)) then
    raise exception 'unknown_topic' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;

  v_onboarded := exists (select 1 from social.profile_details d where d.user_id = v_uid and d.onboarded_at is not null);

  -- The details row first: its row lock serialises concurrent saves by the
  -- same member, so the interests can never exceed 5.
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
$function$
;

CREATE OR REPLACE FUNCTION public.app_set_creator_topics(p_topics text[])
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_member();
  v_topics text[] := coalesce((select array_agg(distinct pg_catalog.btrim(t)) from unnest(coalesce(p_topics, '{}')) t
                               where pg_catalog.btrim(t) <> ''), '{}');
begin
  if cardinality(v_topics) > 3 then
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
$function$
;

CREATE OR REPLACE FUNCTION taxonomy.creator_profile_view(p_member uuid, p_public_only boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with st as (
    select coalesce(s.purposes_public, false) as purposes_public, coalesce(s.subjects_public, false) as subjects_public,
           coalesce(s.outcomes_public, false) as outcomes_public, coalesce(s.description_public, false) as description_public,
           s.background_description
    from (select 1) one left join social.creator_profile_settings s on s.user_id = p_member
  )
  select pg_catalog.jsonb_build_object(
    'available', true,
    'purposes', case when p_public_only and not st.purposes_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.purpose_id, 'label', n.label) order by n.sort_order nulls last, c.purpose_id)
                from social.creator_purposes c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.purpose_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    'subjects', case when p_public_only and not st.subjects_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.node_id, 'kind', c.kind, 'label', n.label) order by c.kind, n.sort_order nulls last, c.node_id)
                from social.creator_subjects c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.node_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    'outcomes', case when p_public_only and not st.outcomes_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.outcome_id,
                                                                          'label', coalesce(n.attributes ->> 'creator_label', n.label))
                                            order by n.sort_order nulls last, c.outcome_id)
                from social.creator_outcomes c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.outcome_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    'background', coalesce((select pg_catalog.jsonb_agg(
                              case when p_public_only then
                                pg_catalog.jsonb_build_object('type', b.background_type, 'type_label', t.label, 'subject', b.subject_id,
                                                              'subject_label', sn.label, 'self_declared', b.self_declared)
                              else
                                pg_catalog.jsonb_build_object('type', b.background_type, 'type_label', t.label, 'subject', b.subject_id,
                                                              'subject_label', sn.label, 'self_declared', b.self_declared,
                                                              'verified', b.verified_at is not null, 'public', b.is_public,
                                                              'consent_text_id', b.consent_text_id, 'consented_at', b.consented_at,
                                                              'added_at', b.added_at)
                              end order by t.sort_order nulls last, b.background_type, b.subject_id nulls first)
                            from social.creator_background b
                            left join taxonomy.nodes t on t.version_id = taxonomy.active_version() and t.id = b.background_type
                            left join taxonomy.nodes sn on sn.version_id = taxonomy.active_version() and sn.id = b.subject_id
                            where b.user_id = p_member and (not p_public_only or b.is_public)), '[]'::jsonb),
    'description', case when p_public_only and not st.description_public then null else st.background_description end,
    'visibility', case when p_public_only then null else
      pg_catalog.jsonb_build_object('purposes', st.purposes_public, 'subjects', st.subjects_public, 'outcomes', st.outcomes_public,
                                    'description', st.description_public) end)
  from st;
$function$
;

CREATE OR REPLACE FUNCTION public.app_set_creator_profile(p_profile jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
       and (pg_catalog.jsonb_typeof(p_profile -> v_key) <> 'array' or pg_catalog.jsonb_array_length(p_profile -> v_key) > 20) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'At most 20 in ' || v_key;
    end if;
  end loop;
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
        select v_uid, v_type, v_subject, coalesce((b ->> 'public')::boolean, false), v_consent,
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
    if v_desc is not null and (char_length(v_desc) > 280 or v_desc ~ '[\u0001-\u001F\u007F-\u009F]') then
      raise exception 'description_invalid' using errcode = 'P0001', detail = 'One paragraph of plain text, at most 280 characters.';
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
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Visibility is shown or not for purposes, subjects, outcomes and description.';
    end if;
    update social.creator_profile_settings
    set purposes_public = coalesce((v_vis ->> 'purposes')::boolean, purposes_public),
        subjects_public = coalesce((v_vis ->> 'subjects')::boolean, subjects_public),
        outcomes_public = coalesce((v_vis ->> 'outcomes')::boolean, outcomes_public),
        description_public = coalesce((v_vis ->> 'description')::boolean, description_public),
        updated_at = pg_catalog.now()
    where user_id = v_uid;
  end if;
  return taxonomy.creator_profile_view(v_uid, false);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.app_observed_creator_profile(p_member uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_member();
  v_target uuid := coalesce(p_member, v_uid);
  v_founder boolean := false;
  v_states text[] := array['accepted', 'confirmed'];
  v_version bigint := taxonomy.active_version();
  v_shadow boolean := coalesce((select s.shadow_mode from intel.settings s where s.id), true);
begin
  if v_target <> v_uid then
    -- Anyone else's observed profile: the founder only (raises not_founder otherwise).
    perform social.current_founder();
    v_founder := true;
  else
    v_founder := exists (select 1 from ops.member_access a where a.user_id = v_uid and a.cohort = 'founder');
  end if;
  if not ops.feature_on('content_classification') or not ops.feature_on('creator_profiles') or v_version is null then
    return pg_catalog.jsonb_build_object('available', false, 'opt_in', 'pending_p18', 'topics', '[]'::jsonb, 'purposes', '[]'::jsonb);
  end if;
  if v_founder then
    v_states := v_states || 'needs_review'::text;
  end if;
  return (
    with live as (
      select p.id from social.posts p where p.author_id = v_target and p.deleted_at is null
    ),
    lab as (
      select x.post_id, x.facet, x.node_id, x.review_state, x.created_at
      from intel.post_labels x join live on live.id = x.post_id
      where x.facet in ('topic', 'purpose') and x.review_state = any (v_states)
    ),
    agg as (
      select lab.facet, lab.node_id, count(distinct lab.post_id) as posts, max(lab.created_at) as last_at,
             bool_or(lab.review_state = 'needs_review') as includes_shadow,
             n.label, n.sensitivity, n.sort_order
      from lab join taxonomy.nodes n on n.version_id = v_version and n.id = lab.node_id and n.status <> 'deprecated'
      group by lab.facet, lab.node_id, n.label, n.sensitivity, n.sort_order
    )
    select pg_catalog.jsonb_build_object(
      'available', true,
      'kind', 'observed',
      'opt_in', 'pending_p18',
      'viewer', case when v_target = v_uid then 'self' else 'founder' end,
      'includes_shadow', v_founder,
      'shadow_mode', v_shadow,
      'live_posts', (select count(*) from live),
      'classified_posts', (select count(distinct lab.post_id) from lab),
      'topics', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.node_id, 'label', a.label, 'posts', a.posts,
                                  'last_at', a.last_at, 'shadow', a.includes_shadow) order by a.posts desc, a.sort_order, a.node_id)
                          from agg a where a.facet = 'topic' and a.sensitivity <> 'high'), '[]'::jsonb),
      'purposes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.node_id, 'label', a.label, 'posts', a.posts,
                                    'last_at', a.last_at, 'shadow', a.includes_shadow) order by a.posts desc, a.sort_order, a.node_id)
                            from agg a where a.facet = 'purpose'), '[]'::jsonb),
      'withheld_sensitive_topics', (select count(*) from agg a where a.facet = 'topic' and a.sensitivity = 'high'),
      'computed_at', pg_catalog.now()));
end;
$function$
;

-- Their descriptions, as before.
comment on function taxonomy.load_version(jsonb, text, text) is 'Loads a whole taxonomy release (scripts/taxonomy/load.mjs output) as a draft version, after validating ids, kinds, parents, merges, legacy slugs and mappings; recorded with the reason. Owner only: the founder calls it through public.app_founder_taxonomy_load or the SQL editor.';
comment on function public.app_taxonomy() is 'The active taxonomy version for signed-in members (SP-MVP-EXT-001 foundations): its release, active nodes (never problems) and the mappings between them. Reference data, no personal data. available is false and the lists empty while no version is active or neither the focus_areas nor the creator_profiles switch is on.';
comment on function focus.member_view(uuid, boolean) is 'Everything the focus store holds about one member (intents, focus areas with priority, consent records with times and wording versions, the pause), with current labels. Server use only, by the owner-only member functions.';
comment on function public.app_set_focus_areas(jsonb) is 'Replaces the signed-in member''s focus areas: active taxonomy dimension, domain or focus area ids, each with an optional priority flag (any number may be priorities), at most 100. Under a high-tier dimension, refused (consent_required) without an active consent. Removed ones are deleted. Refused while the focus_areas switch is off. 60 changes an hour. Own data only.';
comment on function public.app_clear_my_focus() is 'Deletes everything the focus store holds about the signed-in member: intents, focus areas, consent records and the pause. Works whatever the switch. Own data only.';
comment on function ops.reapply_focus_deletions(jsonb, timestamptz) is 'Recovery only (founder, SQL editor): for each focus_areas register event after the backup, removes that member''s focus answers and consents again and pauses their personalisation.';
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post.';
comment on function public.app_set_creator_topics(text[]) is 'Sets what the member posts about (at most 3 active topics). Optional; never restricts anything.';
comment on function taxonomy.creator_profile_view(uuid, boolean) is 'A creator''s declared profile (CR-03 to CR-06) with current wording; with p_public_only, only what the creator chose to show. Server use only, by the creator profile functions.';
comment on function public.app_set_creator_profile(jsonb) is 'Replaces the sections given of the signed-in member''s creator profile (purposes, subjects, outcomes, background, description, visibility); sections not given are kept. Active taxonomy ids only; at most 20 per list; background is always self-declared and never verified; faith and values, or personal experience in an elevated or high subject, needs a consent wording id. Refused while the creator_profiles switch is off. 60 changes an hour. Own data only.';
comment on function public.app_observed_creator_profile(uuid) is 'CR-07 foundations: what a creator''s live posts are about (topics and purposes from accepted or confirmed labels, counted per post), computed on read. Only the creator (own, p_member null or self) and the founder (any member, also unreviewed shadow labels) get an answer. Never public, never used for ranking, ads, rewards or insights. Distinct from the declared profile, which it never reads or changes. No problems, perspectives or high-sensitivity topics. available false while content_classification or creator_profiles is off or no taxonomy is active. Opt-in (P18) pending.';
comment on table social.creator_profile_settings is 'A creator''s short background description in their own words (at most 280 characters, one paragraph of plain text; display only, never used for matching) and what they chose to show: purposes, subjects, outcomes and the description are each private until made public. No row means all private. Written only through public.app_set_creator_profile.';

-- 2. This migration's own functions, table and schema.
drop function public.app_set_observed_summary_consent(text, boolean, text);
drop function public.app_my_observed_summary_consent();
drop function ops.reapply_creator_signal_withdrawals(jsonb, timestamptz);
drop table signals.observed_summary_consents;
drop function signals.consent_view(uuid, boolean);
drop function signals.observed_summary_allowed(uuid);
drop function signals.consent_state(uuid, text);
drop function signals.register_withdrawal();
drop function signals.consents_guard();
drop schema signals;
drop function public.app_set_member_introduction(text[]);
drop table focus.member_introduction;
drop function taxonomy.selection_limit(text);
drop function public.app_founder_taxonomy_review_mapping(bigint, text, text, text, text, text, text);
drop function public.app_founder_taxonomy_mappings(bigint, text);
drop function taxonomy.usable_mappings();
drop function taxonomy.review_mapping(bigint, text, text, text, text, text, text, text);

-- 3. The taxonomy columns (no strength, context, review or intention type is stored: checked above).
drop trigger mappings_defaults on taxonomy.mappings;
drop function taxonomy.mapping_defaults();
alter table taxonomy.mappings
  drop constraint mappings_review_pair,
  drop constraint mappings_active_reviewed,
  drop constraint mappings_high_review,
  drop column strength,
  drop column context_condition,
  drop column review_status,
  drop column high_sensitivity,
  drop column reviewed_by,
  drop column reviewed_at,
  drop column attributes;
drop function taxonomy.valid_context(jsonb);
alter table taxonomy.nodes drop constraint nodes_intention_kind, drop column intention_type;

-- 4. Creator profile privacy: the 280 character limit again; every row stays private.
alter table social.creator_profile_settings drop constraint creator_profile_settings_private_for_now;
alter table social.creator_background drop constraint creator_background_private_for_now;
alter table social.creator_profile_settings drop constraint creator_profile_settings_background_description_check;
alter table social.creator_profile_settings add constraint creator_profile_settings_background_description_check CHECK (((background_description IS NULL) OR (((char_length(background_description) >= 1) AND (char_length(background_description) <= 280)) AND (background_description ~ '\S'::text) AND (background_description !~ '[\u0001-\u001F\u007F-\u009F]'::text))));

-- 5. Only the names this migration added to the lists, and its switches.
create function pg_temp.narrow(p_table regclass, p_constraint text, p_column text, p_names text[]) returns void language plpgsql as $$
declare
  v_list text[];
  n text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c where c.conrelid = p_table and c.conname = p_constraint),
                    '''([a-z_]+)''', 'g') m);
  foreach n in array p_names loop
    if pg_catalog.cardinality(v_list) < 2 or not (n = any (v_list)) then
      raise exception 'the list of % could not be read', p_constraint;
    end if;
    v_list := pg_catalog.array_remove(v_list, n);
  end loop;
  execute pg_catalog.format('alter table %s drop constraint %I', p_table, p_constraint);
  execute pg_catalog.format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end;
$$;
select pg_temp.narrow('taxonomy.changes', 'changes_action_check', 'action', array['mapping_review']);
select pg_temp.narrow('ops.deletion_register', 'deletion_register_kind_check', 'kind', array['creator_signals']);
delete from ops.feature_switches where feature in ('member_preferences', 'observed_summary_consent');
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', array['member_preferences', 'observed_summary_consent']);

delete from supabase_migrations.schema_migrations where version = '20270108000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the member preferences, the P18 opt-in and the taxonomy v0.2 columns are removed and the twelve functions restored; every member, taxonomy version, focus answer and creator profile was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
