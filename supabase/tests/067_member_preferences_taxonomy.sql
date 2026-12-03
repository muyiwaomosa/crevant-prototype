-- Staging-safe, read-only: SP-MVP-EXT-001 round 2, stream A2 (foundations),
-- 20270108000000: Needs Matrix v0.2 structure in the taxonomy and the member
-- preferences in the focus store. Catalog reads and counts only (switch states
-- are reported, not required). Skipped until applied.
--
-- Proves: intention types exist only on aspirations and never reach members or
-- the focus store; mappings carry strength, a context condition and a review
-- status; a high-sensitivity mapping is never proposed_active and no mapping is
-- active without a recorded human reviewer (constraints, and no row breaks
-- them); only the owner records a review; members and the server read only the
-- mappings in use; the optional introduction is private, behind its switches,
-- rate limited, cleared with the rest and registered when removed; focus areas
-- are capped by taxonomy.selection_limit with at most three priorities, and a
-- focus area is a node id only (never a problem).

\set ON_ERROR_STOP on
select to_regprocedure('public.app_set_member_introduction(text[])') is not null as a2_applied \gset
\if :a2_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
begin
  foreach f in array array['member_preferences', 'observed_summary_consent'] loop
    if not exists (select 1 from ops.feature_switches where feature = f) then
      bad := bad || ('the ' || f || ' switch is missing');
    end if;
  end loop;

  -- Intention types: aspirations only, internal.
  if not exists (select 1 from pg_constraint c where c.conrelid = 'taxonomy.nodes'::regclass and c.conname = 'nodes_intention_kind'
                 and pg_get_constraintdef(c.oid) ~ 'focus_area')
     or not exists (select 1 from pg_constraint c where c.conrelid = 'taxonomy.nodes'::regclass and c.contype = 'c'
                    and pg_get_constraintdef(c.oid) ~ 'intention_type' and pg_get_constraintdef(c.oid) ~ 'overcome'
                    and pg_get_constraintdef(c.oid) ~ 'improve' and pg_get_constraintdef(c.oid) ~ 'achieve' and pg_get_constraintdef(c.oid) ~ 'explore') then
    bad := bad || 'intention types are not limited to overcome, improve, achieve and explore on aspirations'::text;
  end if;
  if position('intention_type' in (select prosrc from pg_proc where oid = 'public.app_taxonomy()'::regprocedure)) > 0
     or position('intention_type' in (select prosrc from pg_proc where oid = 'focus.member_view(uuid, boolean)'::regprocedure)) > 0
     or exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'focus' and a.attnum > 0 and not a.attisdropped and a.attname ~ 'intention|problem') then
    bad := bad || 'an intention type or a problem reaches members or the focus store'::text;
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'focus.member_selections'::regclass and contype = 'c'
                           and pg_get_constraintdef(oid) ~ 'kind')) ~ 'problem' then
    bad := bad || 'a focus area can be a problem'::text;
  end if;

  -- Mappings: strength, context, review; human review for high sensitivity.
  foreach f in array array['mappings_active_reviewed', 'mappings_high_review', 'mappings_review_pair'] loop
    if not exists (select 1 from pg_constraint c where c.conrelid = 'taxonomy.mappings'::regclass and c.conname = f) then
      bad := bad || ('taxonomy.mappings lacks ' || f);
    end if;
  end loop;
  if exists (select 1 from taxonomy.mappings where (high_sensitivity and review_status = 'proposed_active')
                                                 or (review_status = 'active' and reviewed_by is null)) then
    bad := bad || 'a mapping is in use without the review it needs'::text;
  end if;
  if exists (select 1 from taxonomy.mappings m join taxonomy.nodes n on n.version_id = m.version_id and n.id in (m.from_id, m.to_id)
             where n.sensitivity = 'high' and not m.high_sensitivity) then
    bad := bad || 'a mapping touching a high-sensitivity node is not marked high sensitivity'::text;
  end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'taxonomy.mappings'::regclass and not g.tgisinternal
                 and g.tgfoid = 'taxonomy.mapping_defaults()'::regprocedure)
     or position('except their review' in (select prosrc from pg_proc where oid = 'taxonomy.guard()'::regprocedure)) = 0
     or position('new.intention_type' in (select prosrc from pg_proc where oid = 'taxonomy.guard()'::regprocedure)) = 0 then
    bad := bad || 'mapping sensitivity is not computed on load, or mappings and intention types can change in place'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)'::regprocedure);
  if has_function_privilege('authenticated', 'taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)', 'EXECUTE')
     or has_function_privilege('service_role', 'taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)', 'EXECUTE')
     or position('reviewer_required' in src) = 0 or position('reason_required' in src) = 0 or position('''mapping_review''' in src) = 0 then
    bad := bad || 'a mapping review can be recorded by others, without a reviewer or reason, or unrecorded'::text;
  end if;
  if position('reviewed_by' in (select prosrc from pg_proc where oid = 'taxonomy.load_version(jsonb, text, text)'::regprocedure)) > 0 then
    bad := bad || 'a load can record a review'::text;
  end if;
  if position('m.review_status in (''proposed_active'', ''active'')' in (select prosrc from pg_proc where oid = 'public.app_taxonomy()'::regprocedure)) = 0
     or position('m.review_status in (''proposed_active'', ''active'')' in (select prosrc from pg_proc where oid = 'taxonomy.usable_mappings()'::regprocedure)) = 0
     or has_function_privilege('authenticated', 'taxonomy.usable_mappings()', 'EXECUTE') or has_function_privilege('anon', 'taxonomy.usable_mappings()', 'EXECUTE') then
    bad := bad || 'members or the server read mappings that are not in use, or members call the server read'::text;
  end if;
  foreach f in array array['public.app_founder_taxonomy_mappings(bigint, text)', 'public.app_founder_taxonomy_review_mapping(bigint, text, text, text, text, text, text)'] loop
    if not (select prosecdef from pg_proc where oid = f::regprocedure) or has_function_privilege('anon', f, 'EXECUTE')
       or position('social.current_founder()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ': not founder only');
    end if;
  end loop;

  -- The optional introduction: private, switched, rate limited, cleared, registered.
  if has_table_privilege('authenticated', 'focus.member_introduction', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('service_role', 'focus.member_introduction', 'SELECT,INSERT,UPDATE,DELETE')
     or not (select relrowsecurity from pg_class where oid = 'focus.member_introduction'::regclass)
     or not exists (select 1 from pg_constraint c where c.conrelid = 'focus.member_introduction'::regclass and c.contype = 'f'
                    and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c')
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'focus.member_introduction'::regclass and not g.tgisinternal
                    and g.tgfoid = 'focus.register_removal()'::regprocedure) then
    bad := bad || 'the introduction is reachable directly, outlives the account, or its removal is not registered'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_set_member_introduction(text[])'::regprocedure);
  if not (select prosecdef from pg_proc where oid = 'public.app_set_member_introduction(text[])'::regprocedure)
     or has_function_privilege('anon', 'public.app_set_member_introduction(text[])', 'EXECUTE')
     or position('social.current_member()' in src) = 0 or position('ops.feature_on(''member_preferences'')' in src) = 0
     or position('ops.feature_on(''focus_areas'')' in src) = 0
     or position('social.content_rate_check(v_uid, array[''focus_setting''], 60)' in src) = 0
     or src ~ 'profile_details|creator_topics|member_access|identity' then
    bad := bad || 'app_set_member_introduction: not own data only, not behind its switches, not rate limited, or it sets a type or access'::text;
  end if;
  if position('focus.member_introduction' in (select prosrc from pg_proc where oid = 'public.app_clear_my_focus()'::regprocedure)) = 0
     or position('focus.member_introduction' in (select prosrc from pg_proc where oid = 'ops.reapply_focus_deletions(jsonb, timestamptz)'::regprocedure)) = 0
     or position('''introduction''' in (select prosrc from pg_proc where oid = 'focus.member_view(uuid, boolean)'::regprocedure)) = 0 then
    bad := bad || 'the introduction is not cleared, cleared again after a restore, or not in the access copy'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_set_focus_areas(jsonb)'::regprocedure);
  if position('taxonomy.selection_limit(''focus_areas'')' in src) = 0 or position('taxonomy.selection_limit(''priorities'')' in src) = 0
     or taxonomy.selection_limit('priorities') <> 3 or taxonomy.selection_limit('focus_areas') <> 200 then
    bad := bad || 'focus areas are not capped at 200 with at most three priorities'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: member preferences and taxonomy v0.2: %', bad;
  end if;
  raise notice 'PASS: member preferences and taxonomy v0.2: member_preferences is %; intention types are internal and on aspirations only; % mappings pending human review and none in use without the review it needs; only the owner records reviews; members and the server read only mappings in use; the introduction is private, switched, rate limited, cleared and registered; focus areas are node ids only, at most 200 with three priorities',
    case when ops.feature_on('member_preferences') then 'ON' else 'off' end,
    (select count(*) from taxonomy.mappings where review_status = 'pending_human_review');
end $$;

\else
\echo 'Skipped 067_member_preferences_taxonomy.sql: 20270108000000 is not applied here.'
\endif
