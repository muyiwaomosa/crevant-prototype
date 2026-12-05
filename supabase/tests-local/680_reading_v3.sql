-- TEST ONLY (throwaway databases). SP-UX-003 UX-01 (20270118000000): reading-v3,
-- the founder's D1 consumption qualification rules, on the server. One
-- transaction, rolled back at the end, so nothing here stays.
--
-- Proves, with the reading_sessions switch on and reading-v3 in force:
--   * reading-v3 is the rule in force before and after the handover;
--   * text: 5 words a second, at least 4 s, at most 60 s (a 1,000 word post
--     needs 60 s: 59 s does not qualify, 60 s does);
--   * photo: 4.9 s does not qualify and 5 s does; a caption longer to read
--     than 5 s sets the time (100 words: 20 s), a short one does not;
--   * a stretch shorter than 1.5 s is dropped (1 s, 1.4 s), and pieces that
--     join into a 1.5 s stretch count;
--   * one post at a time: two concurrent sessions of one member reporting the
--     same wall-clock seconds get that time credited once, on the real clock
--     whatever their own timelines (sessions started at different times);
--   * an already-qualified post never qualifies again (a new start is refused,
--     a replayed report changes nothing, one row per member and post);
--   * a session opened under an earlier rule keeps its own rule (no stretch,
--     no one-at-a-time);
--   * the video loyalty threshold is unchanged; own posts are still refused.
-- The page-visible, settled-scrolling and most-in-view rules are decided by
-- the app (ReadingTracker.tsx, readingSession.ts and their tests): the server
-- cannot see the screen. What it enforces is the time it credits.
--
--   F 0001 founder   A 0002 viewer   B 0003 viewer   C 0010 author
-- Posts: ...0b80b0NN
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b80' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.p(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b80b0' || lpad(n::text, 6, '0'))::uuid $$;
grant execute on function pg_temp.p(integer) to authenticated, anon;
create function pg_temp.r(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b80c0' || lpad(n::text, 6, '0'))::uuid $$;
grant execute on function pg_temp.r(integer) to authenticated, anon;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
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
-- The session started `secs` seconds ago (the server's clock is the transaction's here).
create function pg_temp.age(s uuid, secs numeric) returns void language sql as $$
  update sim.reading_sessions set started_at = now() - make_interval(secs => secs) where id = s $$;
-- Start a session for a post and age it.
create function pg_temp.open(m text, post integer, req integer, secs numeric) returns uuid language plpgsql as $$
declare r jsonb := pg_temp.start(m, post, req); s uuid := (r ->> 'session')::uuid;
begin
  if s is null then
    raise exception 'FAIL: reading-v3: no session for post %: %', post, r;
  end if;
  perform pg_temp.age(s, secs);
  return s;
end $$;

-- In force: reading-v3, put there by 20270118000000.
do $$
begin
  if (select rule_version || '|' || updated_by from sim.reading_settings where id) <> 'reading-v3|migration:20270118000000'
     or (sim.reading_rules_current()).version <> 'reading-v3' or not (sim.reading_rules_current()).approved
     or sim.legacy_content_retired() then
    raise exception 'FAIL: reading-v3: not the rule in force before the handover (or the handover is already recorded)';
  end if;
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'rv3-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0010']) n;
reset role;
update public.profiles p set username = 'rv3_' || n, display_name = 'Rv3 ' || n
from unnest(array['0001', '0002', '0003', '0010']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'rv3-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'rv3-test') from unnest(array['0002', '0003', '0010']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0003', '0010']) n
on conflict do nothing;

-- Text posts by C: 1 (2 words: the 4 s floor), 2 (1,000 words: the 60 s cap), 3 (100 words: 20 s), 4..12 (short: 4 s).
insert into social.posts (id, author_id, body) values
  (pg_temp.p(1), pg_temp.u('0010'), 'two words'),
  (pg_temp.p(2), pg_temp.u('0010'), btrim(repeat('a ', 1000))),
  (pg_temp.p(3), pg_temp.u('0010'), btrim(repeat('word ', 100)));
