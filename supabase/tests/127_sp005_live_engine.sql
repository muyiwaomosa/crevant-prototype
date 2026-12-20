-- Staging-safe, read-only: SP-PRODUCT-005I live Connection Points engine extension (20270129300000).
--   * live_points is off unless a recorded founder change turned it on (on with no such change fails);
--   * the configuration row (founder only): levels, grace, creator share, the provisional 2,500 threshold, the view
--     ring; the new tables closed (row level security, no client privilege), the shares and setting events
--     append-only; the earning source derived from the component;
--   * the new functions owner-run with an empty search path, reachable by no client role; no member function is
--     added (no public function reads the new objects);
--   * the award path keeps every earlier safeguard (the switch and pause refusals, terms, qualification, one award
--     per canonical post, own posts, eligibility, integrity, emergency controls, hold expiry) and reads live_points;
--     only it, the legacy ledger guard and the founder's report read that switch (and, since 20270129580000, the
--     reaction cards, for the original's state only; check 131; and, since 20270130000000, whether the revised engine
--     is in force, sim.loyalty_cp_in_force: check 135);
--   * the legacy ledger guard is in place; no live function knows a milestone or writes the shadow simulation;
--   * a view ring hold is never released by its due date;
--   * data: each creator side adds up, its ledger rows never exceed it, no bonus with a creator side, no creator side
--     row without its record, no view ring hold decided by the engine.
-- Catalog and table reads only. Skipped until 20270129300000 is applied.

\set ON_ERROR_STOP on
select to_regclass('sim.loyalty_live_shares') is not null as sp005_live_engine_applied \gset
\if :sp005_live_engine_applied

do $$
declare
  bad text[] := '{}';
  s sim.loyalty_live_settings;
  f regprocedure;
  t regclass;
  src text;
