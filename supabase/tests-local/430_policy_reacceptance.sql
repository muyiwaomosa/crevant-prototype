-- TEST ONLY (throwaway databases). Existing members accept a later required
-- document version in the app (20261231200000; Terms section 14).
--
--   N = ...0001 joined before any version was required (no acceptance recorded)
--   M = ...0002 joined accepting the four 1.0-interim documents at registration
--   X = ...0003 an account without membership
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0ac0430a0001', 'pra-n@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-0ac0430a0002', 'pra-m@example.test', now(),
   '{"policies_accepted": {"wording": "policies-v1", "terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.0-interim"}}'),
  ('00000000-0000-4000-8000-0ac0430a0003', 'pra-x@example.test', now(), '{}');
reset role;
update public.profiles p set username = v.u, display_name = v.d
from (values ('0001', 'pra_early', 'Pra Early'), ('0002', 'pra_member', 'Pra Member'), ('0003', 'pra_none', 'Pra None')) v(n, u, d)
where p.id = ('00000000-0000-4000-8000-0ac0430a' || v.n)::uuid;

create function pg_temp.pra(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ac0430a' || n)::uuid $$;
grant execute on function pg_temp.pra(text) to authenticated, anon;
create function pg_temp.pra_err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.pra_err(text) to authenticated, anon;

-- N joins while nothing is required; then the four 1.0-interim documents are required and M joins accepting them.
select ops.set_policy_requirements('founder', null, null, null, null, 'pra test: none required yet');
select ops.grant_member_access(pg_temp.pra('0001'), 'fan', 'pra-test');
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', 'pra test: 1.0 required');
select ops.grant_member_access(pg_temp.pra('0002'), 'fan', 'pra-test');
do $$
begin
  if (select count(*) from ops.policy_acceptances where user_id = pg_temp.pra('0002') and source = 'registration') <> 4 then
    raise exception 'FAIL: setup: M''s registration acceptance was not recorded';
  end if;
end $$;

-- 1. Status: M has nothing outstanding; N, who never accepted, has all four.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0430a0002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (public.app_my_policy_status() -> 'outstanding') <> '[]'::jsonb
     or (public.app_my_policy_status() -> 'required' ->> 'rewards') <> '1.0-interim' then
    raise exception 'FAIL: M''s status with 1.0 required: %', public.app_my_policy_status();
  end if;
end $$;
commit;
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0430a0001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (public.app_my_policy_status() -> 'outstanding') <> '["privacy", "rewards", "standards", "terms"]'::jsonb then
    raise exception 'FAIL: N''s status: %', public.app_my_policy_status();
  end if;
  raise notice 'PASS: policy re-acceptance: a member who accepted the required versions has nothing outstanding; one who never accepted has all four';
end $$;
commit;

-- 2. Rewards Rules 1.1 become required: M must accept it, and only it.
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'pra test: Rewards Rules 1.1');
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0430a0002","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  ok jsonb := '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.1-interim"}';
  r jsonb;
begin
  if (public.app_my_policy_status() -> 'outstanding') <> '["rewards"]'::jsonb then
    raise exception 'FAIL: M''s status with 1.1 required: %', public.app_my_policy_status();
  end if;
  -- Refused, recording nothing: the versions shown aren't the ones required, a bad wording, no versions.
  if pg_temp.pra_err($q$select public.app_accept_current_policies('reaccept-v1', '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.0-interim"}')$q$) !~ 'versions_changed'
     or pg_temp.pra_err($q$select public.app_accept_current_policies('reaccept-v1', '{"rewards": "1.1-interim"}')$q$) !~ 'versions_changed'
     or pg_temp.pra_err($q$select public.app_accept_current_policies('Re Accept!', '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.1-interim"}')$q$) !~ 'invalid_request'
     or pg_temp.pra_err($q$select public.app_accept_current_policies('reaccept-v1', null)$q$) !~ 'invalid_request' then
    raise exception 'FAIL: a wrong acceptance was not refused';
  end if;
  if (public.app_my_policy_status() -> 'outstanding') <> '["rewards"]'::jsonb then
    raise exception 'FAIL: a refused acceptance recorded something';
  end if;
  r := public.app_accept_current_policies('reaccept-v1', ok);
  if (r -> 'outstanding') <> '[]'::jsonb then
    raise exception 'FAIL: after accepting, still outstanding: %', r;
  end if;
  -- Accepting again changes nothing.
  r := public.app_accept_current_policies('reaccept-v1', ok);
  raise notice 'PASS: policy re-acceptance: with Rewards Rules 1.1 required, M must accept only it; wrong versions, wording or input are refused, recording nothing; accepting twice is harmless';
end $$;
commit;
do $$
begin
  if (select string_agg(document || ' ' || version || ' ' || source || ' ' || wording_version, ', ' order by document, version)
      from ops.policy_acceptances where user_id = pg_temp.pra('0002'))
     <> 'privacy 1.0-interim registration policies-v1, rewards 1.0-interim registration policies-v1, rewards 1.1-interim in_app reaccept-v1, standards 1.0-interim registration policies-v1, terms 1.0-interim registration policies-v1' then
    raise exception 'FAIL: M''s acceptance records: %', (select string_agg(document || ' ' || version || ' ' || source, ', ') from ops.policy_acceptances where user_id = pg_temp.pra('0002'));
  end if;
  raise notice 'PASS: policy re-acceptance: the record keeps the 1.0 registration acceptance and adds Rewards Rules 1.1, in_app, with the wording shown';
end $$;

-- 3. N accepts all four at once; X (no membership) and visitors can't.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0430a0001","role":"authenticated"}', true);
set local role authenticated;
select public.app_accept_current_policies('reaccept-v1', '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.1-interim"}');
commit;
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0430a0003","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if pg_temp.pra_err('select public.app_my_policy_status()') is null
     or pg_temp.pra_err($q$select public.app_accept_current_policies('reaccept-v1', '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.1-interim"}')$q$) is null then
    raise exception 'FAIL: an account without membership could use the policy functions';
  end if;
end $$;
commit;
begin;
set local role anon;
do $$
begin
  if pg_temp.pra_err('select public.app_my_policy_status()') !~ 'permission denied'
     or pg_temp.pra_err($q$select public.app_accept_current_policies('reaccept-v1', '{}')$q$) !~ 'permission denied' then
    raise exception 'FAIL: visitors could use the policy functions';
  end if;
end $$;
commit;
do $$
begin
  if (select count(*) from ops.policy_acceptances where user_id = pg_temp.pra('0001') and source = 'in_app') <> 4
     or exists (select 1 from ops.policy_acceptances where user_id = pg_temp.pra('0003')) then
    raise exception 'FAIL: N''s or X''s records are wrong';
  end if;
  raise notice 'PASS: policy re-acceptance: a member who never accepted accepts all four at once; accounts without membership and visitors can''t use it';
end $$;

-- 4. Nothing required: nothing outstanding, and nothing to accept.
select ops.set_policy_requirements('founder', null, null, null, null, 'pra test: none required');
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0430a0002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if public.app_my_policy_status() <> '{"required": null, "outstanding": []}'::jsonb
     or pg_temp.pra_err($q$select public.app_accept_current_policies('reaccept-v1', '{}')$q$) !~ 'not_required' then
    raise exception 'FAIL: with nothing required: %', public.app_my_policy_status();
  end if;
  raise notice 'PASS: policy re-acceptance: with no versions required, nothing is outstanding and nothing can be accepted';
end $$;
commit;