insert into social.posts (id, author_id, body) select pg_temp.p(n), pg_temp.u('0010'), 'Short post ' || n from generate_series(4, 12) n;
insert into social.posts (id, author_id, body) values (pg_temp.p(22), pg_temp.u('0002'), 'A own post');
-- Photos by C: 30 (no caption), 31 (a 100 word caption), 32 (a 10 word caption).
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, purpose)
select pg_temp.p(n), pg_temp.u('0010'), 'photo', pg_temp.u('0010') || '/' || pg_temp.p(n) || '.jpg', pg_temp.u('0010') || '/' || pg_temp.p(n) || '-feed.jpg',
       'published', 800, 1200, 100000, 50000, now(), 'post'
from unnest(array[900, 901, 902]) n;
insert into social.posts (id, author_id, body, media_kind) values
  (pg_temp.p(30), pg_temp.u('0010'), '', 'photo'),
  (pg_temp.p(31), pg_temp.u('0010'), btrim(repeat('caption ', 100)), 'photo'),
  (pg_temp.p(32), pg_temp.u('0010'), btrim(repeat('caption ', 10)), 'photo');
insert into social.post_media (post_id, upload_id, kind) values
  (pg_temp.p(30), pg_temp.p(900), 'photo'), (pg_temp.p(31), pg_temp.p(901), 'photo'), (pg_temp.p(32), pg_temp.p(902), 'photo');

update ops.feature_switches set enabled = true where feature = 'reading_sessions';
\o

-- ---------------------------------------------------------------------------
-- Required times, and the app's rules returned with a session.
do $$
declare r jsonb;
begin
  r := pg_temp.start('0002', 1, 1);
  if (r ->> 'required_ms')::int <> 4000 or (r ->> 'visible_share')::numeric <> 0.60 or (r ->> 'viewport_share')::numeric <> 0.60
     or (r ->> 'min_stretch_ms')::int <> 1500 or (r ->> 'scroll_settle_share')::numeric <> 0.25 or (r ->> 'interaction_window_ms')::int <> 30000 then
    raise exception 'FAIL: reading-v3: start answer %', r;
  end if;
  if (pg_temp.start('0002', 2, 2) ->> 'required_ms')::int <> 60000 or (pg_temp.start('0002', 3, 3) ->> 'required_ms')::int <> 20000 then
    raise exception 'FAIL: reading-v3: text is not 5 words a second up to 60 s';
  end if;
  if (pg_temp.start('0002', 30, 4) ->> 'required_ms')::int <> 5000 or (pg_temp.start('0002', 31, 5) ->> 'required_ms')::int <> 20000
     or (pg_temp.start('0002', 32, 6) ->> 'required_ms')::int <> 5000 then
    raise exception 'FAIL: reading-v3: photo is not 5 s or its caption''s reading time if longer';
  end if;
  if pg_temp.start('0002', 22, 7) ->> 'reason' <> 'own_post' then
    raise exception 'FAIL: reading-v3: an own post was not refused';
  end if;
  if sim.video_loyalty_required_ms(sim.reading_rules_current(), 20000) <> 10000 or sim.video_loyalty_required_ms(sim.reading_rules_current(), 4000) <> 4000
     or sim.video_loyalty_required_ms(sim.reading_rules_current(), 120000) <> 30000 or sim.video_loyalty_required_ms(sim.reading_rules_current(), 8000) <> 5000 then
    raise exception 'FAIL: reading-v3: the video threshold changed';
  end if;
  raise notice 'PASS: reading-v3: text 4 s floor, 20 s at 100 words, 60 s cap at 1,000 words; photo 5 s, a 100 word caption 20 s, a 10 word caption 5 s; the app gets 60 %% visible or 60 %% of the viewport, 1.5 s stretches, a quarter screen a second; video unchanged; own posts refused';
