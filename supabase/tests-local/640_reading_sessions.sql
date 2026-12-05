-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 LR-03 foundations
-- (20270106000000): server-issued reading sessions and the video loyalty
-- hook, behind the reading_sessions switch (created off). One transaction,
-- rolled back at the end, so nothing here stays (the switch included).
--
-- Proves: switch off refuses every member function and the video hook does
-- nothing; qualification once per member and post at the rule's visible time
-- (text by words, photo fixed); retried starts and replayed reports change
-- nothing; never your own post; blocked authors (before or after the start)
-- never qualify; future timestamps are refused (artificial); repeated
-- intervals count once; maximum session length; bounded open sessions; the
-- per-minute qualification limit (refused) and the consumption_velocity
-- observation flag; the video hook qualifies at the loyalty threshold
-- without changing the video report's answer; no award or ledger row
-- anywhere; another member's session is not reachable; visitors can't call;
-- founder telemetry is aggregates for the founder only; rows go with the
-- account.
--
--   F 0001 founder   A 0002 viewer   B 0003 viewer   C 0010 author   D 0011 author (blocks A)
--   E 0012 author (blocked by B after B starts)   G 0004 viewer (deleted at the end)
-- Posts: ...0b64p0NN
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b64' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.p(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b64b0' || lpad(n::text, 6, '0'))::uuid $$;
grant execute on function pg_temp.p(integer) to authenticated, anon;
create function pg_temp.r(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b64c0' || lpad(n::text, 6, '0'))::uuid $$;
grant execute on function pg_temp.r(integer) to authenticated, anon;
-- Runs q as member n (or anon); a jsonb result, or {"error": ...}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if n = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated, anon;
create function pg_temp.start(m text, post integer, req integer) returns jsonb language sql as $$
  select pg_temp.call(m, format('select public.app_reading_session_start(%L, %L)', pg_temp.p(post), pg_temp.r(req))) $$;
create function pg_temp.report(m text, s uuid, req integer, iv text) returns jsonb language sql as $$
  select pg_temp.call(m, format('select public.app_reading_session_report(%L, %L, %L)', s, pg_temp.r(req), iv)) $$;
create function pg_temp.finish(m text, s uuid, req integer, iv text) returns jsonb language sql as $$
  select pg_temp.call(m, format('select public.app_reading_session_end(%L, %L, %L)', s, pg_temp.r(req), iv)) $$;
-- The session started `secs` seconds ago (the server's clock is the transaction's here).
create function pg_temp.age(s uuid, secs numeric) returns void language sql as $$
  update sim.reading_sessions set started_at = now() - make_interval(secs => secs) where id = s $$;
create function pg_temp.set_switch(on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = 'reading_sessions' $$;

-- The switch starts off, as the migration created it.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'reading_sessions') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'reading_sessions') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'reading_sessions') then
    raise exception 'FAIL: reading sessions: the switch was not created off by the migration';
  end if;
  if (select approved from sim.reading_rules where version = 'reading-v0') then
    raise exception 'FAIL: reading sessions: the seeded thresholds claim approval';
  end if;
  -- In force: the seeded reading-v0 (not approved), or, once 20270117000000 is applied (D4, founder, Dec 5, 2026), its
  -- approved copy reading-v1, put in force by that migration with the same values (650_creator_post_labels.sql proves them).
  -- Or reading-v3 (founder decision D1), put in force by 20270118000000 (690_reading_v3.sql proves its rules).
  if (select r.approved from sim.reading_settings s join sim.reading_rules r on r.version = s.rule_version where s.id)
     and (select rule_version || '|' || updated_by from sim.reading_settings where id) not in ('reading-v1|migration:20270117000000', 'reading-v3|migration:20270118000000') then
    raise exception 'FAIL: reading sessions: approved thresholds are in force without the founder-approved migration';
  end if;
  raise notice 'PASS: reading sessions: reading_sessions exists, off, set by the migration; the seeded thresholds are marked not approved, and approved ones are in force only through the founder-approved 20270117000000 or 20270118000000';
