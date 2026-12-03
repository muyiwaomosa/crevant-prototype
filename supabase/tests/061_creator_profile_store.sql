-- Staging-safe, read-only: SP-MVP-EXT-001 stream A (foundations),
-- 20270104200000: the creator profile store (CR-03 to CR-06), behind the
-- creator_profiles switch. Catalog reads only (the switch's state is
-- reported, not required). Skipped until applied.
--
-- Proves: the profile tables are reachable only through the four member
-- functions; a background is always self-declared and can never be marked
-- verified; the description is at most 280 characters of plain text; every
-- section is private by default; others read only what was shown, only of
-- members visible to them and not hidden under report, and only while the
-- switch is on; everything goes with the account; social.creator_topics
-- is unchanged.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_my_creator_profile()') is not null as creator_profile_applied \gset
\if :creator_profile_applied

do $$
declare
  bad text[] := '{}';
  f text;
  t text;
  src text;
  -- 20270108000000 (SP-MVP-EXT-001 A2) standardises the description to 200 characters and keeps outcomes, the
  -- description and background private for now (P16, P17); check 068 covers the rest.
  a2 boolean := to_regclass('signals.observed_summary_consents') is not null;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'creator_profiles') then
    bad := bad || 'the creator_profiles switch is missing'::text;
  end if;
  foreach t in array array['social.creator_purposes', 'social.creator_subjects', 'social.creator_outcomes', 'social.creator_background',
                           'social.creator_profile_settings'] loop
    if to_regclass(t) is null then
      bad := bad || (t || ' is missing');
    elsif has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')
          or not (select relrowsecurity from pg_class where oid = t::regclass)
          or not exists (select 1 from pg_constraint c where c.conrelid = t::regclass and c.contype = 'f'
                         and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c') then
      bad := bad || (t || ': reachable directly, or not deleted with the account');
    end if;
  end loop;
  -- Self-declared, never verified; the description's limit; private by default.
  if not exists (select 1 from pg_constraint c where c.conrelid = 'social.creator_background'::regclass and c.contype = 'c'
                 and pg_get_constraintdef(c.oid) ~ '^CHECK \(\(?verified_at IS NULL\)?\)$')
     or not exists (select 1 from pg_constraint c where c.conrelid = 'social.creator_background'::regclass and c.contype = 'c'
                    and pg_get_constraintdef(c.oid) ~ '^CHECK \(\(?self_declared\)?\)$') then
    bad := bad || 'a background can be marked verified or not self-declared'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'social.creator_profile_settings'::regclass and c.contype = 'c'
                 and pg_get_constraintdef(c.oid) ~ 'background_description'
                 and pg_get_constraintdef(c.oid) ~ case when a2 then 'char_length\(background_description\) <= 200' else 'char_length\(background_description\) <= 280' end) then
    bad := bad || 'the background description is not limited to 280 characters (200 from 20270108000000)'::text;
  end if;
  if exists (select 1 from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
             where a.attrelid in ('social.creator_profile_settings'::regclass, 'social.creator_background'::regclass)
               and a.attname in ('description_public', 'purposes_public', 'subjects_public', 'outcomes_public', 'is_public')
               and pg_get_expr(d.adbin, d.adrelid) <> 'false') then
    bad := bad || 'a section is public by default'::text;
  end if;
  if exists (select 1 from pg_attribute a where a.attrelid = 'social.creator_topics'::regclass and a.attnum > 0 and not a.attisdropped
             and a.attname not in ('user_id', 'topic', 'added_at')) then
    bad := bad || 'social.creator_topics was changed'::text;
  end if;

  -- The functions.
  foreach f in array array['public.app_my_creator_profile()', 'public.app_set_creator_profile(jsonb)', 'public.app_clear_creator_profile()',
                           'public.app_creator_profile(uuid)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    src := (select prosrc from pg_proc where oid = f::regprocedure);
    if not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or position('social.current_member()' in src) = 0
       or (f !~ 'app_clear' and position('ops.feature_on(''creator_profiles'')' in src) = 0) then
      bad := bad || (f || ': not members only, not behind the switch, or not owner-run with an empty search path');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_creator_profile(uuid)'::regprocedure);
  if position('social.visible_members' in src) = 0 or position('d.hidden_at is null' in src) = 0
     or position('taxonomy.creator_profile_view(p_member, true)' in src) = 0 then
    bad := bad || 'app_creator_profile: shows more than what was shown, or members who aren''t visible'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'taxonomy.creator_profile_view(uuid, boolean)'::regprocedure);
  if position('when p_public_only and not st.purposes_public then' in src) = 0 or position('when p_public_only and not st.subjects_public then' in src) = 0
     or (not a2 and (position('when p_public_only and not st.outcomes_public then' in src) = 0 or position('when p_public_only and not st.description_public then' in src) = 0
                     or position('(not p_public_only or b.is_public)' in src) = 0))
     -- 20270108000000 (A2, P16 and P17): outcomes, the description and background are never in the public view (check 068).
     or (a2 and (position('''outcomes'', case when p_public_only then ''[]''::jsonb else' in src) = 0
                 or position('''background'', case when p_public_only then ''[]''::jsonb else' in src) = 0
                 or position('''description'', case when p_public_only then null else' in src) = 0))
     or has_function_privilege('authenticated', 'taxonomy.creator_profile_view(uuid, boolean)', 'EXECUTE')
     or has_function_privilege('service_role', 'taxonomy.creator_profile_view(uuid, boolean)', 'EXECUTE') then
    bad := bad || 'the public view of a creator profile shows a section that was not shown, or is callable directly'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_set_creator_profile(jsonb)'::regprocedure);
  if position('social.content_rate_check(v_uid, array[''creator_profile''], 60)' in src) = 0 or position('consent_required' in src) = 0
     or position('description_claims_verification' in src) = 0 or src ~ 'verified_at\s*=' or src ~ 'self_declared\s*=' then
    bad := bad || 'app_set_creator_profile: not rate limited, no consent for sensitive backgrounds, or it can set verification'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: creator profile store: %', bad;
  end if;
  raise notice 'PASS: creator profile store: switch creator_profiles is %; the tables are reachable only through the member functions; a background is always self-declared, never verified; the description is at most % characters; every section is private by default and others see only what was shown, of visible members not hidden under report; everything goes with the account; social.creator_topics is unchanged',
    case when (select enabled from ops.feature_switches where feature = 'creator_profiles') then 'ON' else 'off' end,
    case when a2 then 200 else 280 end;
end $$;

\else
\echo 'Skipped 061_creator_profile_store.sql: 20270104200000 is not applied here.'
\endif