end $$;

-- ---------------------------------------------------------------------------
-- Photo: 4.9 s does not qualify, 5 s does. Text cap: 59 s does not, 60 s does.
do $$
declare r jsonb; s uuid;
begin
  s := (select id from sim.reading_sessions where member_id = pg_temp.u('0002') and post_id = pg_temp.p(30));
  perform pg_temp.age(s, 20);
  r := pg_temp.report('0002', s, 10, '[[0, 4900]]');
  if r ->> 'status' <> 'recording' or (r ->> 'visible_ms')::int <> 4900 or (r ->> 'qualified')::boolean then
    raise exception 'FAIL: reading-v3: a photo qualified at 4.9 s: %', r;
  end if;
  r := pg_temp.report('0002', s, 11, '[[4900, 5000]]');
  if r ->> 'status' <> 'qualified' or (r ->> 'visible_ms')::int <> 5000 then
    raise exception 'FAIL: reading-v3: a photo did not qualify at 5 s: %', r;
  end if;
  -- A 100 word caption: 5 s is not enough.
  s := (select id from sim.reading_sessions where member_id = pg_temp.u('0002') and post_id = pg_temp.p(31));
  perform pg_temp.age(s, 40);
  r := pg_temp.report('0002', s, 12, '[[0, 19000]]');
  if r ->> 'status' <> 'recording' then
    raise exception 'FAIL: reading-v3: a photo with a 100 word caption qualified before its caption''s time: %', r;
  end if;
  r := pg_temp.report('0002', s, 13, '[[19000, 20000]]');
  if r ->> 'status' <> 'qualified' then
    raise exception 'FAIL: reading-v3: a photo with a 100 word caption did not qualify at 20 s: %', r;
  end if;
  -- Text: 1,000 words, capped at 60 s.
  s := (select id from sim.reading_sessions where member_id = pg_temp.u('0002') and post_id = pg_temp.p(2));
  perform pg_temp.age(s, 120);
  r := pg_temp.report('0002', s, 14, '[[0, 59000]]');
  if r ->> 'status' <> 'recording' or (r ->> 'visible_ms')::int <> 59000 then
    raise exception 'FAIL: reading-v3: a 1,000 word post qualified at 59 s: %', r;
  end if;
  r := pg_temp.report('0002', s, 15, '[[59000, 60000]]');
  if r ->> 'status' <> 'qualified' or (r ->> 'visible_ms')::int <> 60000 then
    raise exception 'FAIL: reading-v3: a 1,000 word post did not qualify at the 60 s cap: %', r;
  end if;
  raise notice 'PASS: reading-v3: a photo needs 5 s (4.9 s is not enough), or its caption''s 20 s; a 1,000 word post needs the 60 s cap (59 s is not enough)';
end $$;

-- ---------------------------------------------------------------------------
-- Glimpses: a stretch shorter than 1.5 s is dropped; pieces joining into 1.5 s count.
do $$
declare r jsonb; s uuid;
begin
  s := (select id from sim.reading_sessions where member_id = pg_temp.u('0002') and post_id = pg_temp.p(3));
  perform pg_temp.age(s, 60);
  r := pg_temp.report('0002', s, 20, '[[0, 1000]]');
  if (r ->> 'visible_ms')::int <> 0 then
    raise exception 'FAIL: reading-v3: a 1 s interval counted: %', r;
  end if;
  r := pg_temp.report('0002', s, 21, '[[5000, 6400], [8000, 9000]]');
  if (r ->> 'visible_ms')::int <> 0 then
    raise exception 'FAIL: reading-v3: 1.4 s and 1 s intervals counted: %', r;
  end if;
  -- The app reports a continuing stretch in pieces: 6400 to 6500 joins 5000 to 6400 into 1.5 s.
  r := pg_temp.report('0002', s, 22, '[[6400, 6500]]');
  if (r ->> 'visible_ms')::int <> 1500 or r ->> 'status' <> 'recording' then
    raise exception 'FAIL: reading-v3: a 1.5 s stretch reported in pieces did not count: %', r;
  end if;
  if (select covered from sim.reading_sessions where id = s) <> '[[0, 1000], [5000, 6500], [8000, 9000]]'::jsonb then
    raise exception 'FAIL: reading-v3: the reported coverage was not kept as reported';
  end if;
  raise notice 'PASS: reading-v3: a 1 s and a 1.4 s stretch are dropped, a 1.5 s stretch reported in two pieces counts, and what the app reported is kept';
