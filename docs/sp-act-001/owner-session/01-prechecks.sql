-- SP-ACT-001 owner session, step 1: read-only pre-checks (member Production, brfdqkondnnzsguailcc).
-- One select. It only reads; nothing about any individual member is shown.
-- Expected values are in docs/sp-act-001/OWNER-SESSION.md, step 1.
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'checked_at', pg_catalog.now(),
  'migrations', (select pg_catalog.jsonb_build_object(
      'count', count(*),
      'latest', max(version),
      'sp_act_001_all_eight', count(*) filter (where version in ('20270119000000', '20270120000000', '20270121000000', '20270122000000',
                                                               '20270123000000', '20270124000000', '20270124100000', '20270124200000')) = 8,
      'referral_auto_confirm_released', bool_or(version = '20270124300000'),
      'held_recorded', coalesce(pg_catalog.jsonb_agg(version) filter (where version in ('20261223000000', '20261224000000', '20261226000000', '20261227000000')), '[]'::jsonb))
    from supabase_migrations.schema_migrations),
  -- The reward rules in force (read only).
  'rewards', (select pg_catalog.jsonb_build_object(
      'rule_version', r.rule_version,
      'paused', r.paused,
      'unified_economy', r.unified_economy,
      'handover_recorded', h.retired_at is not null,
      'handover_at', h.retired_at,
      'consolidated_rules_in_force', sim.legacy_content_retired(),
      'referral_award_cp_after_handover', (select (pg_catalog.regexp_match(p.prosrc, 'values \(p_member, p_action, ([0-9]+),'))[1]::int
                                           from pg_catalog.pg_proc p where p.oid = 'sim.referral_award(uuid,text,text,uuid)'::regprocedure),
      'loyalty_config_in_force', (select l.config_version from sim.loyalty_settings l),
      'reading_rule_in_force', (select s.rule_version from sim.reading_settings s),
      'referral_awards_issued', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                   'after_handover', x.after_handover, 'action', x.action, 'points', x.points, 'awards', x.n)
                                   order by x.after_handover, x.action, x.points), '[]'::jsonb)
                                 from (select l.created_at >= coalesce(h.retired_at, 'infinity') as after_handover, l.action, l.points, count(*) as n
                                       from sim.points_ledger l
                                       where l.reverses is null and l.action in ('qualified_referral', 'own_audience_referral', 'qualified_referral_recognition')
                                       group by 1, 2, 3) x))
    from sim.reward_settings r cross join sim.legacy_handover h),
  -- F8 registration count (docs/sp-act-001/ACCEPTANCE-PACKAGE.md section 8), counts only.
  'registration', (select pg_catalog.jsonb_build_object(
      'registered', (select count(*) from ops.registrations),
      'total_cap', s.total_cap,
      'places_left', s.total_cap - (select count(*) from ops.registrations),
      'registered_today', (select count(*) from ops.registrations r
                           where (r.claimed_at at time zone 'America/Toronto')::date = (pg_catalog.now() at time zone 'America/Toronto')::date),
      'daily_cap', s.daily_cap,
      'max_per_referrer_in_a_day', (select coalesce(max(n), 0) from (
                                      select count(*) n from ops.registrations r where r.referrer_id is not null
                                      group by r.referrer_id, (r.claimed_at at time zone 'America/Toronto')::date) x),
      'per_referrer_daily_cap', s.per_referrer_daily_cap,
      'paused', s.paused, 'updated_by', s.updated_by, 'updated_at', s.updated_at,
      'by_invitation', (select count(*) from ops.registrations where kind = 'invitation'),
      'by_referral', (select count(*) from ops.registrations where kind = 'referral'),
      'member_access_rows', (select count(*) from ops.member_access))
    from ops.registration_settings s),
  -- The launch gate and the formal pilot start.
  'launch_gate', (select pg_catalog.jsonb_build_object(
      'external_access_approved', m.external_access_approved,
      'launch_founder_set', m.founder_user_id is not null,
      'gate_trigger_enabled', exists (select 1 from pg_catalog.pg_trigger t where t.tgrelid = 'ops.member_access'::regclass
                                      and t.tgname = 'member_access_launch_gate' and t.tgenabled = 'O'),
      'pilot_starts_at', (select b.starts_at from ops.pilot_baseline b))
    from ops.member_launch_settings m),
  'policies_required', ops.required_policies(),
  'switches', (select pg_catalog.jsonb_object_agg(s.feature, s.enabled) from ops.feature_switches s
               where s.feature in ('registration_funnel', 'clique_loyalty', 'reading_sessions', 'creator_profiles', 'ads', 'referral_auto_confirm')),
  'taxonomy_active', (select v.release from taxonomy.versions v where v.status = 'active'),
  'official_account_set_up', exists (select 1 from social.official_account),
  'sample', pg_catalog.jsonb_build_object(
      'creators', (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator'),
      'queued', (select count(*) from ops.sample_post_queue),
      'queue_paused', (select p.paused from ops.sample_publishing p)),
  'pg_cron_installed', pg_catalog.to_regnamespace('cron') is not null
)) as owner_session_prechecks;
