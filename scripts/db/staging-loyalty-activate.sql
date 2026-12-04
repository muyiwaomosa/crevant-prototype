-- STAGING ONLY. Turns on the Clique loyalty engine for staging testing, one transaction.
-- Run from anywhere, with psql:
--   psql "$STAGING_DB_URL" -X -f staging-loyalty-activate.sql
--
-- What it does, in order (nothing else):
--   1. reading_sessions on: text and photo reads can qualify (video already can).
--   2. loyalty-eb2 in force: base 4 on every eligible new Clique post, uncapped; a weekly
--      consistency bonus apart; no ordinary daily or weekly limits. Values stay unapproved.
--   3. clique_loyalty on. Its trigger records the legacy handover (20270116000000): legacy
--      content and engagement points stop; referral points, legacy balances and history stay.
-- It refuses, changing nothing, anywhere the handover migration is not recorded, if legacy
-- rewards are paused (the engine would refuse every award), or if an emergency pause is on.
-- Spends nothing, pays nothing, touches no other switch. Undo: see the end of this file.
\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270116000000') then
    raise exception 'refused, nothing changed: 20270116000000 (the legacy handover) is not recorded here';
  end if;
  if (select count(*) from ops.member_access where cohort = 'founder') <> 1 then
    raise exception 'refused, nothing changed: expected exactly one founder account here';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'clique_loyalty' and enabled) then
    raise exception 'refused, nothing changed: clique_loyalty is already on';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'classification_real_provider' and enabled) then
    raise exception 'refused, nothing changed: classification_real_provider is on; it must stay off';
  end if;
  if coalesce((select paused from sim.reward_settings where id), false) then
    raise exception 'refused, nothing changed: rewards are paused here (sim.reward_settings.paused), so the engine would refuse every award';
  end if;
  if exists (select 1 from sim.loyalty_emergency where id and (earning_paused or bonus_paused
             or aggregate_daily_points is not null or creator_daily_points is not null)) then
    raise exception 'refused, nothing changed: a loyalty emergency control is set (sim.loyalty_emergency)';
  end if;
end
$$;

-- 1. reading_sessions on.
update ops.feature_switches set enabled = true, updated_at = pg_catalog.now(), updated_by = 'founder:staging-sql-editor'
where feature = 'reading_sessions';
insert into ops.feature_switch_events (feature, enabled, reason, changed_by)
values ('reading_sessions', true, 'staging loyalty activation (S11 brought forward)', 'founder:staging-sql-editor');

-- 2. loyalty-eb2 in force (the founder's actor name for the loyalty controls is 'founder').
select ops.set_loyalty_candidate_in_force('founder', 'staging loyalty activation: EB2, values unapproved', 'PUT loyalty-eb2 IN FORCE');

-- 3. clique_loyalty on; the handover is recorded by its trigger.
update ops.feature_switches set enabled = true, updated_at = pg_catalog.now(), updated_by = 'founder:staging-sql-editor'
where feature = 'clique_loyalty';
insert into ops.feature_switch_events (feature, enabled, reason, changed_by)
values ('clique_loyalty', true, 'staging loyalty activation (S12 brought forward)', 'founder:staging-sql-editor');

-- Proof, inside the same transaction.
do $$
begin
  if not (ops.feature_on('reading_sessions') and ops.feature_on('clique_loyalty')) then
    raise exception 'refused: the two switches are not on';
  end if;
  if (select config_version from sim.loyalty_settings where id) <> 'loyalty-eb2' then
    raise exception 'refused: loyalty-eb2 is not in force';
  end if;
  if not sim.legacy_content_retired() then
    raise exception 'refused: the legacy handover was not recorded';
  end if;
  if not sim.legacy_content_stopped('save') or sim.legacy_content_stopped('qualified_referral') then
    raise exception 'refused: legacy content is not stopped, or referral points would stop';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'classification_real_provider' and enabled) then
    raise exception 'refused: classification_real_provider is on';
  end if;
end
$$;

commit;

\echo '--- result ---'
select feature, enabled from ops.feature_switches where feature in (
  'focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences',
  'observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider',
  'clique_loyalty','goal_discover','taxonomy_delegated_review') order by 1;
select s.config_version, c.base_points, c.bonus_mechanism, c.periodic_bonus_intro, c.periodic_bonus_boosted,
       c.member_bonus_budget, c.ordinary_limits_enabled, c.base_cap_enabled, c.approved
from sim.loyalty_settings s join sim.loyalty_configs c on c.version = s.config_version;
select retired_at is not null as legacy_content_retired, retired_by, retired_reason from sim.legacy_handover;
select setting, value, actor, changed_at from sim.economy_events where setting = 'legacy_content_retired' order by changed_at desc limit 1;
select paused as legacy_rewards_paused from sim.reward_settings;
-- Accounts that will earn nothing until they accept the current policies (they accept in the app).
select m.cohort, count(*) as accounts, count(*) filter (where ops.policies_outstanding(m.user_id)) as policies_outstanding
from ops.member_access m group by 1 order by 1;
-- The hourly hold expiry (scripts/db/schedule-loyalty-holds.sql): one active row expected.
select jobname, schedule, active from cron.job where jobname = 'loyalty-hold-expiry';

-- Undo (staging), in this order, only if needed:
--   1. clique_loyalty off (the same two statements with false). Legacy stays retired: nothing issues.
--   2. Only to bring legacy back on purpose:
--      select ops.restore_legacy_content_awards('founder', '<reason>', 'RESTORE LEGACY CONTENT AWARDS');
--   3. select ops.set_loyalty_fallback_in_force('founder', '<reason>');   -- back to loyalty-v0