end $$;

-- ---------------------------------------------------------------------------
-- One post at a time, on the real clock.
do $$
declare r jsonb; s4 uuid; s5 uuid; s6 uuid; s7 uuid;
begin
  -- Two sessions started at the same moment, reporting the same seconds.
  s4 := pg_temp.open('0003', 4, 30, 30);
  s5 := pg_temp.open('0003', 5, 31, 30);
  r := pg_temp.report('0003', s4, 32, '[[0, 3000]]');
  if (r ->> 'visible_ms')::int <> 3000 then
    raise exception 'FAIL: reading-v3: the first session was not credited: %', r;
  end if;
  r := pg_temp.report('0003', s5, 33, '[[0, 3000]]');
  if (r ->> 'visible_ms')::int <> 0 then
    raise exception 'FAIL: reading-v3: the same wall-clock seconds were credited to two posts: %', r;
  end if;
  -- Later seconds no other session claims count for the second post; then they are not counted again for the first.
  r := pg_temp.report('0003', s5, 34, '[[2000, 8000]]');
  if (r ->> 'visible_ms')::int <> 5000 or r ->> 'status' <> 'qualified' then
    raise exception 'FAIL: reading-v3: the second session was not credited with the seconds only it reported: %', r;
  end if;
  r := pg_temp.report('0003', s4, 35, '[[3000, 9000]]');
  if (r ->> 'visible_ms')::int <> 3000 + 1000 or r ->> 'status' <> 'qualified' then
    raise exception 'FAIL: reading-v3: the first session was credited with seconds already credited to the second: %', r;
  end if;
  -- Different timelines: s6 started 20 s ago, s7 10 s ago; s6's [10 s, 14 s] and s7's [0 s, 4 s] are the same real time.
  s6 := pg_temp.open('0003', 6, 36, 20);
  s7 := pg_temp.open('0003', 7, 37, 10);
  r := pg_temp.report('0003', s6, 38, '[[10000, 14000]]');
  if (r ->> 'visible_ms')::int <> 4000 then
    raise exception 'FAIL: reading-v3: %', r;
  end if;
  r := pg_temp.report('0003', s7, 39, '[[0, 4000]]');
  if (r ->> 'visible_ms')::int <> 0 then
    raise exception 'FAIL: reading-v3: the same real time on two session timelines was credited twice: %', r;
  end if;
  r := pg_temp.report('0003', s7, 40, '[[4000, 8000]]');
  if (r ->> 'visible_ms')::int <> 4000 or r ->> 'status' <> 'qualified' then
    raise exception 'FAIL: reading-v3: %', r;
  end if;
  -- No two sessions of the member share a millisecond of credited time.
  if exists (select 1 from sim.reading_sessions a join sim.reading_sessions b on a.member_id = b.member_id and a.id < b.id
             cross join lateral jsonb_array_elements(a.credited) x cross join lateral jsonb_array_elements(b.credited) y
             where a.member_id = pg_temp.u('0003') and (x ->> 0)::bigint < (y ->> 1)::bigint and (y ->> 0)::bigint < (x ->> 1)::bigint) then
    raise exception 'FAIL: reading-v3: credited time overlaps across sessions';
  end if;
  -- Another member's sessions never reduce this member's time: A's [20 s, 24 s] of a session started 30 s ago is the
  -- real time B's post 6 was credited with (A's own sessions credited nothing then).
  s4 := pg_temp.open('0002', 8, 41, 30);
  r := pg_temp.report('0002', s4, 42, '[[20000, 24000]]');
  if (r ->> 'visible_ms')::int <> 4000 then
    raise exception 'FAIL: reading-v3: another member''s reading reduced this member''s time: %', r;
  end if;
  raise notice 'PASS: reading-v3: two concurrent sessions of one member reporting the same wall-clock seconds are credited once (same or different session timelines); other members are independent';
