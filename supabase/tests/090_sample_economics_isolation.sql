-- Staging-safe, read-only: SP-ACT-001 R3.1 to R3.4, sample creator economics
-- and the isolation of genuine members' settlement and organic metrics
-- (20270122000000).
--   * synthetic accounts and the run record have row level security and no
--     client privileges; a synthetic account can never be committed (a
--     deferred constraint trigger) and none exists; the run record is
--     append-only;
--   * every new server function and view is owner only (no client role, not
--     even the service role), and every function runs with an empty search
--     path;
--   * the three founder functions are founder only inside, for signed-in
--     accounts, and call one ops report each;
--   * the North Star (ops.connections) leaves the official account, sample
--     creators and synthetic accounts out, keeping its other rules;
--     analytics.class_for answers 'simulated' for managed accounts; the
--     founder overview and activation leave managed accounts out of their
--     organic figures and report class 2 and 3 apart; creator insights are
--     computed once and never show revenue;
--   * the rehearsal refuses member Production and always rolls back; the
--     economic engine is unchanged (the 40/20/40 split; the close and the
--     qualification check are not replaced here).
-- Catalog reads only. Skipped until 20270122000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.synthetic_accounts') is not null as sample_economics_applied \gset
\if :sample_economics_applied

do $$
declare
  bad text[] := '{}';
  t text;
  fn text;
  src text;
  owner_only constant text[] := array['ops.synthetic_never_committed()', 'ops.is_synthetic(uuid)', 'ops.is_managed(uuid)',
    'analytics.reporting_class(uuid, uuid)', 'analytics.class_name(smallint)', 'analytics.connection_pairs(timestamptz, timestamptz)',
    'analytics.engagement_fact_rows()', 'ops.creator_insights(uuid, integer)', 'ops.sample_overview_figures(timestamptz)',
    'ops.synthetic_isolation_figures()', 'ops.sample_activation_figures()', 'ops.reporting_classes_report(integer)',
    'ops.sample_creators_report(integer)', 'ops.sample_creator_earnings_refresh(text, uuid, text)',
    'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'analytics.activation_member_rows()', 'analytics.boost_rows()',
    'analytics.follow_class_rows()', 'ops.activation_measures_report()'];
  founder_fns constant text[] := array['public.app_founder_reporting_classes(integer)', 'public.app_founder_sample_creators(integer)',
    'public.app_founder_activation_measures()'];
  views constant text[] := array['analytics.engagement_facts', 'analytics.sample_creator_engagement', 'analytics.activation_members',
    'analytics.activation_measures', 'analytics.activation_by_link', 'analytics.registration_conversion', 'analytics.registration_refusals',
    'analytics.boost_reached', 'analytics.follow_share_by_week'];
