-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 Wave 2 rewards consolidation, part 2 (20270117000000, founder
-- Dec 5, 2026). One transaction, rolled back at the end.
--
-- Proves, before and after the handover (sim.legacy_content_retired()):
--   R  referrals: before, exactly as today (first follow decides, the old points); after, one 10 CP award per joiner
--      decided by the registration link (own audience link: own_audience_referral, balance and score only; any other
--      link: qualified_referral, reward-eligible and pending review), no daily cap, one award per joiner, no separate
--      recognition; the founder's points mix appears only after the handover;
--   S  settlement under the eight rules: zero revenue, zero eligible points, rounding, a late close, a second close of
--      the same month, a reversal after settlement corrected in the next close, no double settlement, held points
--      released in a later period, the cutoff distinct from closed_at; the score and balance are never reduced;
--   Q  supporter qualification retired: no new one, allocations released, the founder queue without supporters;
--   C  the contract: app_features.rewards_consolidated, the consolidated keys of the balance;
--   L  safeguards: reading-v2 (limits above any human rate) is read in place of reading-v1 only after the handover.
--
--   F 0001 founder   A 0002 fan   B 0003 fan   C 0010 creator   R 0004 referrer   J 0101..0112 joiners
\set ON_ERROR_STOP on
\set QUIET on
select to_regprocedure('sim.close_month_consolidated(date, text)') is not null as applies \gset
\if :applies
\else
\echo 'Skipped 670_rewards_settlement.sql: 20270117000000 is not applied here.'
\quit
\endif
\o /dev/null
begin;
-- L is about reading-v1 as 20270117000000 left it in force; once 20270118000000 puts reading-v3 in force (in force
-- before and after the handover, 690_reading_v3.sql), reading-v1 is put back for this file (rolled back at the end).
update sim.reading_settings set rule_version = 'reading-v1' where id and rule_version = 'reading-v3';

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c67' || n)::uuid $$;
create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000067a' || n)::uuid $$;
-- Months long past that no other test closes (k months before July 1990), and a moment inside one.
create function pg_temp.m(k int) returns date language sql stable as $$
  select (date '1990-07-01' - make_interval(months => k))::date $$;
create function pg_temp.in_m(k int) returns timestamptz language sql stable as $$ select sim.settlement_cutoff(pg_temp.m(k)) - interval '10 days' $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'rs-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0010', '0101', '0102', '0103', '0104', '0105', '0106', '0107', '0108', '0109', '0110', '0111', '0112']) n;
reset role;
update public.profiles set username = 'rs_' || right(id::text, 4), display_name = 'Rs ' || right(id::text, 4) where id::text like '00000000-0000-4000-8000-00000c67%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'rs-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'rs-test')
from unnest(array['0002', '0003', '0004', '0010', '0101', '0102', '0103', '0104', '0105', '0106', '0107', '0108', '0109', '0110', '0111', '0112']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test'
from unnest(array['0002', '0003', '0004', '0010', '0101', '0102', '0103', '0104', '0105', '0106', '0107', '0108', '0109', '0110', '0111', '0112']) n
on conflict do nothing;
select ops.set_policy_requirements('founder', null, null, null, null, 'rs test: none required');
update sim.reward_settings set paused = false where id;
insert into social.posts (id, author_id, body, created_at)
select pg_temp.p(n), pg_temp.u('0010'), 'Settlement post ' || n, now() - interval '400 days'
from unnest(array['0001', '0002', '0003', '0004', '0005']) n;
-- Joiners registered through R's links: 0101, 0103 and 0105..0112 through a link for creator C; 0102 and 0104 through
-- R's own audience link (a referral link for R's own profile).
insert into ops.registrations (user_id, kind, referrer_id, creator_id, cohort, account_created_at)
select pg_temp.u(n), 'referral', pg_temp.u('0004'),
       case when n in ('0102', '0104') then pg_temp.u('0004') else pg_temp.u('0010') end, 'fan', now()
from unnest(array['0101', '0102', '0103', '0104', '0105', '0106', '0107', '0108', '0109', '0110', '0111', '0112']) n;

create function pg_temp.follow(j text, c text) returns void language sql as $$
  insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u(j), pg_temp.u(c), 'followed') $$;
create function pg_temp.ref(j text) returns sim.points_ledger language sql stable as $$
  select * from sim.points_ledger where source_key = 'referral:' || pg_temp.u(j) $$;
