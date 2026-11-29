-- TEST ONLY (throwaway databases). The transition from Rewards Rules
-- 1.0-interim to 1.1-interim for an existing member, enforced by the server
-- (20261231200000, 20261231300000).
--
--   M = ...0001 joined accepting the four 1.0-interim documents, with points
--               and simulated earnings from before the change
--   C = ...0002 a creator M interacts with (joined the same way)
\set ON_ERROR_STOP on

select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', 'pae test: 1.0 required');
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ae0435a' || n)::uuid, 'pae-' || n || '@example.test', now(),
       '{"policies_accepted": {"wording": "policies-v1", "terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.0-interim"}}'
from unnest(array['0001', '0002']) n;
reset role;
update public.profiles p set username = v.u, display_name = v.d
from (values ('0001', 'pae_member', 'Pae Member'), ('0002', 'pae_creator', 'Pae Creator')) v(n, u, d)
where p.id = ('00000000-0000-4000-8000-0ae0435a' || v.n)::uuid;
select ops.grant_member_access(('00000000-0000-4000-8000-0ae0435a' || n)::uuid, 'fan', 'pae-test') from unnest(array['0001', '0002']) n;

create function pg_temp.pae(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ae0435a' || n)::uuid $$;
grant execute on function pg_temp.pae(text) to authenticated;
create function pg_temp.pae_err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.pae_err(text) to authenticated;
-- What M has: the acceptance records, the ledger and the simulated earnings (a fingerprint of each).
create function pg_temp.pae_holdings() returns text language sql as $$
  select concat_ws(' | ',
    (select string_agg(document || ' ' || version || ' ' || source, ', ' order by document, version) from ops.policy_acceptances where user_id = pg_temp.pae('0001')),
    (select count(*) || ' entries, ' || coalesce(sum(points), 0) || ' points' from sim.points_ledger where member_id = pg_temp.pae('0001')),
    sim.earnings_summary(pg_temp.pae('0001'))::text)
$$;

-- M's history before the change: two recognized contributions. (No settlement is invented here:
-- a settlement without revenue would distort the simulated pool for later tests.)
insert into social.posts (id, author_id, body, topic) values
  ('00000000-0000-4000-8000-0ae0435aaa01', pg_temp.pae('0002'), 'Pae post one', 'food'),
  ('00000000-0000-4000-8000-0ae0435aaa02', pg_temp.pae('0002'), 'Pae post two', 'food'),
  ('00000000-0000-4000-8000-0ae0435aaa03', pg_temp.pae('0002'), 'Pae post three', 'food');
select sim.award(pg_temp.pae('0001'), 'save', 'pae:save:1', pg_temp.pae('0002'), '00000000-0000-4000-8000-0ae0435aaa01');
select sim.award(pg_temp.pae('0001'), 'meaningful_comment', 'pae:comment:1', pg_temp.pae('0002'), '00000000-0000-4000-8000-0ae0435aaa01');
create temp table pae_before as select pg_temp.pae_holdings() as h;
grant select on pae_before to authenticated;
do $$
begin
  if (select count(*) from sim.points_ledger where member_id = pg_temp.pae('0001')) <> 2 then
    raise exception 'FAIL: setup: M''s points were not recorded';
  end if;
end $$;

-- 1. Rewards Rules 1.1 become required.
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'pae test: Rewards Rules 1.1');

