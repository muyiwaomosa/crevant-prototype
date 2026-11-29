-- TEST ONLY (throwaway databases). Early access cohort and pilot baseline
-- (20261228000000), with the founder calling the same function the app calls.
--
--   F = ...f001 founder   E = ...e001 early-access member   P = ...b001 pilot member
--   C = ...c001 creator (early access)   T = ...7001 tester
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ac0c028' || n)::uuid, 'ac-' || n || '@example.test', now(), '{}'
from unnest(array['f001', 'e001', 'b001', 'c001', '7001']) n;
reset role;
update public.profiles p set username = 'ac_' || n, display_name = 'Ac ' || upper(n)
from unnest(array['f001', 'e001', 'b001', 'c001', '7001']) n
where p.id = ('00000000-0000-4000-8000-0ac0c028' || n)::uuid;

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ac0c028' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ac0c028' || n || '","role":"authenticated"}', true);
  set local role authenticated;
  execute q into r;
  reset role;
  return r;
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
create function pg_temp.refused(q text, want text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when others then
  return position(want in sqlerrm) > 0;
end $$;

-- ---------------------------------------------------------------------------
-- 1. No pilot start: everyone joins in early access, and nothing else changed.
do $$
begin
  if (select starts_at from ops.pilot_baseline where id) is not null then
    raise exception 'FAIL: acquisition cohort: a pilot start is set by the migration';
  end if;
  if exists (select 1 from ops.member_access where acquisition_cohort <> 'early_access') then
    raise exception 'FAIL: acquisition cohort: existing members are not all early access';
  end if;
  raise notice 'PASS: acquisition cohort: no pilot start is set, and every existing member is early access';
end $$;

update ops.member_launch_settings set founder_user_id = pg_temp.g('f001') where id;
select ops.grant_member_access(pg_temp.g('f001'), 'founder', 'ac-test');
select ops.grant_member_access(pg_temp.g('e001'), 'fan', 'ac-test');
select ops.grant_member_access(pg_temp.g('c001'), 'creator', 'ac-test');
select ops.grant_member_access(pg_temp.g('7001'), 'tester', 'ac-test');

do $$
begin
  if exists (select 1 from ops.member_access where user_id in (pg_temp.g('f001'), pg_temp.g('e001'), pg_temp.g('c001'), pg_temp.g('7001'))
             and acquisition_cohort <> 'early_access') then
    raise exception 'FAIL: acquisition cohort: a member granted with no pilot start is not early access';
  end if;
  -- Whatever a writer asks for, the database decides.
  insert into ops.member_access (user_id, cohort, status, updated_by, acquisition_cohort)
  values (pg_temp.g('b001'), 'fan', 'active', 'ac-test', 'pilot');
  if (select acquisition_cohort from ops.member_access where user_id = pg_temp.g('b001')) <> 'early_access' then
    raise exception 'FAIL: acquisition cohort: a writer chose the cohort';
  end if;
  delete from ops.member_access where user_id = pg_temp.g('b001');
  if not pg_temp.refused(format('update ops.member_access set acquisition_cohort = %L where user_id = %L', 'pilot', pg_temp.g('e001')), 'cannot be changed') then
    raise exception 'FAIL: acquisition cohort: the cohort could be changed';
  end if;
  raise notice 'PASS: acquisition cohort: members granted before a pilot start are early access, set by the database whatever the writer asks, and it can''t be changed';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Setting the pilot start.
do $$
declare n bigint := (select count(*) from ops.pilot_baseline_events);
begin
  if not pg_temp.refused('select ops.set_pilot_start(null, now() + interval ''1 day'', ''x'')', 'actor_required')
     or not pg_temp.refused('select ops.set_pilot_start(''founder@x.test'', now() + interval ''1 day'', ''x'')', 'actor_required')
     or not pg_temp.refused('select ops.set_pilot_start(''founder'', now() + interval ''1 day'', '' '')', 'reason_required')
     or not pg_temp.refused('select ops.set_pilot_start(''founder'', now() - interval ''1 minute'', ''backdated'')', 'pilot_start_in_past') then
    raise exception 'FAIL: pilot start: a change without a label or reason, or in the past, was not refused';
  end if;
  if (select starts_at from ops.pilot_baseline where id) is not null or (select count(*) from ops.pilot_baseline_events) <> n then
    raise exception 'FAIL: pilot start: a refused change changed something';
  end if;
  perform ops.set_pilot_start('founder', now() + interval '30 days', 'Planned start');
  perform ops.set_pilot_start('founder', null, 'Not decided yet');
  perform ops.set_pilot_start('founder', now() + interval '10 days', 'Formal pilot start');
  if (select count(*) from ops.pilot_baseline_events) <> n + 3
     or (select after_starts_at from ops.pilot_baseline_events order by id desc limit 1) <> now() + interval '10 days'
     or not pg_temp.refused('update ops.pilot_baseline_events set reason = ''x''', 'append-only')
       and not pg_temp.refused('update ops.pilot_baseline_events set reason = ''x''', 'cannot') then
    raise exception 'FAIL: pilot start: changes are not all recorded, or the record can be edited';
  end if;
  -- A future start changes nobody's cohort yet.
  if ops.acquisition_cohort_at(now()) <> 'early_access' or ops.acquisition_cohort_at(now() + interval '10 days') <> 'pilot' then
    raise exception 'FAIL: pilot start: the cohort is not decided by the start';
  end if;
  raise notice 'PASS: pilot start: needs a label and a reason, is never in the past, can be moved or cleared before it is reached, and every change is recorded append-only';
end $$;

-- Members and the founder can't set or read it directly.
do $$
declare r jsonb;
begin
  r := pg_temp.call('e001', 'select to_jsonb(ops.set_pilot_start(''me'', now() + interval ''2 days'', ''x''))');
  if r ->> 'error' is null then raise exception 'FAIL: pilot start: a member could set it'; end if;
  r := pg_temp.call('f001', 'select to_jsonb(ops.set_pilot_start(''me'', now() + interval ''2 days'', ''x''))');
  if r ->> 'error' is null then raise exception 'FAIL: pilot start: the founder''s app session could set it (SQL Editor only)'; end if;
  r := pg_temp.call('e001', 'select public.app_founder_program()');
  if position('not_founder' in coalesce(r ->> 'error', '')) = 0 then raise exception 'FAIL: program report: a member could read it: %', r; end if;
  raise notice 'PASS: pilot start: only the owner sets it (SQL Editor); only the founder reads the program report';
end $$;

-- ---------------------------------------------------------------------------
-- 3. The pilot has started: cohorts and periods, and early access carries over
-- unchanged. Simulated in one transaction (rolled back): the start is put two
-- days in the past directly, as if it had been set earlier and reached.
begin;
create temporary table ac_before on commit drop as
select (select count(*) from social.posts where author_id = pg_temp.g('c001')) as posts,
       (select count(*) from social.follows where follower_id = pg_temp.g('e001')) as follows,
       (select coalesce(sum(points), 0) from sim.points_ledger where member_id in (pg_temp.g('e001'), pg_temp.g('c001'))) as points,
       (select string_agg(user_id || ':' || cohort || ':' || status || ':' || acquisition_cohort, ',' order by user_id) from ops.member_access) as members;

-- Early-access activity (before the start) and pilot activity (after it).
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.g('9001'), pg_temp.g('c001'), 'An early access post', now() - interval '5 days'),
  (pg_temp.g('9002'), pg_temp.g('c001'), 'A pilot post', now() - interval '1 day');
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.g('e001'), pg_temp.g('c001'), now() - interval '6 days');
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.g('e001'), pg_temp.g('9001'), now() - interval '4 days');

