-- TEST ONLY (throwaway databases). Member policy acceptance (20261229000000):
-- the account creation hook and the registration claim, as Supabase Auth and
-- real signed-in accounts call them.
--
--   L = ...1001 launch founder   A = ...a001 accepts at sign-up   B = ...b001 no acceptance
--   C = ...c001 joins while nothing is required   W = ...d001 accepted an older version
\set ON_ERROR_STOP on

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b0c1c29' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
create function pg_temp.accepted(v text, wording text default 'policies-v1') returns jsonb language sql immutable as $$
  select jsonb_build_object('wording', wording, 'terms', v, 'privacy', v, 'standards', v, 'rewards', v)
$$;
create function pg_temp.hook(meta jsonb) returns jsonb language sql as $$
  select public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', 'new-member@example.test', 'user_metadata', meta)))
$$;
-- The claim as signed-in account n; returns its status or the error.
create function pg_temp.claim(n text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.g(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.app_claim_access(null, true, 'adult-v1');
  reset role;
  return r;
exception when others then
  reset role;
  return 'error: ' || sqlerrm;
end $$;
grant execute on function pg_temp.claim(text) to authenticated;
create function pg_temp.refused(q text, want text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when others then
  return position(want in sqlerrm) > 0;
end $$;

select ops.set_registration_settings('pa-test', 'open for the policy acceptance tests', false, 100000, 10000, 1000);
create temporary table pa_link as select ops.create_invitation_link('pa-test', 'fan', 10, interval '7 days') as code;
grant select on pa_link to supabase_auth_admin;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, created_at, raw_user_meta_data)
select pg_temp.g(n), 'pa-' || n || '@example.test', now(), now() - interval '1 hour',
       case n when 'a001' then jsonb_build_object('registration_code', (select code from pa_link), 'adult_attested', true, 'policies_accepted', pg_temp.accepted('1.0-interim'))
              when 'd001' then jsonb_build_object('registration_code', (select code from pa_link), 'adult_attested', true, 'policies_accepted', pg_temp.accepted('0.9'))
              else jsonb_build_object('registration_code', (select code from pa_link), 'adult_attested', true) end
from unnest(array['1001', 'a001', 'b001', 'c001', 'd001']) n;
reset role;
update public.profiles p set username = 'pa_' || n, display_name = 'Pa ' || upper(n)
from unnest(array['1001', 'a001', 'b001', 'c001', 'd001']) n
where p.id = pg_temp.g(n);

-- ---------------------------------------------------------------------------
-- 1. Nothing required (as on every database until publication): nothing changes.
do $$
declare ok jsonb := '{}'::jsonb;
  m jsonb := jsonb_build_object('registration_code', (select code from pa_link), 'adult_attested', 'true');
begin
  if ops.required_policies() is not null or exists (select 1 from ops.policy_requirement_events) then
    raise exception 'FAIL: policy acceptance: versions are required by the migration';
  end if;
  if pg_temp.hook(m) <> ok then raise exception 'FAIL: policy acceptance: with nothing required, a sign-up was refused: %', pg_temp.hook(m); end if;
  if pg_temp.hook(m - 'adult_attested') #>> '{error,message}' !~ '18 or older' then raise exception 'FAIL: policy acceptance: the 18+ check changed'; end if;
  if pg_temp.claim('c001') <> 'active' then raise exception 'FAIL: policy acceptance: with nothing required, a claim was refused: %', pg_temp.claim('c001'); end if;
  if exists (select 1 from ops.policy_acceptances) then raise exception 'FAIL: policy acceptance: something was recorded while nothing is required'; end if;
  raise notice 'PASS: policy acceptance: while no versions are required, sign-up and the claim behave exactly as before and nothing is recorded';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Requiring versions: all four, labelled, with a reason, recorded.
do $$
begin
  if not pg_temp.refused('select ops.set_policy_requirements(''founder'', ''1.0-interim'', ''1.0-interim'', null, ''1.0-interim'', ''partial'')', 'all_four_required')
     or not pg_temp.refused('select ops.set_policy_requirements('''', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', ''x'')', 'actor_required')
     or not pg_temp.refused('select ops.set_policy_requirements(''me@example.test'', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', ''x'')', 'actor_required')
     or not pg_temp.refused('select ops.set_policy_requirements(''founder'', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', '''')', 'reason_required')
     or not pg_temp.refused('select ops.set_policy_requirements(''founder'', ''0.1'', ''1.0-interim'', ''1.0-interim'', ''1.0-interim'', ''draft'')', 'check')
     or ops.required_policies() is not null then
    raise exception 'FAIL: policy acceptance: a partial, unlabelled, unexplained or draft requirement was accepted';
  end if;
  perform ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', 'Counsel approved; published in the app');
  if ops.required_policies() <> '{"terms": "1.0-interim", "privacy": "1.0-interim", "standards": "1.0-interim", "rewards": "1.0-interim"}'::jsonb
     or (select count(*) from ops.policy_requirement_events) <> 1
     or (select after_versions ->> 'terms' from ops.policy_requirement_events) <> '1.0-interim'
     or not pg_temp.refused('update ops.policy_requirement_events set reason = ''x''', '') then
    raise exception 'FAIL: policy acceptance: the requirement was not set or not recorded append-only';
  end if;
  raise notice 'PASS: policy acceptance: versions are required for all four documents at once, with a label and a reason, never a 0.x draft, and recorded append-only';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Sign-up: refused without acceptance of exactly the required versions.
do $$
declare ok jsonb := '{}'::jsonb;
  base jsonb := jsonb_build_object('registration_code', (select code from pa_link), 'adult_attested', 'true');
begin
  if pg_temp.hook(base) #>> '{error,message}' !~ 'terms and policies' or (pg_temp.hook(base) #>> '{error,http_code}')::int <> 403 then
    raise exception 'FAIL: policy acceptance: a sign-up without acceptance was allowed: %', pg_temp.hook(base);
  end if;
  if pg_temp.hook(base || jsonb_build_object('policies_accepted', pg_temp.accepted('0.9'))) #>> '{error,message}' !~ 'terms and policies'
     or pg_temp.hook(base || jsonb_build_object('policies_accepted', pg_temp.accepted('1.0-interim') - 'rewards')) #>> '{error,message}' !~ 'terms and policies'
     or pg_temp.hook(base || jsonb_build_object('policies_accepted', pg_temp.accepted('1.0-interim') - 'wording')) #>> '{error,message}' !~ 'terms and policies'
     or pg_temp.hook(base || jsonb_build_object('policies_accepted', '"yes"'::jsonb)) #>> '{error,message}' !~ 'terms and policies' then
    raise exception 'FAIL: policy acceptance: a sign-up with an old version, a missing document, no wording or a bare yes was allowed';
  end if;
  if pg_temp.hook(base || jsonb_build_object('policies_accepted', pg_temp.accepted('1.0-interim'))) <> ok then
    raise exception 'FAIL: policy acceptance: a sign-up accepting the required versions was refused: %', pg_temp.hook(base || jsonb_build_object('policies_accepted', pg_temp.accepted('1.0-interim')));
  end if;
  if pg_temp.hook(jsonb_build_object('registration_code', '0123456789abcdef', 'adult_attested', 'true', 'policies_accepted', pg_temp.accepted('1.0-interim'))) #>> '{error,message}' !~ 'not valid'
     or pg_temp.hook(jsonb_build_object('policies_accepted', pg_temp.accepted('1.0-interim'))) #>> '{error,message}' !~ '18 or older' then
    raise exception 'FAIL: policy acceptance: accepting the policies skipped another check';
  end if;
  raise notice 'PASS: policy acceptance: the account creation hook refuses a sign-up without acceptance of exactly the required versions and the wording, and every earlier check still applies';
end $$;

-- ---------------------------------------------------------------------------
-- 4. Claim: recorded with the versions and the time; refused without them.
do $$
declare
  uses_before int := (select uses from ops.registration_links where code = (select code from pa_link));
  r text;
begin
  r := pg_temp.claim('a001');
  if r <> 'active' then raise exception 'FAIL: policy acceptance: an account that accepted could not claim: %', r; end if;
  if (select count(*) from ops.policy_acceptances where user_id = pg_temp.g('a001')) <> 4
     or exists (select 1 from ops.policy_acceptances a where a.user_id = pg_temp.g('a001')
                and (a.version <> '1.0-interim' or a.wording_version <> 'policies-v1' or a.source <> 'registration'
                     or a.accepted_at <> (select created_at from auth.users where id = pg_temp.g('a001'))))
     or (select array_agg(document order by document) from ops.policy_acceptances where user_id = pg_temp.g('a001')) <> array['privacy', 'rewards', 'standards', 'terms'] then
    raise exception 'FAIL: policy acceptance: the acceptance was not recorded with each document, version, wording and sign-up time';
  end if;
  -- An account that bypassed the hook (or accepted an older version) gets nothing.
  foreach r in array array[pg_temp.claim('b001'), pg_temp.claim('d001')] loop
    if position('policies_not_accepted' in r) = 0 then raise exception 'FAIL: policy acceptance: a claim without acceptance was not refused: %', r; end if;
  end loop;
  if exists (select 1 from ops.member_access where user_id in (pg_temp.g('b001'), pg_temp.g('d001')))
     or exists (select 1 from ops.registrations where user_id in (pg_temp.g('b001'), pg_temp.g('d001')))
     or exists (select 1 from ops.policy_acceptances where user_id in (pg_temp.g('b001'), pg_temp.g('d001')))
     or (select uses from ops.registration_links where code = (select code from pa_link)) <> uses_before + 1 then
    raise exception 'FAIL: policy acceptance: a refused claim left membership, a registration, an acceptance or a used link behind';
  end if;
  -- Any other path to membership is refused too; only the launch founder is exempt.
  if not pg_temp.refused(format('select ops.grant_member_access(%L, ''fan'', ''pa-test'')', pg_temp.g('b001')), 'policies_not_accepted') then
    raise exception 'FAIL: policy acceptance: membership was granted without acceptance outside the claim';
  end if;
  update ops.member_launch_settings set founder_user_id = pg_temp.g('1001') where id;
  perform ops.grant_member_access(pg_temp.g('1001'), 'founder', 'pa-test');
  -- Records are permanent.
  if not pg_temp.refused(format('update ops.policy_acceptances set version = ''2.0'' where user_id = %L', pg_temp.g('a001')), 'cannot be changed') then
    raise exception 'FAIL: policy acceptance: an acceptance could be changed';
  end if;
  raise notice 'PASS: policy acceptance: a claim records each document, version, wording and the sign-up time; without acceptance of the required versions the claim and every other grant are refused, leaving nothing behind; records can''t be changed; the launch founder is exempt';
end $$;

-- Existing members are not affected; members can't read or write any of it.
do $$
declare r jsonb;
begin
  if (select status from ops.member_access where user_id = pg_temp.g('c001')) <> 'active' then
    raise exception 'FAIL: policy acceptance: an existing member was affected';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.g('a001'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform count(*) from ops.policy_acceptances;
    r := '{"read": true}';
  exception when others then
    r := null;
  end;
  reset role;
  if r is not null then raise exception 'FAIL: policy acceptance: a member read the acceptance records'; end if;
  raise notice 'PASS: policy acceptance: existing members keep their membership; members can''t read the records';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Clearing the requirement restores the earlier behaviour.
do $$
begin
  perform ops.set_policy_requirements('founder', null, null, null, null, 'Rollback rehearsal');
  if ops.required_policies() is not null or (select count(*) from ops.policy_requirement_events) <> 2 then
    raise exception 'FAIL: policy acceptance: the requirement was not cleared and recorded';
  end if;
  if pg_temp.claim('b001') <> 'active' then raise exception 'FAIL: policy acceptance: after clearing, the claim still refused'; end if;
  if (select count(*) from ops.policy_acceptances where user_id = pg_temp.g('a001')) <> 4 then
    raise exception 'FAIL: policy acceptance: clearing the requirement removed recorded acceptances';
  end if;
  raise notice 'PASS: policy acceptance: clearing the requirement (recorded) restores the earlier behaviour and keeps every recorded acceptance';
end $$;