-- 2. Before acceptance: the prompt is due, ordinary access refuses, accepting and leaving still work.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ae0435a0001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (public.app_my_policy_status() -> 'outstanding') <> '["rewards"]'::jsonb then
    raise exception 'FAIL: the prompt is not due: %', public.app_my_policy_status();
  end if;
  if pg_temp.pae_err('select count(*) from public.app_feed(null, 10)') !~ 'policies_not_accepted'
     or pg_temp.pae_err($q$select public.app_save('00000000-0000-4000-8000-0ae0435aaa02')$q$) !~ 'policies_not_accepted'
     or pg_temp.pae_err($q$select public.app_follow('00000000-0000-4000-8000-0ae0435a0002')$q$) !~ 'policies_not_accepted' then
    raise exception 'FAIL: ordinary member access did not refuse before acceptance';
  end if;
  -- Leaving stays possible: privacy requests and what a deletion would close.
  if pg_temp.pae_err('select public.app_my_member_requests()') is not null
     or pg_temp.pae_err('select public.app_my_deletion_consequences()') is not null then
    raise exception 'FAIL: privacy requests refused before acceptance: %', coalesce(pg_temp.pae_err('select public.app_my_member_requests()'), pg_temp.pae_err('select public.app_my_deletion_consequences()'));
  end if;
  raise notice 'PASS: policy transition: with 1.1 required, the prompt is due; feed, saving and following refuse (policies_not_accepted); privacy and deletion requests still work; nothing is accepted for the member';
end $$;
commit;
-- Nothing is accepted for the member: the record changes only when they act.
do $$
begin
  if (select h from pae_before) is distinct from pg_temp.pae_holdings() then
    raise exception 'FAIL: something changed before the member acted: %', pg_temp.pae_holdings();
  end if;
end $$;

-- 3. Before acceptance, another member's action that would earn M points earns nothing (recorded why).
select sim.award(pg_temp.pae('0001'), 'external_share', 'share-verified:pae', pg_temp.pae('0002'), '00000000-0000-4000-8000-0ae0435aaa03');
do $$
begin
  if exists (select 1 from sim.points_ledger where source_key = 'share-verified:pae')
     or (select reason from sim.unrewarded where source_key = 'share-verified:pae') is distinct from 'policies_not_accepted' then
    raise exception 'FAIL: an award reached a member who hasn''t accepted the required version';
  end if;
  raise notice 'PASS: policy transition: before acceptance no Connection Points are recorded for the member, whoever triggers them (unrewarded: policies_not_accepted)';
end $$;

-- 4. The member accepts, explicitly, the version shown.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ae0435a0001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (public.app_accept_current_policies('reaccept-v1', '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.1-interim"}') -> 'outstanding') <> '[]'::jsonb then
    raise exception 'FAIL: still outstanding after accepting';
  end if;
  -- The prompt doesn't repeat, and ordinary access works again.
  if (public.app_my_policy_status() -> 'outstanding') <> '[]'::jsonb
     or pg_temp.pae_err('select count(*) from public.app_feed(null, 10)') is not null
     or pg_temp.pae_err($q$select public.app_save('00000000-0000-4000-8000-0ae0435aaa02')$q$) is not null then
    raise exception 'FAIL: after accepting, the prompt repeats or access still refuses';
  end if;
end $$;
commit;
do $$
begin
  if (select string_agg(document || ' ' || version || ' ' || source, ', ' order by document, version) from ops.policy_acceptances where user_id = pg_temp.pae('0001'))
     <> 'privacy 1.0-interim registration, rewards 1.0-interim registration, rewards 1.1-interim in_app, standards 1.0-interim registration, terms 1.0-interim registration' then
    raise exception 'FAIL: the recorded versions are wrong: %', pg_temp.pae_holdings();
  end if;
  -- The earlier points and simulated earnings are untouched; the new save earned normally.
  if (select count(*) from sim.points_ledger where member_id = pg_temp.pae('0001') and source_key in ('pae:save:1', 'pae:comment:1')) <> 2
     or sim.earnings_summary(pg_temp.pae('0001'))::text <> (select split_part(h, ' | ', 3) from pae_before)
     or not exists (select 1 from sim.points_ledger where member_id = pg_temp.pae('0001') and action = 'save' and source_key <> 'pae:save:1') then
    raise exception 'FAIL: history or balances changed, or earning did not resume: %', pg_temp.pae_holdings();
  end if;
  raise notice 'PASS: policy transition: the member''s own acceptance records 1.1-interim (in_app) beside the 1.0 history; the prompt doesn''t repeat; access and earning resume; earlier points and simulated earnings are unchanged';
end $$;

select ops.set_policy_requirements('founder', null, null, null, null, 'pae test: none required');
