-- TEST ONLY (throwaway databases). SP-PRODUCT-003 release dependency (20270127600000): Package A's earning rules read
-- without PTS-2.
--   1. With PTS-2 (20270126800000) applied, app_earning_rules answers exactly as before: the playback limit is the
--      policy's own.
--   2. With PTS-2's policy function absent (as on member Production while PTS-2 is held: here it is renamed inside
--      this transaction), app_earning_rules still answers, with no playback limit, and every other value unchanged.
--   3. Nothing is written by reading the rules.
--
--   F 01 founder   M 02 member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a92000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: earning rules compat: %', what; end if;
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'rules-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02']) n;
reset role;
update public.profiles set username = 'rules_' || right(id::text, 2), display_name = 'Rules ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a92000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('rules-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'rules-test');
select ops.grant_member_access(pg_temp.u('02'), 'fan', 'rules-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'rules test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'rules test: none required');

\o
do $$
declare
  with_pts2 jsonb := pg_temp.q('02', 'select public.app_earning_rules()');
  without jsonb;
  before jsonb;
begin
  perform pg_temp.ok(with_pts2 ->> 'error' is null, 'a member reads the rules: ' || with_pts2::text);
  perform pg_temp.ok(to_regprocedure('sim.video_attention_policy()') is not null, 'PTS-2 is applied in this test database');
  perform pg_temp.ok(with_pts2 -> 'reading' is null
                     or (with_pts2 #>> '{reading,video_max_rate}')::numeric = (sim.video_attention_policy() ->> 'max_rate')::numeric,
                     'with PTS-2 the playback limit is the policy''s own: ' || coalesce(with_pts2 #>> '{reading,video_max_rate}', 'null'));
  raise notice 'PASS: earning rules compat: with PTS-2 applied, the answer is as before (the playback limit is the policy''s)';

  before := jsonb_build_array((select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_awards));
  alter function sim.video_attention_policy() rename to video_attention_policy_hidden_by_test;
  without := pg_temp.q('02', 'select public.app_earning_rules()');
  perform pg_temp.ok(without ->> 'error' is null, 'without PTS-2 a member still reads the rules: ' || without::text);
  perform pg_temp.ok(without #>> '{reading,video_max_rate}' is null, 'without PTS-2 there is no playback limit: ' || without::text);
  perform pg_temp.ok((with_pts2 #- '{reading,video_max_rate}') = (without #- '{reading,video_max_rate}'),
                     'without PTS-2 every other value is unchanged');
  perform pg_temp.ok(jsonb_build_array((select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_awards)) = before,
                     'reading the rules wrote nothing');
  alter function sim.video_attention_policy_hidden_by_test() rename to video_attention_policy;
  raise notice 'PASS: earning rules compat: without PTS-2, the rules still answer, with no playback limit and every other value unchanged; nothing written';
end $$;
\o /dev/null

rollback;
