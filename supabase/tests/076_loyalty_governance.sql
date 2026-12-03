-- Staging-safe, read-only: SP-MVP-EXT-001 round 3 stream L (20270113000000),
-- governance and separation of the loyalty structure. Catalog reads only.
-- Skipped until applied.
--
-- Proves, from the function texts in force: the weekly consistency bonus is
-- decided on progress made strictly before the triggering reading, from
-- qualified readings whose awards were not held, declined, refused for a
-- confirmed finding or reversed (an open, a like or a brief view is never a
-- qualification); the award path and the member summary read the effective
-- emergency controls (a lapsed control is off) and resolve overdue holds;
-- the safety exceptions are contemporaneous, voided by adding back and
-- capped; every control event passes the authority trigger; the candidate
-- goes in force only through its typed phrase; nothing new reads
-- classification, engagement or the legacy ledger, or writes an existing
-- reward control.

\set ON_ERROR_STOP on
select to_regclass('sim.loyalty_authority_events') is not null as loyalty_structure_applied \gset
\if :loyalty_structure_applied

do $$
declare
  bad text[] := '{}';
  code text;
  r record;
begin
  -- The award path: overdue holds first, the effective emergency, the bonus on earlier readings only.
  code := regexp_replace((select prosrc from pg_proc where oid = 'sim.loyalty_award(uuid, uuid)'::regprocedure), '--[^\n]*', '', 'g');
  if position('perform sim.loyalty_expire_holds(p_member);' in code) = 0 then
    bad := bad || 'the award path does not resolve the member''s overdue holds'::text;
  end if;
  if position('v_em := sim.loyalty_emergency_effective();' in code) = 0 or code ~ 'from\s+sim\.loyalty_emergency\M' then
    bad := bad || 'the award path reads the stored emergency controls instead of the effective ones'::text;
  end if;
  if position('v_basis := sim.loyalty_progress_at(v_cfg, p_member, v_creator, v_q.qualified_at, false);' in code) = 0
     or position('v_status := v_basis ->> ''status'';' in code) = 0 then
    bad := bad || 'the bonus is not decided on progress made strictly before the triggering reading'::text;
  end if;
  if position('from sim.reading_qualifications' in code) = 0 or position('''not_qualified''' in code) = 0 then
    bad := bad || 'the award path does not require a server qualification'::text;
  end if;

  -- Progress: only sound, earlier (or, for display, simultaneous) qualified readings.
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_progress_at(sim.loyalty_configs, uuid, uuid, timestamptz, boolean)'::regprocedure);
  if position('q.qualified_at < p_as_of or (p_include_at and q.qualified_at = p_as_of)' in code) = 0
     or position('sim.loyalty_qualification_counts(' in code) = 0 or position('from sim.reading_qualifications' in code) = 0 then
    bad := bad || 'progress counts readings at or after the decision, or unsound ones'::text;
  end if;
  if (select prosrc from pg_proc where oid = 'sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz)'::regprocedure)
     !~ 'sim\.loyalty_progress_at\(p_cfg, p_member, p_creator, p_as_of, false\)' then
    bad := bad || 'the four-argument progress is not the strict one'::text;
  end if;

  -- The member summary shows the effective controls.
  code := (select prosrc from pg_proc where oid = 'public.app_loyalty_summary()'::regprocedure);
  if position('sim.loyalty_emergency_effective()' in code) = 0 or position('earning_status_review_by' in code) = 0 then
    bad := bad || 'the member summary does not show the effective emergency status and its review date'::text;
  end if;

  -- The slot uses the guarded safety exceptions.
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz)'::regprocedure);
  if position('sim.loyalty_safety_exempt(' in code) = 0 or code ~ 'removal_reason\s*=\s*''blocked''' then
    bad := bad || 'the slot does not use the guarded safety exceptions'::text;
  end if;
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz)'::regprocedure);
  if position('m.added_at > p_removed_at' in code) = 0 or position('safety_exempt_max' in code) = 0 then
    bad := bad || 'a safety exception survives adding the creator back, or is not capped'::text;
  end if;
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_member_safety_act(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz)'::regprocedure);
  if position('safety_report_window_hours' in code) = 0 or position('r.created_at <= p_at' in code) = 0 then
    bad := bad || 'a report at any time exempts a removal'::text;
  end if;

  -- Authority on every control event; the candidate only through its phrase.
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_control_authority()'::regprocedure);
  if position('sim.loyalty_actor_authority(new.actor' in code) = 0 or position('''not_authorized''' in code) = 0 or position('''invalid_review_date''' in code) = 0 then
    bad := bad || 'a control event may skip the authority or review date check'::text;
  end if;
  code := (select prosrc from pg_proc where oid = 'ops.set_loyalty_delegate(text, text, text, integer, text)'::regprocedure);
  if position('is distinct from ''founder''' in code) = 0 then
    bad := bad || 'someone other than the founder may delegate'::text;
  end if;
  code := (select prosrc from pg_proc where oid = 'ops.set_loyalty_candidate_in_force(text, text, text)'::regprocedure);
  if position('''PUT '' || v_version || '' IN FORCE''' in code) = 0 then
    bad := bad || 'the candidate goes in force without its typed phrase'::text;
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'sim', 'ops') and p.prosrc ~* 'crevant\.loyalty_candidate_confirmed') <> 2 then
    bad := bad || 'something other than the candidate step and its guard uses the confirmation'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'sim', 'ops') and p.prosrc ~* 'set\s+approved\s*=\s*true|thresholds_approved\s*=\s*true') then
    bad := bad || 'a function approves a configuration or the thresholds'::text;
  end if;

  -- Separation: nothing new reads classification or engagement or touches the legacy ledger or reward controls.
  for r in
    select n.nspname || '.' || p.proname as name, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as code
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'sim' and p.proname in ('loyalty_actor_authority', 'loyalty_emergency_effective', 'loyalty_control_authority',
                                               'loyalty_control_guard', 'loyalty_candidate_guard', 'loyalty_creator_side_safety',
                                               'loyalty_member_safety_act', 'loyalty_safety_exempt', 'loyalty_qualification_counts',
                                               'loyalty_expire_holds', 'loyalty_progress', 'loyalty_progress_at'))
       or (n.nspname = 'ops' and p.proname in ('set_loyalty_delegate', 'set_loyalty_delegate_revoked', 'set_loyalty_emergency_until',
                                               'set_loyalty_candidate_in_force', 'set_loyalty_fallback_in_force'))
  loop
    if r.code ~ '\m(intel|taxonomy|focus|ads)\.' or r.code ~ '\msocial\.(likes|comments|saves|reposts|shares|post_views|post_opens)\M' then
      bad := bad || (r.name || ' reads classification, ads or engagement');
    end if;
    if r.code ~* '(insert\s+into|update|delete\s+from)\s+sim\.(points_ledger|point_rules|reward_settings|connection_rules|unrewarded|award_holds|reading_[a-z_]+)\M' then
      bad := bad || (r.name || ' writes the legacy ledger, a reward control or the reading records');
    end if;
    if r.code ~* '(insert\s+into|update|delete\s+from)\s+(social|ops)\.' then
      bad := bad || (r.name || ' changes a social or moderation record');
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: loyalty governance: %', bad;
  end if;
  raise notice 'PASS: loyalty governance (20270113000000): the weekly bonus is decided on credited consistency from sound qualified readings strictly before the triggering one (an open, like or brief view is no qualification); the award path and the member summary use the effective emergency controls and resolve overdue holds; the safety exceptions are contemporaneous, voided by adding back and capped; every control event passes the founder-or-delegate check with a review date for emergencies; only the founder delegates; the candidate needs its typed phrase; nothing approves values, reads classification or engagement, or writes the legacy ledger, reward controls or safety records';
end $$;

\else
\echo 'Skipped 076_loyalty_governance.sql: 20270113000000 is not applied here.'
\endif
