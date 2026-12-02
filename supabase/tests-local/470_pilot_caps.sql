-- TEST ONLY (throwaway databases). SP-UX-002 migration M5 (20261231800000),
-- the pilot cap configuration: the two cap settings and their audited switch,
-- the pause first, each cap following only its own setting in all four
-- combinations, the would-be points of an exclusion, the member reads, the
-- founder's observation (shadow caps replayed exactly, the per-creator limit,
-- engagement against issuance, and the other reads; never an action), the
-- audited rule version setter, and the repost reversal on undo: inert under
-- gam2-v1 (exactly as before), and with a test-only version row inside a
-- rolled-back transaction, both flag states.
--
--   F ...f001 founder   C c001, D d001, E e001 creators   T 7001 tester
--   B b001 enforce baseline   A a001 aggregate observed, creator enforced   G 9001 both observed
--   K a10n, P a20n, I a30n the count, per-creator and 200 checks in combination n (1..4)
--   R r... members who repost (0e01, 0e02, 0e03)
\set ON_ERROR_STOP on

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b470000' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
-- Posts: C 1-40, D 41-80, E 81-120.
create function pg_temp.x(i integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b4701' || lpad(to_hex(i), 6, '0'))::uuid $$;
grant execute on function pg_temp.x(integer) to authenticated, anon;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
-- Runs q as member n; a jsonb result, or {"error": ...}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"' || pg_temp.g(n) || '","role":"authenticated"}', true);
  set local role authenticated;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
-- An award as the capture triggers make it: member, action, a key of its own, the post's author, the post.
create function pg_temp.aw(m text, a text, p integer) returns void language sql as $$
  select sim.award(pg_temp.g(m), a, 'mfive:' || m || ':' || a || ':' || p, (select s.author_id from social.posts s where s.id = pg_temp.x(p)), pg_temp.x(p));
$$;
create function pg_temp.aged_clique(fan text, creator text) returns void language sql as $$
  insert into social.follows (follower_id, creator_id) values (pg_temp.g(fan), pg_temp.g(creator)) on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.g(fan), pg_temp.g(creator), now() - interval '25 hours');
$$;
create function pg_temp.ledger(m text) returns text language sql as $$
  select coalesce(string_agg(action || ':' || points || case when clique then 'c' else '' end, ',' order by id), '')
  from sim.points_ledger where member_id = pg_temp.g(m) $$;
create function pg_temp.cp(m text) returns bigint language sql as $$
  select coalesce(sum(points), 0) from sim.points_ledger where member_id = pg_temp.g(m) and reverses is null $$;
create function pg_temp.unrew(m text) returns text language sql as $$
  select coalesce(string_agg(action || ':' || reason || ':' || coalesce(points::text, '-'), ',' order by created_at, ctid), '')
  from sim.unrewarded where member_id = pg_temp.g(m) $$;
create function pg_temp.set(k text, v boolean) returns void language sql as $$
  select ops.set_economy_setting('mfive-test', k, v, 'M5 test: ' || k || ' ' || v);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.g(n), 'mfive-' || n || '@example.test', now(), '{}'
from unnest(array['f001', 'c001', 'd001', 'e001', '7001', 'b001', 'a001', '9001', 'a101', 'a102', 'a103', 'a104', 'a201', 'a202', 'a203', 'a204',
                  'a301', 'a302', 'a303', 'a304', '0e01', '0e02', '0e03']) n;
reset role;
update public.profiles p set username = 'mfive_' || n, display_name = 'Mfive ' || n
from unnest(array['f001', 'c001', 'd001', 'e001', '7001', 'b001', 'a001', '9001', 'a101', 'a102', 'a103', 'a104', 'a201', 'a202', 'a203', 'a204',
                  'a301', 'a302', 'a303', 'a304', '0e01', '0e02', '0e03']) n