update ops.pilot_baseline set starts_at = now() - interval '2 days' where id;

do $$
begin
  if not pg_temp.refused('select ops.set_pilot_start(''founder'', now() + interval ''1 day'', ''move it'')', 'pilot_already_started')
     or not pg_temp.refused('select ops.set_pilot_start(''founder'', null, ''clear it'')', 'pilot_already_started') then
    raise exception 'FAIL: pilot start: it could be moved or cleared after the pilot started';
  end if;
  raise notice 'PASS: pilot start: fixed once the pilot has started';
end $$;

-- Earlier tests' activity also falls in the last two days, so the pilot
-- figures are compared before and after this test's pilot activity.
create temporary table ac_r0 on commit drop as select pg_temp.call('f001', 'select public.app_founder_program()') as r;

-- A member joining now is a pilot member; early-access members stay early access.
select ops.grant_member_access(pg_temp.g('b001'), 'fan', 'ac-test');
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.g('b001'), pg_temp.g('c001'), now() - interval '1 hour');
insert into social.saves (member_id, post_id, saved_at) values
  (pg_temp.g('b001'), pg_temp.g('9002'), now() - interval '30 minutes'),
  (pg_temp.g('e001'), pg_temp.g('9002'), now() - interval '20 minutes');

do $$
declare
  r jsonb := pg_temp.call('f001', 'select public.app_founder_program()');
  ea jsonb := r -> 'periods' -> 'early_access';
  pi jsonb := r -> 'periods' -> 'pilot';
  r0 jsonb := (select x.r from ac_r0 x);
  p0 jsonb := r0 -> 'periods' -> 'pilot';
  b record;