-- Loyalty awards and entries (owner, test only).
create function pg_temp.entry(m text, post text, pts int, status text, at timestamptz) returns bigint language plpgsql as $$
declare aw bigint; e bigint;
begin
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points, config_version,
                                  integrity_class, review_due_at)
  values (pg_temp.u(m), pg_temp.p(post), pg_temp.p(post), pg_temp.u('0010'), at,
          case when status = 'pending_review' then 'pending_review' else 'issued' end,
          case when status = 'pending_review' then 'pending_review' end, pts, 'loyalty-v0',
          case when status = 'pending_review' then 'suspicious' else 'legitimate_high_volume' end,
          case when status = 'pending_review' then at + interval '7 days' end)
  returning id into aw;
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, created_at)
  values (pg_temp.u(m), aw, 'base', status, pts, 'loyalty-v0', 'loyalty:rs:' || m || ':' || post, pg_temp.u('0010'), pg_temp.p(post), at)
  returning id into e;
  return e;
end $$;
create function pg_temp.close(k int) returns table (f1 bigint, f2 bigint, f3 bigint, f4 integer, f5 bigint) language sql as $$
  select c.settlement_id, c.pool_cents, c.points, c.members, c.allocated_cents from sim.close_month_consolidated(pg_temp.m(k), 'test') c $$;
create function pg_temp.line(k int, m text) returns bigint language sql stable as $$
  select l.value_cents from sim.settlement_lines l join sim.settlements s on s.id = l.settlement_id
  where s.month = pg_temp.m(k) and l.member_id = pg_temp.u(m) $$;
create function pg_temp.balance(m text) returns bigint language sql stable as $$
  select (sim.loyalty_points_balance(pg_temp.u(m)) ->> 'balance')::bigint $$;

create temp table rs_state as select sim.legacy_content_retired() as retired, sim.open_pool_cents() as pool,
  (select max(month) from sim.settlements) as last_month;
\o
do $$
begin
  if (select retired from rs_state) then
    raise exception 'FAIL: rewards settlement: the handover is already recorded before the test';
  end if;
  -- Earlier tests can leave the open pool below zero (corrections recorded after their closes): bring it to zero with
  -- simulated revenue (20% of a content ad is the fan pool) so every amount below is exact.
  if (select pool from rs_state) < 0 then
    insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
    values (pg_temp.m(7), 'content_ad', pg_temp.u('0010'), -5 * (select pool from rs_state), 'rs test: level the pool', 'test');
  end if;
  if sim.open_pool_cents() <> 0 or exists (select 1 from sim.settlements where month between pg_temp.m(7) and pg_temp.m(0)) then
    raise exception 'FAIL: rewards settlement: the test needs an empty open pool and its months unclosed (pool %)', sim.open_pool_cents();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Before the handover: everything as today.
