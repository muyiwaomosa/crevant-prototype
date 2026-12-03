-- Staging-safe, read-only: SP-MVP-EXT-001 round 3, stream T (20270112000000):
-- delegated taxonomy review, consent for high sensitivity focus areas, the
-- Discover settings on the deletion register and in the access copy. Catalog
-- reads only (the switch's state is reported, not required). Skipped until
-- applied.
--
-- Proves: the taxonomy_delegated_review switch exists and members cannot
-- change switches; the delegate and review record tables are reachable by no
-- role but the owner, row security on, the records append-only, delegates
-- removed with the account and limited to the standard scope; the delegate
-- function refuses while off, refuses non-delegates, refuses anything not
-- standard and records the delegate's role; the founder functions are
-- founder only; the member functions are members only, owner-run with an
-- empty search path; the consent trigger guards focus selections; turning
-- behavioural Discover personalisation off reaches the deletion register
-- (kind discover_settings) and the restore step is owner only; the access
-- copy reads the Discover settings for the signed-in member only; the last
-- app_features names every switch, taxonomy_delegated_review included; Discover
-- reaches a consent-required aspiration only with consent (integration 3).

\set ON_ERROR_STOP on
select to_regprocedure('public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)') is not null as taxonomy_review_applied \gset
\if :taxonomy_review_applied

do $$
declare
  bad text[] := '{}';
  f text;
  t text;
  src text;
  members text[] := array['public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)',
                          'public.app_my_personalisation_copy()'];
  founders text[] := array['public.app_founder_taxonomy_set_delegate(uuid, boolean, text)', 'public.app_founder_taxonomy_delegates()',
                           'public.app_founder_taxonomy_review_records(bigint)'];
  servers text[] := array['taxonomy.mapping_is_standard(bigint, text, text, text)', 'focus.require_high_consent()',
                          'discover.register_behavioural_off()', 'ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)'];
begin
  if not exists (select 1 from ops.feature_switches where feature = 'taxonomy_delegated_review') then
    bad := bad || 'the taxonomy_delegated_review switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'members can read or change switches directly'::text;
  end if;

  -- The tables: owner only, row security, append-only records, deleted with the account, standard scope only.
  foreach t in array array['taxonomy.review_delegates', 'taxonomy.mapping_review_records'] loop
    if has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('service_role', t, 'SELECT,INSERT,UPDATE,DELETE') or not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || (t || ': reachable directly, or row security off');
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'taxonomy.mapping_review_records'::regclass and tgname = 'mapping_review_records_append_only')
     or not exists (select 1 from pg_trigger where tgrelid = 'taxonomy.mapping_review_records'::regclass and tgname = 'mapping_review_records_no_truncate') then
    bad := bad || 'the review records are not append-only'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'taxonomy.review_delegates'::regclass and c.contype = 'f'
                 and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c') then
    bad := bad || 'a delegate appointment is not removed with the account'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'taxonomy.review_delegates'::regclass and c.contype = 'c'
                 and pg_get_constraintdef(c.oid) ~ 'scope = ''standard''') then
    bad := bad || 'a delegate''s scope can be wider than standard'::text;
  end if;
  if exists (select 1 from taxonomy.mapping_review_records r
             where not taxonomy.mapping_is_standard(r.version_id, r.from_id, r.relation, r.to_id) and r.decision <> 'escalated') then
    bad := bad || 'a delegate decided a mapping that is not standard'::text;
  end if;
  -- An active mapping always has a human reviewer; one recorded as a delegate is always standard.
  if exists (select 1 from taxonomy.mappings m where m.review_status = 'active' and m.reviewed_by is null)
     or exists (select 1 from taxonomy.mappings m where m.reviewed_by ~ '^delegate:'
                and not taxonomy.mapping_is_standard(m.version_id, m.from_id, m.relation, m.to_id)) then
    bad := bad || 'an active mapping has no reviewer, or a delegate reviewed a sensitive one'::text;
  end if;

  -- Member functions.
  foreach f in array members loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))) then
      bad := bad || (f || ': not members-only, owner-run with an empty search path');
    end if;
    if position('social.current_member()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ' does not act for the signed-in member');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = members[1]::regprocedure);
  if position('if not ops.feature_on(''taxonomy_delegated_review'') then' in src) = 0
     or position('not_a_delegate' in src) = 0 or position('taxonomy.mapping_is_standard(' in src) = 0
     or position('escalate_to_founder' in src) = 0 or position('''delegate''' in src) = 0 or position('founder_decided' in src) = 0 then
    bad := bad || 'the delegate review does not refuse while off, refuse non-delegates and sensitive mappings, or record the delegate role'::text;
  end if;
  src := (select prosrc from pg_proc where oid = members[2]::regprocedure);
  if position('discover.member_settings m where m.member_id = v_uid' in src) = 0 or position('''discover_settings''' in src) = 0
     or position('''behavioural''' in src) = 0 or position('''perspectives''' in src) = 0 then
    bad := bad || 'the access copy does not hold the member''s own Discover settings'::text;
  end if;

  -- Founder functions.
  foreach f in array founders loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or not (select prosecdef from pg_proc where oid = f::regprocedure)
       or position('social.current_founder()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ' is not founder only');
    end if;
  end loop;

  -- Server helpers: no role but the owner.
  foreach f in array servers loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    foreach t in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(t, f, 'EXECUTE') then
        bad := bad || (f || ' is executable by ' || t);
      end if;
    end loop;
  end loop;

  -- Consent for a high sensitivity focus area, whatever its life area.
  if not exists (select 1 from pg_trigger where tgrelid = 'focus.member_selections'::regclass and tgname = 'member_selections_high_consent' and tgenabled = 'O') then
    bad := bad || 'focus selections are not guarded by the high sensitivity consent trigger'::text;
  end if;
  -- Behavioural Discover personalisation turned off reaches the deletion register.
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.deletion_register'::regclass and conname = 'deletion_register_kind_check')) !~ 'discover_settings'
     or not exists (select 1 from pg_trigger where tgrelid = 'discover.member_settings'::regclass and tgname = 'member_settings_behavioural_register' and tgenabled = 'O') then
    bad := bad || 'turning behavioural Discover personalisation off does not reach the deletion register'::text;
  end if;

  -- Integration 3: the last app_features definition names every SP-MVP-EXT-001 switch, round 3's included.
  foreach t in array array['focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions',
                           'member_preferences', 'observed_summary_consent', 'label_proposals', 'classification_outcomes',
                           'classification_real_provider', 'clique_loyalty', 'goal_discover', 'taxonomy_delegated_review'] loop
    if position(pg_catalog.format('%L, ops.feature_on(%L)', t, t) in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
      bad := bad || ('app_features does not name the ' || t || ' switch');
    end if;
  end loop;
  -- Integration 3: Discover reaches a consent-required aspiration only with an active consent to its life area,
  -- also through a broader selection.
  src := (select prosrc from pg_proc where oid = 'discover.member_targets(uuid)'::regprocedure);
  if position('g.sensitivity <> ''high''' in src) = 0 or position('discover.focus_consents(p_member)' in src) = 0 then
    bad := bad || 'Discover can offer a consent-required aspiration through a broader life area without consent'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'discover.focus_consents(uuid)'::regprocedure);
  if src is null or position('ops.feature_on(''focus_areas'')' in src) = 0 or position('personalisation_paused' in src) = 0
     or position('ended_at is null' in src) = 0
     or has_function_privilege('authenticated', 'discover.focus_consents(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'discover.focus_consents(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'discover.focus_consents(uuid)', 'EXECUTE') then
    bad := bad || 'discover.focus_consents is not behind the focus_areas switch, the pause and active consent, or is callable by a role'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: taxonomy review and privacy: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: taxonomy review and privacy: switch taxonomy_delegated_review is %; delegates (standard scope only) and append-only review records are owner only; the delegate review refuses while off, non-delegates and anything not standard, and records the delegate role; founder functions founder only; % delegate decision(s) recorded; high sensitivity focus areas need consent; behavioural Discover personalisation turned off reaches the deletion register; the access copy holds the member''s own Discover settings',
    case when (select enabled from ops.feature_switches where feature = 'taxonomy_delegated_review') then 'ON' else 'off' end,
    (select count(*) from taxonomy.mapping_review_records);
end $$;

\else
\echo 'Skipped 077_taxonomy_review_privacy.sql: 20270112000000 is not applied here.'
\endif
