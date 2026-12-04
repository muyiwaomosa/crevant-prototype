-- Staging-safe, read-only: SP-MVP-EXT-001 B2 hybrid outcomes and capabilities,
-- the real provider gate and the input bundle (20270109000000). Catalog and
-- settings reads only. Skipped until applied.
--
-- Proves:
--   * the classification_outcomes and classification_real_provider switches exist;
--   * the gate refuses any external provider unless classification_real_provider
--     is on and labels stay in shadow mode, before any cap or spend check, and
--     tells the worker both (the worker refuses on its own as well);
--   * the transcript and media input slots are held off by a constraint, and
--     the claim's segments are the post's own words only;
--   * direct outcomes and capabilities are offered to the classifier only while
--     classification_outcomes is on, and the result accepts the capability facet;
--   * taxonomy-derived candidates are never asserted, never stored and read only
--     by the founder's comparison, which is founder only, recorded and carries
--     ids, never post text;
--   * the helpers are server only; the rules are the founder's, with a reason;
--   * every label the author sees is about the content, with the most
--     protective sensitivity tier; an unknown id counts as high.

\set ON_ERROR_STOP on
select to_regprocedure('intel.derived_candidates(uuid)') is not null as hybrid_applied \gset
\if :hybrid_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
  readers text[];
