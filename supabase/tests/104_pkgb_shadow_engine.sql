-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package B (20270127000000), the isolated shadow engine.
--   * the shadow_engine switch exists (on or off is the founder's decision: reported, not required) and is not a
--     member-facing feature (app_features does not name it);
--   * configuration as data: exactly one active version, every version valid, the locked v3.1 values recorded as
--     pilot-v3.1, versions kept and immutable once used (guard trigger present and enabled);
--   * every shadow table has row level security and no member or anonymous privilege; the ledger is append-only;
--   * the engine never tells sample or synthetic accounts apart (founder decisions F10 to F12; the founder's report
--     does, in ops.shadow_integrity_report, checked by 092);
--   * the five founder functions are owner-run with an empty search path, check the founder, and are not callable
--     anonymously; running and redeeming are switch-gated; the engine's helpers are closed;
--   * isolation: no shadow function writes to a live points, loyalty, ledger or payment table;
--   * reconciliation, read now: reported (and required to pass when there are shadow entries).
-- Catalog and configuration reads only. Skipped until 20270127000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('sim.shadow_ledger') is not null as pkgb_applied \gset
\if :pkgb_applied

do $$
declare
  bad text[] := '{}';
  r text;
  t regclass;
  f regprocedure;
  src text;
  v_rec jsonb := sim.shadow_reconcile();
begin
  if not exists (select 1 from ops.feature_switches where feature = 'shadow_engine') then
    bad := bad || 'the shadow_engine switch is missing'::text;
  end if;
  if position('''shadow_engine''' in pg_get_functiondef('public.app_features()'::regprocedure)) > 0 then
    bad := bad || 'app_features names shadow_engine: the engine is founder only'::text;
  end if;
  -- Configuration as data.
  if (select count(*) from sim.shadow_configs where status = 'active') <> 1 then
    bad := bad || 'there is not exactly one active shadow configuration'::text;
  end if;
  if exists (select 1 from sim.shadow_configs c where not sim.shadow_config_valid(c)) then
    bad := bad || 'a shadow configuration is invalid'::text;
  end if;
  if not exists (select 1 from sim.shadow_configs where version = 'pilot-v3.1' and cents_per_1000 = 300
                 and min_redemption = 2500 and level_points = array[4, 6, 8, 10, 15]::numeric[]
                 and level_start_weeks = array[1, 2, 4, 8, 12] and creator_share = 1 and reaction_original_share = 0.5
                 and repost_points = 0 and referral_cap = 500 and qualify_account_age_days = 30 and qualify_active_days = 8
                 and qualify_window_days = 30) then
    bad := bad || 'pilot-v3.1 does not record the locked v3.1 values'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'sim.shadow_configs'::regclass and tgname = 'shadow_configs_guard' and tgenabled <> 'D') then
    bad := bad || 'shadow configurations are not guarded'::text;
  end if;
  -- Tables closed; ledger append-only.
  foreach t in array array['sim.shadow_configs', 'sim.shadow_ledger', 'sim.shadow_pairs', 'sim.shadow_reaction_links',
                           'sim.shadow_qualifications', 'sim.shadow_runs']::regclass[] loop
    if not (select relrowsecurity from pg_class where oid = t) then
      bad := bad || format('%s has no row level security', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT') or has_table_privilege(r, t, 'UPDATE')
         or has_table_privilege(r, t, 'DELETE') then
        bad := bad || format('%s is reachable by %s', t, r);
      end if;
    end loop;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'sim.shadow_ledger'::regclass and tgname = 'shadow_ledger_append_only' and tgenabled <> 'D') then
    bad := bad || 'the shadow ledger is editable'::text;
  end if;
  -- Founder functions.
  foreach f in array array['public.app_founder_shadow_run()', 'public.app_founder_shadow_report(integer)',
                           'public.app_founder_shadow_redeem(uuid, integer, text)', 'public.app_founder_shadow_config_propose(jsonb)',
                           'public.app_founder_shadow_config_activate(text)']::regprocedure[] loop
    src := pg_get_functiondef(f);
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or position('social.current_founder()' in src) = 0 then
      bad := bad || format('%s is not an owner-run founder-only function with an empty search path', f);
    end if;
  end loop;
  if position('ops.feature_on(''shadow_engine'')' in pg_get_functiondef('sim.shadow_run(text, integer)'::regprocedure)) = 0
     or position('ops.feature_on(''shadow_engine'')' in pg_get_functiondef('public.app_founder_shadow_redeem(uuid, integer, text)'::regprocedure)) = 0 then
    bad := bad || 'running or redeeming is not switch-gated'::text;
  end if;
  -- Helpers closed; isolation from the live economy.
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'sim' and p.proname like 'shadow\_%') or (n.nspname = 'ops' and p.proname = 'shadow_integrity_report') loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'sim' and p.proname like 'shadow\_%') or (n.nspname = 'public' and p.proname like 'app\_founder\_shadow\_%')
              or (n.nspname = 'ops' and p.proname = 'shadow_integrity_report') loop
    if pg_get_functiondef(f) ~* '(insert\s+into|update|delete\s+from)\s+(sim|public|ops|social)\.(?!shadow_)[a-z_]+' then
      bad := bad || format('%s writes outside the shadow tables', f);
    end if;
  end loop;
  if exists (select 1 from sim.shadow_ledger) and not (v_rec ->> 'ok')::boolean then
    bad := bad || format('shadow reconciliation fails: %s', v_rec);
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package B: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package B: shadow_engine % and founder only; one valid active configuration (%) with the locked v3.1 values kept as pilot-v3.1; shadow tables closed and the ledger append-only; founder functions owner-run, founder-checked and switch-gated; no shadow function writes to the live economy; reconciliation %',
    ops.feature_on('shadow_engine'), (select version from sim.shadow_configs where status = 'active'), v_rec;
end $$;

\else
\echo 'SKIP: 104_pkgb_shadow_engine.sql (20270127000000 not applied)'
\endif
