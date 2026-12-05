-- STAGING ONLY. Sets staging up for the one consolidated Wave 2 acceptance session, in one transaction.
-- Paste into the Supabase SQL editor of crevant-staging (kpudeppgokpjhvaqrprn), or run with psql -X -v ON_ERROR_STOP=1 -f, after
-- deploy-db-staging has applied 20270117000000. Safe to run again: each step only does what is still needed.
--
-- What it does, in order (nothing else):
--   1. Refuses, changing nothing, unless this is staging with 20270117000000 recorded, one founder account,
--      an active taxonomy, and every paid AI and classification switch off.
--   2. Rewards resumed (sim.reward_settings.paused false), as the founder (app_founder_set_rewards).
--   3. reading_sessions on; loyalty-eb2-a (EB2, values approved Dec 5, D4) in force; clique_loyalty on, whose
--      trigger records the legacy handover the first time.
--   4. Wave 2 switches on: creator_profiles, focus_areas, member_preferences, goal_discover.
--   5. Discover ranking dr-0.1-approved (the dr-0.1 values, approved provisionally) proposed and activated, as
--      the founder, unless already active.
--   6. Proves the result inside the same transaction.
-- Stays off and untouched: content_classification, classification_real_provider, label_proposals,
-- classification_outcomes, observed_summary_consent (Wave 3), unified economy, advertising, external registration.
-- Spends nothing and pays nothing. Undo: see the end of this file.

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270117000000') then
    raise exception 'refused, nothing changed: 20270117000000 (Wave 2) is not recorded here; run deploy-db-staging apply first';
  end if;
  if (select count(*) from ops.member_access where cohort = 'founder') <> 1 then
    raise exception 'refused, nothing changed: expected exactly one founder account here';
  end if;
  if taxonomy.active_version() is null then
    raise exception 'refused, nothing changed: no active taxonomy here';
  end if;
  if exists (select 1 from ops.feature_switches where enabled and feature in
             ('classification_real_provider', 'content_classification', 'label_proposals', 'classification_outcomes')) then
    raise exception 'refused, nothing changed: a classification switch is on; AI classification must stay off for this session';
  end if;
  if coalesce((select unified_economy from sim.reward_settings where id), false) then
    raise exception 'refused, nothing changed: the unified economy is on here';
  end if;
  if exists (select 1 from sim.loyalty_emergency where id and (earning_paused or bonus_paused
             or aggregate_daily_points is not null or creator_daily_points is not null)) then
    raise exception 'refused, nothing changed: a loyalty emergency control is set (sim.loyalty_emergency)';
  end if;
end
$$;

-- Act as the founder for the founder functions (the account id is read here, never typed).
select set_config('request.jwt.claims',
  json_build_object('sub', (select user_id from ops.member_access where cohort = 'founder'), 'role', 'authenticated')::text, true);

-- 2. Rewards resumed, as the founder (the founder role reads no internal schema, so decide first).
do $$
begin
  if coalesce((select paused from sim.reward_settings where id), true) then
    execute 'set local role authenticated';
    perform public.app_founder_set_rewards(false);
    execute 'reset role';
  end if;
end
$$;

-- 3 and 4. Switches on, each change recorded with its reason; EB2 (approved values) in force before loyalty.
with changed as (
  update ops.feature_switches set enabled = true, updated_at = pg_catalog.now(), updated_by = 'founder:staging-sql-editor'
  where feature = 'reading_sessions' and not enabled
  returning feature)
insert into ops.feature_switch_events (feature, enabled, reason, changed_by)
select feature, true, 'staging Wave 2 acceptance session', 'founder:staging-sql-editor' from changed;

select ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'staging Wave 2 acceptance: EB2 values approved Dec 5 (D4)')
where (select config_version from sim.loyalty_settings where id) <> 'loyalty-eb2-a';

with changed as (
  update ops.feature_switches set enabled = true, updated_at = pg_catalog.now(), updated_by = 'founder:staging-sql-editor'
  where feature in ('clique_loyalty', 'creator_profiles', 'focus_areas', 'member_preferences', 'goal_discover') and not enabled
  returning feature)