where p.id = pg_temp.g(n);
update ops.member_launch_settings set founder_user_id = pg_temp.g('f001') where id;
select ops.grant_member_access(pg_temp.g('f001'), 'founder', 'mfive-test');
select ops.grant_member_access(pg_temp.g('7001'), 'tester', 'mfive-test');
select ops.grant_member_access(pg_temp.g(n), 'fan', 'mfive-test')
from unnest(array['c001', 'd001', 'e001', 'b001', 'a001', '9001', 'a101', 'a102', 'a103', 'a104', 'a201', 'a202', 'a203', 'a204',
                  'a301', 'a302', 'a303', 'a304', '0e01', '0e02', '0e03']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.g(n), 'adult-v1', 'test'
from unnest(array['f001', 'c001', 'd001', 'e001', '7001', 'b001', 'a001', '9001', 'a101', 'a102', 'a103', 'a104', 'a201', 'a202', 'a203', 'a204',
                  'a301', 'a302', 'a303', 'a304', '0e01', '0e02', '0e03']) n
on conflict do nothing;
insert into social.posts (id, author_id, body)
select pg_temp.x(i), pg_temp.g(case when i <= 40 then 'c001' when i <= 80 then 'd001' else 'e001' end), 'Mfive post ' || i
from generate_series(1, 120) i;
select pg_temp.aged_clique(f, c)
from unnest(array['a001', '9001', 'a201', 'a202', 'a203', 'a204', 'a301', 'a302', 'a303', 'a304']) f
cross join unnest(array['c001', 'd001', 'e001']) c;
select pg_temp.aged_clique('b001', c) from unnest(array['d001', 'e001']) c;

-- ---------------------------------------------------------------------------
-- 1. The settings: both enforce by default; changed only through ops.set_economy_setting, with an actor and a reason.
do $$
begin
  if (select row(aggregate_caps_enforced, creator_cap_enforced, rule_version, paused) from sim.reward_settings where id)
     is distinct from row(true, true, 'gam2-v1'::text, false) then
    raise exception 'FAIL: M5 settings: not both enforced on gam2-v1 by default: %', (select row(aggregate_caps_enforced, creator_cap_enforced, rule_version, paused) from sim.reward_settings where id);
  end if;
  if exists (select 1 from sim.connection_rules where repost_undo_reverses) then
    raise exception 'FAIL: M5 settings: a rule version reverses reposts on undo after the migration';
  end if;
  if exists (select 1 from sim.economy_events where setting in ('aggregate_caps_enforced', 'creator_cap_enforced'))
     or exists (select 1 from sim.rule_version_events) then
    raise exception 'FAIL: M5 settings: the migration recorded a change';
  end if;
  if pg_temp.err('update sim.reward_settings set aggregate_caps_enforced = false where id') !~ 'cap_mode_changed_outside_set_economy_setting'
     or pg_temp.err('update sim.reward_settings set creator_cap_enforced = false where id') !~ 'cap_mode_changed_outside_set_economy_setting' then
    raise exception 'FAIL: M5 settings: a cap mode can be changed directly';
  end if;
  if pg_temp.err($q$select ops.set_economy_setting('mfive-test', 'aggregate_caps_enforced', false, 'no')$q$) !~ 'reason_required'
     or pg_temp.err($q$select ops.set_economy_setting('Bad Actor', 'aggregate_caps_enforced', false, 'a reason')$q$) !~ 'actor_required'
     or pg_temp.err($q$select ops.set_economy_setting('mfive-test', 'aggregate_caps', false, 'a reason')$q$) !~ 'invalid_request'
     or pg_temp.err($q$select ops.set_economy_setting('mfive-test', 'creator_cap_enforced', null, 'a reason')$q$) !~ 'invalid_request'
     or pg_temp.err($q$insert into sim.economy_events (setting, value, actor, reason) values ('daily_cap_enforced', false, 'x1', 'a reason')$q$) !~ 'economy_events_setting_check' then
    raise exception 'FAIL: M5 settings: ops.set_economy_setting accepts a change without actor, reason or a known setting';
  end if;
  if (pg_temp.call('b001', $q$select to_jsonb(ops.set_economy_setting('mfive-test', 'aggregate_caps_enforced', false, 'a member'))$q$) ->> 'error') !~ 'permission denied' then
    raise exception 'FAIL: M5 settings: a member can call ops.set_economy_setting';
  end if;
  if exists (select 1 from sim.reward_settings where id and not (aggregate_caps_enforced and creator_cap_enforced)) then
    raise exception 'FAIL: M5 settings: a refused change changed a setting';
  end if;
  raise notice 'PASS: M5 settings: both caps enforced by default on gam2-v1, no rule version reverses reposts; a cap mode changes only through ops.set_economy_setting (actor, reason, known setting), never directly or by a member';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Enforced (the default), exactly as before: the per-action count, the 200 and the per-creator limit, now
--    with the would-be points on a 200 or per-creator exclusion.
do $$
begin
  -- B: 6 general saves of C (the 6th is over the count), 4 Clique comments and 2 Clique reposts of D (the second
  -- repost crosses 100 from D), 5 Clique videos and a Clique repost of E (195 CP).
  perform pg_temp.aw('b001', 'save', p) from generate_series(1, 6) p;
  perform pg_temp.aw('b001', 'meaningful_comment', p) from generate_series(41, 44) p;
  perform pg_temp.aw('b001', 'repost', p) from generate_series(45, 46) p;
  perform pg_temp.aw('b001', 'video_completion', p) from generate_series(81, 85) p;
  perform pg_temp.aw('b001', 'repost', 86);
  if pg_temp.ledger('b001') <> 'save:2,save:2,save:2,save:2,save:2,meaningful_comment:15c,meaningful_comment:15c,meaningful_comment:15c,meaningful_comment:15c,repost:25c,'
                                || 'video_completion:15c,video_completion:15c,video_completion:15c,video_completion:15c,video_completion:15c,repost:25c' then
    raise exception 'FAIL: M5 enforced: B''s awards are %', pg_temp.ledger('b001');
  end if;
  if pg_temp.unrew('b001') <> 'save:daily_limit:-,repost:creator_daily_limit:25' then
    raise exception 'FAIL: M5 enforced: B''s exclusions are %', pg_temp.unrew('b001');
  end if;
  -- Total so far 10 + 60 + 25 + 75 + 25 = 195; one more Clique repost of E: 220 crosses the 200 (would have been 25).
  perform pg_temp.aw('b001', 'repost', 87);
  if pg_temp.unrew('b001') <> 'save:daily_limit:-,repost:creator_daily_limit:25,repost:daily_issuance_limit:25' or pg_temp.cp('b001') <> 195 then
    raise exception 'FAIL: M5 enforced: the 200 did not exclude with the would-be points: % (% CP)', pg_temp.unrew('b001'), pg_temp.cp('b001');
  end if;
  raise notice 'PASS: M5 enforced (default): the 6th save is refused (daily_limit, no points: decided before Clique), 101+ CP from one creator is refused (creator_daily_limit, 25 recorded), 201+ CP a day is refused (daily_issuance_limit, 25 recorded)';
end $$;

-- ---------------------------------------------------------------------------
-- 3. The four combinations: each check follows only its own setting, and the member reads report exactly the observed limits as null.
--    K: 6 general saves of C (the count). P: 5 Clique comments and 2 Clique videos of D (105 from D: the per-creator limit).
--    I: 3 Clique reposts of C, 5 Clique videos of D, 3 Clique comments and 1 Clique save of E (205: the 200, no count or creator crossing).
create function pg_temp.combo(n integer, agg boolean, cre boolean) returns void language plpgsql as $$
declare
  k text := 'a10' || n;
  p text := 'a20' || n;
  i text := 'a30' || n;
  r jsonb;
begin
  if (select row(aggregate_caps_enforced, creator_cap_enforced) from sim.reward_settings where id) is distinct from row(agg, cre) then
    raise exception 'FAIL: M5 combination %: the settings are not (%, %)', n, agg, cre;
  end if;
  perform pg_temp.aw(k, 'save', x) from generate_series(1, 6) x;
  perform pg_temp.aw(p, 'meaningful_comment', x) from generate_series(41, 45) x;
  perform pg_temp.aw(p, 'video_completion', x) from generate_series(46, 47) x;
  perform pg_temp.aw(i, 'repost', x) from generate_series(1, 3) x;
  perform pg_temp.aw(i, 'video_completion', x) from generate_series(48, 52) x;
  perform pg_temp.aw(i, 'meaningful_comment', x) from generate_series(81, 83) x;
  perform pg_temp.aw(i, 'save', 84);
  if (select count(*) from sim.points_ledger where member_id = pg_temp.g(k)) <> (case when agg then 5 else 6 end)
     or pg_temp.unrew(k) <> (case when agg then 'save:daily_limit:-' else '' end) then
    raise exception 'FAIL: M5 combination % (aggregate %, creator %): the count gave % and %', n, agg, cre, pg_temp.ledger(k), pg_temp.unrew(k);
  end if;
  if pg_temp.cp(p) <> (case when cre then 90 else 105 end)
     or pg_temp.unrew(p) <> (case when cre then 'video_completion:creator_daily_limit:15' else '' end) then
    raise exception 'FAIL: M5 combination % (aggregate %, creator %): the per-creator limit gave % CP and %', n, agg, cre, pg_temp.cp(p), pg_temp.unrew(p);
  end if;
  if pg_temp.cp(i) <> (case when agg then 195 else 205 end)
     or pg_temp.unrew(i) <> (case when agg then 'save:daily_issuance_limit:10' else '' end) then
    raise exception 'FAIL: M5 combination % (aggregate %, creator %): the 200 gave % CP and %', n, agg, cre, pg_temp.cp(i), pg_temp.unrew(i);
  end if;
  -- The member reads (as I, who has used some of everything today).
  r := pg_temp.call(i, 'select public.app_connection_progress()');
  if (r -> 'daily_limit') is distinct from (case when agg then '200'::jsonb else 'null'::jsonb end) or (r ->> 'today')::integer <> pg_temp.cp(i) then
    raise exception 'FAIL: M5 combination %: app_connection_progress daily_limit %, today %', n, r -> 'daily_limit', r -> 'today';
  end if;
  r := pg_temp.call(i, 'select public.app_points_schedule()');
  if (select x -> 'daily_limit' from jsonb_array_elements(r) x where x ->> 'action' = 'save') is distinct from (case when agg then '5'::jsonb else 'null'::jsonb end)
     or (select x -> 'daily_limit' from jsonb_array_elements(r) x where x ->> 'action' = 'qualified_referral') is distinct from '2'::jsonb then
    raise exception 'FAIL: M5 combination %: app_points_schedule %', n, r;
  end if;
  r := pg_temp.call(i, 'select public.app_boost_overview()');
  if (r -> 'daily_issuance') is distinct from (case when agg then jsonb_build_object('limit', 200, 'used_today', pg_temp.cp(i), 'left_today', 200 - pg_temp.cp(i)) else 'null'::jsonb end)
     or (select row(x -> 'daily_limit', x -> 'used_today', x -> 'left_today') from jsonb_array_elements(r -> 'actions') x where x ->> 'action' = 'save')
        is distinct from (case when agg then row('5'::jsonb, '0'::jsonb, '5'::jsonb) else row('null'::jsonb, 'null'::jsonb, 'null'::jsonb) end)
     or (select x -> 'daily_limit' from jsonb_array_elements(r -> 'actions') x where x ->> 'action' = 'qualified_referral') is distinct from '2'::jsonb
     or (r -> 'creator_daily_limit') is distinct from (case when cre then '100'::jsonb else 'null'::jsonb end)
     or (r -> 'clique' ->> 'multiplier')::integer <> 5 then
    raise exception 'FAIL: M5 combination %: app_boost_overview daily_issuance %, creator_daily_limit %, actions %', n, r -> 'daily_issuance', r -> 'creator_daily_limit', r -> 'actions';
  end if;
  raise notice 'PASS: M5 combination % (aggregate caps %, per-creator cap %): the per-action count and the 200 follow only the aggregate setting, the 100 per creator only its own; the member reads report exactly the observed limits as null (referral counts kept)',
    n, case when agg then 'enforced' else 'observed' end, case when cre then 'enforced' else 'observed' end;
end $$;
select pg_temp.combo(1, true, true);
select pg_temp.set('aggregate_caps_enforced', false);
select pg_temp.combo(2, false, true);

-- ---------------------------------------------------------------------------
-- 4. Criterion 1 (amended): aggregate observed, creator enforced. A's scripted day: the 6th save and 250 CP are recorded;
--    a 101st CP from one creator still gives creator_daily_limit (with its points). The tester does the same; never reported.
do $$
begin
  perform pg_temp.aw(m, 'save', p) from unnest(array['a001', '7001']) m, generate_series(1, 6) p;      -- 1-6
  perform pg_temp.aw(m, 'meaningful_comment', p) from unnest(array['a001', '7001']) m, generate_series(7, 10) p; -- 7-10
  perform pg_temp.aw('a001', 'repost', p) from generate_series(41, 43) p;   -- 11-13
  perform pg_temp.aw('a001', 'video_completion', 44);                      -- 14
  perform pg_temp.aw('a001', 'video_completion', p) from generate_series(81, 82) p; -- 15-16
  perform pg_temp.aw('a001', 'meaningful_comment', 83);                    -- 17
  perform pg_temp.aw('a001', 'repost', 84);                                -- 18
  if pg_temp.ledger('a001') <> 'save:10c,save:10c,save:10c,save:10c,save:10c,save:10c,meaningful_comment:15c,meaningful_comment:15c,'
                                || 'repost:25c,repost:25c,repost:25c,video_completion:15c,video_completion:15c,video_completion:15c,meaningful_comment:15c,repost:25c'
     or pg_temp.cp('a001') <> 250 then
    raise exception 'FAIL: M5 criterion 1: A''s awards are % (% CP)', pg_temp.ledger('a001'), pg_temp.cp('a001');
  end if;
  if pg_temp.unrew('a001') <> 'meaningful_comment:creator_daily_limit:15,meaningful_comment:creator_daily_limit:15' then
    raise exception 'FAIL: M5 criterion 1: A''s exclusions are %', pg_temp.unrew('a001');
  end if;
  raise notice 'PASS: M5 criterion 1 (aggregate observed, creator enforced): a 6th save, a 4th repost and 250 CP in one day are all awarded with no daily_limit or daily_issuance_limit row; crossing 100 CP from one creator still gives creator_daily_limit, its would-be 15 CP recorded';
end $$;

select pg_temp.set('creator_cap_enforced', false);
select pg_temp.combo(3, false, false);
-- G's scripted day, both observed: every award is written; the replay must find exactly what the award function would have excluded.
do $$
begin
  perform pg_temp.aw('9001', 'save', p) from generate_series(1, 6) p;                -- 1-6 (6: per-action count)
  perform pg_temp.aw('9001', 'meaningful_comment', p) from generate_series(7, 10) p; -- 7-10 (10: 110 from C)
  perform pg_temp.aw('9001', 'repost', p) from generate_series(41, 43) p;           -- 11-13
  perform pg_temp.aw('9001', 'video_completion', 44);                              -- 14
  perform pg_temp.aw('9001', 'video_completion', p) from generate_series(81, 82) p; -- 15-16 (16: 215 a day)
  perform pg_temp.aw('9001', 'meaningful_comment', 83);                            -- 17 (215 a day)
  if (select count(*) from sim.points_ledger where member_id = pg_temp.g('9001')) <> 17 or pg_temp.cp('9001') <> 255 or pg_temp.unrew('9001') <> '' then
    raise exception 'FAIL: M5 both observed: G''s day is % (% CP), exclusions %', pg_temp.ledger('9001'), pg_temp.cp('9001'), pg_temp.unrew('9001');
  end if;
  raise notice 'PASS: M5 both observed: all 17 of G''s awards (255 CP, 110 CP from one creator) are written and nothing is excluded';
end $$;
select pg_temp.set('aggregate_caps_enforced', true);
select pg_temp.combo(4, true, false);
select pg_temp.set('creator_cap_enforced', true);

do $$
begin
  if (select string_agg(setting || '=' || value || ':' || actor, ',' order by id) from sim.economy_events where setting in ('aggregate_caps_enforced', 'creator_cap_enforced'))
     <> 'aggregate_caps_enforced=false:mfive-test,creator_cap_enforced=false:mfive-test,aggregate_caps_enforced=true:mfive-test,creator_cap_enforced=true:mfive-test'
     or exists (select 1 from sim.economy_events where setting in ('aggregate_caps_enforced', 'creator_cap_enforced') and reason !~ '^M5 test: ')
     or (select updated_by from sim.reward_settings where id) <> 'owner:mfive-test' then
    raise exception 'FAIL: M5 criterion 7: the switches are not each recorded with actor and reason';
  end if;
  -- Reinstated going forward only: earlier awards are unchanged, and the next save over the count is refused.
  if pg_temp.cp('9001') <> 255 or pg_temp.cp('a001') <> 250 then
    raise exception 'FAIL: M5 criterion 7: reinstating changed earlier awards';
  end if;
  perform pg_temp.aw('9001', 'save', 11);
  if pg_temp.unrew('9001') <> 'save:daily_limit:-' then
    raise exception 'FAIL: M5 criterion 7: after reinstating, G''s 7th save gave %', pg_temp.unrew('9001');
  end if;
  raise notice 'PASS: M5 criterion 7: each switch is recorded in sim.economy_events with actor and reason; reinstating applies going forward only (earlier awards unchanged, the next save over the count is refused)';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Criterion 11: paused first. While paused nothing is written at all, in any mode, including policies_not_accepted.
begin;
select pg_temp.call('f001', 'select to_jsonb(public.app_founder_set_rewards(true))');
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'mfive test: required');
select pg_temp.set('aggregate_caps_enforced', false);
do $$
declare
  l bigint := (select count(*) from sim.points_ledger);
  u bigint := (select count(*) from sim.unrewarded);
