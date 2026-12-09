-- SP-ACT-001 Gate 4, G4-11: live Connection Points and publishing settings on member Production. READ ONLY.
-- Run Dec 9, 2026 by the founder: all 9 rows true (see IMPLEMENTATION-REGISTER.md).
-- Read only. One row per required setting: ok, the live value, and who last changed it and when.
with c as (select sim.loyalty_config_current() as v),
e as (select sim.loyalty_emergency_effective() as v),
chk(n, setting, ok, live, last_change) as (values
 (1, 'issuance_enabled (rewards not paused)',
  not coalesce((select r.paused from sim.reward_settings r where r.id), true),
  (select 'paused=' || r.paused from sim.reward_settings r where r.id),
  (select r.updated_by || ' ' || r.updated_at from sim.reward_settings r where r.id)),
 (2, 'emergency_pause_off',
  not coalesce((select (v).earning_paused or (v).bonus_paused from e), true),
  (select 'earning_paused=' || (v).earning_paused || ' bonus_paused=' || (v).bonus_paused from e),
  (select x.updated_by || ' ' || x.updated_at from sim.loyalty_emergency x where x.id)),
 (3, 'clique_loyalty_on', ops.feature_on('clique_loyalty'),
  (select 'enabled=' || f.enabled from ops.feature_switches f where f.feature = 'clique_loyalty'),
  (select f.updated_by || ' ' || f.updated_at from ops.feature_switches f where f.feature = 'clique_loyalty')),
 (4, 'reading_sessions_on', ops.feature_on('reading_sessions'),
  (select 'enabled=' || f.enabled from ops.feature_switches f where f.feature = 'reading_sessions'),
  (select f.updated_by || ' ' || f.updated_at from ops.feature_switches f where f.feature = 'reading_sessions')),
 (5, 'qualified_view_award_4_points',
  (select (v).base_points = 4 and (v).approved from c),
  (select 'config=' || (v).version || ' approved=' || (v).approved || ' points=' || (v).base_points || ' reading_rule=' || (select s.rule_version from sim.reading_settings s) from c),
  (select s.updated_by || ' ' || s.updated_at from sim.loyalty_settings s where s.id)),
 (6, 'members_earn_from_sample_creators',
  not exists (select 1 from pg_catalog.pg_trigger t where t.tgname = 'aa_sample_actor_guard'
              and t.tgrelid in ('sim.reading_qualifications'::regclass, 'sim.reading_sessions'::regclass, 'social.clique_members'::regclass, 'social.follows'::regclass)
              and pg_catalog.encode(t.tgargs, 'escape') not in ('member_id\000', 'fan_id\000', 'follower_id\000'))
  and (select p.prosrc !~ 'is_sample|managed_accounts' from pg_catalog.pg_proc p where p.oid = 'sim.loyalty_award(uuid,uuid)'::regprocedure)
  and (select p.prosrc ~ 'new\.member_id' and p.prosrc !~ 'creator_id' from pg_catalog.pg_proc p where p.oid = 'sim.sample_award_guard()'::regprocedure)
  and (select count(*) from social.visible_members v join ops.managed_accounts m on m.user_id = v.id
       where m.kind = 'sample_creator' and m.retired_at is null) = 22,
  'guards block sample accounts as the member only; 22 sample creators visible', null),
 (7, 'qualified_referral_earning',
  not coalesce((select r.paused from sim.reward_settings r where r.id), true)
  and sim.legacy_content_retired() and not sim.legacy_content_stopped('qualified_referral')
  and pg_catalog.to_regprocedure('sim.referral_award(uuid,text,text,uuid)') is not null,
  'handover_recorded=' || sim.legacy_content_retired() || ' (10 points per qualified referral, pending review)'
     || ' referral_auto_confirm=' || ops.feature_on('referral_auto_confirm'),
  null),
 (8, 'scheduled_publishing_active',
  not (select p.paused from ops.sample_publishing p)
  and exists (select 1 from cron.job j where j.jobname = 'sample-publishing' and j.active),
  (select 'paused=' || p.paused || ' cron_active=' || exists (select 1 from cron.job j where j.jobname = 'sample-publishing' and j.active)
          || ' approved_waiting=' || (select count(*) from ops.sample_post_queue q where q.status = 'approved')
          || ' next_toronto=' || coalesce((select pg_catalog.to_char(min(q.scheduled_at) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') from ops.sample_post_queue q where q.status = 'approved'), 'none')
     from ops.sample_publishing p),
  (select p.updated_by || ' ' || p.updated_at from ops.sample_publishing p))
)
select n, setting, ok, live, last_change from chk
union all
select 9, 'ALL_OK', bool_and(ok), null, null from chk
order by 1;