end $$;
-- This file proves the session mechanics with reading-v0's values (reading-v1 is the same values, approved); once
-- 20270118000000 puts reading-v3 in force, reading-v1 is put back for the rest of this file (rolled back at the end).
update sim.reading_settings set rule_version = 'reading-v1' where id and rule_version = 'reading-v3';
-- The version in force when this test starts, which the rest of it expects (rolled back with everything else).
create temp table rs_rule as
select s.rule_version as v, r.approved as a from sim.reading_settings s join sim.reading_rules r on r.version = s.rule_version where s.id;
grant select on rs_rule to authenticated, anon;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'rs-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0010', '0011', '0012']) n;
reset role;
update public.profiles p set username = 'rs_' || n, display_name = 'Rs ' || n
from unnest(array['0001', '0002', '0003', '0004', '0010', '0011', '0012']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'rs-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'rs-test') from unnest(array['0002', '0003', '0004', '0010', '0011', '0012']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0003', '0004', '0010', '0011', '0012']) n
on conflict do nothing;

-- Text posts by C: 1 (30 words: 6 s), 2 (2 words: the 3 s floor), 3 (200 words: the 10 s cap), 4..9 (short).
insert into social.posts (id, author_id, body) values
  (pg_temp.p(1), pg_temp.u('0010'), btrim(repeat('word ', 30))),
  (pg_temp.p(2), pg_temp.u('0010'), 'two words'),
  (pg_temp.p(3), pg_temp.u('0010'), btrim(repeat('word ', 200)));
insert into social.posts (id, author_id, body) select pg_temp.p(n), pg_temp.u('0010'), 'Short post ' || n from generate_series(4, 9) n;
-- D's post (D blocks A), E's post (B blocks E later), A's own post.
insert into social.posts (id, author_id, body) values
  (pg_temp.p(20), pg_temp.u('0011'), 'D post'), (pg_temp.p(21), pg_temp.u('0012'), 'E post'), (pg_temp.p(22), pg_temp.u('0002'), 'A own post');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0011'), pg_temp.u('0002'));
-- A photo post by C (2 s) and a 20-second video by C.
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, purpose)
values (pg_temp.p(900), pg_temp.u('0010'), 'photo', pg_temp.u('0010') || '/' || pg_temp.p(900) || '.jpg', pg_temp.u('0010') || '/' || pg_temp.p(900) || '-feed.jpg',
        'published', 800, 600, 100000, 50000, now(), 'post');
insert into social.posts (id, author_id, body, media_kind) values (pg_temp.p(30), pg_temp.u('0010'), '', 'photo');
insert into social.post_media (post_id, upload_id, kind) values (pg_temp.p(30), pg_temp.p(900), 'photo');
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, stored_at, purpose, duration_ms, codec, declared_bytes)
values (pg_temp.p(901), pg_temp.u('0010'), 'video', pg_temp.u('0010') || '/' || pg_temp.p(901) || '.mp4', pg_temp.u('0010') || '/' || pg_temp.p(901) || '-poster.jpg',
        'published', 720, 1280, 1000000, now(), 'post', 20000, 'avc1', 1000000);
insert into social.posts (id, author_id, body, media_kind) values (pg_temp.p(40), pg_temp.u('0010'), 'Video', 'video');
insert into social.post_media (post_id, upload_id, kind) values (pg_temp.p(40), pg_temp.p(901), 'video');

create temp table rs_ledger_before as select count(*) as n from sim.points_ledger;
grant select on rs_ledger_before to authenticated;

-- ---------------------------------------------------------------------------
-- Switch off: every member function refuses; the video hook does nothing.
do $$
declare r jsonb; s uuid;
begin
  if pg_temp.start('0002', 1, 1) ->> 'error' <> 'not_available'
     or pg_temp.report('0002', gen_random_uuid(), 2, '[]') ->> 'error' <> 'not_available'
     or pg_temp.finish('0002', gen_random_uuid(), 3, '[]') ->> 'error' <> 'not_available' then
    raise exception 'FAIL: reading sessions: a member function ran while the switch is off';
  end if;
  if pg_temp.call('0002', 'select public.app_features()') -> 'reading_sessions' <> 'false'::jsonb then
    raise exception 'FAIL: reading sessions: app_features does not report the switch off';
  end if;
  -- Video while off: half the video played, recorded as before, and no qualification.
  s := (pg_temp.call('0003', format('select public.app_video_session_start(%L)', pg_temp.p(40))) ->> 'session')::uuid;
  update sim.video_sessions set started_at = now() - interval '30 seconds' where id = s;
  r := pg_temp.call('0003', format('select public.app_video_session_report(%L, %L)', s, '[[0, 12000]]'));
  if r <> '{"status": "recorded", "coverage_pct": 60}'::jsonb or exists (select 1 from sim.reading_qualifications) then
    raise exception 'FAIL: reading sessions: the video hook acted while the switch is off: %', r;
  end if;
  if exists (select 1 from sim.reading_sessions) or exists (select 1 from sim.reading_rejections) then
    raise exception 'FAIL: reading sessions: rows written while the switch is off';
  end if;
  raise notice 'PASS: reading sessions: while the switch is off start, report and end refuse (not_available), app_features says off, and the video hook records nothing';