begin
  if not ops.policies_outstanding(pg_temp.g('a101')) or not (select paused from sim.reward_settings where id) then
    raise exception 'FAIL: M5 paused: setup';
  end if;
  perform pg_temp.aw('a101', 'save', 30);
  perform pg_temp.aw('a102', 'repost', 31);
  if (select count(*) from sim.points_ledger) <> l or (select count(*) from sim.unrewarded) <> u then
    raise exception 'FAIL: M5 paused: a row was written while rewards are paused';
  end if;
  perform set_config('mfive.ledger', l::text, true);
end $$;
-- Unpaused (directly: the founder has not accepted the new versions either, so the app would refuse them now).
update sim.reward_settings set paused = false where id;
do $$
begin
  perform pg_temp.aw('a101', 'save', 30);
  if pg_temp.unrew('a101') !~ 'save:policies_not_accepted:-$' then
    raise exception 'FAIL: M5 paused: unpaused, an outstanding acceptance is not recorded: %', pg_temp.unrew('a101');
  end if;
  raise notice 'PASS: M5 criterion 11: while rewards are paused (aggregate caps observed) no ledger or unrewarded row is written, not even policies_not_accepted; unpaused, the acceptance check records it as before';
end $$;
rollback;

-- ---------------------------------------------------------------------------
-- 6. The founder's observation: shadow caps exact, the per-creator limit's count and value, engagement measured apart, no action.
do $$
declare
  r jsonb;
  d jsonb;
  w text := format('%L::timestamptz, %L::timestamptz', now() - interval '2 days', now() + interval '1 hour');
  before text := (select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.unrewarded), (select count(*) from sim.integrity_flags),
                                   (select count(*) from sim.award_holds), (select count(*) from sim.economy_events),
                                   (select row(paused, aggregate_caps_enforced, creator_cap_enforced, rule_version)::text from sim.reward_settings where id)));
  f text;
