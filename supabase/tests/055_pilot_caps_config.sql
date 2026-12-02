-- Staging-safe, read-only: SP-UX-002 migration M5 (20261231800000), the pilot
-- cap configuration. Catalog reads only: the cap modes, the active rule version
-- and the repost reversal flag are reported, not required (each is a founder
-- decision made later through its audited setter), except that gam2-v1 must
-- never reverse a repost on undo. Skipped until applied.

\set ON_ERROR_STOP on
select to_regprocedure('sim.pilot_shadow(timestamp with time zone, timestamp with time zone)') is not null as pilot_caps_applied \gset
\if :pilot_caps_applied

do $$
declare
  bad text[] := '{}';
  src text;
  f text;
  p regprocedure;
  writes text := '\m(insert\s+into|update\s+[a-z_]+\.[a-z_]+\s+(?:[a-z_]+\s+)?set|delete\s+from|perform\s+ops\.set_|perform\s+sim\.(award|reverse|integrity_scan))';
begin
  -- 1. The two settings: booleans, not null, default true (enforce), changed only through ops.set_economy_setting.
  for f in select unnest(array['aggregate_caps_enforced', 'creator_cap_enforced']) loop
    if not exists (select 1 from information_schema.columns c
                   where c.table_schema = 'sim' and c.table_name = 'reward_settings' and c.column_name = f
                     and c.data_type = 'boolean' and c.is_nullable = 'NO' and c.column_default = 'true') then
      bad := bad || format('sim.reward_settings.%s: not a not-null boolean defaulting to true', f);
    end if;
  end loop;
  if (select pg_get_constraintdef(c.oid) from pg_constraint c
      where c.conname = 'economy_events_setting_check' and c.conrelid = 'sim.economy_events'::regclass) !~ 'aggregate_caps_enforced'
     or (select pg_get_constraintdef(c.oid) from pg_constraint c
         where c.conname = 'economy_events_setting_check' and c.conrelid = 'sim.economy_events'::regclass) !~ 'creator_cap_enforced' then
    bad := bad || 'sim.economy_events does not accept the two cap settings'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'ops.set_economy_setting(text, text, boolean, text)'::regprocedure);
  if position('''aggregate_caps_enforced''' in src) = 0 or position('''creator_cap_enforced''' in src) = 0
     or position('insert into sim.economy_events' in src) = 0 or position('reason_required' in src) = 0 or position('actor_required' in src) = 0
     or has_function_privilege('authenticated', 'ops.set_economy_setting(text, text, boolean, text)', 'EXECUTE')
     or has_function_privilege('anon', 'ops.set_economy_setting(text, text, boolean, text)', 'EXECUTE') then
    bad := bad || 'ops.set_economy_setting: the cap settings are not accepted, not recorded with actor and reason, or callable by members'::text;
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'sim.reward_settings'::regclass and t.tgname = 'reward_settings_cap_mode_guard' and t.tgenabled <> 'D') then
    bad := bad || 'the cap modes can be changed outside ops.set_economy_setting (no guard trigger)'::text;
  end if;

  -- 2. sim.award: the pause first, then policy acceptance, then the award rules.
  src := (select prosrc from pg_proc where oid = 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure);
  if position('s.paused' in src) = 0 or position('ops.policies_outstanding' in src) = 0
     or position('s.paused' in src) > position('ops.policies_outstanding' in src)
     or position('sim.award_core(' in src) = 0 then
    bad := bad || 'sim.award: rewards paused is not checked before policy acceptance'::text;
  end if;

  -- 3. sim.award_core: the cap modes, and everything else as before.
  src := (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure);
  if position('if v_set.paused or p_member is null then' in src) = 0
     or position('and (v_set.aggregate_caps_enforced or not v_tracked)' in src) = 0
     or position('if v_reason is null and v_tracked and v_set.aggregate_caps_enforced' in src) = 0
     or position('if v_reason is null and v_tracked and v_set.creator_cap_enforced and p_creator is not null' in src) = 0
     or src ~ 'elsif p_creator is not null'
     or position('''daily_issuance_limit''' in src) = 0 or position('''creator_daily_limit''' in src) = 0 or position('''daily_limit''' in src) = 0
     or position('when v_reason in (''daily_issuance_limit'', ''creator_daily_limit'') then v_points' in src) = 0
     or position('p_creator = p_member' in src) = 0 or position('l.reverses is null' in src) = 0
     or position('sim.award:redeemable' in src) = 0 or position('monthly_redeemable_cap' in src) = 0
     or position('clique_min_age' in src) = 0 or position('share_requires_verification' in src) = 0 then
    bad := bad || 'sim.award_core: the cap modes are not applied as designed, or an unchanged rule is missing'::text;
  end if;
  if not exists (select 1 from information_schema.columns c
                 where c.table_schema = 'sim' and c.table_name = 'unrewarded' and c.column_name = 'points' and c.is_nullable = 'YES') then
    bad := bad || 'sim.unrewarded.points is missing or not nullable'::text;
  end if;

  -- 4. Member reads report no observed limit.
  if position('case when v_aggregate then v_conn.daily_issuance_cap end' in (select prosrc from pg_proc where oid = 'public.app_connection_progress()'::regprocedure)) = 0
     or position('case when v_aggregate' in (select prosrc from pg_proc where oid = 'public.app_points_schedule()'::regprocedure)) = 0
     or position('''daily_issuance'', case when v_aggregate then' in (select prosrc from pg_proc where oid = 'public.app_boost_overview()'::regprocedure)) = 0
     or position('''creator_daily_limit'', case when v_creator then v_conn.creator_daily_cap end' in (select prosrc from pg_proc where oid = 'public.app_boost_overview()'::regprocedure)) = 0 then
    bad := bad || 'a member read still reports a limit while it is observed'::text;
  end if;

  -- 5. The active rule version: changed only by the owner, with a reason, recorded append-only; refuses an unknown version.
  p := to_regprocedure('ops.set_rule_version(text, text, text)');
  if p is null or not (select prosecdef from pg_proc where oid = p)
     or has_function_privilege('authenticated', p, 'EXECUTE') or has_function_privilege('anon', p, 'EXECUTE')
     or position('unknown_rule_version' in (select prosrc from pg_proc where oid = p)) = 0
     or position('reason_required' in (select prosrc from pg_proc where oid = p)) = 0
     or position('insert into sim.rule_version_events' in (select prosrc from pg_proc where oid = p)) = 0 then
    bad := bad || 'ops.set_rule_version: missing, callable by members, not recorded or accepts an unknown version'::text;
  end if;
  if to_regclass('sim.rule_version_events') is null
     or not (select relrowsecurity from pg_class where oid = 'sim.rule_version_events'::regclass)
     or has_table_privilege('authenticated', 'sim.rule_version_events', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon', 'sim.rule_version_events', 'SELECT,INSERT,UPDATE,DELETE')
     or not exists (select 1 from pg_trigger t where t.tgrelid = 'sim.rule_version_events'::regclass and t.tgname = 'rule_version_events_append_only') then
    bad := bad || 'sim.rule_version_events: missing, readable by members or not append-only'::text;
  end if;

  -- 6. Repost reversal: per rule version, never for gam2-v1, called only from the undo.
  if not exists (select 1 from information_schema.columns c
                 where c.table_schema = 'sim' and c.table_name = 'connection_rules' and c.column_name = 'repost_undo_reverses'
                   and c.is_nullable = 'NO' and c.column_default = 'false') then
    bad := bad || 'sim.connection_rules.repost_undo_reverses is missing or does not default to false'::text;
  end if;
  if exists (select 1 from sim.connection_rules c where c.version = 'gam2-v1' and c.repost_undo_reverses) then
    bad := bad || 'gam2-v1 reverses a repost on undo (Rules 1.1 gives no basis for it)'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'sim.reverse_repost(uuid, uuid)'::regprocedure);
  if src is null or position('c.repost_undo_reverses' in src) = 0 or position('''settled''' in src) = 0
     or position('sim.reverse(v_award.source_key, ''repost-undone:'' || v_award.id::text)' in src) = 0
     or position('splitpost:sim_close' in src) = 0 or position('sim.award_hold_releases' in src) = 0
     or has_function_privilege('authenticated', 'sim.reverse_repost(uuid, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'sim.reverse_repost(uuid, uuid)', 'EXECUTE') then
    bad := bad || 'sim.reverse_repost: not per version, not before settlement, not through sim.reverse, or callable by members'::text;
  end if;
  if position('perform sim.reverse_repost(v_uid, p_post);' in (select prosrc from pg_proc where oid = 'public.app_unrepost(uuid)'::regprocedure)) = 0 then
    bad := bad || 'app_unrepost does not call sim.reverse_repost'::text;
  end if;

  -- 7. The founder's observation: founder only, owner-run with an empty search path, members only, read only.
  for f in select unnest(array['app_founder_pilot_caps', 'app_founder_creator_cap', 'app_founder_pilot_concentration', 'app_founder_time_to_qualify',
                               'app_founder_engagement_vs_issuance', 'app_founder_cohort_trends', 'app_founder_pilot_patterns', 'app_founder_pilot_operations']) loop
    p := to_regprocedure('public.' || f || '(timestamp with time zone, timestamp with time zone)');
    if p is null then
      bad := bad || format('public.%s is missing', f);
      continue;
    end if;
    src := (select prosrc from pg_proc where oid = p);
    if position('social.current_founder()' in src) = 0 or not (select prosecdef from pg_proc where oid = p)
       or (select provolatile from pg_proc where oid = p) <> 's'
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = p), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = p), '{}')))
       or has_function_privilege('anon', p, 'EXECUTE') or not has_function_privilege('authenticated', p, 'EXECUTE')
       or lower(src) ~ writes then
      bad := bad || format('public.%s: not founder-only, not read-only, or callable by visitors', f);
    end if;
  end loop;
  for f in select unnest(array['sim.pilot_shadow(timestamp with time zone, timestamp with time zone)', 'sim.pilot_window(timestamp with time zone, timestamp with time zone)',
                               'sim.pilot_meta(timestamp with time zone, timestamp with time zone, text)', 'sim.pilot_events(timestamp with time zone, timestamp with time zone, boolean)',
                               'sim.pilot_counted(uuid)', 'sim.concentration(numeric[])', 'sim.counts_toward_qualification(bigint)',
                               'sim.derived_award_points(uuid, uuid, text, text, timestamp with time zone)', 'sim.cap_enforced_at(text, timestamp with time zone)']) loop
    p := to_regprocedure(f);
    if p is null or has_function_privilege('authenticated', p, 'EXECUTE') or has_function_privilege('anon', p, 'EXECUTE')
       or lower((select prosrc from pg_proc where oid = p)) ~ writes then
      bad := bad || format('%s: missing, callable by members or visitors, or writes', f);
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: pilot cap configuration: %', bad;
  end if;
  raise notice 'PASS: pilot cap configuration: aggregate caps %, per-creator cap %, active rule version % (repost undo reverses: %); the pause is checked first; each cap follows only its own setting, changed only through ops.set_economy_setting with a reason; the rule version only through ops.set_rule_version; gam2-v1 never reverses a repost; the eight founder observation functions are founder-only and read only',
    (select case when s.aggregate_caps_enforced then 'enforced' else 'observed' end from sim.reward_settings s where s.id),
    (select case when s.creator_cap_enforced then 'enforced' else 'observed' end from sim.reward_settings s where s.id),
    (select s.rule_version from sim.reward_settings s where s.id),
    coalesce((select c.repost_undo_reverses::text from sim.connection_rules c join sim.reward_settings s on s.rule_version = c.version where s.id), 'n/a');
end $$;

\else
\echo 'Skipped 055_pilot_caps_config.sql: 20261231800000 is not applied here.'
\endif