end $$;

-- ---------------------------------------------------------------------------
-- Once per member and post; an earlier rule's session keeps its rule.
do $$
declare r jsonb; s uuid; q bigint;
begin
  q := (select count(*) from sim.reading_qualifications where member_id = pg_temp.u('0002'));
  r := pg_temp.start('0002', 30, 50);
  if r ->> 'reason' <> 'already_qualified' or r -> 'session' <> 'null'::jsonb then
    raise exception 'FAIL: reading-v3: a qualified post got a new session: %', r;
  end if;
  -- Replaying the qualifying report changes nothing.
  r := pg_temp.report('0002', (select id from sim.reading_sessions where member_id = pg_temp.u('0002') and post_id = pg_temp.p(30)), 11, '[[4900, 5000]]');
  if (r ->> 'replayed')::boolean is not true
     or (select count(*) from sim.reading_qualifications where member_id = pg_temp.u('0002')) <> q
     or (select count(*) from sim.reading_qualifications where member_id = pg_temp.u('0002') and post_id = pg_temp.p(30)) <> 1 then
    raise exception 'FAIL: reading-v3: a qualified post qualified again';
  end if;

  -- A session opened under reading-v1 (before the change) keeps it: no stretch minimum, no one-at-a-time.
  update sim.reading_settings set rule_version = 'reading-v1' where id;
  s := pg_temp.open('0002', 9, 51, 30);
  update sim.reading_settings set rule_version = 'reading-v3' where id;
  if (select rule_version || '|' || required_ms from sim.reading_sessions where id = s) <> 'reading-v1|3000' then
    raise exception 'FAIL: reading-v3: the earlier rule''s session did not keep its rule';
  end if;
  r := pg_temp.report('0002', s, 52, '[[0, 1000], [2000, 4000]]');
  if r ->> 'status' <> 'qualified' or (r ->> 'visible_ms')::int <> 3000 or (select credited from sim.reading_sessions where id = s) is not null then
    raise exception 'FAIL: reading-v3: the earlier rule''s session was judged by reading-v3: %', r;
  end if;
  raise notice 'PASS: reading-v3: a qualified post never qualifies again (new start refused, replay changes nothing); a session opened under reading-v1 keeps reading-v1';
end $$;

-- ---------------------------------------------------------------------------
-- After the handover (as enabling clique_loyalty records it; owner, test only): still reading-v3.
\o /dev/null
select set_config('sim.legacy_handover_change', 'on', true);
update sim.legacy_handover set retired_at = now(), retired_by = 'test', retired_reason = 'reading-v3 test', updated_at = now() where id;
select set_config('sim.legacy_handover_change', '', true);
\o
do $$
begin
  if not sim.legacy_content_retired() or (sim.reading_rules_current()).version <> 'reading-v3' then
    raise exception 'FAIL: reading-v3: not the rule in force after the handover';
  end if;
  if (pg_temp.start('0002', 10, 60) ->> 'required_ms')::int <> 4000 or (pg_temp.start('0002', 10, 60) ->> 'eligible')::boolean is not true then
    raise exception 'FAIL: reading-v3: a session after the handover is not under reading-v3';
  end if;
  raise notice 'PASS: reading-v3: in force before and after the handover';
end $$;

rollback;
