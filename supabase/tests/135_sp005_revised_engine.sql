-- Staging-safe, read-only: SP-PRODUCT-005I revised Connection Points engine (20270130000000).
--   * the configuration: one row, a known engine, tiers whose start months rise and multipliers never fall (the first
--     1 month at 1x), multipliers exact to thousandths; every change recorded with its founder actor (the events'
--     latest version is the row's); closed to every client role;
--   * points exact: sim.loyalty_ledger.points and sim.loyalty_awards.base_points never carry more than three decimals;
--   * every revised award: its viewer points are base times the multiplier, its creator side equals them and splits
--     exactly into creator, original and withheld; it is in the revised engine's ledger components only; and with
--     live_points off since its last recorded change, no revised award was made after it;
--   * the revised engine's functions are owner-run with an empty search path, owner-only except the two member views
--     (app_my_connections, app_my_qualification: signed-in members only, never visitors, behind split_journey);
--   * the shadow reconciliation (sim.loyalty_cp_reconcile) agrees with every revised award.
-- Catalog and table reads only. Skipped until 20270130000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('sim.loyalty_cp_awards') is not null as sp005_revised_engine_applied \gset
\if :sp005_revised_engine_applied

do $$
declare
  bad text[] := '{}';
  s sim.loyalty_cp_settings := (select x from sim.loyalty_cp_settings x where x.id);
  f regprocedure;
  t text;
  r jsonb;
  v_off timestamptz;
begin
  -- The configuration.
  if (select count(*) from sim.loyalty_cp_settings) <> 1 or s.engine not in ('revised', 'weekly_superseded')
     or s.tier_start_months[1] <> 1 or s.tier_multipliers[1] <> 1
     or exists (select 1 from generate_series(2, cardinality(s.tier_start_months)) i
                where s.tier_start_months[i] <= s.tier_start_months[i - 1] or s.tier_multipliers[i] < s.tier_multipliers[i - 1])
     or exists (select 1 from unnest(s.tier_multipliers) m where m <> trunc(m, 3)) then
    bad := bad || ('the configuration is not well formed: ' || to_jsonb(s)::text);
  end if;
  if s.version > 1 and (select max(e.version) from sim.loyalty_cp_setting_events e) is distinct from s.version then
    bad := bad || 'a configuration change is not recorded'::text;
  end if;
  if exists (select 1 from sim.loyalty_cp_setting_events e where sim.loyalty_actor_authority(e.actor, 'config') is distinct from 'founder') then
    bad := bad || 'a configuration change was made by someone other than the founder'::text;
  end if;
  foreach t in array array['sim.loyalty_cp_settings', 'sim.loyalty_cp_setting_events', 'sim.loyalty_cp_awards',
                              'sim.loyalty_cp_cluster_flags', 'sim.loyalty_cp_alerts'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('service_role', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || format('%s is open to a client role', t);
    end if;
  end loop;

  -- Exact points.
  if exists (select 1 from sim.loyalty_ledger l where l.points <> trunc(l.points, 3))
     or exists (select 1 from sim.loyalty_awards a where a.base_points <> trunc(a.base_points, 3)) then
    bad := bad || 'a point amount has more than three decimals'::text;
  end if;

  -- Every revised award.
  if exists (select 1 from sim.loyalty_cp_awards c
             where c.viewer_milli <> c.base_points * c.multiplier * 1000 or c.creator_side_milli <> c.viewer_milli
                or c.creator_milli + c.original_milli + c.withheld_milli <> c.creator_side_milli) then
    bad := bad || 'a revised award does not add up'::text;
  end if;
  if exists (select 1 from sim.loyalty_cp_awards c join sim.loyalty_ledger l on l.award_id = c.award_id
             where l.reverses is null and l.component not in ('supporter', 'creator', 'reaction_author_share', 'reaction_original_share')) then
    bad := bad || 'a revised award has a row outside the revised components'::text;
  end if;
  if not ops.feature_on('live_points') then
    v_off := (select max(e.changed_at) from ops.feature_switch_events e where e.feature = 'live_points' and not e.enabled);
    if exists (select 1 from sim.loyalty_cp_awards c where c.created_at > coalesce(v_off, '-infinity')
               and (v_off is not null or not exists (select 1 from ops.feature_switch_events e where e.feature = 'live_points' and e.enabled))) then
      bad := bad || 'a revised award was made while live_points is off'::text;
    end if;
  end if;

  -- Leaderboard categories, fail closed: every earning_source the schema can produce (the generated column's values),
  -- every legacy action that can reach a board and every split journey source key has exactly one category; referral
  -- points are excluded from every board (founder decision Dec 18, 2026); an unknown source has none.
  for t in
    select m[1] from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
         cross join lateral regexp_matches(pg_get_expr(d.adbin, d.adrelid), '(?:THEN|ELSE) ''([a-z_]+)''', 'gi') m
    where d.adrelid = 'sim.loyalty_ledger'::regclass and a.attname = 'earning_source'
    union
    select unnest(array['qualified_referral', 'own_audience_referral', 'feedback_recognition'])
    union
    select m[1] from regexp_matches((select prosrc from pg_proc where oid = 'sim.split_journey_sources(uuid)'::regprocedure),
                                    '\(''([a-z_]+)'', ''[^'']+'', ''(?:audience|creator|other)''', 'g') m loop
    if sim.loyalty_cp_source_category(t) is null or sim.loyalty_cp_source_category(t) not in ('supporter', 'creator', 'other', 'excluded') then
      bad := bad || format('the source %s has no leaderboard category', t);
    end if;
  end loop;
  if (select count(*) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                           cross join lateral regexp_matches(pg_get_expr(d.adbin, d.adrelid), '(?:THEN|ELSE) ''([a-z_]+)''', 'gi') m
      where d.adrelid = 'sim.loyalty_ledger'::regclass and a.attname = 'earning_source') < 7
     or exists (select 1 from sim.loyalty_ledger l where sim.loyalty_cp_source_category(l.earning_source) is distinct from
                case when l.component in ('base', 'bonus', 'supporter') then 'supporter' else 'creator' end)
     or sim.loyalty_cp_source_category('unknown_source') is not null then
    bad := bad || 'the earning sources are not each in exactly one leaderboard category'::text;
  end if;
  if exists (select 1 from unnest(array['qualified_referral', 'own_audience_referral', 'referral']) k
             where sim.loyalty_cp_source_category(k) is distinct from 'excluded') then
    bad := bad || 'referral points reach a leaderboard board (founder decision Dec 18: none)'::text;
  end if;

  -- The functions.
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'sim' and p.proname like 'loyalty\_cp\_%') or (n.nspname = 'ops' and p.proname in ('set_loyalty_cp_settings', 'clear_loyalty_cp_cluster_flag'))
              or (n.nspname = 'public' and p.proname in ('app_my_connections', 'app_my_qualification')) loop
    if not coalesce((select proconfig from pg_proc where oid = f) @> array['search_path=""'], false) then
      bad := bad || format('%s has a search path', f);
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is open to visitors', f);
    end if;
    if f::text in ('app_my_connections()', 'app_my_qualification()') then
      if not has_function_privilege('authenticated', f, 'EXECUTE')
         or position('ops.feature_on(''split_journey'')' in (select prosrc from pg_proc where oid = f)) = 0 then
        bad := bad || format('%s is not a member view behind split_journey', f);
      end if;
    elsif has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s is open to a client role', f);
    end if;
  end loop;

  -- The shadow reconciliation.
  r := sim.loyalty_cp_reconcile();
  if not (r ->> 'ok')::boolean then
    bad := bad || ('the shadow reconciliation differs: ' || (r -> 'first_differences')::text);
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005I revised engine: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005I revised engine: live_points %, engine %, configuration version % well formed and recorded; points exact; % revised awards add up and reconcile; functions owner-run, owner-only but the two member views behind split_journey',
    case when ops.feature_on('live_points') then 'on' else 'off' end, s.engine, s.version, r ->> 'awards_checked';
end $$;

\else
\echo 'SKIP: 135_sp005_revised_engine.sql (20270130000000 not applied)'
\endif
