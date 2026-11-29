-- TEST ONLY (throwaway databases). The earlier qualification framework can't
-- unlock supporter rewards under the unified economy (20261231100000,
-- SP-GAM-003 Production release, item 6).
--
--   G = ...0001 qualified for supporter AND creator rewards under the earlier
--               goals framework (approved), with a settled supporter
--               allocation and a creator share
--   K = ...0002 qualified for supporter rewards on the 2,500 CP basis (approved)
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0a1f0425' || n)::uuid, 'qbg-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002']) n;
reset role;
update public.profiles p set username = v.u, display_name = v.d
from (values ('0001', 'qbg_goals', 'Qbg Goals'), ('0002', 'qbg_score', 'Qbg Score')) v(n, u, d)
where p.id = ('00000000-0000-4000-8000-0a1f0425' || v.n)::uuid;
select ops.grant_member_access(('00000000-0000-4000-8000-0a1f0425' || n)::uuid, 'fan', 'qbg-test')
from unnest(array['0001', '0002']) n;

create function pg_temp.q(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0a1f0425' || n)::uuid $$;

-- Qualifications and approvals as each framework records them.
insert into sim.qualifications (member_id, audience, version_id, basis) values
  (pg_temp.q('0001'), 'consumer', (select max(id) from sim.goal_versions where audience = 'consumer'), 'goals'),
  (pg_temp.q('0001'), 'creator', (select max(id) from sim.goal_versions where audience = 'creator'), 'goals'),
  (pg_temp.q('0002'), 'consumer', (select max(id) from sim.goal_versions where audience = 'consumer'), 'connection_score');
insert into sim.qualification_decisions (member_id, audience, decision, reason, decided_by) values
  (pg_temp.q('0001'), 'consumer', 'approved', 'goals met (test)', 'founder:test'),
  (pg_temp.q('0001'), 'creator', 'approved', 'goals met (test)', 'founder:test'),
  (pg_temp.q('0002'), 'consumer', 'approved', '2,500 CP reviewed (test)', 'founder:test');
-- A settled month with a supporter allocation for each of them.
insert into sim.settlements (month, pool_cents, points, closed_by) values ('2003-01-01', 1000, 200, 'founder:test');
insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
select s.id, m, 100, 500 from sim.settlements s, unnest(array[pg_temp.q('0001'), pg_temp.q('0002')]) m where s.month = '2003-01-01';

-- 1. Economy off (the default): exactly as before. Goals qualifications count.
do $$
begin
  if sim.qualification_status(pg_temp.q('0001'), 'consumer') <> 'qualified' or not sim.released(pg_temp.q('0001'), 'consumer')
     or sim.qualification_status(pg_temp.q('0002'), 'consumer') <> 'qualified' or not sim.check_qualification(pg_temp.q('0001'), 'consumer') then
    raise exception 'FAIL: economy off: the earlier behaviour changed (G %, K %)',
      sim.qualification_status(pg_temp.q('0001'), 'consumer'), sim.qualification_status(pg_temp.q('0002'), 'consumer');
  end if;
  raise notice 'PASS: qualification basis: with the unified economy off, both frameworks qualify exactly as before';
end $$;

-- 2. Unified economy on: only the 2,500 CP basis qualifies supporter rewards.
select ops.set_economy_setting('founder', 'unified_economy', true, 'qualification basis test');
do $$
declare
  n bigint;
begin
  if sim.qualification_status(pg_temp.q('0001'), 'consumer') <> 'in_progress' or sim.released(pg_temp.q('0001'), 'consumer') then
    raise exception 'FAIL: economy on: a goals qualification still qualifies supporter rewards (%)', sim.qualification_status(pg_temp.q('0001'), 'consumer');
  end if;
  if (sim.connection_qualification(pg_temp.q('0001')) ->> 'state') <> 'not_eligible' then
    raise exception 'FAIL: economy on: the member is shown a goals qualification as qualified: %', sim.connection_qualification(pg_temp.q('0001'));
  end if;
  if sim.qualification_status(pg_temp.q('0002'), 'consumer') <> 'qualified' or not sim.released(pg_temp.q('0002'), 'consumer') then
    raise exception 'FAIL: economy on: a 2,500 CP qualification is not qualified (%)', sim.qualification_status(pg_temp.q('0002'), 'consumer');
  end if;
  if sim.qualification_status(pg_temp.q('0001'), 'creator') <> 'qualified' or not sim.released(pg_temp.q('0001'), 'creator') then
    raise exception 'FAIL: economy on: creator earnings lost the goals framework (%)', sim.qualification_status(pg_temp.q('0001'), 'creator');
  end if;
  -- The real unlocking path: G's allocation stays locked, K's unlocks.
  perform sim.release_qualified(pg_temp.q('0001'));
  perform sim.release_qualified(pg_temp.q('0002'));
  select count(*) into n from sim.allocation_states a join sim.settlements s on s.id = a.settlement_id
  where s.month = '2003-01-01' and a.member_id = pg_temp.q('0001') and a.state = 'eligible';
  if n <> 0 then
    raise exception 'FAIL: economy on: a goals qualification unlocked a supporter allocation';
  end if;
  select count(*) into n from sim.allocation_states a join sim.settlements s on s.id = a.settlement_id
  where s.month = '2003-01-01' and a.member_id = pg_temp.q('0002') and a.state = 'eligible';
  if n <> 1 then
    raise exception 'FAIL: economy on: an approved 2,500 CP qualification did not unlock its allocation (%)', n;
  end if;
  -- The goals framework records no new supporter qualification.
  if sim.check_qualification(pg_temp.q('0001'), 'consumer') then
    raise exception 'FAIL: economy on: the goals framework still answers for supporter rewards';
  end if;
  raise notice 'PASS: qualification basis: with the unified economy on, only the 2,500 CP basis unlocks supporter rewards (goals-only allocations stay locked); creator earnings keep the goals framework';
end $$;

-- 3. Nothing was rewritten: the goals records and decisions are intact, and
-- count again if the economy is switched off.
select ops.set_economy_setting('founder', 'unified_economy', false, 'qualification basis test: off again');
do $$
begin
  if (select count(*) from sim.qualifications where member_id = pg_temp.q('0001')) <> 2
     or (select count(*) from sim.qualification_decisions where member_id = pg_temp.q('0001')) <> 2
     or sim.qualification_status(pg_temp.q('0001'), 'consumer') <> 'qualified' then
    raise exception 'FAIL: the goals records changed, or don''t count again with the economy off';
  end if;
  raise notice 'PASS: qualification basis: goals records and decisions are kept and count again with the economy off';
end $$;
