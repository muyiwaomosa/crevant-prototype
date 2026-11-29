-- SP-GAM-003 Production release: the earlier qualification framework can't
-- unlock supporter rewards under the unified economy. Review guide:
-- docs/REWARDS.md, "Qualification under the unified economy".
--
-- Under the unified economy (sim.reward_settings.unified_economy), a
-- member's settled supporter allocations unlock only after their qualifying
-- score reaches 2,500 CP and the founder approves it (20261230000000). The
-- earlier SP-PRG-001 goals framework records supporter ("consumer")
-- qualifications too (basis 'goals'), and the release state read by every
-- unlocking path (sim.qualification_status, through sim.released) counted any
-- consumer qualification. So, with the economy on:
--   * a member approved under the goals framework would have their unified
--     allocations unlocked below 2,500 CP; and
--   * with the 'progression' switch on, members could still create new goals
--     qualifications for supporter rewards.
-- This closes both, and nothing else changes:
--   * while the unified economy is on, only a qualification with basis
--     'connection_score' counts for supporter rewards; a 'goals' one reads as
--     not yet qualified (its rows and decisions are kept, untouched, and count
--     again if the economy is switched off);
--   * while it is on, the goals framework records no new supporter
--     qualification;
--   * creator earnings keep the goals framework, whatever the setting.
-- With the economy off (the default, and member Production until the founder
-- turns it on), behaviour is exactly as before.
--
-- Only two functions are replaced (from 20261218000000); no table, row or
-- privilege changes. Staging rollback:
-- scripts/db/staging-rollback-qualification-basis-guard.sql.

create or replace function sim.qualification_status(p_member uuid, p_audience text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from sim.qualifications q
                     where q.member_id = p_member and q.audience = p_audience
                       -- Unified economy: supporter rewards qualify only on the 2,500 CP basis.
                       and (p_audience <> 'consumer' or q.basis = 'connection_score'
                            or not coalesce((select s.unified_economy from sim.reward_settings s where s.id), false))) then 'in_progress'
    else coalesce((select case d.decision
                            when 'revoked' then 'revoked'
                            else case when sim.in_good_standing(p_member) and not sim.account_held(p_member) then 'qualified' else 'eligibility_paused' end
                          end
                   from sim.qualification_decisions d where d.member_id = p_member and d.audience = p_audience
                   order by d.id desc limit 1), 'under_review')
  end;
$$;
revoke all on function sim.qualification_status(uuid, text) from public, anon, authenticated;

-- Records that a member met every goal (then Under review). Never on an
-- incomplete version; never under a restriction or suspension. Idempotent.
-- Under the unified economy, supporter qualification is the 2,500 CP basis
-- only, so the goals framework records no supporter qualification.
create or replace function sim.check_qualification(p_member uuid, p_audience text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version sim.goal_versions%rowtype;
begin
  if p_audience = 'consumer' and coalesce((select s.unified_economy from sim.reward_settings s where s.id), false) then
    return false;
  end if;
  if exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = p_audience) then
    return true;
  end if;
  select * into v_version from sim.goal_versions g where g.audience = p_audience order by g.id desc limit 1;
  if not found or not sim.in_good_standing(p_member)
     or not sim.goals_met(sim.goal_values(p_member, p_audience), v_version.targets, sim.goal_metrics(p_audience)) then
    return false;
  end if;
  insert into sim.qualifications (member_id, audience, version_id) values (p_member, p_audience, v_version.id)
  on conflict (member_id, audience) do nothing;
  return true;
end;
$$;
revoke all on function sim.check_qualification(uuid, text) from public, anon, authenticated;