begin
  -- Founder only.
  foreach f in array array['app_founder_pilot_caps', 'app_founder_creator_cap', 'app_founder_pilot_concentration', 'app_founder_time_to_qualify',
                           'app_founder_engagement_vs_issuance', 'app_founder_cohort_trends', 'app_founder_pilot_patterns', 'app_founder_pilot_operations'] loop
    if (pg_temp.call('b001', format('select public.%s()', f)) ->> 'error') is null then
      raise exception 'FAIL: M5 founder reads: a member can call %', f;
    end if;
    r := pg_temp.call('f001', format('select public.%s(%s)', f, w));
    if r ? 'error' or not (r ? 'generated_at' and r ? 'mode_periods' and r ? 'modes') or r ->> 'window' <> 'given' then
      raise exception 'FAIL: M5 founder reads: % gave %', f, left(r::text, 500);
    end if;
    -- The default window (no pilot start reached: the last 28 days).
    r := pg_temp.call('f001', format('select public.%s()', f));
    if r ? 'error' then
      raise exception 'FAIL: M5 founder reads: % with the default window gave %', f, r;
    end if;
  end loop;
  if (pg_temp.call('f001', format('select public.app_founder_pilot_caps(%L, %L)', now(), now() - interval '1 day')) ->> 'error') !~ 'invalid_request' then
    raise exception 'FAIL: M5 founder reads: an inverted window is accepted';
  end if;

  -- Criterion 4: the replay in the award function's order, against the hand replay of G's and A's days.
  if (select string_agg(coalesce(s.would_exclude, '-'), ',' order by s.award_id) from sim.pilot_shadow(now() - interval '1 day', now() + interval '1 hour') s where s.member_id = pg_temp.g('9001'))
     <> '-,-,-,-,-,daily_limit,-,-,-,creator_daily_limit,-,-,-,-,-,daily_issuance_limit,daily_issuance_limit' then
    raise exception 'FAIL: M5 replay: G''s day replays as %',
      (select string_agg(coalesce(s.would_exclude, '-'), ',' order by s.award_id) from sim.pilot_shadow(now() - interval '1 day', now() + interval '1 hour') s where s.member_id = pg_temp.g('9001'));
  end if;
  if (select string_agg(coalesce(s.would_exclude, '-'), ',' order by s.award_id) from sim.pilot_shadow(now() - interval '1 day', now() + interval '1 hour') s where s.member_id = pg_temp.g('a001'))
     <> '-,-,-,-,-,daily_limit,-,-,-,-,-,-,-,-,daily_issuance_limit,daily_limit' then
    raise exception 'FAIL: M5 replay: A''s day replays as %',
      (select string_agg(coalesce(s.would_exclude, '-'), ',' order by s.award_id) from sim.pilot_shadow(now() - interval '1 day', now() + interval '1 hour') s where s.member_id = pg_temp.g('a001'));
  end if;
  r := pg_temp.call('f001', format('select public.app_founder_pilot_caps(%s)', w));
  d := (select x from jsonb_array_elements(r -> 'member_days') x where x ->> 'username' = 'mfive_9001');
  if d is null or (d ->> 'issued_cp')::integer <> 255 or (d ->> 'awards')::integer <> 17 or (d ->> 'would_be_excluded_cp')::integer <> 55
     or (d ->> 'would_be_excluded')::integer <> 4 or d -> 'caps' <> '["creator_daily_limit", "daily_issuance_limit", "daily_limit"]'::jsonb
     or (d -> 'actions' ->> 'save')::integer <> 6 then
    raise exception 'FAIL: M5 criterion 4: G''s member-day is %', d;
  end if;
  -- A (creator enforced): only the observed caps are shadow exclusions (per-action 10 + 25, the 200 15); the creator ones were real.
  d := (select x from jsonb_array_elements(r -> 'member_days') x where x ->> 'username' = 'mfive_a001');
  if d is null or (d ->> 'issued_cp')::integer <> 250 or (d ->> 'would_be_excluded_cp')::integer <> 50 or (d ->> 'would_be_excluded')::integer <> 3
     or d -> 'caps' <> '["daily_issuance_limit", "daily_limit"]'::jsonb then
    raise exception 'FAIL: M5 criterion 4: A''s member-day is %', d;
  end if;
  -- K2 and K3 (aggregate observed): a 6th save each, 2 CP. Enforced periods are not shadow (K1, K4 were refused for real).
  if (select count(*) from jsonb_array_elements(r -> 'member_days') x where x ->> 'username' in ('mfive_a102', 'mfive_a103') and (x ->> 'would_be_excluded_cp')::integer = 2) <> 2
     or exists (select 1 from jsonb_array_elements(r -> 'member_days') x where x ->> 'username' in ('mfive_a101', 'mfive_a104', 'mfive_b001', 'mfive_7001')) then
    raise exception 'FAIL: M5 criterion 4: enforced periods or the tester appear as shadow exclusions: %', r -> 'member_days';
  end if;
  if (select sum(coalesce((x -> 'excluded_while_enforced' ->> 'creator_daily_limit')::integer, 0)) from jsonb_array_elements(r -> 'days') x)
     <> (select count(*) from sim.unrewarded u where u.reason = 'creator_daily_limit' and sim.pilot_counted(u.member_id)
           and u.created_at >= now() - interval '2 days') then
    raise exception 'FAIL: M5 criterion 4: the day totals are %', r -> 'days';
  end if;

  -- Criterion 9: each enforced creator exclusion has its points; app_founder_creator_cap matches those rows.
  r := pg_temp.call('f001', format('select public.app_founder_creator_cap(%s)', w));
  if (r -> 'enforced' ->> 'restricted')::integer <> (select count(*) from sim.unrewarded u where u.reason = 'creator_daily_limit' and sim.pilot_counted(u.member_id))
     or (r -> 'enforced' ->> 'restricted_cp')::integer <> (select sum(u.points) from sim.unrewarded u where u.reason = 'creator_daily_limit' and sim.pilot_counted(u.member_id))
     or (r -> 'enforced' ->> 'value_derived')::integer <> 0
     -- This test's members (other tests' members may appear too): B 25, P1 15, P2 15, A 15 + 15 enforced; G, P3, P4 15 each observed.
     or (select row(sum((x ->> 'restricted')::integer), sum((x ->> 'restricted_cp')::integer), sum((x ->> 'would_be_restricted')::integer), sum((x ->> 'would_be_restricted_cp')::integer))
         from jsonb_array_elements(r -> 'top_pairs') x where x ->> 'member' like 'mfive\_%') is distinct from row(5::bigint, 85::bigint, 3::bigint, 45::bigint)
     or (r -> 'observed' ->> 'would_be_restricted')::integer < 3
     or jsonb_array_length(r -> 'top_pairs') < 1
     or not ((r -> 'top_pairs' -> 0 -> 'context') ? 'reciprocity_back') then
    raise exception 'FAIL: M5 criterion 9: app_founder_creator_cap gave %', left(r::text, 1500);
  end if;
  -- An older row without a recorded value is derived from the rules and the Clique history (labelled).
  if sim.derived_award_points(pg_temp.g('b001'), pg_temp.g('d001'), 'repost', 'gam2-v1', now()) <> 25
     or sim.derived_award_points(pg_temp.g('a101'), pg_temp.g('d001'), 'repost', 'gam2-v1', now()) <> 5 then
    raise exception 'FAIL: M5 criterion 9: derived values are wrong';
  end if;

  -- Criterion 12: engagement is measured apart from issuance (the event stream counts what earned nothing).
  r := pg_temp.call('f001', format('select public.app_founder_engagement_vs_issuance(%s)', w));
  if r ? 'error' or jsonb_typeof(r -> 'rows') <> 'array' or jsonb_typeof(r -> 'days') <> 'array' then
    raise exception 'FAIL: M5 criterion 12: %', left(r::text, 500);
  end if;
  if (select count(*) from jsonb_array_elements(r -> 'rows') x where x ->> 'action' = 'save' and (x ->> 'awarded')::integer > 0) < 1
     or (select sum((x -> 'unrewarded' ->> 'daily_limit')::integer) from jsonb_array_elements(r -> 'rows') x) < 3 then
    raise exception 'FAIL: M5 criterion 12: awards and exclusions are not reported: %', left((r -> 'rows')::text, 1500);
  end if;

  -- Concentration: the top 10% share and Gini, labelled illustrative while the economy is off.
  r := pg_temp.call('f001', format('select public.app_founder_pilot_concentration(%s)', w));
  if (r -> 'all_cp' ->> 'members')::integer < 10 or (r -> 'all_cp' ->> 'gini')::numeric not between 0 and 1
     or (r -> 'all_cp' ->> 'top10_share_pct')::numeric not between 10 and 100 or r -> 'dilution' ->> 'label' !~ '^illustrative' then
    raise exception 'FAIL: M5 concentration: %', left(r::text, 800);
  end if;
  if sim.concentration(array[1, 1, 1, 1]::numeric[]) <> '{"gini": 0.000, "total": 4, "members": 4, "top10_share_pct": 25.0}'::jsonb
     or (sim.concentration(array[0, 0, 0, 10]::numeric[]) ->> 'members')::integer <> 1 then
    raise exception 'FAIL: M5 concentration: sim.concentration gave %', sim.concentration(array[1, 1, 1, 1]::numeric[]);
  end if;

  -- Criterion 13: nothing the founder reads acted on anything.
  if before <> (select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.unrewarded), (select count(*) from sim.integrity_flags),
                                   (select count(*) from sim.award_holds), (select count(*) from sim.economy_events),
                                   (select row(paused, aggregate_caps_enforced, creator_cap_enforced, rule_version)::text from sim.reward_settings where id))) then
    raise exception 'FAIL: M5 criterion 13: a founder read changed an award, a hold, a flag or a setting';
  end if;
  raise notice 'PASS: M5 founder reads: all eight founder-only; the replay matches the hand replay in the award function''s order (G: 4 would-be exclusions, 55 CP; A: 3, 50 CP; enforced periods and the tester left out); creator-cap count and value match the unrewarded rows (5, 85 CP) and the observed replay (3, 45 CP); engagement reported apart; concentration labelled illustrative; nothing written';