begin
  foreach f in array array['classification_outcomes', 'classification_real_provider'] loop
    if not exists (select 1 from ops.feature_switches where feature = f) then
      bad := bad || (f || ': switch missing');
    end if;
  end loop;

  -- The gate: an external provider needs its own switch and shadow mode, checked before caps and spend.
  src := (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure);
  if position('ops.feature_on(''classification_real_provider'')' in src) = 0
     or position('s.provider <> ''stub'' and not v_real' in src) = 0 or position('s.provider <> ''stub'' and not s.shadow_mode' in src) = 0
     or position('''real_provider_off''' in src) = 0 or position('''shadow_required''' in src) = 0
     or position('''shadow_required''' in src) > position('''monthly_cap_reached''' in src)
     or position('''real_provider_switch''' in src) = 0 or position('''caps_set''' in src) = 0
     or position('''eligibility''' in src) = 0 or position('''input_slots''' in src) = 0 then
    bad := bad || 'intel.gate: an external provider is not refused without its switch and shadow mode, before the caps, or the worker is not told'::text;
  end if;

  -- Input slots held off by a constraint; the claim's segments are the post's own words.
  if not exists (select 1 from pg_constraint where conrelid = 'intel.settings'::regclass and conname = 'settings_input_slots_off'
                 and pg_get_constraintdef(oid) ~ 'input_slots = ''{"media": false, "transcript": false}''::jsonb')
     or exists (select 1 from intel.settings where input_slots <> '{"transcript": false, "media": false}'::jsonb) then
    bad := bad || 'the transcript or media input slot can be turned on without a migration'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'intel.classifier_segments(uuid)'::regprocedure);
  if src ~ '(author_id|profiles|auth\.|username|display_name|focus\.|intel\.post_labels)' or position('s.deleted_at is null' in src) = 0 then
    bad := bad || 'intel.classifier_segments reads more than the post''s own words, or reads deleted posts'::text;
  end if;
  if position('intel.classifier_segments(l.post_id)' in (select prosrc from pg_proc where oid = 'public.svc_classify_claim(integer)'::regprocedure)) = 0 then
    bad := bad || 'svc_classify_claim does not carry the typed segments'::text;
  end if;

  -- Direct outcomes and capabilities: offered only behind the switch, accepted as facets.
  src := (select prosrc from pg_proc where oid = 'taxonomy.classifier_snapshot()'::regprocedure);
  if position('ops.feature_on(''classification_outcomes'')' in src) = 0
     or position('(sw.outcomes_on and d.kind in (''outcome'', ''capability''))' in src) = 0
     or position('''capability''' in src) = 0 then
    bad := bad || 'taxonomy.classifier_snapshot offers outcomes or capabilities without the switch'::text;
  end if;
  if position('''capability''' in (select prosrc from pg_proc where oid = 'public.svc_classify_complete(bigint,uuid,jsonb)'::regprocedure)) = 0
     or pg_get_constraintdef((select oid from pg_constraint where conrelid = 'intel.post_labels'::regclass and conname = 'post_labels_facet_check')) !~ 'capability' then
    bad := bad || 'the capability facet is not accepted'::text;
  end if;

  -- Derived candidates: never asserted, never stored, read only by the comparison.
  src := (select prosrc from pg_proc where oid = 'intel.derived_candidates(uuid)'::regprocedure);
  if position('''asserted'', false' in src) = 0 or position('''basis'', ''topic_mapping''' in src) = 0
     or src ~* '(insert|update|delete)\s' or (select provolatile from pg_proc where oid = 'intel.derived_candidates(uuid)'::regprocedure) <> 's' then
    bad := bad || 'intel.derived_candidates asserts, writes, or is not read-only'::text;
  end if;
  select coalesce(array_agg(p.oid::regprocedure::text), '{}') into readers from pg_proc p
  where p.prosrc ~ 'derived_candidates' and p.oid not in ('intel.derived_candidates(uuid)'::regprocedure, 'public.app_founder_outcome_comparison(integer)'::regprocedure);
  if cardinality(readers) > 0 then
    bad := bad || ('derived candidates are read by ' || array_to_string(readers, ', '));
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_founder_outcome_comparison(integer)'::regprocedure);
  if position('social.current_founder()' in src) = 0 or position('''comparison_viewed''' in src) = 0
     or position('ops.feature_on(''content_classification'')' in src) = 0
     or src ~ '(\.body|description|classifier_input|classifier_segments|author_id)'
     or src ~* 'insert into intel\.(post_labels|label_removals|classification_jobs)' then
    bad := bad || 'app_founder_outcome_comparison: not founder only, not recorded, not switched, carries post text, or stores labels'::text;
  end if;

  -- Server-only helpers; founder-only rules.
  foreach f in array array['intel.derived_candidates(uuid)', 'intel.classifier_segments(uuid)', 'intel.node_sensitivity(text)',
                           'intel.post_sensitivity(uuid)', 'intel.limit_of(jsonb,text,integer)', 'intel.gate(bigint)'] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || (f || ': callable by members or visitors');
    end if;
  end loop;
  foreach f in array array['public.app_founder_outcome_comparison(integer)', 'public.app_founder_set_classifier_rules(jsonb,jsonb,text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE')
       or not (select p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') = 'search_path=""' from pg_proc p where p.oid = f::regprocedure) then
      bad := bad || (f || ': callable by visitors, or not security definer with an empty search path');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_founder_set_classifier_rules(jsonb,jsonb,text)'::regprocedure);
  if position('social.current_founder()' in src) = 0 or position('reason_required' in src) = 0 or position('''rules_changed''' in src) = 0
     or position('not between 1 and 20' in src) = 0 or src ~ 'input_slots' then
    bad := bad || 'app_founder_set_classifier_rules: not founder only, no reason, not recorded, unbounded, or touches the input slots'::text;
  end if;

  -- Labels are about the content, with the most protective tier; an unknown id is high.
  if position('''about'', ''content''' in (select prosrc from pg_proc where oid = 'public.app_my_post_labels(uuid)'::regprocedure)) = 0
     or position('intel.post_sensitivity(p_post)' in (select prosrc from pg_proc where oid = 'public.app_my_post_labels(uuid)'::regprocedure)) = 0
     or position('''high'')' in (select prosrc from pg_proc where oid = 'intel.node_sensitivity(text)'::regprocedure)) = 0
     or position('max(' in (select prosrc from pg_proc where oid = 'intel.post_sensitivity(uuid)'::regprocedure)) = 0 then
    bad := bad || 'labels are not about the content, or the most protective tier does not apply'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: classification hybrid: %', bad;
  end if;
  raise notice 'PASS: classification hybrid: outcomes switch %, real provider switch %; external providers refused without their switch and shadow mode, before the caps; input slots held off; segments are the post''s own words; direct outcomes and capabilities only behind the switch; derived candidates never asserted or stored, read only by the founder''s recorded comparison; helpers server only; labels about the content at the most protective tier',
    case when ops.feature_on('classification_outcomes') then 'ON' else 'off' end,
    case when ops.feature_on('classification_real_provider') then 'ON' else 'off' end;
end $$;

\else
\echo 'Skipped 070_classification_hybrid.sql: 20270109000000 is not applied here.'
\endif