begin
  -- The switch.
  if not exists (select 1 from ops.feature_switches where feature = 'live_points') then
    bad := bad || 'the live_points switch is missing'::text;
  elsif ops.feature_on('live_points')
        and not exists (select 1 from ops.feature_switch_events e where e.feature = 'live_points' and e.enabled and e.changed_by like 'founder:%') then
    bad := bad || 'live_points is on with no recorded founder change'::text;
  end if;

  -- The configuration.
  select * into s from sim.loyalty_live_settings where id;
  if s.id is null then
    bad := bad || 'the live_points configuration row is missing'::text;
  elsif s.creator_share not between 0 and 1 or s.level_start_weeks[1] <> 1 or s.qualification_threshold < 1
        or (select bool_or(s.level_start_weeks[i] <= s.level_start_weeks[i - 1] or s.level_points[i] < s.level_points[i - 1])
            from generate_series(2, cardinality(s.level_start_weeks)) i) then
    bad := bad || 'the live_points configuration is not well formed'::text;
  end if;
  if s.version = 1 and (s.level_points <> array[4, 6, 8, 10, 15] or s.level_start_weeks <> array[1, 2, 4, 8, 12] or s.creator_share <> 1.000
                        or s.qualification_threshold <> 2500 or not s.threshold_provisional or exists (select 1 from sim.loyalty_live_setting_events)) then
    bad := bad || 'the live_points configuration was changed without a recorded version'::text;
  end if;
  if (select count(*) from sim.loyalty_live_setting_events) <> s.version - 1 then
    bad := bad || 'a live_points configuration version is not recorded'::text;
  end if;

  -- Tables closed and append-only; the source derived.
  foreach t in array array['sim.loyalty_live_settings'::regclass, 'sim.loyalty_live_setting_events'::regclass, 'sim.loyalty_live_shares'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t)
       or has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')
       or has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update')
       or has_table_privilege('service_role', t, 'select') then
      bad := bad || (t::text || ' is not closed');
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'sim.loyalty_live_shares'::regclass and tgname = 'loyalty_live_shares_append_only' and tgenabled = 'O')
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.loyalty_live_setting_events'::regclass and tgname = 'loyalty_live_setting_events_append_only' and tgenabled = 'O') then
    bad := bad || 'the creator side record or the setting events are not append-only'::text;
  end if;
  if (select attgenerated from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'earning_source') is distinct from 's'
     or pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_component_check'))
          !~ 'base.*bonus.*creator_share.*reaction_share' then
    bad := bad || 'the loyalty ledger does not carry its earning source'::text;
  end if;

  -- Functions: owner-run, empty search path, no client role.
  foreach f in array array['ops.set_loyalty_live_settings(text, text, jsonb)', 'sim.loyalty_live_settings_current()',
                           'sim.loyalty_live_level(sim.loyalty_live_settings, sim.loyalty_configs, uuid, uuid, timestamptz)',
                           'sim.loyalty_live_ring(sim.loyalty_live_settings, uuid, uuid, timestamptz)',
                           'sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)',
                           'sim.loyalty_live_record(sim.loyalty_awards, sim.loyalty_live_settings, jsonb, jsonb, jsonb)',
                           'sim.loyalty_live_legacy_guard()', 'sim.loyalty_live_sources(uuid)', 'sim.loyalty_live_report(integer)',
                           'sim.loyalty_award(uuid, uuid)', 'sim.loyalty_expire_holds(uuid)', 'sim.loyalty_reconcile()',
                           'sim.loyalty_points_activity(uuid, timestamptz, integer)']::regprocedure[] loop
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      bad := bad || (f::text || ' is not owner-run with an empty search path, or a client role can call it');
    end if;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '\mloyalty_live_') then
    bad := bad || 'a member function reads the live engine''s objects'::text;
  end if;

  -- The award path keeps every safeguard and reads live_points.
  src := regexp_replace((select prosrc from pg_proc where oid = 'sim.loyalty_award(uuid, uuid)'::regprocedure), '--[^\n]*', '', 'g');
  if position('if not ops.feature_on(''clique_loyalty'') then' in src) = 0 or position('''rewards_paused''' in src) = 0
     or position('ops.policies_outstanding(p_member)' in src) = 0 or position('''not_qualified''' in src) = 0
     or position('sim.loyalty_expire_holds(p_member)' in src) = 0 or position('sim.loyalty_canonical_post(p_post)' in src) = 0
     or position('''already_counted''' in src) = 0 or position('''own_post''' in src) = 0 or position('''creator_unavailable''' in src) = 0
     or position('sim.loyalty_slot(' in src) = 0 or position('''not_new_content''' in src) = 0 or position('''posted_before_clique''' in src) = 0
     or position('sim.loyalty_emergency_effective()' in src) = 0 or position('''earning_paused''' in src) = 0 or position('''emergency_limit''' in src) = 0
     or position('sim.loyalty_integrity(' in src) = 0 or position('''integrity_confirmed''' in src) = 0
     or position('sim.loyalty_near_duplicate_signal(' in src) = 0 or position('v_cfg.ordinary_limits_enabled' in src) = 0
     or position('v_live := ops.feature_on(''live_points'');' in src) = 0 or position('sim.loyalty_live_ring(' in src) = 0
     or position('sim.loyalty_live_record(' in src) = 0 then
    bad := bad || 'sim.loyalty_award lost a safeguard or does not read live_points'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_(toast_)?temp_' and p.prosrc ~ '''live_points'''
               and p.oid not in ('public.app_features()'::regprocedure, 'sim.loyalty_award(uuid, uuid)'::regprocedure,
                                 'sim.loyalty_live_legacy_guard()'::regprocedure, 'sim.loyalty_live_report(integer)'::regprocedure)
               -- SP-PRODUCT-005C (20270129580000, check 131): the reaction cards carry the original's state (the source the
               -- attribution reads) while live_points is on, for the 50/50 explanation; they read no live engine object.
               and not (p.oid = to_regprocedure('public.app_post_reactions(uuid[])') and to_regclass('social.retained_originals') is not null)
               -- SP-PRODUCT-005I revised (20270130000000, check 135): whether the revised engine is in force.
               and p.oid is distinct from to_regprocedure('sim.loyalty_cp_in_force()')) then
    bad := bad || 'another function reads live_points'::text;
  end if;

  -- The legacy ledger guard; no milestone; no write to the shadow simulation.
  src := (select prosrc from pg_proc where oid = 'sim.loyalty_live_legacy_guard()'::regprocedure);
  if not exists (select 1 from pg_trigger where tgrelid = 'sim.points_ledger'::regclass and tgname = 'points_ledger_live_points' and tgenabled = 'O')
     or position('if not ops.feature_on(''live_points'') or new.reverses is not null then' in src) = 0
     or position('new.points := 10;' in src) = 0 then
    bad := bad || 'the legacy ledger guard is not in place'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname = 'sim' and (p.proname like 'loyalty\_%' or p.proname in ('award', 'award_core', 'referral_award', 'capture')))
               and (p.prosrc ~* 'milestone' or p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+sim\.shadow_')) then
    bad := bad || 'a live award function knows a milestone or writes the shadow simulation'::text;
  end if;
  if position('not (''view_ring'' = any (a.hold_reasons))' in (select prosrc from pg_proc where oid = 'sim.loyalty_expire_holds(uuid)'::regprocedure)) = 0 then
    bad := bad || 'a view ring hold could be released by its due date'::text;
  end if;

  -- Data.
  if exists (select 1 from sim.loyalty_live_shares x where x.creator_points + x.original_points + x.withheld_points <> x.creator_side) then
    bad := bad || 'a creator side does not add up'::text;
  end if;
  if exists (select 1 from sim.loyalty_live_shares x
             where (select coalesce(sum(l.points), 0) from sim.loyalty_ledger l
                    where l.award_id = x.award_id and l.reverses is null and l.component in ('creator_share', 'reaction_share'))
                   > x.creator_points + x.original_points) then
    bad := bad || 'a creator side paid more than its record'::text;
  end if;
  if exists (select 1 from sim.loyalty_live_shares x join sim.loyalty_awards a on a.id = x.award_id where a.bonus_points > 0 or a.base_points <> x.view_points) then
    bad := bad || 'a live award carries a bonus or other points than its level'::text;
  end if;
  if exists (select 1 from sim.loyalty_ledger l where l.component in ('creator_share', 'reaction_share') and l.reverses is null
             and not exists (select 1 from sim.loyalty_live_shares x where x.award_id = l.award_id)) then
    bad := bad || 'a creator side entry has no record'::text;
  end if;
  if exists (select 1 from sim.loyalty_awards a join sim.loyalty_ledger l on l.award_id = a.id
             where 'view_ring' = any (a.hold_reasons) and l.reverses is not null and l.actor = 'engine' and l.source_key like 'loyalty:review:%') then
    bad := bad || 'a view ring hold was decided by the engine'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005I live engine: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005I live engine: live_points %, configuration version % (creator share %, threshold % %); tables closed, append-only, sources derived; functions owner-run and closed, no member function; the award path keeps every safeguard; the legacy guard in place; no milestone; view ring holds wait for the founder; % creator sides consistent',
    case when ops.feature_on('live_points') then 'on' else 'off' end, s.version, s.creator_share, s.qualification_threshold,
    case when s.threshold_provisional then '(provisional)' else '(confirmed)' end, (select count(*) from sim.loyalty_live_shares);
end $$;

\else
\echo 'SKIP: 127_sp005_live_engine.sql (20270129300000 not applied)'
\endif