end $$;

-- ---------------------------------------------------------------------------
-- 7. The active rule version: an owner-only audited setter that refuses unknown versions.
do $$
begin
  if pg_temp.err($q$select ops.set_rule_version('mfive-test', 'gam2-v9', 'a reason')$q$) !~ 'unknown_rule_version'
     or pg_temp.err($q$select ops.set_rule_version('mfive-test', null, 'a reason')$q$) !~ 'unknown_rule_version'
     or pg_temp.err($q$select ops.set_rule_version('mfive-test', 'd6-v1', 'a reason')$q$) !~ 'unknown_rule_version'
     or pg_temp.err($q$select ops.set_rule_version('mfive-test', 'gam2-v1', 'a reason')$q$) !~ 'already_active'
     or pg_temp.err($q$select ops.set_rule_version('Mfive', 'gam2-v1', 'a reason')$q$) !~ 'actor_required'
     or pg_temp.err($q$select ops.set_rule_version('mfive-test', 'gam2-v1', ' ')$q$) !~ 'reason_required'
     or (pg_temp.call('f001', $q$select to_jsonb(ops.set_rule_version('mfive-test', 'gam2-v1', 'the founder in the app'))$q$) ->> 'error') !~ 'permission denied' then
    raise exception 'FAIL: M5 rule version: the setter accepts an unknown version, no actor or reason, or a call from the app';
  end if;
  if exists (select 1 from sim.rule_version_events) or (select rule_version from sim.reward_settings where id) <> 'gam2-v1' then
    raise exception 'FAIL: M5 rule version: a refused change changed something';
  end if;
  raise notice 'PASS: M5 rule version: ops.set_rule_version refuses an unknown or incomplete version, the active one, a missing actor or reason, and any call from the app';
