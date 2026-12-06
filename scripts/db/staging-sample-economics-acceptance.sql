-- STAGING (or a test database). SP-ACT-001 R3.2 acceptance (20270122000000): genuine members' settlement lines and
-- every founder metric are identical with and without synthetic activity. ONE transaction, ALWAYS ROLLED BACK.
--   psql "$STAGING_DB_URL" -X -f scripts/db/staging-sample-economics-acceptance.sql
--   psql "$STAGING_DB_URL" -X -v month=2026-11-01 -f scripts/db/staging-sample-economics-acceptance.sql
-- Ends with one line: SAMPLE ECONOMICS ACCEPTANCE: PASS, or stops at the first FAIL. Paste the whole output back.
--
-- What it does, all inside the transaction and undone at its end (no other session ever sees any of it):
--   1. Reads every founder metric (overview, activation, reporting classes, activation measures, sample creators,
--      rewards overview, settlements) and the North Star pairs, as the founder.
--   2. Closes the month (the latest unclosed past month, or -v month=YYYY-MM-01) through the founder's own close,
--      public.app_founder_close_month, and keeps the genuine settlement: every line (member, points, cents), every
--      settled award (ledger, entry, member, points, cents, confirmed at), the pool and the points. Then undoes the
--      close (a savepoint).
--   3. Runs two settlement rehearsals (ops.synthetic_settlement_rehearsal): 3 and then 7 synthetic fans follow,
--      Clique, save and read the active sample creators through the real award engine, receive controlled loyalty
--      rewards in that month, the sample creators receive simulated revenue, and the month closes inside each
--      rehearsal, which rolls itself back.
--   4. Reads every founder metric again and closes the month again: both must be exactly as in 1 and 2 (the
--      surrogate ids of the settlement rows may differ: identity sequences are not transactional), and nothing
--      synthetic is left.
-- Changes nothing: no account, award, revenue, settlement, switch or metric is kept. Refuses on member Production.
-- Used by supabase/tests-local/730_sample_economics_isolation.sql with -v embedded=1 inside its own transaction.
\set ON_ERROR_STOP on
\if :{?embedded}
\else
\set QUIET on
\pset footer off
begin;
set local lock_timeout = '10s';
set local statement_timeout = '600s';
\endif
\if :{?month}
\else
\set month ''
\endif

-- 0. Where we are.
do $$
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); staging or test databases only';
  end if;
  if pg_catalog.to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)') is null then
    raise exception 'refused: 20270122000000 (sample economics isolation) is not applied here';
  end if;
  if (select s.founder_user_id from ops.member_launch_settings s where s.id) is null then
    raise exception 'refused: no launch founder recorded here (ops.member_launch_settings.founder_user_id)';
  end if;
  if not exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null) then
    raise exception 'refused: no active sample creator here (provision one first: docs/sp-act-001/SAMPLE-CREATORS.md section 2)';
  end if;
end $$;

select coalesce(nullif(:'month', '')::date,
                (select g.m::date from pg_catalog.generate_series(
                          pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto') - interval '1 month',
                          pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto') - interval '120 months',
                          interval '-1 month') g(m)
                 where not exists (select 1 from sim.settlements s where s.month = g.m::date)
                   and pg_catalog.now() >= sim.settlement_cutoff(g.m::date)
                 order by g.m desc limit 1)) as se_month \gset

-- A founder function as the founder (their JWT, the authenticated role): its answer, or {"error": ...}.
create function pg_temp.se_founder(q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object(
    'sub', (select s.founder_user_id from ops.member_launch_settings s where s.id), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.se_founder(text) to authenticated;

-- Every founder metric this release touches or reads, without the run counter of the rehearsal record itself.
create function pg_temp.se_metrics() returns jsonb language plpgsql as $$
begin
  return pg_catalog.jsonb_build_object(
    'overview', (pg_temp.se_founder('select public.app_founder_overview()') - 'generated_at') #- '{synthetic,rehearsals}',
    'activation', pg_temp.se_founder('select public.app_founder_activation()'),
    'reporting_classes', pg_temp.se_founder('select public.app_founder_reporting_classes(400)') #- '{class_3_isolation,rehearsals}',
    'activation_measures', pg_temp.se_founder('select public.app_founder_activation_measures()'),
    'sample_creators', pg_temp.se_founder('select public.app_founder_sample_creators(30)'),
    'rewards', pg_temp.se_founder('select to_jsonb(r) from public.app_founder_rewards_overview() r'),
    'settlements', pg_temp.se_founder('select public.app_founder_settlements()'),
    'north_star_pairs', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.consumer, c.creator, c.test, c.founder_dependent)
                                                              order by c.consumer, c.creator), '[]'::jsonb)
                         from ops.connections(pg_catalog.now() - interval '400 days', pg_catalog.now() + interval '1 day') c));
end $$;

