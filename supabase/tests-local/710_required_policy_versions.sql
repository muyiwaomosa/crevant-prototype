-- TEST ONLY (throwaway databases). SP-ACT-001 Release 1, R1.9, the permanent
-- policy safeguard (20270120000000). One transaction, rolled back.
--
-- Proves, against the real hook, claim and acceptance functions:
--   * public.app_required_policies() gives visitors and signed-in accounts
--     exactly ops.required_policies(): null while none are required, then
--     each change the founder makes, and asking changes nothing;
--   * deploy before the requirement: while the earlier versions are still
--     required, a sign-up, finishing joining and an existing member's
--     acceptance that carry the earlier versions (what the app now offers from
--     its archive) succeed, and the newer, not yet required versions are
--     refused;
--   * then the requirement moves: the read answers the new versions at once;
--     the earlier versions are refused everywhere (versions_changed, or the
--     hook's refusal), and the new ones succeed;
--   * requirement before the deploy: an app that only carries the earlier
--     versions sees from the read that it can't offer the required ones (the
--     read answers versions it doesn't carry), so it asks for a reload; the
--     database refuses anything else, and records nothing.
--
-- People (00000000-0000-4000-8000-0a190000xxxx):
--   M 0001 a member who joined before any requirement
--   J 0011 an account that signed up with M's link, never claimed

\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0a190000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
-- A query as a visitor (m null) or a signed-in account: its jsonb answer, or the error text.
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  if m is null then
    perform set_config('request.jwt.claims', '', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  begin
    execute sql into r;
  exception when others then
    r := pg_catalog.to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return r;
end;
$$;
create function pg_temp.required_as(m text) returns jsonb language sql as $$
  select pg_temp.q(m, 'select public.app_required_policies()');
$$;
create function pg_temp.v(t text, p text, s text, r text) returns jsonb language sql immutable as $$
  select jsonb_build_object('terms', t, 'privacy', p, 'standards', s, 'rewards', r);
$$;
-- The account creation hook's answer for a sign-up carrying these versions with a valid link: '{}' accepts.
create function pg_temp.signup(code text, versions jsonb) returns jsonb language sql as $$
  select public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object(
    'email', 'r19-new@example.test',
    'user_metadata', jsonb_build_object('registration_code', code, 'adult_attested', true,
                                        'policies_accepted', versions || '{"wording": "policies-v1"}'::jsonb))));
$$;
create function pg_temp.accept(m text, versions jsonb) returns text language sql as $$
  select pg_temp.q(m, format('select public.app_accept_current_policies(''reaccept-v1'', %L::jsonb)', versions))::text;
$$;
create function pg_temp.finish(m text, versions jsonb) returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_finish_joining(null, true, ''adult-v2'', ''joining-v1'', %L::jsonb))', versions)) #>> '{}';
$$;

