-- TEST ONLY (throwaway databases). SP-ACT-001 Release 1, registration journey
-- (20270119000000). One transaction, rolled back.
--
-- Proves:
--   * R1.7 app_registration_link_status: visitors get one coarse word (ok,
--     full, paused, referrer_limit, invalid) matching ops.registration_check,
--     for malformed, unknown, revoked, paused, closed, full and per-referrer
--     limited links; nothing else is answered and nothing is changed;
--   * R1.8 app_record_funnel_event: stores nothing and answers false while the
--     switch is off (the default); with it on, keeps exactly the random
--     session, step, reason and time, refuses anything outside the allow-list,
--     caps a session at 40 and the hour at 5000; visitors and members can't
--     read the tables or call the helpers; retention counts whole days older
--     than 90 into the daily table and deletes them, idempotently; only the
--     founder reads the counts;
--   * R1.6 app_finish_joining: an account without membership finishes joining
--     with a link, the 18+ confirmation and the current documents, recorded
--     at the time given (in_app, joining), keeping the link's attribution
--     (the link on the account when none is typed); nothing is kept when the
--     claim refuses (paused, invalid), when 18+ is missing or the versions
--     changed; unconfirmed accounts and members get the claim's answers;
--     app_joining_status reports what to ask.
--
-- People (00000000-0000-4000-8000-0a170000xxxx):
--   R 0001 a member who owns a referral link
--   J 0011 no link on the account        P 0012 signed up with R's link, before documents were required
--   U 0013 unconfirmed                    Q 0014 a link on the account, refused while paused
\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0a170000' || n)::uuid $$;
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
create function pg_temp.status(code text) returns text language sql as $$
  select pg_temp.q(null, format('select to_jsonb(public.app_registration_link_status(%L))', code)) #>> '{}';
$$;
create function pg_temp.rec(m text, s text, e text, r text) returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_record_funnel_event(%L, %L, %L))', s, e, r)) #>> '{}';
$$;
create function pg_temp.finish(m text, code text, adult boolean, versions jsonb) returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_finish_joining(%L, %L, ''adult-v2'', ''joining-v1'', %L::jsonb))', code, adult, versions)) #>> '{}';
$$;
create function pg_temp.v(ver text) returns jsonb language sql immutable as $$
  select jsonb_build_object('terms', ver, 'privacy', ver, 'standards', ver, 'rewards', ver);
$$;