end $$;

-- ---------------------------------------------------------------------------
-- 8. Repost undo under gam2-v1 (no flag): exactly as before. The award stays; reposting again never earns.
do $$
declare
  l text;
  s bigint;
begin
  perform pg_temp.call('0e01', format('select to_jsonb(public.app_repost(%L))', pg_temp.x(21)));
  l := pg_temp.ledger('0e01');
  s := sim.connection_score(pg_temp.g('0e01'));
  if l <> 'repost:5' or s <> 5 then
    raise exception 'FAIL: M5 gam2-v1 undo: the repost earned %', l;
  end if;
  perform pg_temp.call('0e01', format('select to_jsonb(public.app_unrepost(%L))', pg_temp.x(21)));
  if pg_temp.ledger('0e01') <> l or sim.connection_score(pg_temp.g('0e01')) <> s
     or exists (select 1 from social.reposts where reposter_id = pg_temp.g('0e01'))
     or (select string_agg(action, ',' order by id) from social.content_actions where member_id = pg_temp.g('0e01')) <> 'repost,unrepost'
     or (select string_agg(name, ',' order by name) from analytics.events where actor_id = pg_temp.g('0e01') and name like 'post_%repost%') <> 'post_reposted,post_unreposted'
     or sim.award_state((select id from sim.points_ledger where member_id = pg_temp.g('0e01'))) <> 'recognized' then
    raise exception 'FAIL: M5 gam2-v1 undo: undoing changed the award: % (score %)', pg_temp.ledger('0e01'), sim.connection_score(pg_temp.g('0e01'));
  end if;
  perform pg_temp.call('0e01', format('select to_jsonb(public.app_repost(%L))', pg_temp.x(21)));
  perform pg_temp.call('0e01', format('select to_jsonb(public.app_unrepost(%L))', pg_temp.x(21)));
  perform pg_temp.call('0e01', format('select to_jsonb(public.app_repost(%L))', pg_temp.x(21)));
  if pg_temp.ledger('0e01') <> 'repost:5' or sim.connection_score(pg_temp.g('0e01')) <> 5 then
    raise exception 'FAIL: M5 gam2-v1 undo: repost, undo, repost gave %', pg_temp.ledger('0e01');
  end if;
  raise notice 'PASS: M5 gam2-v1 (active): undoing a repost keeps its 5 CP exactly as before (no reversal, score unchanged, the undo recorded as an action and an event); reposting again never earns';
end $$;

-- ---------------------------------------------------------------------------
-- 9. Repost reversal with a version that has the flag (test-only rows, rolled back), and the transition rule.
create function pg_temp.test_version(v text, flag boolean) returns void language sql as $$
  insert into sim.point_rules select (jsonb_populate_record(null::sim.point_rules, to_jsonb(r) || jsonb_build_object('version', v))).* from sim.point_rules r where r.version = 'gam2-v1';
  insert into sim.connection_rules select (jsonb_populate_record(null::sim.connection_rules, to_jsonb(c) || jsonb_build_object('version', v, 'repost_undo_reverses', flag))).*
  from sim.connection_rules c where c.version = 'gam2-v1';
  insert into sim.connection_levels select (jsonb_populate_record(null::sim.connection_levels, to_jsonb(l) || jsonb_build_object('version', v))).* from sim.connection_levels l where l.version = 'gam2-v1';