end $$;

select pg_temp.set_switch(true);

-- ---------------------------------------------------------------------------
-- Qualification, retries and replays.
do $$
declare r jsonb; s uuid;
begin
  if pg_temp.call('0002', 'select public.app_features()') -> 'reading_sessions' <> 'true'::jsonb then
    raise exception 'FAIL: reading sessions: app_features does not report the switch on';
  end if;
  r := pg_temp.start('0002', 1, 10);
  s := (r ->> 'session')::uuid;
  if s is null or r ->> 'format' <> 'text' or (r ->> 'required_ms')::int <> 6000 or r ->> 'status' <> 'recording'
     or (r ->> 'eligible')::boolean is not true or (r ->> 'visible_share')::numeric <> 0.5 or (r ->> 'interaction_window_ms')::int <> 30000 then
    raise exception 'FAIL: reading sessions: start %', r;
  end if;
  -- The same request id again: the same session, flagged as a replay. Another request id while it is open: resumed.
  r := pg_temp.start('0002', 1, 10);
  if (r ->> 'session')::uuid <> s or (r ->> 'replayed')::boolean is not true then
    raise exception 'FAIL: reading sessions: a retried start made a new session: %', r;
  end if;
  r := pg_temp.start('0002', 1, 11);
  if (r ->> 'session')::uuid <> s or (r ->> 'resumed')::boolean is not true or (select count(*) from sim.reading_sessions) <> 1 then
    raise exception 'FAIL: reading sessions: a second start did not resume the open session: %', r;
  end if;
  -- A request id reused for another post is refused.
  if pg_temp.start('0002', 2, 10) ->> 'error' <> 'invalid_request' then
    raise exception 'FAIL: reading sessions: a start request id was reused for another post';
  end if;

  perform pg_temp.age(s, 10);
  r := pg_temp.report('0002', s, 12, '[[0, 4000]]');
  if r ->> 'status' <> 'recording' or (r ->> 'visible_ms')::int <> 4000 or (r ->> 'qualified')::boolean then
    raise exception 'FAIL: reading sessions: partial report %', r;
  end if;
  -- Replaying request 12 with different intervals changes nothing.
  r := pg_temp.report('0002', s, 12, '[[0, 9000]]');
  if (r ->> 'replayed')::boolean is not true or (r ->> 'visible_ms')::int <> 4000 then
    raise exception 'FAIL: reading sessions: a replayed report changed the session: %', r;
  end if;
  -- Overlap counts once: [0,4000] + [3000,7000] = 7000 >= 6000.
  r := pg_temp.report('0002', s, 13, '[[3000, 7000]]');
  if r ->> 'status' <> 'qualified' or (r ->> 'qualified')::boolean is not true or (r ->> 'visible_ms')::int <> 7000 then
    raise exception 'FAIL: reading sessions: qualification %', r;
  end if;
  if (select count(*) from sim.reading_qualifications where member_id = pg_temp.u('0002') and post_id = pg_temp.p(1)
        and author_id = pg_temp.u('0010') and format = 'text' and source = 'reading' and session_id = s
        and rule_version = (select v from rs_rule) and required_ms = 6000 and visible_ms = 7000) <> 1 then
    raise exception 'FAIL: reading sessions: the qualification row is not as expected';
  end if;
  -- After qualifying: more reports change nothing; a new start is refused as already qualified.
  r := pg_temp.report('0002', s, 14, '[[7000, 9000]]');
  if r ->> 'status' <> 'qualified' or (r ->> 'visible_ms')::int <> 7000 then
    raise exception 'FAIL: reading sessions: a report after qualifying changed the session: %', r;
  end if;
  r := pg_temp.start('0002', 1, 15);
  if r ->> 'reason' <> 'already_qualified' or (r ->> 'qualified')::boolean is not true or r -> 'session' <> 'null'::jsonb then
    raise exception 'FAIL: reading sessions: a second session for a qualified post: %', r;
  end if;
  if (select count(*) from sim.reading_qualifications) <> 1 then
    raise exception 'FAIL: reading sessions: more than one qualification for one member and post';
  end if;
  raise notice 'PASS: reading sessions: one qualification per member and post at the rule''s visible time (30 words: 6 s), overlaps counted once; retried starts return the same session, replayed reports change nothing';