\o /dev/null
select pg_temp.follow('0101', '0010');
select pg_temp.follow('0102', '0010');
insert into sim.qualifications (member_id, audience, version_id)
select pg_temp.u('0003'), 'consumer', (select g.id from sim.goal_versions g where g.audience = 'consumer' order by g.id desc limit 1);
\o
do $$
declare q jsonb;
begin
  -- The first follow decides (0102 came through R's own audience link but followed C first: a qualified referral).
  if (pg_temp.ref('0101')).action <> 'qualified_referral' or (pg_temp.ref('0102')).action <> 'qualified_referral'
     or (pg_temp.ref('0101')).points = 10 or (pg_temp.ref('0101')).status <> 'pending_review' then
    raise exception 'FAIL: rewards settlement: before the handover referrals changed: % %', pg_temp.ref('0101'), pg_temp.ref('0102');
  end if;
  if sim.founder_points_mix() <> '{}'::jsonb or sim.consolidated_points(pg_temp.u('0002')) <> '{}'::jsonb then
    raise exception 'FAIL: rewards settlement: consolidated keys appear before the handover';
  end if;
  if sim.released(pg_temp.u('0002'), 'consumer') or (sim.reading_rules_current()).version <> 'reading-v1' then
    raise exception 'FAIL: rewards settlement: supporter release or the reading rules changed before the handover';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0001'), 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  q := public.app_founder_progression_queue();
  if (public.app_features() ->> 'rewards_consolidated')::boolean
     or not exists (select 1 from jsonb_array_elements(q -> 'members') x where x ->> 'member_id' = pg_temp.u('0003')::text) then
    raise exception 'FAIL: rewards settlement: features or the founder queue changed before the handover';
  end if;
  perform set_config('role', 'postgres', true);
  raise notice 'PASS: rewards settlement: before the handover referrals (first follow, old points), supporter qualification, the founder queue, the reading rules and the contract are exactly as before';
end $$;

-- A month closed before the handover takes the old path (no consolidated cutoff recorded).
\o /dev/null
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0001'), 'role', 'authenticated')::text, true);
set local role authenticated;
select * from public.app_founder_close_month(pg_temp.m(6));
reset role;
\o
do $$
begin
  if exists (select 1 from sim.settlement_periods p join sim.settlements s on s.id = p.settlement_id where s.month = pg_temp.m(6)) then
    raise exception 'FAIL: rewards settlement: a close before the handover used the consolidated rules';
  end if;
  raise notice 'PASS: rewards settlement: a month closed before the handover closes exactly as before';
end $$;

-- ---------------------------------------------------------------------------
-- The handover (as enabling clique_loyalty records it; owner, test only).
\o /dev/null
select set_config('sim.legacy_handover_change', 'on', true);
update sim.legacy_handover set retired_at = now(), retired_by = 'test', retired_reason = 'rewards settlement test', updated_at = now() where id;
select set_config('sim.legacy_handover_change', '', true);
-- R: 0103 (link for C) follows R first; 0104 (R's own audience link) follows C first; 0105..0112: eight in a day.
select pg_temp.follow('0103', '0004');
select pg_temp.follow('0104', '0010');
select pg_temp.follow(n, '0010') from unnest(array['0105', '0106', '0107', '0108', '0109', '0110', '0111', '0112']) n;
select pg_temp.follow('0103', '0010');
\o
do $$
declare r3 sim.points_ledger := pg_temp.ref('0103'); r4 sim.points_ledger := pg_temp.ref('0104'); before bigint;
begin
  if r3.action <> 'qualified_referral' or r3.points <> 10 or not r3.redeemable or not r3.economy or r3.status <> 'pending_review'
     or r3.creator_id is not null then
    raise exception 'FAIL: rewards settlement: a qualified referral after the handover: %', r3;
  end if;
  if r4.action <> 'own_audience_referral' or r4.points <> 10 or r4.redeemable or not r4.economy or r4.status <> 'recognized' then
    raise exception 'FAIL: rewards settlement: an own audience referral after the handover: %', r4;
  end if;
  -- Ten joiners after the handover (eight of them in one day, past the old daily cap of 5): ten awards of 10.
  if (select count(*) from sim.points_ledger where source_key like 'referral:00000000-0000-4000-8000-00000c67%' and reverses is null
        and points = 10) <> 10
     or (select count(*) from sim.points_ledger where source_key = 'referral:' || pg_temp.u('0103')) <> 1 then
    raise exception 'FAIL: rewards settlement: referrals were capped or awarded twice';
  end if;
  -- The own audience referral counts in the score and the balance, not in the pool.
  if sim.connection_score(pg_temp.u('0004')) < 10 or sim.in_pool(r4.id) then
    raise exception 'FAIL: rewards settlement: the own audience referral is not balance and score only';
  end if;
  -- The founder's approval: in the pool, no separate recognition.
  before := sim.connection_score(pg_temp.u('0004'));
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses, economy)
  values (r3.member_id, r3.action, 0, true, 'approved', r3.rule_version, 'rs-approve:' || r3.id, r3.id, true);
  if not sim.in_pool(r3.id) or sim.connection_score(pg_temp.u('0004')) <> before + 10
     or exists (select 1 from sim.points_ledger where source_key = 'referral-recognition:' || r3.id) then
    raise exception 'FAIL: rewards settlement: an approved qualified referral is not one award in the pool';
  end if;
  if (sim.founder_points_mix() #>> '{points_mix,referral_points}')::int < 20
     or (sim.founder_points_mix() #>> '{points_mix,consumption_points}') is null then
    raise exception 'FAIL: rewards settlement: the points mix is missing after the handover: %', sim.founder_points_mix();
  end if;
  raise notice 'PASS: rewards settlement (referrals): after the handover one 10 CP award per joiner decided by the registration link, no daily cap, own audience in score and balance only, a qualified referral in the pool once approved with no separate recognition; the founder sees the points mix';
end $$;

-- ---------------------------------------------------------------------------
-- Settlement. A: 2 points in M-5, 5 in M-3. B: 1 point in M-5, 3 held from M-5 and approved in M-3.
do $$
declare hb bigint;
begin
  perform pg_temp.entry('0002', '0001', 2, 'recognized', pg_temp.in_m(5));
  perform pg_temp.entry('0003', '0002', 1, 'recognized', pg_temp.in_m(5));
  perform pg_temp.entry('0002', '0003', 5, 'recognized', pg_temp.in_m(3));
  hb := pg_temp.entry('0003', '0004', 3, 'pending_review', pg_temp.in_m(5));
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, created_at)
  select l.member_id, l.award_id, 'base', 'approved', 0, 'loyalty-v0', 'loyalty:rs:approve:b', l.creator_id, l.post_id, l.id, pg_temp.in_m(3)
  from sim.loyalty_ledger l where l.id = hb;
  perform set_config('rs.score_a', sim.connection_score(pg_temp.u('0002'))::text, true);
  perform set_config('rs.balance_a', pg_temp.balance('0002')::text, true);
end $$;

do $$
declare c record; n int;
begin
  -- Zero revenue: the month closes, nothing is allocated or settled, the points wait for the next close.
  select * into c from pg_temp.close(5);
  if c.f2 <> 0 or c.f3 <> 3 or c.f4 <> 0 or (select count(*) from sim.settlement_entries where settlement_id = c.f1) <> 0 then
    raise exception 'FAIL: rewards settlement: zero revenue: %', c;
  end if;
  -- The cutoff is midnight Toronto on the 1st of the next month, distinct from closed_at.
  if (select p.cutoff from sim.settlement_periods p where p.settlement_id = c.f1) <> ((pg_temp.m(4))::timestamp at time zone 'America/Toronto')
     or (select p.cutoff from sim.settlement_periods p where p.settlement_id = c.f1) = (select s.closed_at from sim.settlements s where s.id = c.f1) then
    raise exception 'FAIL: rewards settlement: the cutoff is wrong or equals closed_at';
  end if;
  -- 100 cents of fan pool (a 500 cent content ad: 40:20:40).
  insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
  values (pg_temp.m(4), 'content_ad', pg_temp.u('0010'), 500, 'rs test', 'test');
  if sim.open_pool_cents() <> 100 then
    raise exception 'FAIL: rewards settlement: the split changed: pool %', sim.open_pool_cents();
  end if;
  -- A late close of M-4: only what was confirmed before its cutoff (A 2, B 1), rounding down, remainder stays.
  select * into c from pg_temp.close(4);
  if c.f3 <> 3 or c.f4 <> 2 or pg_temp.line(4, '0002') <> 66 or pg_temp.line(4, '0003') <> 33 or c.f5 <> 99 or sim.open_pool_cents() <> 1 then
    raise exception 'FAIL: rewards settlement: rounding or late close: % (A %, B %, open %)', c, pg_temp.line(4, '0002'), pg_temp.line(4, '0003'), sim.open_pool_cents();
  end if;
  -- Settlement never reduces the score or the balance.
  if sim.connection_score(pg_temp.u('0002'))::text <> current_setting('rs.score_a') or pg_temp.balance('0002')::text <> current_setting('rs.balance_a') then
    raise exception 'FAIL: rewards settlement: settlement reduced the score or the balance';
  end if;
  -- The same month again, and an earlier one: refused.
  begin
    perform pg_temp.close(4);
    raise exception 'FAIL: rewards settlement: a second close of the same month was accepted';
  exception when raise_exception then
    if sqlerrm <> 'already_closed' then raise; end if;
  end;
  begin
    perform pg_temp.close(5);
    raise exception 'FAIL: rewards settlement: an earlier month closed again';
  exception when raise_exception then
    if sqlerrm <> 'already_closed' then raise; end if;
  end;
  begin
    perform sim.close_month_consolidated(date_trunc('month', now() at time zone 'America/Toronto')::date, 'test');
    raise exception 'FAIL: rewards settlement: the current month was closed';
  exception when raise_exception then
    if sqlerrm <> 'month_not_over' then raise; end if;
  end;
  raise notice 'PASS: rewards settlement: zero revenue settles nothing and keeps the points; a late close takes only points confirmed before the cutoff (midnight Toronto, recorded apart from closed_at); whole cents rounding down with the remainder left in the pool; the score and balance are untouched; a month closes once';

  -- M-3: A's 5 and B's 3 released in M-3 (held in M-5). Another 80 cents of pool (81 open).
  insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
  values (pg_temp.m(3), 'content_ad', pg_temp.u('0010'), 400, 'rs test', 'test');
  select * into c from pg_temp.close(3);
  if c.f3 <> 8 or pg_temp.line(3, '0002') <> 50 or pg_temp.line(3, '0003') <> 30 then
    raise exception 'FAIL: rewards settlement: held points released later: % (A %, B %)', c, pg_temp.line(3, '0002'), pg_temp.line(3, '0003');
  end if;
  select count(*) into n from sim.settlement_entries e where e.member_id in (pg_temp.u('0002'), pg_temp.u('0003'));
  if n <> 4 or exists (select 1 from sim.settlement_candidates(now(), pg_temp.u('0002'))) then
    raise exception 'FAIL: rewards settlement: an award settled twice or is still waiting (% entries)', n;
  end if;
  raise notice 'PASS: rewards settlement: points held at a cutoff count in the period of their release; each award settles once';

  -- A's M-5 award is reversed after settlement: corrected in the next close, which has nothing eligible.
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason)
  select l.member_id, l.award_id, 'base', 'reversal', -2, 'loyalty-v0', 'loyalty:rs:reverse:a', l.creator_id, l.post_id, l.id, 'Founder reversal: duplicate.'
  from sim.loyalty_ledger l where l.source_key = 'loyalty:rs:0002:0001';
  select * into c from pg_temp.close(2);
  if c.f3 <> 0 or c.f4 <> 0
     or (select sum(x.delta_cents) from sim.allocation_corrections x join sim.settlements s on s.id = x.settlement_id
         where s.month = pg_temp.m(4) and x.member_id = pg_temp.u('0002')) <> -66
     or pg_temp.line(4, '0002') <> 66 or sim.open_pool_cents() <> 1 + 66
     or (select count(*) from sim.settlement_reversals) <> 1 then
    raise exception 'FAIL: rewards settlement: a reversal after settlement or zero eligible points: % (open %)', c, sim.open_pool_cents();
  end if;
  if sim.consolidated_points(pg_temp.u('0002')) ->> 'simulated_earnings_cents' <> '50'
     or sim.consolidated_points(pg_temp.u('0002')) ->> 'supporter_qualification' <> 'retired'
     or (sim.consolidated_points(pg_temp.u('0002')) ->> 'lifetime')::bigint <> sim.connection_score(pg_temp.u('0002'))
     or sim.consolidated_points(pg_temp.u('0002')) ->> 'period_eligible' <> '0' then
    raise exception 'FAIL: rewards settlement: the consolidated keys: %', sim.consolidated_points(pg_temp.u('0002'));
  end if;
  raise notice 'PASS: rewards settlement: a reversal after settlement keeps the settled amount on record and is corrected through sim.allocation_corrections in the next close; a close with nothing eligible allocates nothing; the member''s lifetime, period and simulated earnings read back';
end $$;

-- Supporter qualification retired; the contract; the founder's settlement view; the reading rules.
do $$
declare q jsonb; s jsonb;
begin
  if sim.check_qualification(pg_temp.u('0002'), 'consumer') or not sim.released(pg_temp.u('0002'), 'consumer')
     or not exists (select 1 from sim.allocation_states a where a.member_id = pg_temp.u('0003') and a.state = 'eligible') then
    raise exception 'FAIL: rewards settlement: supporter qualification is not retired';
  end if;
  if (sim.reading_rules_current()).version <> 'reading-v2' or (sim.reading_rules_current()).qualifications_per_minute < 600
     or (select rule_version from sim.reading_settings) <> 'reading-v1' then
    raise exception 'FAIL: rewards settlement: reading-v2 is not read after the handover';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0001'), 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  q := public.app_founder_progression_queue();
  s := public.app_founder_settlements();
  if not (public.app_features() ->> 'rewards_consolidated')::boolean
     or exists (select 1 from jsonb_array_elements(q -> 'members') x where x ->> 'audience' = 'consumer') then
    raise exception 'FAIL: rewards settlement: the contract or the founder queue after the handover';
  end if;
  if (select count(*) from jsonb_array_elements(s -> 'settlements') x where x ->> 'cutoff' is not null and x ->> 'closed_at' is not null
        and (x ->> 'cutoff')::timestamptz < (x ->> 'closed_at')::timestamptz) < 4
     or (select x ->> 'rules' from jsonb_array_elements(s -> 'settlements') x where (x ->> 'month')::date = pg_temp.m(6)) <> 'outstanding_at_close'
     or s -> 'open_period' ->> 'cutoff' is null then
    raise exception 'FAIL: rewards settlement: the founder''s settlement view: %', s;
  end if;
  perform set_config('role', 'postgres', true);
  raise notice 'PASS: rewards settlement: after the handover no new supporter qualification, supporter allocations released, no supporters in the founder queue, rewards_consolidated on, reading-v2 in use, and the founder sees each close''s cutoff and closed_at';
end $$;

rollback;