insert into ops.feature_switch_events (feature, enabled, reason, changed_by)
select feature, true, 'staging Wave 2 acceptance session', 'founder:staging-sql-editor' from changed;

-- 5. Discover ranking dr-0.1-approved, as the founder, unless already active.
do $$
declare
  v_propose boolean := not exists (select 1 from discover.ranking_config v where v.version = 'dr-0.1-approved');
  v_activate boolean := not exists (select 1 from discover.ranking_config v where v.version = 'dr-0.1-approved' and v.status = 'active');
begin
  execute 'set local role authenticated';
  if v_propose then
    perform public.app_founder_discover_ranking_propose('dr-0.1-approved', '{
  "w_declared_interest": 1.0, "w_aspiration": 1.2, "w_dimension": 0.8, "w_dimension_interest": 0.5,
  "w_capability_anchored": 0.4, "w_behavioural": 0.5, "w_creator_subject": 0.3, "w_creator_observed": 0.2,
  "w_perspective": 0.2, "w_explore": 0.5, "priority_multiplier": 1.5, "relevance_cap": 3.0,
  "freshness_half_life_hours": 72, "freshness_floor": 0.35, "max_age_days": 30, "max_per_creator": 2,
  "creator_repeat_factor": 0.6, "topic_repeat_factor": 0.85, "topic_cap_share": 0.4, "explore_every": 7,
  "cold_start_every": 5, "cold_start_days": 14, "cold_start_max_posts": 3, "candidate_pool": 400,
  "behavioural_window_days": 30, "behavioural_min_posts": 2, "behavioural_max_interests": 3,
  "observed_min_posts": 2, "creator_subjects_public_only": true, "explain_sensitive_generic": true
}'::jsonb,
      'staging Wave 2 acceptance: dr-0.1 values, provisional');
  end if;
  if v_activate then
    perform public.app_founder_discover_ranking_activate('dr-0.1-approved', true, 'staging Wave 2 acceptance: dr-0.1 values, provisional');
  end if;
  execute 'reset role';
end
$$;

-- 6. Proof, inside the same transaction.
do $$
begin
  if exists (select 1 from ops.feature_switches where not enabled and feature in
             ('reading_sessions', 'clique_loyalty', 'creator_profiles', 'focus_areas', 'member_preferences', 'goal_discover')) then
    raise exception 'refused: a required switch is not on';
  end if;
  if (select config_version from sim.loyalty_settings where id) <> 'loyalty-eb2-a' then
    raise exception 'refused: loyalty-eb2-a is not in force';
  end if;
  if not sim.legacy_content_retired() then
    raise exception 'refused: the legacy handover was not recorded';
  end if;
  if (select paused from sim.reward_settings where id) then
    raise exception 'refused: rewards are still paused';
  end if;
  if exists (select 1 from ops.feature_switches where enabled and feature in
             ('classification_real_provider', 'content_classification', 'label_proposals', 'classification_outcomes',
              'observed_summary_consent')) then
    raise exception 'refused: a classification switch is on';
  end if;
end
$$;

commit;

select feature, enabled from ops.feature_switches order by 1;
select config_version from sim.loyalty_settings;
select rule_version from sim.reading_settings;
select retired_at is not null as legacy_handover_recorded from sim.legacy_handover;
select paused as rewards_paused, unified_economy from sim.reward_settings;
select version, status, approved from discover.ranking_config order by created_at;

-- Undo (staging), only if needed, in this order:
--   1. The four Wave 2 switches and clique_loyalty off, in Control Center (with a reason). Legacy content stays
--      retired: nothing issues, balances and history stay.
--   2. select ops.set_loyalty_fallback_in_force('founder', '<reason>');   -- back to loyalty-v0
--   3. Removing the release itself: scripts/db/staging-rollback-creator-post-labels.sql (its typed phrase).