-- A known starting point: open registration, the launch gate open, nothing required, recording off.
select ops.set_policy_requirements('rj-test', null, null, null, null, 'registration journey tests start without requirements');
select ops.set_registration_settings('rj-test', 'registration journey tests', false, 100000, 10000, 1000);
select ops.set_external_access('rj-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, created_at, raw_user_meta_data) values
  (pg_temp.u('0001'), 'rj-0001@example.test', now() - interval '2 days', now() - interval '2 days', '{}'),
  (pg_temp.u('0011'), 'rj-0011@example.test', now() - interval '1 day', now() - interval '1 day', '{}'),
  (pg_temp.u('0012'), 'rj-0012@example.test', now() - interval '1 day', now() - interval '1 day', '{}'),
  (pg_temp.u('0013'), 'rj-0013@example.test', null, now() - interval '1 day', '{}'),
  (pg_temp.u('0014'), 'rj-0014@example.test', now() - interval '1 day', now() - interval '1 day', '{}');
reset role;
update public.profiles p set username = 'rj_' || right(p.id::text, 4), display_name = 'Rj ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-0a170000%';
select ops.grant_member_access(pg_temp.u('0001'), 'fan', 'rj-test');
insert into ops.age_attestations (user_id, wording_version, source) values (pg_temp.u('0001'), 'adult-v1', 'test') on conflict do nothing;
create temp table rj_links (name text primary key, code text);
insert into rj_links values ('ref', (select (pg_temp.q('0001', 'select to_jsonb(public.app_my_referral_link())')) #>> '{}'));
insert into rj_links values ('inv', ops.create_invitation_link('rj-test', 'fan', 5, interval '7 days'));
insert into rj_links values ('gone', ops.create_invitation_link('rj-test', 'fan', 5, interval '7 days'));
update ops.registration_links set revoked_at = now() where code = (select code from rj_links where name = 'gone');
-- P and Q signed up with a link (sign-up metadata), before any documents were required.
update auth.users set raw_user_meta_data = jsonb_build_object('registration_code', (select code from rj_links where name = 'ref'), 'adult_attested', true)
where id = pg_temp.u('0012');
update auth.users set raw_user_meta_data = jsonb_build_object('registration_code', (select code from rj_links where name = 'inv'), 'adult_attested', true)
where id = pg_temp.u('0014');

-- ---------------------------------------------------------------------------
-- R1.7: the early capacity check.
do $$
declare
  ref text := (select code from rj_links where name = 'ref');
  inv text := (select code from rj_links where name = 'inv');
  gone text := (select code from rj_links where name = 'gone');
  before_links text := (select md5(string_agg(code || uses, ',' order by code)) from ops.registration_links);
  before_regs bigint := (select count(*) from ops.registrations);
begin
  if ref !~ '^[0-9a-f]{16}$' then raise exception 'FAIL: link status: the referral link was not created: %', ref; end if;
  if pg_temp.status(inv) <> 'ok' or pg_temp.status(upper(' ' || ref || ' ')) <> 'ok' then
    raise exception 'FAIL: link status: a valid link is not ok: % %', pg_temp.status(inv), pg_temp.status(ref);
  end if;
  if pg_temp.status(null) <> 'invalid' or pg_temp.status('') <> 'invalid' or pg_temp.status('not-a-code') <> 'invalid'
     or pg_temp.status('0123456789abcdef') <> 'invalid' or pg_temp.status(gone) <> 'invalid' or pg_temp.status(inv || '0') <> 'invalid' then
    raise exception 'FAIL: link status: a malformed, unknown or revoked link is not invalid';
  end if;
  perform ops.set_registration_settings('rj-test', 'paused', true);
  if pg_temp.status(inv) <> 'paused' or pg_temp.status(gone) <> 'invalid' then raise exception 'FAIL: link status: paused is not paused (or a revoked link is no longer invalid)'; end if;
  perform ops.set_registration_settings('rj-test', 'resume', false);
  perform ops.set_external_access('rj-test', false);
  if pg_temp.status(inv) <> 'paused' then raise exception 'FAIL: link status: a closed launch gate does not read as paused: %', pg_temp.status(inv); end if;
  perform ops.set_external_access('rj-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  perform ops.set_registration_settings('rj-test', 'full', null, (select count(*)::int from ops.registrations));
  if pg_temp.status(inv) <> 'full' or pg_temp.status(ref) <> 'full' then raise exception 'FAIL: link status: a full registration is not full'; end if;
  perform ops.set_registration_settings('rj-test', 'room again; referrals none', null, 100000, null, 0);
  if pg_temp.status(ref) <> 'referrer_limit' or pg_temp.status(inv) <> 'ok' then
    raise exception 'FAIL: link status: the per-referrer limit is not referrer_limit (or touched invitations): % %', pg_temp.status(ref), pg_temp.status(inv);
  end if;
  perform ops.set_registration_settings('rj-test', 'referrals again', null, null, null, 1000);
  -- Each answer is the registration check's, mapped; nothing changed.
  if (select md5(string_agg(code || uses, ',' order by code)) from ops.registration_links) <> before_links
     or (select count(*) from ops.registrations) <> before_regs then
    raise exception 'FAIL: link status: asking changed a link or a registration';
  end if;
  if pg_temp.q(null, 'select to_jsonb(r) from ops.registration_check(''0123456789abcdef'') r') #>> '{}' !~ 'permission denied'
     or pg_temp.q(null, 'select count(*) from ops.registration_links') #>> '{}' !~ 'permission denied' then
    raise exception 'FAIL: link status: visitors reach the registration check or the links directly';
  end if;
  raise notice 'PASS: R1.7 link status: visitors get ok, full, paused (also while the gate is closed), referrer_limit or invalid from the registration check, nothing more, and asking changes nothing';
end $$;

-- ---------------------------------------------------------------------------
-- R1.8: funnel events.
do $$
declare
  s text := md5('rj-session-1');
  r text;
begin
  -- Off by default: nothing stored, whatever is sent.
  if (select enabled from ops.feature_switches where feature = 'registration_funnel') is distinct from false then
    raise exception 'FAIL: funnel: the switch is not created off';
  end if;
  if pg_temp.rec(null, s, 'link_opened', null) <> 'false' or pg_temp.rec('0011', s, 'confirmed', null) <> 'false'
     or pg_temp.rec(null, 'x', 'anything', 'whatever') <> 'false' then
    raise exception 'FAIL: funnel: recording while off did not answer false';
  end if;
  if exists (select 1 from analytics.registration_funnel_events) then raise exception 'FAIL: funnel: something was stored while off'; end if;

  update ops.feature_switches set enabled = true where feature = 'registration_funnel';
  if pg_temp.rec(null, s, 'link_opened', null) <> 'true' or pg_temp.rec(null, upper(s), 'refused', 'full') <> 'true'
     or pg_temp.rec('0011', s, 'setup_completed', '') <> 'true' then
    raise exception 'FAIL: funnel: valid steps were not accepted';
  end if;
  if (select array_agg(session_id || ':' || event || ':' || coalesce(reason, '-') order by id) from analytics.registration_funnel_events)
     <> array[s || ':link_opened:-', s || ':refused:full', s || ':setup_completed:-']
     or exists (select 1 from analytics.registration_funnel_events where occurred_at <> now()) then
    raise exception 'FAIL: funnel: the stored steps are not exactly the session, step, reason and time';
  end if;
  foreach r in array array[pg_temp.rec(null, 'abc', 'link_opened', null), pg_temp.rec(null, null, 'link_opened', null),
                           pg_temp.rec(null, s, 'clicked', null), pg_temp.rec(null, s, null, null),
                           pg_temp.rec(null, s, 'refused', 'someone@example.test'), pg_temp.rec(null, s || 'z', 'link_opened', null)] loop
    if r !~ 'invalid_request' then raise exception 'FAIL: funnel: a step outside the allow-list was not refused: %', r; end if;
  end loop;
  if (select count(*) from analytics.registration_funnel_events) <> 3 then raise exception 'FAIL: funnel: a refused step was stored'; end if;
  -- 40 per session.
  for i in 1..45 loop perform pg_temp.rec(null, md5('rj-session-2'), 'form_submitted', null); end loop;
  if (select count(*) from analytics.registration_funnel_events where session_id = md5('rj-session-2')) <> 40 then
    raise exception 'FAIL: funnel: a session kept more or fewer than 40 steps';
  end if;
  -- 5000 an hour, overall.
  insert into analytics.registration_funnel_events (session_id, event, occurred_at)
  select md5('flood' || g), 'link_opened', now() - interval '30 minutes' from generate_series(1, 5000 - 43) g;
  if pg_temp.rec(null, md5('rj-session-3'), 'link_opened', null) <> 'true'
     or exists (select 1 from analytics.registration_funnel_events where session_id = md5('rj-session-3')) then
    raise exception 'FAIL: funnel: the hourly limit did not hold';
  end if;
  delete from analytics.registration_funnel_events where session_id like '%' and event = 'link_opened' and occurred_at < now();
  -- Visitors and members reach no table and no helper.
  foreach r in array array[pg_temp.q(null, 'select count(*) from analytics.registration_funnel_events') #>> '{}',
                           pg_temp.q('0001', 'select count(*) from analytics.registration_funnel_daily') #>> '{}',
                           pg_temp.q('0001', 'select analytics.registration_funnel_retention()') #>> '{}',
                           pg_temp.q(null, 'select ops.registration_funnel_record(''' || s || ''', ''link_opened'', null)::text') #>> '{}',
                           pg_temp.q('0001', 'select ops.registration_funnel_report(30)') #>> '{}'] loop
    if r !~ 'permission denied' then raise exception 'FAIL: funnel: a visitor or member reached the funnel data directly: %', r; end if;
  end loop;
  raise notice 'PASS: R1.8 funnel: off by default (nothing stored, false); on, only the allow-listed session, step, reason and time, 40 per session and 5000 an hour; the tables and helpers are private';
end $$;

-- Retention: whole Toronto days older than 90 are counted, then deleted; idempotent.
do $$
declare
  d_old date := (now() at time zone 'America/Toronto')::date - 100;
  d_edge date := (now() at time zone 'America/Toronto')::date - 91;
  d_kept date := (now() at time zone 'America/Toronto')::date - 89;
  j jsonb;
begin
  delete from analytics.registration_funnel_events;
  insert into analytics.registration_funnel_events (session_id, event, reason, occurred_at) values
    (md5('a'), 'link_opened', null, (d_old + time '10:00') at time zone 'America/Toronto'),
    (md5('a'), 'form_submitted', null, (d_old + time '10:01') at time zone 'America/Toronto'),
    (md5('b'), 'link_opened', null, (d_old + time '23:59') at time zone 'America/Toronto'),
    (md5('b'), 'refused', 'full', (d_old + time '23:59') at time zone 'America/Toronto'),
    (md5('c'), 'link_opened', null, (d_edge + time '00:00') at time zone 'America/Toronto'),
    (md5('d'), 'link_opened', null, (d_kept + time '12:00') at time zone 'America/Toronto');
  j := analytics.registration_funnel_retention();
  if (j ->> 'deleted_events')::int <> 5
     or (select array_agg(day || ':' || event || ':' || reason || ':' || events || ':' || sessions order by day, event, reason) from analytics.registration_funnel_daily)
        <> array[d_old || ':form_submitted::1:1', d_old || ':link_opened::2:2', d_old || ':refused:full:1:1', d_edge || ':link_opened::1:1']
     or (select array_agg(session_id) from analytics.registration_funnel_events) <> array[md5('d')] then
    raise exception 'FAIL: funnel retention: not counted per day, step and reason then deleted (%): %', j,
      (select array_agg(day || ':' || event || ':' || reason || ':' || events || ':' || sessions) from analytics.registration_funnel_daily);
  end if;
  j := analytics.registration_funnel_retention();
  if (j ->> 'deleted_events')::int <> 0 or (select sum(events) from analytics.registration_funnel_daily) <> 5 then
    raise exception 'FAIL: funnel retention: a second run changed the counts';
  end if;
  raise notice 'PASS: R1.8 retention: whole days older than 90 are counted per step and reason (events and sessions) and deleted; day 89 is kept; a second run changes nothing';
end $$;

-- The founder reads the counts; nobody else does.
do $$
declare
  f uuid := (select a.user_id from ops.member_access a join public.profiles p on p.id = a.user_id
             where a.cohort = 'founder' and a.status = 'active' and p.username is not null limit 1);
  j jsonb;
begin
  if f is null then raise exception 'FAIL: funnel report: no founder account in the test database'; end if;
  insert into ops.age_attestations (user_id, wording_version, source) values (f, 'adult-v1', 'test') on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.app_founder_registration_funnel(120);
  reset role;
  if (j ->> 'recording')::boolean is not true or (j ->> 'days')::int <> 120
     or jsonb_array_length(j -> 'rows') <> 5
     or not (j -> 'rows' @> jsonb_build_array(jsonb_build_object('event', 'refused', 'reason', 'full', 'events', 1, 'sessions', 1)))
     or not (j -> 'rows' @> jsonb_build_array(jsonb_build_object('day', (now() at time zone 'America/Toronto')::date - 89, 'event', 'link_opened', 'events', 1))) then
    raise exception 'FAIL: funnel report: the founder does not see the kept and counted days: %', j;
  end if;
  if pg_temp.q('0001', 'select public.app_founder_registration_funnel(30)') #>> '{}' !~ 'not_founder'
     or pg_temp.q(null, 'select public.app_founder_registration_funnel(30)') #>> '{}' !~ 'permission denied' then
    raise exception 'FAIL: funnel report: a member or a visitor read the counts';
  end if;
  raise notice 'PASS: R1.8 founder view: the founder reads counts per day, step and reason from kept events and daily counts; members and visitors are refused';
end $$;

-- ---------------------------------------------------------------------------
-- R1.6: finishing joining.
do $$
declare
  ref text := (select code from rj_links where name = 'ref');
  inv text := (select code from rj_links where name = 'inv');
  inv_uses int := (select uses from ops.registration_links where code = (select code from rj_links where name = 'inv'));
  j jsonb;
  r text;
begin
  -- The claim alone: J has no link; U is unconfirmed.
  if pg_temp.q('0011', 'select to_jsonb(public.app_claim_access(null, true, ''adult-v2''))') #>> '{}' <> 'link_required' then
    raise exception 'FAIL: finish joining: J was expected to need a link';
  end if;
  j := pg_temp.q('0011', 'select public.app_joining_status()');
  if j <> '{"required": null, "adult_attested": false, "member": false}'::jsonb then raise exception 'FAIL: finish joining: J''s status is %', j; end if;
  if pg_temp.q(null, 'select public.app_joining_status()') #>> '{}' !~ 'permission denied'
     or pg_temp.finish(null, inv, true, null) !~ 'permission denied' then
    raise exception 'FAIL: finish joining: visitors can call it';
  end if;

  -- Refusals keep nothing.
  if pg_temp.finish('0013', inv, true, null) <> 'not_confirmed' then raise exception 'FAIL: finish joining: an unconfirmed account was not told so'; end if;
  if pg_temp.finish('0011', inv, false, null) <> 'adult_required' then raise exception 'FAIL: finish joining: no 18+ confirmation was accepted'; end if;
  if pg_temp.finish('0011', null, true, null) <> 'link_required' then raise exception 'FAIL: finish joining: joined without a link'; end if;
  if pg_temp.finish('0011', '0123456789abcdef', true, null) <> 'invalid' then raise exception 'FAIL: finish joining: an unknown link was accepted'; end if;
  perform ops.set_registration_settings('rj-test', 'paused', true);
  if pg_temp.finish('0014', null, true, null) <> 'paused' then raise exception 'FAIL: finish joining: joined while paused'; end if;
  perform ops.set_registration_settings('rj-test', 'resume', false);
  if exists (select 1 from ops.age_attestations where user_id in (pg_temp.u('0011'), pg_temp.u('0013'), pg_temp.u('0014')))
     or exists (select 1 from ops.policy_acceptances where user_id in (pg_temp.u('0011'), pg_temp.u('0013'), pg_temp.u('0014')))
     or exists (select 1 from ops.registrations where user_id in (pg_temp.u('0011'), pg_temp.u('0013'), pg_temp.u('0014')))
     or exists (select 1 from ops.member_access where user_id in (pg_temp.u('0011'), pg_temp.u('0013'), pg_temp.u('0014')))
     or (select uses from ops.registration_links where code = inv) <> inv_uses then
    raise exception 'FAIL: finish joining: a refused attempt kept a confirmation, an acceptance, a registration, membership or a link use';
  end if;

  -- J joins with the invitation it gives now, nothing required: the confirmation is recorded now (in_app).
  r := pg_temp.finish('0011', ' ' || upper(inv) || ' ', true, null);
  if r <> 'active' then raise exception 'FAIL: finish joining: J could not join: %', r; end if;
  if not exists (select 1 from ops.member_access where user_id = pg_temp.u('0011') and status = 'active' and updated_by = 'self-service')
     or not exists (select 1 from ops.age_attestations where user_id = pg_temp.u('0011') and source = 'in_app' and wording_version = 'adult-v2' and attested_at = now())
     or not exists (select 1 from ops.registrations g where g.user_id = pg_temp.u('0011') and g.kind = 'invitation'
                    and g.link_id = (select id from ops.registration_links where code = inv) and g.account_created_at = now() - interval '1 day')
     or (select uses from ops.registration_links where code = inv) <> inv_uses + 1
     or exists (select 1 from ops.policy_acceptances where user_id = pg_temp.u('0011')) then
    raise exception 'FAIL: finish joining: J''s membership, confirmation (now, in_app), registration or link use is wrong';
  end if;
  -- Again: the claim's answer, nothing more.
  if pg_temp.finish('0011', inv, true, null) <> 'active' or (select uses from ops.registration_links where code = inv) <> inv_uses + 1
     or (select count(*) from ops.registrations where user_id = pg_temp.u('0011')) <> 1 then
    raise exception 'FAIL: finish joining: finishing again changed something';
  end if;
  raise notice 'PASS: R1.6 finish joining: refusals (unconfirmed, no 18+, no or unknown link, paused) keep nothing; an account without a link joins with the one it gives, its 18+ confirmation recorded at that moment; repeating changes nothing';
end $$;

-- Documents required after P signed up: the claim alone is refused; finishing joining accepts the current versions now.
select ops.set_policy_requirements('rj-test', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', 'required after P signed up');
do $$
declare
  ref text := (select code from rj_links where name = 'ref');
  r text;
  j jsonb;
begin
  r := pg_temp.q('0012', 'select to_jsonb(public.app_claim_access(null, true, ''adult-v2''))') #>> '{}';
  if r !~ 'policies_not_accepted' then raise exception 'FAIL: finish joining: P''s claim was expected to need the documents: %', r; end if;
  j := pg_temp.q('0012', 'select public.app_joining_status()');
  if j -> 'required' <> pg_temp.v('1.0-interim') or (j ->> 'member')::boolean then raise exception 'FAIL: finish joining: P''s status is %', j; end if;
  -- The versions shown must be exactly the required ones.
  foreach r in array array[pg_temp.finish('0012', null, true, pg_temp.v('1.0')), pg_temp.finish('0012', null, true, pg_temp.v('1.0-interim') - 'rewards')] loop
    if r !~ 'versions_changed' then raise exception 'FAIL: finish joining: other versions were accepted: %', r; end if;
  end loop;
  if pg_temp.finish('0012', null, true, null) !~ 'invalid_request' then raise exception 'FAIL: finish joining: no versions were accepted while required'; end if;
  if exists (select 1 from ops.policy_acceptances where user_id = pg_temp.u('0012')) or exists (select 1 from ops.age_attestations where user_id = pg_temp.u('0012')) then
    raise exception 'FAIL: finish joining: a refused attempt kept an acceptance or a confirmation';
  end if;
  -- No link typed: the link P signed up with is used, so the referral is attributed to R.
  r := pg_temp.finish('0012', null, true, pg_temp.v('1.0-interim'));
  if r <> 'active' then raise exception 'FAIL: finish joining: P could not join: %', r; end if;
  if (select count(*) from ops.policy_acceptances a where a.user_id = pg_temp.u('0012') and a.version = '1.0-interim' and a.source = 'joining'
        and a.wording_version = 'joining-v1' and a.accepted_at = now()) <> 4
     or not exists (select 1 from ops.registrations g where g.user_id = pg_temp.u('0012') and g.kind = 'referral' and g.referrer_id = pg_temp.u('0001'))
     or not exists (select 1 from ops.member_access where user_id = pg_temp.u('0012') and status = 'active') then
    raise exception 'FAIL: finish joining: P''s acceptances (joining, now), referral attribution to R or membership are wrong';
  end if;
  j := pg_temp.q('0012', 'select public.app_joining_status()');
  if not (j ->> 'member')::boolean or not (j ->> 'adult_attested')::boolean then raise exception 'FAIL: finish joining: P''s status after joining is %', j; end if;
  raise notice 'PASS: R1.6 finish joining: with documents required after sign-up, exactly the required versions are accepted at that moment (joining), and the link on the account keeps the referral attribution';
end $$;

rollback;