end $$;

-- ---------------------------------------------------------------------------
-- Thresholds by format, own post, video posts, refusals.
do $$
declare r jsonb; s uuid;
begin
  if (pg_temp.start('0002', 2, 20) ->> 'required_ms')::int <> 3000 or (pg_temp.start('0002', 3, 21) ->> 'required_ms')::int <> 10000 then
    raise exception 'FAIL: reading sessions: the text floor or cap is not applied';
  end if;
  r := pg_temp.start('0002', 30, 22);
  if r ->> 'format' <> 'photo' or (r ->> 'required_ms')::int <> 2000 then
    raise exception 'FAIL: reading sessions: photo threshold %', r;
  end if;
  r := pg_temp.start('0002', 22, 23);
  if r ->> 'reason' <> 'own_post' or r -> 'session' <> 'null'::jsonb then
    raise exception 'FAIL: reading sessions: own post %', r;
  end if;
  r := pg_temp.start('0002', 40, 24);
  if r ->> 'reason' <> 'video_post' then
    raise exception 'FAIL: reading sessions: a video post opened a reading session %', r;
  end if;
  -- D blocks A: D's post is not there for A.
  if pg_temp.start('0002', 20, 25) ->> 'error' <> 'not_found' then
    raise exception 'FAIL: reading sessions: a blocked author''s post started a session';
  end if;
  if pg_temp.start('0002', 999, 26) ->> 'error' <> 'not_found' or pg_temp.start('0002', 1, null) ->> 'error' <> 'invalid_request' then
    raise exception 'FAIL: reading sessions: a missing post or request id was accepted';
  end if;
  if not exists (select 1 from sim.reading_rejections where member_id = pg_temp.u('0002') and reason = 'own_post')
     or not exists (select 1 from sim.reading_rejections where member_id = pg_temp.u('0002') and reason = 'video_post') then
    raise exception 'FAIL: reading sessions: refusals were not recorded for telemetry';
  end if;
  raise notice 'PASS: reading sessions: text from words between the 3 s floor and the 10 s cap, photo 2 s; never your own post; videos use their own sessions; blocked authors'' posts are not found';
end $$;

-- Bounded open sessions: A now has 3 open (posts 2, 3, 30); a fourth supersedes the oldest.
do $$
declare r jsonb; oldest uuid;
begin
  update sim.reading_sessions set started_at = now() - interval '20 seconds' where member_id = pg_temp.u('0002') and post_id = pg_temp.p(2) and outcome is null;
  oldest := (select id from sim.reading_sessions where member_id = pg_temp.u('0002') and post_id = pg_temp.p(2) and outcome is null);
  r := pg_temp.start('0002', 4, 30);
  if r ->> 'session' is null or (select outcome from sim.reading_sessions where id = oldest) <> 'superseded'
     or (select count(*) from sim.reading_sessions where member_id = pg_temp.u('0002') and outcome is null) <> 3 then
    raise exception 'FAIL: reading sessions: open sessions not bounded at 3';
  end if;
  if pg_temp.report('0002', oldest, 31, '[[0, 1000]]') ->> 'status' <> 'superseded' then
    raise exception 'FAIL: reading sessions: a superseded session still records';
  end if;
  raise notice 'PASS: reading sessions: at most 3 open sessions per member; a fourth supersedes the oldest, which records nothing more';
end $$;