-- The founder's close of the month, then the genuine settlement it wrote, as text (surrogate ids left out).
create function pg_temp.se_close(m date) returns text language plpgsql as $$
declare
  r jsonb := pg_temp.se_founder(pg_catalog.format('select to_jsonb(c) from public.app_founder_close_month(%L) c', m));
begin
  if r ? 'error' then
    raise exception 'FAIL: sample economics acceptance: the founder''s close of % failed: %', m, r ->> 'error';
  end if;
  return pg_catalog.concat_ws(' # ',
    (select pg_catalog.format('pool %s points %s by %s', s.pool_cents, s.points, s.closed_by) from sim.settlements s where s.month = m),
    coalesce((select pg_catalog.string_agg(pg_catalog.format('%s %s %s', l.member_id, l.points, l.value_cents), '; ' order by l.member_id::text)
              from sim.settlement_lines l join sim.settlements s on s.id = l.settlement_id where s.month = m), 'no lines'),
    coalesce((select pg_catalog.string_agg(pg_catalog.format('%s %s %s %s %s %s', e.ledger, e.entry_id, e.member_id, e.points, e.value_cents, e.confirmed_at),
                                           '; ' order by e.ledger, e.entry_id)
              from sim.settlement_entries e join sim.settlements s on s.id = e.settlement_id where s.month = m), 'no entries'),
    coalesce((select pg_catalog.string_agg(pg_catalog.format('%s %s %s', a.member_id, a.state, a.set_by), '; ' order by a.member_id::text, a.state)
              from sim.allocation_states a join sim.settlements s on s.id = a.settlement_id where s.month = m), 'no states'));
end $$;

create function pg_temp.se_check(m0 text, m1 text, l0 text, l1 text, r1 text, r2 text) returns text language plpgsql as $$
declare
  k text;
  a jsonb := m0::jsonb;
  b jsonb := m1::jsonb;
  r jsonb;
begin
  for k in select x from pg_catalog.jsonb_object_keys(a) x loop
    if a -> k is distinct from b -> k then
      raise exception 'FAIL: sample economics acceptance: the founder metric % moved after the rehearsals: before % after %', k, a -> k, b -> k;
    end if;
  end loop;
  if l0 is distinct from l1 then
    raise exception 'FAIL: sample economics acceptance: genuine settlement lines differ with and without synthetic activity: without [%] with [%]', l0, l1;
  end if;
  foreach r in array array[r1::jsonb, r2::jsonb] loop
    if not (r ->> 'rolled_back')::boolean or (r #>> '{left_behind,synthetic_accounts}')::integer <> 0
       or (r #>> '{left_behind,settlement}')::boolean or not (r #>> '{settlement,reconciles}')::boolean
       or (r #>> '{award_engine,sample_creator_consumer_points}')::integer <> 0 then
      raise exception 'FAIL: sample economics acceptance: a rehearsal did not roll back cleanly or did not reconcile: %', r;
    end if;
  end loop;
  if exists (select 1 from ops.synthetic_accounts) or exists (select 1 from auth.users u where u.email like '%@rehearsal.invalid') then
    raise exception 'FAIL: sample economics acceptance: a synthetic account was left behind';
  end if;
  return pg_catalog.format('%s metrics identical; settlement identical (%s characters); rehearsals: %s and %s synthetic fans, %s and %s cents settled to them inside the rehearsal',
                           (select count(*) from pg_catalog.jsonb_object_keys(a)), pg_catalog.char_length(l0),
                           r1::jsonb ->> 'synthetic_fans', r2::jsonb ->> 'synthetic_fans',
                           r1::jsonb #>> '{settlement,synthetic_fans,value_cents}', r2::jsonb #>> '{settlement,synthetic_fans,value_cents}');
end $$;

\echo 'Month:' :se_month

-- 1 and 2. Without synthetic activity.
select pg_temp.se_metrics() as se_m0 \gset
savepoint se_without;
select pg_temp.se_close(:'se_month') as se_l0 \gset
rollback to savepoint se_without;

-- 3. Two rehearsals (each rolls itself back; only their reports are recorded, and those go with this transaction).
select ops.synthetic_settlement_rehearsal('acceptance', 'SP-ACT-001 R3.2 acceptance, rehearsal 1', 3, :'se_month', 10000) as se_r1 \gset
select ops.synthetic_settlement_rehearsal('acceptance', 'SP-ACT-001 R3.2 acceptance, rehearsal 2', 7, :'se_month', 250000) as se_r2 \gset

-- 4. With them: the same metrics, the same settlement.
select pg_temp.se_metrics() as se_m1 \gset
savepoint se_with;
select pg_temp.se_close(:'se_month') as se_l1 \gset
rollback to savepoint se_with;

select pg_temp.se_check(:'se_m0', :'se_m1', :'se_l0', :'se_l1', :'se_r1', :'se_r2') as se_result \gset
\echo :se_result
\echo 'SAMPLE ECONOMICS ACCEPTANCE: PASS'

\if :{?embedded}
\else
rollback;
\echo 'Rolled back: nothing was kept.'
\endif
