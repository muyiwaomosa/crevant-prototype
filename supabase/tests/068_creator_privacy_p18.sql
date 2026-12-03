-- Staging-safe, read-only: SP-MVP-EXT-001 round 2, stream A2 (foundations),
-- 20270108000000: creator profile privacy (P16, P17), the P18 opt-in to the
-- observed creator summary, and the list limits. Catalog reads and counts
-- only. Skipped until applied.
--
-- Proves: the background description is at most 200 characters; outcomes, the
-- description and background can never be public (constraints, no row breaks
-- them, the setter refuses); the opt-in history is private, append-only, kept
-- until the account goes, and a withdrawal reaches the deletion register; the
-- recommendation signal is false unless every switch is on and the creator
-- opted in, and members cannot call it; the observed summary reports the state
-- and stays own or founder only; the legacy interest limits stay 5 and 3 while
-- member_preferences is off.

\set ON_ERROR_STOP on
select to_regclass('signals.observed_summary_consents') is not null as a2_applied \gset
\if :a2_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
  readers text[];
begin
  -- P16 and P17.
  if not exists (select 1 from pg_constraint c where c.conrelid = 'social.creator_profile_settings'::regclass and c.contype = 'c'
                 and pg_get_constraintdef(c.oid) ~ 'char_length\(background_description\) <= 200') then
    bad := bad || 'the background description is not limited to 200 characters'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'social.creator_profile_settings'::regclass and c.conname = 'creator_profile_settings_private_for_now')
     or not exists (select 1 from pg_constraint c where c.conrelid = 'social.creator_background'::regclass and c.conname = 'creator_background_private_for_now')
     or exists (select 1 from social.creator_profile_settings where outcomes_public or description_public)
     or exists (select 1 from social.creator_background where is_public) then
    bad := bad || 'outcomes, the description or background can be public'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_set_creator_profile(jsonb)'::regprocedure);
  if position('not_displayable' in src) = 0 or position('char_length(v_desc) > 200' in src) = 0
     or position('taxonomy.selection_limit(''creator_lists'')' in src) = 0 or src ~ 'outcomes_public\s*=' or src ~ 'description_public\s*=' then
    bad := bad || 'app_set_creator_profile can show outcomes or the description, or takes more than 200 characters'::text;
  end if;
  if position('n.kind = ''purpose''' in (select prosrc from pg_proc where oid = 'taxonomy.creator_profile_view(uuid, boolean)'::regprocedure)) = 0 then
    bad := bad || 'the public view can show intent selections (sharing intents)'::text;
  end if;

  -- Limits.
  if has_function_privilege('authenticated', 'taxonomy.selection_limit(text)', 'EXECUTE')
     or taxonomy.selection_limit('interests') <> (case when ops.feature_on('member_preferences') then 200 else 5 end)
     or taxonomy.selection_limit('posting_topics') <> (case when ops.feature_on('member_preferences') then 200 else 3 end)
     or taxonomy.selection_limit('creator_lists') <> 200
     or position('taxonomy.selection_limit(''posting_topics'')' in (select prosrc from pg_proc where oid = 'public.app_set_creator_topics(text[])'::regprocedure)) = 0 then
    bad := bad || 'the list limits are callable by members or not as documented'::text;
  end if;

  -- P18: the history.
  if has_schema_privilege('anon', 'signals', 'USAGE') or has_schema_privilege('authenticated', 'signals', 'USAGE')
     or has_table_privilege('service_role', 'signals.observed_summary_consents', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'members, visitors or the service key reach the signals schema''s data'::text;
  end if;
  if has_table_privilege('anon', 'signals.observed_summary_consents', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated', 'signals.observed_summary_consents', 'SELECT,INSERT,UPDATE,DELETE')
     or not (select relrowsecurity from pg_class where oid = 'signals.observed_summary_consents'::regclass)
     or not exists (select 1 from pg_constraint c where c.conrelid = 'signals.observed_summary_consents'::regclass and c.contype = 'f'
                    and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c')
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'signals.observed_summary_consents'::regclass and not g.tgisinternal
                    and g.tgfoid = 'signals.consents_guard()'::regprocedure)
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'signals.observed_summary_consents'::regclass and not g.tgisinternal
                    and g.tgfoid = 'signals.register_withdrawal()'::regprocedure)
     or pg_get_constraintdef((select oid from pg_constraint where conname = 'deletion_register_kind_check' and conrelid = 'ops.deletion_register'::regclass)) !~ '''creator_signals''' then
    bad := bad || 'the opt-in history is reachable directly, changeable, outlives the account, or a withdrawal is not registered'::text;
  end if;
  if has_function_privilege('authenticated', 'ops.reapply_creator_signal_withdrawals(jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('service_role', 'ops.reapply_creator_signal_withdrawals(jsonb, timestamptz)', 'EXECUTE') then
    bad := bad || 'the restore function is callable by members or the service key'::text;
  end if;
  -- The signal stream D reads.
  src := (select prosrc from pg_proc where oid = 'signals.observed_summary_allowed(uuid)'::regprocedure);
  if has_function_privilege('authenticated', 'signals.observed_summary_allowed(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'signals.observed_summary_allowed(uuid)', 'EXECUTE')
     or position('ops.feature_on(''observed_summary_consent'')' in src) = 0 or position('ops.feature_on(''content_classification'')' in src) = 0
     or position('ops.feature_on(''creator_profiles'')' in src) = 0
     or position('signals.consent_state(p_member, ''recommendation_signal'')' in src) = 0 then
    bad := bad || 'the recommendation signal is callable by members, or true without every switch and an opt-in'::text;
  end if;
  -- The member functions.
  foreach f in array array['public.app_my_observed_summary_consent()', 'public.app_set_observed_summary_consent(text, boolean, text)'] loop
    src := (select prosrc from pg_proc where oid = f::regprocedure);
    if not (select prosecdef from pg_proc where oid = f::regprocedure) or has_function_privilege('anon', f, 'EXECUTE')
       or not has_function_privilege('authenticated', f, 'EXECUTE') or position('social.current_member()' in src) = 0
       or pg_get_function_identity_arguments(f::regprocedure) ~ 'uuid' then
      bad := bad || (f || ': not own data only');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_set_observed_summary_consent(text, boolean, text)'::regprocedure);
  if position('observed_summary_unavailable' in src) = 0 or position('social.content_rate_check(v_uid, array[''creator_profile''], 60)' in src) = 0 then
    bad := bad || 'opting in is not behind the switch or not rate limited'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_observed_creator_profile(uuid)'::regprocedure);
  if position('perform social.current_founder();' in src) = 0 or position('a.sensitivity <> ''high''' in src) = 0
     or position('v_opt_in := ''pending_p18''' in src) = 0 then
    bad := bad || 'the observed summary is not own or founder only, shows high-sensitivity topics, or is not pending while the switch is off'::text;
  end if;
  -- Nobody else reads the history directly.
  readers := array(
    select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and regexp_replace(coalesce(p.prosrc, ''), '--[^\n]*', '', 'g') ~ 'signals\.observed_summary_consents'
      and p.oid not in (select to_regprocedure(x) from unnest(array['signals.consent_state(uuid, text)', 'signals.consent_view(uuid, boolean)',
                                                                    'public.app_set_observed_summary_consent(text, boolean, text)',
                                                                    'ops.reapply_creator_signal_withdrawals(jsonb, timestamptz)']) x));
  if cardinality(readers) > 0 then
    bad := bad || ('the opt-in history is read outside its own functions by: ' || array_to_string(readers, ', '));
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: creator privacy and P18: %', bad;
  end if;
  raise notice 'PASS: creator privacy and P18: observed_summary_consent is %; the description is at most 200 characters; outcomes, the description and background are never public; the opt-in history is private, append-only and registered on withdrawal (% opted in to the signal); the signal is server only and needs every switch and an opt-in; the observed summary stays own or founder only; legacy limits are % and %',
    case when ops.feature_on('observed_summary_consent') then 'ON' else 'off' end,
    (select count(distinct user_id) from signals.observed_summary_consents c where signals.consent_state(c.user_id, 'recommendation_signal')),
    taxonomy.selection_limit('interests'), taxonomy.selection_limit('posting_topics');
end $$;

\else
\echo 'Skipped 068_creator_privacy_p18.sql: 20270108000000 is not applied here.'
\endif
