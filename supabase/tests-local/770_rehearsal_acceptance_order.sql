-- TEST ONLY (throwaway databases). SP-ACT-001 R3.2 defect fix (20270124200000): the synthetic settlement rehearsal
-- records each synthetic fan's member document acceptances before its membership, so it runs while member documents
-- are required. One transaction, rolled back at the end.
--
-- Proves: with all four member documents required (ops.set_policy_requirements), the rehearsal answers (it refused
-- with policies_not_accepted before the fix), rolls back, leaves no synthetic account, acceptance, award or settlement,
-- and keeps only its report; the launch gate is untouched by the fix: with external member access closed the
-- rehearsal is still refused by the gate, changing nothing; and it still runs with no document required.
--
-- People (00000000-0000-4000-8000-7a0000000xxx): 0001 founder, 0011 sample creator.
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-7a0000000' || n)::uuid $$;
create function pg_temp.err(q text) returns text language plpgsql as $$
begin
  execute q;
  return null;
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;

alter table auth.users add column if not exists banned_until timestamptz;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'rao-' || n || '@example.test', now(), '{}' from unnest(array['001', '011']) n;
reset role;
update public.profiles set username = 'rao_founder', display_name = 'Rao founder' where id = pg_temp.u('001');
update ops.member_launch_settings set founder_user_id = pg_temp.u('001') where id;
select ops.grant_member_access(pg_temp.u('001'), 'founder', 'rao-test');
update sim.reward_settings set paused = false where id;
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "rao-test-1", "source": {},
  "nodes": [{"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"}], "mappings": []}$j$,
  'test', 'rehearsal order test taxonomy'), 'test', 'rehearsal order test taxonomy');
select ops.provision_sample_creator('founder', pg_temp.u('011'), 'int.food', 'rao_sample', 'Rao (sample)', null, 'rao test');
insert into social.posts (author_id, body, created_at) values (pg_temp.u('011'), 'A sample post', now() - interval '2 days');

-- Every member document required, as staging may be.
select ops.set_policy_requirements('founder', '1.0', '1.0', '1.0', '1.0', 'rao test: all four required');

do $$
declare
  r jsonb;
  v_users bigint := (select count(*) from auth.users);
  v_acc bigint := (select count(*) from ops.policy_acceptances);
  v_members bigint := (select count(*) from ops.member_access);
  v_runs bigint := (select count(*) from ops.sample_economics_runs);
begin
  perform pg_temp.ok((select external_access_approved from ops.member_launch_settings where id), 'the local tests run with external member access open');
  r := ops.synthetic_settlement_rehearsal('test', 'rehearsal order test: documents required', 3, '1984-03-01', 10000);
  perform pg_temp.ok((r ->> 'rolled_back')::boolean and (r ->> 'synthetic_fans')::int = 3
                     and (r #>> '{left_behind,synthetic_accounts}')::int = 0 and not (r #>> '{left_behind,settlement}')::boolean
                     and (r #>> '{settlement,reconciles}')::boolean,
                     'with every document required the rehearsal runs and rolls back: ' || left(r::text, 300));
  perform pg_temp.ok((r #>> '{settlement,synthetic_fans,members}')::int = 3,
                     'the three synthetic fans were members inside the rehearsal (they settled): ' || (r -> 'settlement')::text);
  perform pg_temp.ok((select count(*) from auth.users) = v_users and (select count(*) from ops.policy_acceptances) = v_acc
                     and (select count(*) from ops.member_access) = v_members and not exists (select 1 from ops.synthetic_accounts)
                     and not exists (select 1 from ops.policy_acceptances where wording_version = 'synthetic-rehearsal')
                     and not exists (select 1 from sim.settlements where month = '1984-03-01')
                     and (select count(*) from ops.sample_economics_runs) = v_runs + 1,
                     'nothing but the report is kept');

  -- The launch gate is untouched by the fix: closed, the rehearsal is refused by the gate, changing nothing.
  perform ops.set_external_access('rao-test', false);
  perform pg_temp.ok(pg_temp.err($q$select ops.synthetic_settlement_rehearsal('test', 'rehearsal order test: gate closed', 2, '1984-03-01', 10000)$q$)
                     ~ 'external member access is not approved', 'with the gate closed the launch gate still refuses the synthetic fans');
  perform pg_temp.ok((select count(*) from ops.sample_economics_runs) = v_runs + 1 and not exists (select 1 from ops.synthetic_accounts),
                     'the refused rehearsal kept nothing');
  perform ops.set_external_access('rao-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');

  -- And with no document required, as before.
  perform ops.set_policy_requirements('founder', null, null, null, null, 'rao test: none required');
  r := ops.synthetic_settlement_rehearsal('test', 'rehearsal order test: none required', 2, '1984-03-01', 10000);
  perform pg_temp.ok((r ->> 'rolled_back')::boolean and (r #>> '{settlement,synthetic_fans,members}')::int = 2,
                     'with no document required the rehearsal still runs: ' || left(r::text, 300));
  raise notice 'PASS: rehearsal acceptance order: the rehearsal runs while member documents are required (acceptances before membership), keeps only its report, and the launch gate still applies';
end $$;

rollback;
