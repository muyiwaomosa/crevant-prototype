-- STAGING ONLY. Read-only proof after staging-loyalty-activate.sql. Changes nothing.
--   psql "$STAGING_DB_URL" -X -f staging-loyalty-verify.sql
-- Ends with one line: LOYALTY ACTIVE: PASS, or stops with the reason.
\set ON_ERROR_STOP on
\pset footer off

\echo '--- 1. switches (reading_sessions and clique_loyalty on, the other ten off)'
select feature, enabled from ops.feature_switches where feature in (
  'focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences',
  'observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider',
  'clique_loyalty','goal_discover','taxonomy_delegated_review') order by 1;

\echo '--- 2. configuration in force (EB2, provisional, unapproved)'
select s.config_version, c.base_points, c.bonus_mechanism, c.periodic_bonus_intro, c.periodic_bonus_boosted,
       c.member_bonus_budget, c.ordinary_limits_enabled, c.base_cap_enabled, c.approved
from sim.loyalty_settings s join sim.loyalty_configs c on c.version = s.config_version;

\echo '--- 3. legacy handover'
select retired_at, retired_by, retired_reason from sim.legacy_handover;

\echo '--- 4. legacy actions: content and engagement stopped, referral kept'
select a as action, sim.legacy_content_stopped(a) as stopped
from unnest(array['like','save','meaningful_comment','repost','external_share','video_completion','original_post',
                  'follow','clique','ad_view','qualified_referral','qualified_referral_recognition','own_audience_referral']) a;

\echo '--- 5. referral points under the legacy rules in force'
select r.version, r.action, r.points
from sim.point_rules r join sim.reward_settings s on s.id and r.version = s.rule_version
where r.action = 'qualified_referral';

\echo '--- 6. loyalty emergency controls (all off) and legacy pause (off)'
select earning_paused, bonus_paused, aggregate_daily_points, creator_daily_points from sim.loyalty_emergency;
select paused as legacy_rewards_paused from sim.reward_settings;

do $$
declare bad text;
begin
  if not (ops.feature_on('reading_sessions') and ops.feature_on('clique_loyalty')) then
    raise exception 'FAIL: reading_sessions and clique_loyalty are not both on';
  end if;
  select string_agg(feature, ', ') into bad from ops.feature_switches where enabled and feature in (
    'focus_areas','creator_profiles','content_classification','member_preferences','observed_summary_consent',
    'label_proposals','classification_outcomes','classification_real_provider','goal_discover','taxonomy_delegated_review');
  if bad is not null then
    raise exception 'FAIL: other SP-MVP-EXT switches are on: %', bad;
  end if;
  if (select config_version from sim.loyalty_settings where id) <> 'loyalty-eb2' then
    raise exception 'FAIL: loyalty-eb2 is not in force';
  end if;
  if not sim.legacy_content_retired() then
    raise exception 'FAIL: the legacy handover is not recorded';
  end if;
  select string_agg(a, ', ') into bad from unnest(array['like','save','meaningful_comment','repost','external_share',
    'video_completion','original_post','follow','clique','ad_view']) a where not sim.legacy_content_stopped(a);
  if bad is not null then
    raise exception 'FAIL: legacy content actions still issue: %', bad;
  end if;
  select string_agg(a, ', ') into bad from unnest(array['qualified_referral','qualified_referral_recognition','own_audience_referral']) a
  where sim.legacy_content_stopped(a);
  if bad is not null then
    raise exception 'FAIL: referral actions were stopped: %', bad;
  end if;
  if coalesce((select r.points from sim.point_rules r join sim.reward_settings s on s.id and r.version = s.rule_version
               where r.action = 'qualified_referral'), 0) <= 0 then
    raise exception 'FAIL: no qualified_referral points under the legacy rules in force';
  end if;
  if coalesce((select paused from sim.reward_settings where id), false) then
    raise exception 'FAIL: rewards are paused, so nothing will earn';
  end if;
  if exists (select 1 from sim.loyalty_emergency where id and (earning_paused or bonus_paused
             or aggregate_daily_points is not null or creator_daily_points is not null)) then
    raise exception 'FAIL: a loyalty emergency control is set';
  end if;
  raise notice 'LOYALTY ACTIVE: PASS';
end
$$;