$$;
create function pg_temp.repost(m text, p integer) returns void language sql as $$ select pg_temp.call(m, format('select to_jsonb(public.app_repost(%L))', pg_temp.x(p))) $$;
create function pg_temp.unrepost(m text, p integer) returns void language sql as $$ select pg_temp.call(m, format('select to_jsonb(public.app_unrepost(%L))', pg_temp.x(p))) $$;
create function pg_temp.award_of(m text, p integer) returns bigint language sql as $$
  select id from sim.points_ledger where source_key = 'repost:' || pg_temp.g(m) || ':' || pg_temp.x(p) and reverses is null $$;

begin;
select pg_temp.test_version('mfive-t1', true);
do $$
declare
  e text;
begin
  e := pg_temp.err($q$select ops.set_rule_version('mfive-test', 'mfive-t1', 'M5 test: a version that reverses reposts')$q$);
  if e is not null
     or (select rule_version from sim.reward_settings where id) <> 'mfive-t1'
     or (select row(before_version, after_version, actor, reason) from sim.rule_version_events)
        is distinct from row('gam2-v1'::text, 'mfive-t1'::text, 'mfive-test'::text, 'M5 test: a version that reverses reposts'::text) then
    raise exception 'FAIL: M5 rule version: the setter did not activate a complete version with its record (%)', e;
  end if;
  if pg_temp.err('delete from sim.rule_version_events') !~ 'append-only' or pg_temp.err('update sim.rule_version_events set reason = ''changed''') !~ 'append-only' then
    raise exception 'FAIL: M5 rule version: the history can be changed';
  end if;
  raise notice 'PASS: M5 rule version: a complete version becomes active, recorded with from, to, actor and reason';
end $$;
do $$
declare
  a bigint;
  s bigint;
begin
  -- The transition rule: R1's gam2-v1 award is never reversed, even when undone under the flagged version.
  perform pg_temp.unrepost('0e01', 21);
  if pg_temp.ledger('0e01') <> 'repost:5' then
    raise exception 'FAIL: M5 reversal: a gam2-v1 award was reversed after the switch: %', pg_temp.ledger('0e01');
  end if;
  -- Before settlement: reversed once, through sim.reverse, for the full amount; never twice; a redo never earns.
  s := sim.connection_score(pg_temp.g('0e01'));
  perform pg_temp.repost('0e01', 22);
  a := pg_temp.award_of('0e01', 22);
  if (select row(points, rule_version) from sim.points_ledger where id = a) is distinct from row(5, 'mfive-t1'::text) or sim.connection_score(pg_temp.g('0e01')) <> s + 5 then
    raise exception 'FAIL: M5 reversal: the repost under the flagged version earned %', pg_temp.ledger('0e01');
  end if;
  perform pg_temp.unrepost('0e01', 22);
  if (select string_agg(points || ':' || status || ':' || source_key, ',') from sim.points_ledger where reverses = a) <> '-5:reversal:repost-undone:' || a
     or sim.award_state(a) <> 'reversal' or sim.connection_score(pg_temp.g('0e01')) <> s
     or exists (select 1 from social.reposts where reposter_id = pg_temp.g('0e01') and post_id = pg_temp.x(22))
     or not exists (select 1 from social.repost_firsts where reposter_id = pg_temp.g('0e01') and post_id = pg_temp.x(22)) then
    raise exception 'FAIL: M5 reversal: undoing before settlement gave % (score %, was %)', pg_temp.ledger('0e01'), sim.connection_score(pg_temp.g('0e01')), s;
  end if;
  perform pg_temp.repost('0e01', 22);
  perform pg_temp.unrepost('0e01', 22);
  perform sim.reverse_repost(pg_temp.g('0e01'), pg_temp.x(22));
  if (select count(*) from sim.points_ledger where member_id = pg_temp.g('0e01') and post_id = pg_temp.x(22)) <> 2 then
    raise exception 'FAIL: M5 reversal: redo and a second undo gave %', pg_temp.ledger('0e01');
  end if;
  -- The Clique amount (x5) is reversed in full.
  insert into social.follows (follower_id, creator_id) values (pg_temp.g('0e01'), pg_temp.g('d001')) on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.g('0e01'), pg_temp.g('d001'), now() - interval '25 hours');
  perform pg_temp.repost('0e01', 51);
  a := pg_temp.award_of('0e01', 51);
  perform pg_temp.unrepost('0e01', 51);
  if (select points from sim.points_ledger where id = a) <> 25 or (select points from sim.points_ledger where reverses = a) <> -25 then
    raise exception 'FAIL: M5 reversal: the Clique award was not reversed in full: %', pg_temp.ledger('0e01');
  end if;
  -- The reversed awards keep counting toward the day's limit: 3 reposts today (21 under gam2-v1, 22 and 51 reversed), so a 4th earns nothing.
  perform pg_temp.repost('0e01', 23);
  if pg_temp.award_of('0e01', 23) is not null
     or not exists (select 1 from sim.unrewarded where member_id = pg_temp.g('0e01') and post_id = pg_temp.x(23) and reason = 'daily_limit') then
    raise exception 'FAIL: M5 reversal: a reversed repost freed its place in the daily count';
  end if;
  raise notice 'PASS: M5 reversal (flag on): a gam2-v1 award is never reversed; before settlement an undo writes one reversal (-5, and -25 with Clique) keyed repost-undone:<award>, the score falls by it, repost_firsts keeps the first time; a redo never earns and a second undo writes nothing; reversed awards keep counting toward the day''s limit';
end $$;
-- Paused: the reversal still applies (a pause stops issuance, not corrections).
select pg_temp.repost('0e02', 24);
select pg_temp.call('f001', 'select to_jsonb(public.app_founder_set_rewards(true))');
do $$
declare
  a bigint := pg_temp.award_of('0e02', 24);
  n bigint := (select count(*) from sim.points_ledger);
begin
  perform pg_temp.repost('0e02', 25);
  if (select count(*) from sim.points_ledger) <> n then
    raise exception 'FAIL: M5 reversal: a repost earned while paused';
  end if;
  perform pg_temp.unrepost('0e02', 24);
  if sim.award_state(a) <> 'reversal' then
    raise exception 'FAIL: M5 reversal: an undo while paused did not reverse';
  end if;
  perform pg_temp.unrepost('0e02', 25);
  raise notice 'PASS: M5 reversal while paused: no repost earns, and an undo still reverses an award made before the pause';