-- ---------------------------------------------------------------------------
-- Server time checks: future timestamps, real time, length, malformed and foreign reports.
do $$
declare r jsonb; s uuid;
begin
  -- B: photo post, the session is 3 seconds old, and the app claims 9 seconds: refused as artificial.
  s := (pg_temp.start('0003', 30, 40) ->> 'session')::uuid;
  perform pg_temp.age(s, 3);
  r := pg_temp.report('0003', s, 41, '[[0, 9000]]');
  if r ->> 'status' <> 'artificial' or (r ->> 'qualified')::boolean
     or not exists (select 1 from sim.reading_rejections where member_id = pg_temp.u('0003') and reason = 'future_timestamp') then
    raise exception 'FAIL: reading sessions: a future timestamp was accepted: %', r;
  end if;
  -- Within the 2 s tolerance: accepted, but never more than the elapsed time.
  s := (pg_temp.start('0003', 4, 42) ->> 'session')::uuid;
  perform pg_temp.age(s, 2);
  r := pg_temp.report('0003', s, 43, '[[0, 3500]]');
  if r ->> 'status' <> 'recording' or (r ->> 'visible_ms')::int <> 2000 then
    raise exception 'FAIL: reading sessions: visible time beyond the elapsed time counted: %', r;
  end if;
  -- The same part reported over and over counts once.
  s := (pg_temp.start('0003', 5, 44) ->> 'session')::uuid;
  perform pg_temp.age(s, 30);
  r := pg_temp.report('0003', s, 45, '[[0, 2000], [0, 2000], [500, 1500], [0, 2000]]');
  if (r ->> 'visible_ms')::int <> 2000 then
    raise exception 'FAIL: reading sessions: repeated intervals counted more than once: %', r;
  end if;
  -- Ending short of the rule: not qualified.
  r := pg_temp.finish('0003', s, 46, '[[2000, 2500]]');
  if r ->> 'status' <> 'not_qualified' or (r ->> 'visible_ms')::int <> 2500 or exists (select 1 from sim.reading_qualifications where member_id = pg_temp.u('0003')) then
    raise exception 'FAIL: reading sessions: an end short of the rule qualified: %', r;
  end if;
  -- Longer than the maximum session length (30 minutes): expired.
  s := (pg_temp.start('0003', 6, 47) ->> 'session')::uuid;
  perform pg_temp.age(s, 1900);
  r := pg_temp.report('0003', s, 48, '[[0, 5000]]');
  if r ->> 'status' <> 'expired' then
    raise exception 'FAIL: reading sessions: a session past the maximum length still records: %', r;
  end if;
  -- Malformed intervals, too many intervals, another member's session.
  s := (pg_temp.start('0003', 7, 49) ->> 'session')::uuid;
  perform pg_temp.age(s, 30);
  if pg_temp.report('0003', s, 50, '[[5, 2]]') ->> 'error' <> 'invalid_request'
     or pg_temp.report('0003', s, 51, '[[-1, 2]]') ->> 'error' <> 'invalid_request'
     or pg_temp.report('0003', s, 52, '{"a": 1}') ->> 'error' <> 'invalid_request'
     or pg_temp.report('0003', s, 53, '[["0", "1000"]]') ->> 'error' <> 'invalid_request'
     or pg_temp.report('0003', s, 54, (select jsonb_agg(jsonb_build_array(i * 10, i * 10 + 5)) from generate_series(0, 50) i)::text) ->> 'error' <> 'invalid_request'
     or pg_temp.report('0003', s, 55, null) ->> 'error' <> 'invalid_request'
     or pg_temp.report('0002', s, 56, '[[0, 1000]]') ->> 'error' <> 'not_found'
     or pg_temp.call('anon', format('select public.app_reading_session_report(%L, %L, %L)', s, pg_temp.r(57), '[[0, 1000]]')) ->> 'error' is null
     or pg_temp.call('anon', format('select public.app_reading_session_start(%L, %L)', pg_temp.p(8), pg_temp.r(58))) ->> 'error' is null then
    raise exception 'FAIL: reading sessions: a malformed, foreign or visitor report was accepted';
  end if;
  if (select visible_ms from sim.reading_sessions where id = s) <> 0 then
    raise exception 'FAIL: reading sessions: a refused report changed the session';
  end if;
  raise notice 'PASS: reading sessions: timestamps after the server''s elapsed time are refused (artificial), visible time never exceeds real time, repeated parts count once, an early end is not qualified, 30 minutes at most, malformed, foreign and visitor reports refused';
end $$;

