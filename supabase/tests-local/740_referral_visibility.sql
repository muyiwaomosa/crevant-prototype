-- TEST ONLY (throwaway databases). SP-ACT-001 R2.9, improved referral
-- visibility (20270123000000). One transaction, rolled back.
--
-- Proves, against the real claim, link and block functions:
--   * visitors and accounts without membership are refused; a member with no
--     link sees no_link, and asking never creates a link;
--   * the referrer sees the display names of the members who joined through
--     their own link, newest first, and nothing else: not someone who joined
--     through another member's link or a founder invitation, not an account
--     that signed up with the link but never joined (no membership), not a
--     member whose membership ended, not a member who blocked the referrer or
--     whom the referrer blocked;
--   * the answer carries no email, username or account id, and no overall
--     registration count;
--   * places left today follow the per-referrer daily limit (today's joins
--     only, in the registration day's time zone), and the states follow
--     ops.registration_check: paused, closed, full, referrer_limit, open;
--     shared_limit says only that fewer places are left across Splitpost;
--   * another member asking sees only their own; asking changes nothing.
--
-- People (00000000-0000-4000-8000-0a2b0000xxxx):
--   R 0001 referrer            O 0002 another member (own link)   N 0003 a member without a link
--   A 0011 joined via R today (the real claim)   B 0012 joined via R yesterday
--   C 0013 joined via R, membership revoked      K 0014 joined via R, then blocked R
--   L 0015 joined via R, R blocked them          P 0016 signed up with R's code, never joined
--   E 0017 joined via O's link                   F 0018 joined via a founder invitation
--   X 0021 signed in, no membership

\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0a2b0000' || n)::uuid $$;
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
create function pg_temp.vis(m text) returns jsonb language sql as $$
  select pg_temp.q(m, 'select public.app_my_referral_visibility()');
$$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;

-- A known starting point: open registration, the launch gate open, nothing required.
select ops.set_policy_requirements('r29-test', null, null, null, null, 'R2.9 tests start without requirements');
select ops.set_registration_settings('r29-test', 'R2.9 tests', false, 100000, 10000, 5);
select ops.set_external_access('r29-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, created_at, raw_user_meta_data)
select pg_temp.u(n), 'r29-' || n || '@example.test', case when n = '0016' then null else now() - interval '3 days' end,
       now() - interval '3 days', '{}'
from unnest(array['0001', '0002', '0003', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0021']) n;
reset role;
update public.profiles p set username = 'r29_' || right(p.id::text, 4), display_name = 'Referral ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-0a2b0000%';
select count(ops.grant_member_access(pg_temp.u(n), 'fan', 'r29-test')) from unnest(array['0001', '0002', '0003']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0003']) n on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 1. Who may ask, and no link.
do $$
begin
  perform pg_temp.ok(pg_temp.vis(null) #>> '{}' ~ 'permission denied', 'a visitor is refused: ' || pg_temp.vis(null)::text);
  perform pg_temp.ok(pg_temp.vis('0021') #>> '{}' ~ 'no_pilot_access', 'an account without membership is refused: ' || pg_temp.vis('0021')::text);
  perform pg_temp.ok(pg_temp.vis('0003') = jsonb_build_object('has_link', false, 'state', 'no_link', 'places_left_today', null,
                       'per_link_daily', 5, 'shared_limit', false, 'joined', '[]'::jsonb, 'joined_count', 0),
                     'a member without a link: ' || pg_temp.vis('0003')::text);
  perform pg_temp.ok(not exists (select 1 from ops.registration_links where owner_id = pg_temp.u('0003')), 'asking creates no link');
  raise notice 'PASS: R2.9: visitors and accounts without membership are refused; a member without a link sees no_link, and asking creates none';
end $$;

-- R's and O's links, and a founder invitation.
create temp table r29_links (name text primary key, code text);
insert into r29_links values
  ('r', (pg_temp.q('0001', 'select to_jsonb(public.app_my_referral_link())')) #>> '{}'),
  ('o', (pg_temp.q('0002', 'select to_jsonb(public.app_my_referral_link())')) #>> '{}'),
  ('inv', ops.create_invitation_link('r29-test', 'fan', 5));

-- A joins today through R's link with the real claim; P signs up with R's code and never confirms.
update auth.users set raw_user_meta_data = jsonb_build_object('registration_code', (select code from r29_links where name = 'r'), 'adult_attested', true)
where id in (pg_temp.u('0011'), pg_temp.u('0016'));
do $$
begin
  perform pg_temp.ok(pg_temp.q('0011', 'select to_jsonb(public.app_claim_access(null, true, ''adult-v1''))') #>> '{}' = 'active', 'A joins through R''s link');
  perform pg_temp.ok(pg_temp.q('0016', 'select to_jsonb(public.app_claim_access(null, true, ''adult-v1''))') #>> '{}' = 'not_confirmed', 'P never joins');
end $$;

-- The others joined earlier (written as the claim writes them; B, C, K and L two days ago, newest first, E and F yesterday).
insert into ops.registrations (user_id, link_id, kind, referrer_id, cohort, account_created_at, claimed_at)
select pg_temp.u(v.n), l.id, l.kind, case when l.kind = 'referral' then l.owner_id end, 'fan', now() - interval '3 days', v.at
from (values ('0012', 'r', now() - interval '2 days'), ('0013', 'r', now() - interval '2 days 1 minute'),
             ('0014', 'r', now() - interval '2 days 2 minutes'), ('0015', 'r', now() - interval '2 days 3 minutes'),
             ('0017', 'o', now() - interval '1 day'), ('0018', 'inv', now() - interval '1 day')) v(n, name, at)
join r29_links k on k.name = v.name
join ops.registration_links l on l.code = k.code;
select count(ops.grant_member_access(pg_temp.u(n), 'fan', 'r29-test')) from unnest(array['0012', '0013', '0014', '0015', '0017', '0018']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0012', '0013', '0014', '0015', '0017', '0018']) n on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Who joined: everyone through R's link who is a member R may see, newest first.
do $$
declare
  v jsonb := pg_temp.vis('0001');
begin
  perform pg_temp.ok(v -> 'joined' = '["Referral 0011", "Referral 0012", "Referral 0013", "Referral 0014", "Referral 0015"]'::jsonb
                     and (v ->> 'joined_count')::int = 5, 'R sees the five members who joined through the link, newest first: ' || v::text);
  perform pg_temp.ok(pg_temp.vis('0002') -> 'joined' = '["Referral 0017"]'::jsonb, 'O sees only E: ' || pg_temp.vis('0002')::text);
  perform pg_temp.ok(pg_temp.vis('0003') -> 'joined' = '[]'::jsonb, 'N sees nobody');
  raise notice 'PASS: R2.9: the referrer sees the members who joined through their own link, newest first; another member sees only their own';
end $$;

-- C's membership ends; K blocks R; R blocks L.
select ops.revoke_member_access(pg_temp.u('0013'), 'r29-test', 'R2.9 test');
do $$
begin
  perform pg_temp.ok(pg_temp.q('0014', format('select to_jsonb(public.app_block(%L::uuid))', pg_temp.u('0001'))) #>> '{}' !~ 'ERROR', 'K blocks R');
  perform pg_temp.ok(pg_temp.q('0001', format('select to_jsonb(public.app_block(%L::uuid))', pg_temp.u('0015'))) #>> '{}' !~ 'ERROR', 'R blocks L');
end $$;

do $$
declare
  v jsonb := pg_temp.vis('0001');
  before_regs bigint;
begin
  perform pg_temp.ok(v -> 'joined' = '["Referral 0011", "Referral 0012"]'::jsonb and (v ->> 'joined_count')::int = 2,
                     'an ended membership and a block either way are not named: ' || v::text);
  -- Display names only: no email, username, id or overall count anywhere in the answer.
  perform pg_temp.ok(v::text !~* '@|r29_|0a2b0000|registered|total|daily_cap' and
                     (select array_agg(k order by k) from jsonb_object_keys(v) k)
                       = array['has_link', 'joined', 'joined_count', 'per_link_daily', 'places_left_today', 'shared_limit', 'state'],
                     'the answer carries display names only: ' || v::text);
  before_regs := (select count(*) from ops.registrations);
  perform pg_temp.vis('0001');
  perform pg_temp.ok((select count(*) from ops.registrations) = before_regs
                     and (select count(*) from ops.registration_links where owner_id = pg_temp.u('0001')) = 1, 'asking changes nothing');
  raise notice 'PASS: R2.9: names only members R may see now (no ended membership, no block either way, never an account that did not join), display names only';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Places left today: the per-referrer limit (5), today's joins only (A), and the states.
do $$
declare
  v jsonb := pg_temp.vis('0001');
begin
  perform pg_temp.ok(v ->> 'state' = 'open' and (v ->> 'places_left_today')::int = 4 and (v ->> 'per_link_daily')::int = 5
                     and v -> 'has_link' = 'true'::jsonb and v -> 'shared_limit' = 'false'::jsonb,
                     'open, 4 of 5 left today (A joined today; the others earlier): ' || v::text);
  -- The overall daily limit leaves fewer places than the link: one boolean, never the count.
  perform ops.set_registration_settings('r29-test', 'overall tighter', null, null, (select count(*)::int + 2 from ops.registrations r
                                         where (r.claimed_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date));
  v := pg_temp.vis('0001');
  perform pg_temp.ok(v ->> 'state' = 'open' and (v ->> 'places_left_today')::int = 4 and v -> 'shared_limit' = 'true'::jsonb,
                     'fewer places across Splitpost: shared_limit only: ' || v::text);
  perform ops.set_registration_settings('r29-test', 'overall full', null, null, 1);
  perform pg_temp.ok(pg_temp.vis('0001') ->> 'state' = 'full' and (pg_temp.vis('0001') ->> 'places_left_today')::int = 0, 'daily capacity reached: full');
  perform ops.set_registration_settings('r29-test', 'overall total full', null, (select count(*)::int from ops.registrations), 10000);
  perform pg_temp.ok(pg_temp.vis('0001') ->> 'state' = 'full', 'total capacity reached: full');
  perform ops.set_registration_settings('r29-test', 'room again; referrer limit 1', null, 100000, null, 1);
  v := pg_temp.vis('0001');
  perform pg_temp.ok(v ->> 'state' = 'referrer_limit' and (v ->> 'places_left_today')::int = 0 and (v ->> 'per_link_daily')::int = 1,
                     'the link''s daily limit reached: ' || v::text);
  perform pg_temp.ok((ops.registration_check((select code from r29_links where name = 'r'))).status = 'referrer_limit', 'the same as the registration check');
  perform pg_temp.ok(pg_temp.vis('0002') ->> 'state' = 'open' and (pg_temp.vis('0002') ->> 'places_left_today')::int = 1, 'O''s link is its own (E joined yesterday)');
  perform ops.set_registration_settings('r29-test', 'paused', true, null, null, 5);
  perform pg_temp.ok(pg_temp.vis('0001') ->> 'state' = 'paused' and (pg_temp.vis('0001') ->> 'places_left_today')::int = 0, 'paused');
  perform ops.set_registration_settings('r29-test', 'resumed', false);
  perform ops.set_external_access('r29-test', false);
  perform pg_temp.ok(pg_temp.vis('0001') ->> 'state' = 'closed' and (pg_temp.vis('0001') ->> 'places_left_today')::int = 0, 'external access closed');
  perform ops.set_external_access('r29-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  perform pg_temp.ok(pg_temp.vis('0001') ->> 'state' = 'open' and (pg_temp.vis('0001') ->> 'places_left_today')::int = 4, 'open again');
  raise notice 'PASS: R2.9: places left today follow the link''s daily limit (today''s joins only), with the registration check''s states; overall limits only as a state or one boolean';
end $$;

-- A policy requirement not yet accepted: refused like every member read.
do $$
begin
  perform ops.set_policy_requirements('r29-test', '9.9-test', '9.9-test', '9.9-test', '9.9-test', 'R2.9: outstanding documents');
  perform pg_temp.ok(pg_temp.vis('0001') #>> '{}' ~ 'policies_not_accepted', 'outstanding documents refuse: ' || pg_temp.vis('0001')::text);
  raise notice 'PASS: R2.9: a member owing an acceptance is refused like every member read';
end $$;

rollback;