begin
  select * into b from ac_before;
  if r ->> 'error' is not null then raise exception 'FAIL: program report: %', r ->> 'error'; end if;
  if (select acquisition_cohort from ops.member_access where user_id = pg_temp.g('b001')) <> 'pilot'
     or (select acquisition_cohort from ops.member_access where user_id = pg_temp.g('e001')) <> 'early_access'
     or r ->> 'joining_now' <> 'pilot' or (r ->> 'pilot_started')::boolean is not true then
    raise exception 'FAIL: acquisition cohort: after the start a new member is not pilot, or an early-access member changed: %', r;
  end if;
  -- Members by cohort (testers and the founder excluded).
  if (r -> 'cohorts' -> 'pilot' ->> 'active_members')::int < 1
     or (r -> 'cohorts' -> 'early_access' ->> 'active_members')::int < 2
     or exists (select 1 from ops.member_access a where a.user_id = pg_temp.g('7001') and a.acquisition_cohort = 'pilot') then
    raise exception 'FAIL: program report: members by cohort are wrong: %', r -> 'cohorts';
  end if;
  -- Early access activity stays in the early access period; pilot figures count only from the start.
  if (pi ->> 'from')::timestamptz <> now() - interval '2 days' or (ea ->> 'to')::timestamptz <> now() - interval '2 days' then
    raise exception 'FAIL: program report: the periods don''t meet at the pilot start: %', r -> 'periods';
  end if;
  if (pi -> 'connections' ->> 'total')::int - (p0 -> 'connections' ->> 'total')::int <> 2
     or (pi -> 'connections' ->> 'early_access_consumers')::int - (p0 -> 'connections' ->> 'early_access_consumers')::int <> 1
     or (pi -> 'connections' ->> 'pilot_consumers')::int - (p0 -> 'connections' ->> 'pilot_consumers')::int <> 1
     or (pi ->> 'posts')::int < 1 or (r0 -> 'cohorts' -> 'pilot' ->> 'active_members')::int <> 0 then
    raise exception 'FAIL: program report: the pilot period is wrong: % then %', p0, pi;
  end if;
  if (ea -> 'connections' ->> 'early_access_consumers')::int < 1 or (ea -> 'connections' ->> 'pilot_consumers')::int <> 0
     or (select count(*) from social.posts s where s.id = pg_temp.g('9001')) <> 1 then
    raise exception 'FAIL: program report: early access activity is not visible in its own period: %', ea;
  end if;
  if jsonb_array_length(r -> 'pilot_weeks') < 1
     or (r -> 'pilot_weeks' -> 0 ->> 'from')::timestamptz < now() - interval '2 days'
     or (select sum((w ->> 'connections')::int) from jsonb_array_elements(r -> 'pilot_weeks') w)
        - (select coalesce(sum((w ->> 'connections')::int), 0) from jsonb_array_elements(r0 -> 'pilot_weeks') w) <> 2 then
    raise exception 'FAIL: program report: the pilot weeks include activity before the start: %', r -> 'pilot_weeks';
  end if;
  -- Carried over unchanged: the early-access members' content, follows, points and memberships.
  if (select count(*) from social.posts where author_id = pg_temp.g('c001')) <> b.posts + 2
     or (select count(*) from social.follows where follower_id = pg_temp.g('e001')) <> b.follows + 1
     or (select coalesce(sum(points), 0) from sim.points_ledger where member_id in (pg_temp.g('e001'), pg_temp.g('c001'))) < b.points
     or (select string_agg(user_id || ':' || cohort || ':' || status || ':' || acquisition_cohort, ',' order by user_id)
         from ops.member_access where user_id <> pg_temp.g('b001')) <> b.members then
    raise exception 'FAIL: acquisition cohort: reaching the pilot start changed an early-access member''s data';
  end if;
  raise notice 'PASS: program report: after the start, new members are pilot and early-access members stay early access with everything they had; pilot figures and weeks count only activity from the start, split by the consumer''s cohort; early access activity stays visible in its own period';
end $$;
rollback;

do $$
begin
  if exists (select 1 from ops.member_access where user_id = pg_temp.g('b001')) or (select starts_at from ops.pilot_baseline where id) <> (select after_starts_at from ops.pilot_baseline_events order by id desc limit 1) then
    raise exception 'FAIL: acquisition cohort: the simulated pilot was not rolled back';
  end if;
  -- Leave no pilot start behind for later tests.
  update ops.pilot_baseline set starts_at = null where id;
  raise notice 'PASS: acquisition cohort: the simulated pilot left nothing behind';
end $$;

-- Before any start, the report has no pilot period.
do $$
declare r jsonb := pg_temp.call('f001', 'select public.app_founder_program()');
begin
  if r ->> 'error' is not null or r -> 'periods' -> 'pilot' <> 'null'::jsonb or jsonb_array_length(r -> 'pilot_weeks') <> 0
     or r ->> 'joining_now' <> 'early_access' or (r ->> 'pilot_started')::boolean then
    raise exception 'FAIL: program report: before the start there should be no pilot period: %', r;
  end if;
  raise notice 'PASS: program report: before the pilot start everything is early access and there is no pilot period';
end $$;