-- Blocked after the start: never qualifies.
do $$
declare r jsonb; s uuid;
begin
  s := (pg_temp.start('0003', 21, 60) ->> 'session')::uuid;
  perform pg_temp.age(s, 30);
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0003'), pg_temp.u('0012'));
  r := pg_temp.report('0003', s, 61, '[[0, 20000]]');
  if r ->> 'status' <> 'not_eligible' or exists (select 1 from sim.reading_qualifications where post_id = pg_temp.p(21)) then
    raise exception 'FAIL: reading sessions: a post whose author was blocked after the start qualified: %', r;
  end if;
  -- A post deleted after the start: never qualifies.
  s := (pg_temp.start('0003', 8, 62) ->> 'session')::uuid;
  perform pg_temp.age(s, 30);
  update social.posts set deleted_at = now() where id = pg_temp.p(8);
  r := pg_temp.report('0003', s, 63, '[[0, 20000]]');
  if r ->> 'status' <> 'not_eligible' then
    raise exception 'FAIL: reading sessions: a deleted post qualified: %', r;
  end if;
  raise notice 'PASS: reading sessions: a post whose author is blocked (either way) or which is deleted after the start never qualifies';
end $$;

-- ---------------------------------------------------------------------------
-- Velocity: a test rule version with 1 qualification a minute and a flag at 1 in ten minutes.
insert into sim.reading_rules (version, approved, text_words_per_second, text_floor_ms, text_cap_ms, photo_ms,
                               video_required_share, video_cap_ms, video_min_ms, visible_share, interaction_window_ms, report_every_ms,
                               tolerance_ms, max_session_ms, max_active_sessions, sessions_per_hour, max_reports, max_intervals,
                               qualifications_per_minute, velocity_flag_10_minutes, source)
values ('reading-test', false, 5, 3000, 10000, 2000, 0.50, 30000, 5000, 0.50, 30000, 5000, 2000, 1800000, 3, 4, 400, 50, 1, 1, 'test only');
update sim.reading_settings set rule_version = 'reading-test' where id;
do $$
declare r jsonb; s1 uuid; s2 uuid;
begin
  s1 := (pg_temp.start('0004', 4, 70) ->> 'session')::uuid;
  s2 := (pg_temp.start('0004', 5, 71) ->> 'session')::uuid;
  perform pg_temp.age(s1, 30);
  perform pg_temp.age(s2, 30);
  if pg_temp.report('0004', s1, 72, '[[0, 5000]]') ->> 'status' <> 'qualified' then
    raise exception 'FAIL: reading sessions: velocity: the first qualification was refused';
  end if;
  r := pg_temp.report('0004', s2, 73, '[[0, 5000]]');
  if r ->> 'status' <> 'rate_limited' or (r ->> 'qualified')::boolean
     or not exists (select 1 from sim.reading_rejections where member_id = pg_temp.u('0004') and reason = 'velocity') then
    raise exception 'FAIL: reading sessions: velocity: a second qualification in a minute was not refused: %', r;
  end if;
  if (select count(*) from sim.integrity_flags where kind = 'consumption_velocity' and member_id = pg_temp.u('0004')) <> 1 then
    raise exception 'FAIL: reading sessions: velocity: no consumption_velocity observation flag';
  end if;
  -- The hourly start limit (4 in the test rule): a refusal, recorded.
  perform pg_temp.start('0004', 6, 74);
  perform pg_temp.start('0004', 7, 75);
  r := pg_temp.start('0004', 9, 76);
  if r ->> 'reason' <> 'rate_limited' or r -> 'session' <> 'null'::jsonb then
    raise exception 'FAIL: reading sessions: the hourly start limit was not applied: %', r;
  end if;
  raise notice 'PASS: reading sessions: more qualifications a minute than the rule allows are refused, not qualified; consumption_velocity is flagged for review (observation only); the hourly start limit holds';
end $$;
update sim.reading_settings set rule_version = (select v from rs_rule) where id;

