-- Staging-safe, read-only: SP-MVP-EXT-001 C2 (20270110000000), the
-- configurable Clique loyalty engine, built inactive behind the clique_loyalty
-- switch. Catalog reads only (the switch's state and the configuration in
-- force are reported, not required). Skipped until applied.
--
-- Proves: the switch exists, members can't change it and app_features names
-- it; the member functions are members only, owner-run with an empty search
-- path, refuse (or answer empty) while the switch is off and take no member
-- id (the one balance and Points activity included); the founder functions
-- (hold resolution, reconciliation) check the founder; every ledger entry
-- keeps its source, rule version, funding classification and financial
-- eligibility (simulated, not redeemable) and an award is issued once per
-- component; every award has one of the four integrity classes; the tables are function-only
-- (row security on, no grants), go with the member's account and are
-- append-only; one award per member and canonical post (unique); base and
-- bonus are separate entries of one currency; the configuration is
-- versioned, append-only and its seed is not approved; the emergency
-- controls are a separate row; the controls and server steps are not
-- callable by members or visitors.

\set ON_ERROR_STOP on
select to_regclass('sim.loyalty_awards') is not null as clique_loyalty_applied \gset
\if :clique_loyalty_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
  t text;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'clique_loyalty') then
    bad := bad || 'the clique_loyalty switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('authenticated', 'ops.feature_on(text)', 'EXECUTE') then
    bad := bad || 'members can read or change switches directly'::text;
  end if;
  -- The last app_features definition names every SP-MVP-EXT-001 switch that exists.
  -- Integration 2: every SP-MVP-EXT-001 switch, named whether or not its migration is applied yet (goal_discover
  -- comes after this migration).
  foreach t in array array['focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions',
                           'member_preferences', 'observed_summary_consent', 'label_proposals', 'classification_outcomes',
                           'classification_real_provider', 'clique_loyalty', 'goal_discover'] loop
    if position(pg_catalog.format('%L, ops.feature_on(%L)', t, t) in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
      bad := bad || ('app_features does not name the ' || t || ' switch');
    end if;
  end loop;

  -- Member and founder functions: members only, owner-run, empty search path.
  foreach f in array array['public.app_loyalty_award(uuid)', 'public.app_loyalty_summary()',
                           'public.app_points_balance()', 'public.app_points_activity(timestamptz, integer)',
                           'public.app_founder_loyalty_resolve_hold(bigint, text, text)', 'public.app_founder_loyalty_reverse(bigint, text)',
                           'public.app_founder_loyalty_signal(text, uuid, uuid, uuid, text)', 'public.app_founder_loyalty_resolve_signal(bigint, text, text)',
                           'public.app_founder_loyalty_overview(timestamptz, timestamptz)', 'public.app_founder_loyalty_reconciliation()'] loop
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
    src := (select prosrc from pg_proc where oid = f::regprocedure);
    if f like 'public.app_founder_%' then
      if position('social.current_founder()' in src) = 0 then
        bad := bad || (f || ' does not check the founder');
      end if;
    elsif position('social.current_member()' in src) = 0 or position('ops.feature_on(''clique_loyalty'')' in src) = 0
          or (select pronargs from pg_proc where oid = f::regprocedure) > 2 or src ~ 'p_member' then
      bad := bad || (f || ' does not take the member from the session or is not behind the switch');
    end if;
  end loop;
  if position('raise exception ''not_available''' in (select prosrc from pg_proc where oid = 'public.app_loyalty_award(uuid)'::regprocedure)) = 0 then
    bad := bad || 'app_loyalty_award does not refuse while the switch is off'::text;
  end if;

  -- Server steps and controls: nobody but the owner.
  for f in
    select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'sim' and p.proname like 'loyalty\_%') or (n.nspname = 'ops' and p.proname like 'set\_loyalty\_%')
  loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || (f || ' is callable by visitors or members');
    end if;
  end loop;

  -- Tables: function-only, with the account, append-only.
  foreach t in array array['sim.loyalty_configs', 'sim.loyalty_settings', 'sim.loyalty_emergency', 'sim.loyalty_control_events',
                           'sim.loyalty_awards', 'sim.loyalty_ledger', 'sim.loyalty_review_signals', 'sim.loyalty_signal_resolutions'] loop
    if to_regclass(t) is null then
      bad := bad || (t || ' is missing');
      continue;
    end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ': not function-only (row security off or a grant)');
    end if;
  end loop;
  foreach t in array array['sim.loyalty_configs', 'sim.loyalty_control_events', 'sim.loyalty_awards', 'sim.loyalty_ledger',
                           'sim.loyalty_review_signals', 'sim.loyalty_signal_resolutions'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal
                   and g.tgfoid = 'sim.ledger_is_append_only()'::regprocedure) then
      bad := bad || (t || ' is not append-only');
    end if;
  end loop;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'sim.loyalty_awards'::regclass and c.contype = 'u'
                 and pg_get_constraintdef(c.oid) = 'UNIQUE (member_id, canonical_post_id)')
     or not exists (select 1 from pg_constraint c where c.conrelid = 'sim.loyalty_ledger'::regclass and c.contype = 'u'
                    and pg_get_constraintdef(c.oid) = 'UNIQUE (source_key)') then
    bad := bad || 'one award per member and canonical post, or one ledger row per source key, is not enforced'::text;
  end if;
  foreach t in array array['sim.loyalty_awards', 'sim.loyalty_ledger'] loop
    if not exists (select 1 from pg_constraint c where c.conrelid = t::regclass and c.contype = 'f'
                   and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c'
                   and pg_get_constraintdef(c.oid) like 'FOREIGN KEY (member_id)%') then
      bad := bad || (t || ' does not go with the member''s account');
    end if;
  end loop;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_component_check'))
       !~ 'base.*bonus'
     or pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_currency_check'))
       !~ 'connection_points' then
    bad := bad || 'base and bonus are not entries of the one Connection Points currency'::text;
  end if;

  -- Every entry keeps its source, rule version, funding classification and financial eligibility (simulated, not redeemable).
  if exists (select 1 from unnest(array['source', 'config_version', 'funding_class', 'financial_eligibility', 'actor']) c
             where not exists (select 1 from information_schema.columns i
                               where i.table_schema = 'sim' and i.table_name = 'loyalty_ledger' and i.column_name = c and i.is_nullable = 'NO'))
     or pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_financial_eligibility_check'))
          !~ 'simulated_not_redeemable'
     or not exists (select 1 from pg_indexes where schemaname = 'sim' and indexname = 'loyalty_ledger_one_issue' and indexdef ~ 'UNIQUE') then
    bad := bad || 'a loyalty entry does not keep its provenance, may be redeemable, or an award may be issued twice'::text;
  end if;
  -- Every award is classified (four categories) with its evidence; a hold has a review date.
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_awards'::regclass and conname = 'loyalty_awards_integrity_class_check'))
       !~ 'legitimate_high_volume.*legitimate_reciprocal.*suspicious.*confirmed_duplicate_or_fraud'
     or not exists (select 1 from pg_constraint where conrelid = 'sim.loyalty_awards'::regclass and conname = 'loyalty_awards_review') then
    bad := bad || 'awards are not classified into the four integrity categories, or a hold has no review date'::text;
  end if;

  -- Configuration: versioned, the seeds (loyalty-v0, EB2) not approved, one row in force; emergency controls a separate row,
  -- with unapproved thresholds and activation authority.
  if (select approved from sim.loyalty_configs where version = 'loyalty-v0') is distinct from false
     or (select approved from sim.loyalty_configs where version = 'loyalty-eb2') is distinct from false
     or (select thresholds_approved from sim.loyalty_emergency) is distinct from false
     or (select count(*) from sim.loyalty_settings) <> 1 or (select count(*) from sim.loyalty_emergency) <> 1 then
    bad := bad || 'the configuration seed claims approval, or the settings or emergency row is missing'::text;
  end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'sim.reading_qualifications'::regclass and g.tgname = 'reading_qualifications_loyalty'
                 and g.tgfoid = 'sim.loyalty_on_qualification()'::regprocedure and not g.tgisinternal) then
    bad := bad || 'the award path from a qualification is missing'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: clique loyalty: %', bad;
  end if;
  raise notice 'PASS: clique loyalty (C2 foundations): switch %, configuration % (approved %), emergency controls %; members-only functions behind the switch, founder functions check the founder; function-only, append-only tables that go with the account; one award per member and canonical post; base and bonus in one currency',
    case when (select enabled from ops.feature_switches where feature = 'clique_loyalty') then 'on' else 'off' end,
    (select config_version from sim.loyalty_settings), (select c.approved from sim.loyalty_settings s join sim.loyalty_configs c on c.version = s.config_version),
    (select case when e.earning_paused or e.bonus_paused or e.aggregate_daily_points is not null or e.creator_daily_points is not null then 'set' else 'off' end from sim.loyalty_emergency e);
end $$;

\else
\echo 'Skipped 071_clique_loyalty.sql: 20270110000000 is not applied here.'
\endif