begin
  -- 1. Synthetic accounts and the run record.
  foreach t in array array['ops.synthetic_accounts', 'ops.sample_economics_runs'] loop
    if not (select c.relrowsecurity from pg_class c where c.oid = t::regclass) then
      bad := bad || (t || ' has no row level security');
    end if;
  end loop;
  foreach t in array array['ops.synthetic_accounts', 'ops.sample_economics_runs'] || views loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select') or has_table_privilege('service_role', t, 'select')
       or has_table_privilege('authenticated', t, 'insert') or has_table_privilege('service_role', t, 'insert') then
      bad := bad || (t || ' is reachable by a client role');
    end if;
  end loop;
  if not exists (select 1 from pg_trigger g join pg_constraint c on c.oid = g.tgconstraint
                 where g.tgrelid = 'ops.synthetic_accounts'::regclass and g.tgname = 'synthetic_accounts_never_committed'
                   and g.tgfoid = 'ops.synthetic_never_committed()'::regprocedure and g.tgenabled <> 'D'
                   and c.condeferrable and c.condeferred) then
    bad := bad || 'ops.synthetic_accounts lacks the deferred never-committed trigger'::text;
  end if;
  if exists (select 1 from ops.synthetic_accounts) then
    bad := bad || 'a synthetic account is committed'::text;
  end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'ops.sample_economics_runs'::regclass and not g.tgisinternal
                 and g.tgfoid = 'ops.history_append_only()'::regprocedure and (g.tgtype & 16) = 16) then
    bad := bad || 'ops.sample_economics_runs is not append-only'::text;
  end if;

  -- 2. Functions.
  foreach fn in array owner_only loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
       or has_function_privilege('service_role', fn, 'execute') then
      bad := bad || (fn || ' is callable by a client role');
    end if;
    if not coalesce((select array_to_string(p.proconfig, ',') like '%search_path=""%' from pg_proc p where p.oid = fn::regprocedure), false) then
      bad := bad || (fn || ' does not pin an empty search path');
    end if;
  end loop;
  foreach fn in array founder_fns loop
    src := (select p.prosrc from pg_proc p where p.oid = fn::regprocedure);
    if not (select p.prosecdef from pg_proc p where p.oid = fn::regprocedure)
       or has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute')
       or position('social.current_founder()' in src) = 0 or src !~ 'return ops\.[a-z_]+_report\(' then
      bad := bad || (fn || ' is not a founder-only call of one ops report');
    end if;
  end loop;
  foreach fn in array array['public.app_founder_overview()', 'public.app_founder_activation()'] loop
    if position('social.current_founder()' in (select p.prosrc from pg_proc p where p.oid = fn::regprocedure)) = 0 or has_function_privilege('anon', fn, 'execute') then
      bad := bad || (fn || ' is no longer founder only');
    end if;
  end loop;

  -- 3. Organic isolation.
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.connections(timestamptz, timestamptz)'::regprocedure);
  if position('not ops.is_managed(a.consumer) and not ops.is_managed(a.creator)' in src) = 0
     or position('not social.is_official(a.consumer) and not social.is_official(a.creator)' in src) = 0
     or position('f.followed_at <= a.at' in src) = 0 or position('social.blocks' in src) = 0 then
    bad := bad || 'ops.connections does not leave the official account, sample creators and synthetic accounts out under its rules'::text;
  end if;
  if position('ops.is_managed(p_user) then ''simulated''' in (select p.prosrc from pg_proc p where p.oid = 'analytics.class_for(uuid)'::regprocedure)) = 0 then
    bad := bad || 'analytics.class_for does not class managed accounts as simulated'::text;
  end if;
  src := (select p.prosrc from pg_proc p where p.oid = 'public.app_founder_overview()'::regprocedure);
  if (select count(*) from regexp_matches(src, 'not ops\.is_managed\(', 'g')) < 8
     or position('ops.sample_overview_figures(v_week)' in src) = 0 or position('ops.synthetic_isolation_figures()' in src) = 0 then
    bad := bad || 'the founder overview does not leave managed accounts out of its organic figures and report class 2 and 3 apart'::text;
  end if;
  src := (select p.prosrc from pg_proc p where p.oid = 'public.app_founder_activation()'::regprocedure);
  if (select count(*) from regexp_matches(src, 'not ops\.is_managed\(', 'g')) < 4 or position('ops.sample_activation_figures()' in src) = 0 then
    bad := bad || 'the founder activation does not leave managed accounts out of its organic figures and report class 2 apart'::text;
  end if;
  if position('ops.creator_insights(v_uid, p_days)' in (select p.prosrc from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure)) = 0
     or position('revenue_cents' in (select p.prosrc from pg_proc p where p.oid = 'ops.creator_insights(uuid, integer)'::regprocedure)) > 0 then
    bad := bad || 'creator insights are not computed once, or show revenue'::text;
  end if;

  -- 4. The rehearsal and the engine.
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'::regprocedure);
  if position('env_identity.marker' in src) = 0 or position('errcode = ''SPRH1''' in src) = 0 or position('exception when sqlstate ''SPRH1''' in src) = 0
     or position('sim.close_month_consolidated(v_month' in src) = 0 then
    bad := bad || 'the rehearsal does not refuse member Production, close through the engine and always roll back'::text;
  end if;
  if (select (s.creator_cents, s.pool_cents, s.splitpost_cents) <> (4000::bigint, 2000::bigint, 4000::bigint) from sim.split('content_ad', 10000) s) then
    bad := bad || 'the content advertising split is not 40/20/40'::text;
  end if;
  if position('sim.check_qualification(p_user, ''creator'')' in (select p.prosrc from pg_proc p where p.oid = 'ops.sample_creator_earnings_refresh(text, uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'the earnings refresh does not run the existing creator qualification check'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: sample economics: %', bad;
  end if;
  raise notice 'PASS: sample economics (20270122000000): synthetic accounts never committed and none exists; runs append-only; every new function and view owner only with an empty search path; founder functions founder only; the North Star, overview and activation leave managed accounts out and report class 2 and 3 apart; insights computed once without revenue; the rehearsal always rolls back; the split is 40/20/40';
end $$;

\else
\echo 'Skipped 090_sample_economics_isolation.sql: 20270122000000 is not applied here.'
\endif