-- ---------------------------------------------------------------------------
-- The video loyalty hook: half the video (10 s of 20 s) qualifies for loyalty; the video answer is unchanged.
do $$
declare r jsonb; s uuid;
begin
  s := (pg_temp.call('0002', format('select public.app_video_session_start(%L)', pg_temp.p(40))) ->> 'session')::uuid;
  update sim.video_sessions set started_at = now() - interval '30 seconds' where id = s;
  r := pg_temp.call('0002', format('select public.app_video_session_report(%L, %L)', s, '[[0, 6000]]'));
  if r <> '{"status": "recorded", "coverage_pct": 30}'::jsonb or exists (select 1 from sim.reading_qualifications where post_id = pg_temp.p(40)) then
    raise exception 'FAIL: reading sessions: video hook below the threshold: %', r;
  end if;
  r := pg_temp.call('0002', format('select public.app_video_session_report(%L, %L)', s, '[[6000, 12000]]'));
  -- Exactly the answer the switch-off run gave B for the same coverage.
  if r <> '{"status": "recorded", "coverage_pct": 60}'::jsonb then
    raise exception 'FAIL: reading sessions: the video report answer changed: %', r;
  end if;
  if (select count(*) from sim.reading_qualifications where member_id = pg_temp.u('0002') and post_id = pg_temp.p(40)
        and format = 'video' and source = 'video' and session_id = s and required_ms = 10000 and visible_ms = 12000) <> 1 then
    raise exception 'FAIL: reading sessions: the video hook did not record the loyalty qualification';
  end if;
  if (select outcome from sim.video_sessions where id = s) is not null then
    raise exception 'FAIL: reading sessions: the video hook changed the video session';
  end if;
  raise notice 'PASS: reading sessions: the video hook records one loyalty qualification at the threshold (half of 20 s, within 5 s and 30 s) and the video report answers exactly as before';
end $$;

-- ---------------------------------------------------------------------------
-- No award anywhere; founder telemetry; switch off again; deletion.
do $$
declare r jsonb;
begin
  if (select count(*) from sim.points_ledger) <> (select n from rs_ledger_before)
     or exists (select 1 from sim.points_ledger l where l.member_id in (pg_temp.u('0002'), pg_temp.u('0003'), pg_temp.u('0004'))) then
    raise exception 'FAIL: reading sessions: a ledger row was written';
  end if;
  r := pg_temp.call('0001', 'select public.app_founder_reading_telemetry()');
  if (r ->> 'switch_on')::boolean is not true or r ->> 'rule_version' <> (select v from rs_rule) or (r ->> 'rule_approved')::boolean is distinct from (select a from rs_rule)
     or (r -> 'qualifications' ->> 'text')::int <> 2 or (r -> 'qualifications' ->> 'video')::int <> 1
     or (r -> 'rejections' ->> 'future_timestamp')::int <> 1 or (r -> 'rejections' ->> 'velocity')::int <> 1
     or (r -> 'sessions' ->> 'qualified')::int <> 2 or (r -> 'sessions' ->> 'artificial')::int <> 1
     or (r ->> 'consumption_velocity_flags')::int <> 1 or (r ->> 'qualified_members')::int <> 2 then
    raise exception 'FAIL: reading sessions: founder telemetry %', r;
  end if;
  if r::text ~ '0000-4000-8000' then
    raise exception 'FAIL: reading sessions: founder telemetry names a member or post';
  end if;
  if pg_temp.call('0002', 'select public.app_founder_reading_telemetry()') ->> 'error' is null then
    raise exception 'FAIL: reading sessions: a member read the founder telemetry';
  end if;
  raise notice 'PASS: reading sessions: no ledger row anywhere; the founder''s telemetry counts sessions, qualifications, refusals and flags (aggregates only, founder only)';
end $$;

select pg_temp.set_switch(false);
do $$
declare s uuid;
begin
  s := (select id from sim.reading_sessions where member_id = pg_temp.u('0003') and outcome is null limit 1);
  if pg_temp.report('0003', s, 80, '[[0, 1000]]') ->> 'error' <> 'not_available' then
    raise exception 'FAIL: reading sessions: an open session recorded after the switch went off';
  end if;
  delete from auth.users where id = pg_temp.u('0002');
  if exists (select 1 from sim.reading_sessions where member_id = pg_temp.u('0002'))
     or exists (select 1 from sim.reading_qualifications where member_id = pg_temp.u('0002'))
     or exists (select 1 from sim.reading_rejections where member_id = pg_temp.u('0002')) then
    raise exception 'FAIL: reading sessions: rows survived the account deletion';
  end if;
  raise notice 'PASS: reading sessions: switched off again, open sessions record nothing; a deleted account takes its sessions, qualifications and refusals with it';
end $$;

rollback;
\o