-- A known starting point: open registration, the launch gate open, nothing required.
select ops.set_policy_requirements('r19-test', null, null, null, null, 'R1.9 tests start without requirements');
select ops.set_registration_settings('r19-test', 'R1.9 tests', false, 100000, 10000, 1000);
select ops.set_external_access('r19-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, created_at, raw_user_meta_data) values
  (pg_temp.u('0001'), 'r19-0001@example.test', now() - interval '2 days', now() - interval '2 days', '{}'),
  (pg_temp.u('0011'), 'r19-0011@example.test', now() - interval '1 day', now() - interval '1 day', '{}');
reset role;
update public.profiles p set username = 'r19_' || right(p.id::text, 4), display_name = 'R19 ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-0a190000%';
select ops.grant_member_access(pg_temp.u('0001'), 'fan', 'r19-test');
insert into ops.age_attestations (user_id, wording_version, source) values (pg_temp.u('0001'), 'adult-v1', 'test') on conflict do nothing;
create temp table r19_links (name text primary key, code text);
insert into r19_links values ('ref', (select (pg_temp.q('0001', 'select to_jsonb(public.app_my_referral_link())')) #>> '{}'));
update auth.users set raw_user_meta_data = jsonb_build_object('registration_code', (select code from r19_links where name = 'ref'), 'adult_attested', true)
where id = pg_temp.u('0011');

-- ---------------------------------------------------------------------------
-- The read.
do $$
declare
  before_events bigint := (select count(*) from ops.policy_requirement_events);
begin
  if pg_temp.required_as(null) <> 'null'::jsonb or pg_temp.required_as('0001') <> 'null'::jsonb then
    raise exception 'FAIL: R1.9 read: with nothing required, the answer is % (visitor) and % (member)', pg_temp.required_as(null), pg_temp.required_as('0001');
  end if;
  perform ops.set_policy_requirements('r19-test', '1.0-interim', '1.2-interim', '1.0-interim', '1.3-interim', 'R1.9: the earlier versions');
  if pg_temp.required_as(null) is distinct from ops.required_policies() or pg_temp.required_as('0011') is distinct from ops.required_policies()
     or pg_temp.required_as(null) <> pg_temp.v('1.0-interim', '1.2-interim', '1.0-interim', '1.3-interim') then
    raise exception 'FAIL: R1.9 read: visitors and accounts read %, required %', pg_temp.required_as(null), ops.required_policies();
  end if;
  if (select count(*) from ops.policy_requirement_events) <> before_events + 1 then
    raise exception 'FAIL: R1.9 read: asking changed the requirement history';
  end if;
  raise notice 'PASS: R1.9 read: visitors and signed-in accounts read exactly ops.required_policies() (null while none are required), and asking changes nothing';
end $$;

-- ---------------------------------------------------------------------------
-- Deploy before the requirement: the app carries 1.4-interim (rewards) but offers 1.3-interim, still required.
do $$
declare
  ref text := (select code from r19_links where name = 'ref');
  old jsonb := pg_temp.v('1.0-interim', '1.2-interim', '1.0-interim', '1.3-interim');
  new jsonb := pg_temp.v('1.0-interim', '1.2-interim', '1.0-interim', '1.4-interim');
  r text;
begin
  -- Registration: the hook accepts the earlier versions and refuses the not yet required ones.
  if pg_temp.signup(ref, old) <> '{}'::jsonb then raise exception 'FAIL: R1.9 deploy first: a sign-up with the required versions was refused: %', pg_temp.signup(ref, old); end if;
  if pg_temp.signup(ref, new)::text !~ 'terms and policies' then raise exception 'FAIL: R1.9 deploy first: a sign-up with versions not yet required was accepted'; end if;
  -- The existing member: the not yet required versions are refused, the required ones accepted.
  if pg_temp.q('0001', 'select public.app_my_policy_status()') -> 'outstanding' <> '["privacy", "rewards", "standards", "terms"]'::jsonb then
    raise exception 'FAIL: R1.9 deploy first: M''s status is %', pg_temp.q('0001', 'select public.app_my_policy_status()');
  end if;
  r := pg_temp.accept('0001', new);
  if r !~ 'versions_changed' then raise exception 'FAIL: R1.9 deploy first: versions not yet required were accepted: %', r; end if;
  if exists (select 1 from ops.policy_acceptances where user_id = pg_temp.u('0001')) then raise exception 'FAIL: R1.9 deploy first: a refused acceptance recorded something'; end if;
  r := pg_temp.accept('0001', old);
  if (r::jsonb -> 'outstanding') <> '[]'::jsonb
     or (select count(*) from ops.policy_acceptances where user_id = pg_temp.u('0001') and source = 'in_app' and wording_version = 'reaccept-v1'
           and (document, version) in (('terms', '1.0-interim'), ('privacy', '1.2-interim'), ('standards', '1.0-interim'), ('rewards', '1.3-interim'))) <> 4 then
    raise exception 'FAIL: R1.9 deploy first: M could not accept the required versions: %', r;
  end if;
  raise notice 'PASS: R1.9 deploy before the requirement: the earlier versions still required are accepted at sign-up and in the app; the newer ones are refused and record nothing';
end $$;

-- Then the requirement moves to 1.4-interim: the read answers it at once; the earlier versions are refused; the new ones succeed.
do $$
declare
  ref text := (select code from r19_links where name = 'ref');
  old jsonb := pg_temp.v('1.0-interim', '1.2-interim', '1.0-interim', '1.3-interim');
  new jsonb := pg_temp.v('1.0-interim', '1.2-interim', '1.0-interim', '1.4-interim');
  r text;
begin
  perform ops.set_policy_requirements('r19-test', '1.0-interim', '1.2-interim', '1.0-interim', '1.4-interim', 'R1.9: the new rewards version');
  if pg_temp.required_as(null) <> new then raise exception 'FAIL: R1.9 requirement after: the read answers %', pg_temp.required_as(null); end if;
  if pg_temp.signup(ref, old)::text !~ 'terms and policies' then raise exception 'FAIL: R1.9 requirement after: a sign-up with the earlier versions was accepted'; end if;
  if pg_temp.signup(ref, new) <> '{}'::jsonb then raise exception 'FAIL: R1.9 requirement after: a sign-up with the required versions was refused'; end if;
  if pg_temp.q('0001', 'select public.app_my_policy_status()') -> 'outstanding' <> '["rewards"]'::jsonb then
    raise exception 'FAIL: R1.9 requirement after: M''s status is %', pg_temp.q('0001', 'select public.app_my_policy_status()');
  end if;
  if pg_temp.accept('0001', old) !~ 'versions_changed' then raise exception 'FAIL: R1.9 requirement after: the earlier versions were accepted'; end if;
  r := pg_temp.accept('0001', new);
  if (r::jsonb -> 'outstanding') <> '[]'::jsonb
     or not exists (select 1 from ops.policy_acceptances where user_id = pg_temp.u('0001') and document = 'rewards' and version = '1.4-interim' and source = 'in_app') then
    raise exception 'FAIL: R1.9 requirement after: M could not accept the new version: %', r;
  end if;
  -- Finishing joining likewise: the earlier versions are refused, keeping nothing; the required ones join.
  r := pg_temp.finish('0011', old);
  if r !~ 'versions_changed' or exists (select 1 from ops.policy_acceptances where user_id = pg_temp.u('0011')) then
    raise exception 'FAIL: R1.9 requirement after: finishing joining with the earlier versions gave % or kept an acceptance', r;
  end if;
  r := pg_temp.finish('0011', new);
  if r <> 'active' or (select count(*) from ops.policy_acceptances where user_id = pg_temp.u('0011') and source = 'joining') <> 4 then
    raise exception 'FAIL: R1.9 requirement after: J could not finish joining with the required versions: %', r;
  end if;
  raise notice 'PASS: R1.9 then the requirement moves: the read answers the new versions at once; the earlier ones are refused at sign-up, in the app and when finishing joining; the new ones succeed';
end $$;

-- Requirement before the deploy: 1.5-interim is required before any app carries it. The read says so, so an app
-- carrying only 1.4-interim asks for a reload; whatever is sent instead is refused and nothing is recorded.
do $$
declare
  ref text := (select code from r19_links where name = 'ref');
  carried jsonb := pg_temp.v('1.0-interim', '1.2-interim', '1.0-interim', '1.4-interim');
  n bigint := (select count(*) from ops.policy_acceptances);
begin
  perform ops.set_policy_requirements('r19-test', '1.0-interim', '1.2-interim', '1.0-interim', '1.5-interim', 'R1.9: required before the deploy');
  if pg_temp.required_as(null) ->> 'rewards' <> '1.5-interim' then raise exception 'FAIL: R1.9 requirement first: the read answers %', pg_temp.required_as(null); end if;
  if pg_temp.signup(ref, carried)::text !~ 'terms and policies' then raise exception 'FAIL: R1.9 requirement first: a sign-up with versions no longer required was accepted'; end if;
  if pg_temp.accept('0001', carried) !~ 'versions_changed' then raise exception 'FAIL: R1.9 requirement first: versions no longer required were accepted'; end if;
  if (select count(*) from ops.policy_acceptances) <> n then raise exception 'FAIL: R1.9 requirement first: a refusal recorded an acceptance'; end if;
  raise notice 'PASS: R1.9 requirement before the deploy: the read answers the version the app does not carry yet (so it asks for a reload), and anything else is refused, recording nothing';
end $$;

rollback;