end $$;
select pg_temp.call('f001', 'select to_jsonb(public.app_founder_set_rewards(false))');
-- After settlement: nothing changes. The unified economy on, an award settled by a month close (written as the close writes it).
select pg_temp.set('unified_economy', true);
select pg_temp.repost('0e02', 26);
insert into sim.settlements (month, pool_cents, points, closed_by) values (date_trunc('month', now() - interval '3 months')::date, 100, 5, 'founder:mfive-test');
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id, economy)
select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, (select max(id) from sim.settlements), l.economy
from sim.points_ledger l where l.id = pg_temp.award_of('0e02', 26);
do $$
declare
  a bigint := pg_temp.award_of('0e02', 26);
begin
  if not (select economy and redeemable from sim.points_ledger where id = a) or sim.award_state(a) <> 'settled' then
    raise exception 'FAIL: M5 reversal: settlement setup';
  end if;
  perform pg_temp.unrepost('0e02', 26);
  if sim.award_state(a) <> 'settled' or (select count(*) from sim.points_ledger where reverses = a) <> 1 then
    raise exception 'FAIL: M5 reversal: a settled award was clawed back';
  end if;
  raise notice 'PASS: M5 reversal after settlement: the award stays settled and counted; undoing removes only the repost';
end $$;
-- Held (under review): reversed as well, and the hold is closed as resolved.
select pg_temp.repost('0e03', 27);
select pg_temp.call('f001', format('select to_jsonb(public.app_founder_hold_award(%s, %L))', pg_temp.award_of('0e03', 27), 'mfive test hold'));
do $$
declare
  a bigint := pg_temp.award_of('0e03', 27);
begin
  if not sim.award_held(a) then
    raise exception 'FAIL: M5 reversal: hold setup';
  end if;
  perform pg_temp.unrepost('0e03', 27);
  if sim.award_state(a) <> 'reversal' or sim.award_held(a)
     or (select row(reason, released_by) from sim.award_hold_releases where award_id = a)
        is distinct from row('Resolved: repost undone and reversed'::text, 'system:repost-undo'::text) then
    raise exception 'FAIL: M5 reversal: a held award undone gave state %, held %', sim.award_state(a), sim.award_held(a);
  end if;
  if exists (select 1 from sim.outstanding() o where o.member_id = pg_temp.g('0e03') and o.points > 0) then
    raise exception 'FAIL: M5 reversal: a reversed award is still in the pool';
  end if;
  raise notice 'PASS: M5 reversal of a held award: reversed, out of the pool, and its hold closed as resolved (system:repost-undo)';
end $$;
-- The other flag state: a version without the flag never reverses, exactly as gam2-v1.
select pg_temp.repost('0e02', 30);
select pg_temp.test_version('mfive-t2', false);
select ops.set_rule_version('mfive-test', 'mfive-t2', 'M5 test: a version that keeps reposts');
select pg_temp.repost('0e03', 28);
do $$
declare
  a bigint := pg_temp.award_of('0e03', 28);
begin
  perform pg_temp.unrepost('0e03', 28);
  if (select rule_version from sim.points_ledger where id = a) <> 'mfive-t2' or sim.award_state(a) <> 'recognized'
     or exists (select 1 from sim.points_ledger where reverses = a) then
    raise exception 'FAIL: M5 reversal: a version without the flag reversed an undo';
  end if;
  -- An award made under the flagged version is still reversed after the switch away from it: its own version decides.
  perform pg_temp.unrepost('0e02', 30);
  if sim.award_state(pg_temp.award_of('0e02', 30)) <> 'reversal' then
    raise exception 'FAIL: M5 reversal: an award made under the flagged version was not reversed after the switch';
  end if;
  if (select count(*) from sim.rule_version_events) <> 2 then
    raise exception 'FAIL: M5 rule version: the second change was not recorded';
  end if;
  raise notice 'PASS: M5 reversal (flag off): an undo under a version without repost_undo_reverses keeps the award, exactly as gam2-v1, while an award made under the flagged version is still reversed (its own version decides); every version change recorded';
end $$;
-- The founder sees reversals as their own series and repeated repost and undo as an indicator (observation only).
do $$
declare
  r jsonb;
  w text := format('%L::timestamptz, %L::timestamptz', now() - interval '1 day', now() + interval '1 hour');
  n bigint := (select count(*) from sim.points_ledger);
begin
  for i in 1..5 loop
    perform pg_temp.repost('0e03', 33);
    perform pg_temp.unrepost('0e03', 33);
  end loop;
  r := pg_temp.call('f001', format('select public.app_founder_engagement_vs_issuance(%s)', w));
  if (select sum((x -> 'reversed' ->> 'repost_undone')::integer) from jsonb_array_elements(r -> 'rows') x where x ->> 'action' = 'repost') <> 5
     or (select sum((x -> 'reversed' ->> 'cp')::integer) from jsonb_array_elements(r -> 'rows') x where x ->> 'action' = 'repost') < 5 + 25 + 5 + 5 + 5 then
    raise exception 'FAIL: M5 reversal reads: reversals by action are %', left((r -> 'rows')::text, 1500);
  end if;
  r := pg_temp.call('f001', format('select public.app_founder_pilot_patterns(%s)', w));
  if not exists (select 1 from jsonb_array_elements(r -> 'indicators') x
                 where x ->> 'indicator' = 'repeated_repost_undo' and x ->> 'username' = 'mfive_0e03' and (x ->> 'metric')::integer >= 5) then
    raise exception 'FAIL: M5 reversal reads: repeated repost and undo is not indicated: %', left(r::text, 1500);
  end if;
  if (select count(*) from sim.points_ledger) <> n + 1 then
    raise exception 'FAIL: M5 reversal reads: repeated repost and undo earned or reversed more than once';
  end if;
  raise notice 'PASS: M5 reversal reads: the founder sees reversals by action and day (5 repost undos, 45 CP) and repeated repost and undo as an indicator for review; a repost undone five times earned once (under a version without the flag, kept)';
end $$;
rollback;

do $$
begin
  if (select rule_version from sim.reward_settings where id) <> 'gam2-v1' or exists (select 1 from sim.connection_rules where version like 'mfive-%')
     or exists (select 1 from sim.rule_version_events) or not (select aggregate_caps_enforced and creator_cap_enforced and not paused and not unified_economy from sim.reward_settings where id) then
    raise exception 'FAIL: M5 cleanup: the test version or a setting was left behind';
  end if;
  raise notice 'PASS: M5: the test-only versions were rolled back; gam2-v1 is active with both caps enforced';
end $$;
