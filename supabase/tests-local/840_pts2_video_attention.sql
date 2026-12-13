-- TEST ONLY (throwaway databases). PTS-2 (20270126800000): video attention time, independent of playback speed, and
-- session-scoped playback anomalies.
--   1. 1.5x and 2x playback is ordinary viewing: attention (each part divided by its speed) against real time.
--   2. Faster than 2x: not counted, never a finding. A part without a rate (an older app) is taken at 2x.
--   3. Over real time: the session is closed as artificial with its anomaly, earns nothing, and the member is not
--      flagged; the third such session within 7 days writes the member-level artificial_playback flag.
--   4. Validation: a bad rate is refused; the timeline bounds and the other member's session are unchanged.
--   5. sim.loyalty_integrity: under loyalty-eb2-a a single anomaly is not evidence; loyalty-eb2-b (not approved, not
--      in force) makes it corroborating, so it holds only with independent evidence of another family.
--
--   V ...0b7a0001 creator   W ...0b7a0002 viewer (speed)   Y ...0b7a0003 viewer (repeated anomalies)
--   Z ...0b7a0004 viewer (corroboration)
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-00000b7a' || n)::uuid, 'pts2-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004']) n;
reset role;
update public.profiles p set username = 'pts2_' || n, display_name = 'Pts2 ' || n
from unnest(array['0001', '0002', '0003', '0004']) n
where p.id = ('00000000-0000-4000-8000-00000b7a' || n)::uuid;

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b7a' || n)::uuid $$;
create function pg_temp.x(i integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b7b' || lpad(to_hex(i), 4, '0'))::uuid $$;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000b7a' || n || '","role":"authenticated"}', true);
  set local role authenticated;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
-- A session for member n on video post i whose server clock started `ago` seconds ago.
create function pg_temp.session(n text, i integer, ago numeric) returns uuid language plpgsql as $$
declare s uuid;
begin
  s := (pg_temp.call(n, format('select public.app_video_session_start(%L)', pg_temp.x(i))) ->> 'session')::uuid;
  if s is null then raise exception 'FAIL: pts2: no session for % on %', n, i; end if;
  update sim.video_sessions set started_at = now() - pg_catalog.make_interval(secs => ago) where id = s;
  return s;
end $$;
create function pg_temp.report(n text, s uuid, intervals text) returns jsonb language sql as $$
  select pg_temp.call(n, format('select public.app_video_session_report(%L, %L)', s, intervals)) $$;

select ops.grant_member_access(pg_temp.g(n), 'fan', 'pts2-test') from unnest(array['0001', '0002', '0003', '0004']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.g(n), 'adult-v1', 'test' from unnest(array['0001', '0002', '0003', '0004']) n
on conflict do nothing;

-- Six 30-second videos by V.
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, stored_at, purpose, duration_ms, codec, declared_bytes)
select pg_temp.x(100 + i), pg_temp.g('0001'), 'video', pg_temp.g('0001') || '/' || pg_temp.x(100 + i) || '.mp4', pg_temp.g('0001') || '/' || pg_temp.x(100 + i) || '-poster.jpg',
       'published', 720, 1280, 1000000, now(), 'post', 30000, 'avc1', 1000000
from generate_series(1, 6) i;
insert into social.posts (id, author_id, body, media_kind) select pg_temp.x(200 + i), pg_temp.g('0001'), 'Pts2 video ' || i, 'video' from generate_series(1, 6) i;
insert into social.post_media (post_id, upload_id, kind) select pg_temp.x(200 + i), pg_temp.x(100 + i), 'video' from generate_series(1, 6) i;

-- ---------------------------------------------------------------------------
-- 1 and 2. Speed.
do $$
declare s uuid; r jsonb; v sim.video_sessions;
begin
  -- 15 s of the timeline at 1.5x took 10 s; the session is 10.5 s old: ordinary viewing, recorded and covered.
  s := pg_temp.session('0002', 201, 10.5);
  r := pg_temp.report('0002', s, '[[0, 15000, 1.5]]');
  select * into v from sim.video_sessions where id = s;
  if r ->> 'status' <> 'recorded' or (r ->> 'coverage_pct')::int <> 50 or v.attention_ms <> 10000 or v.outcome is not null then
    raise exception 'FAIL: pts2: 1.5x playback was not ordinary viewing: % %', r, row_to_json(v);
  end if;
  -- And to the end at 2x: qualifies on coverage, as at 1x.
  update sim.video_sessions set started_at = started_at - interval '8 seconds' where id = s;
  r := pg_temp.call('0002', format('select public.app_video_session_report(%L, %L, true)', s, '[[15000, 30000, 2]]'));
  select * into v from sim.video_sessions where id = s;
  if r ->> 'status' = 'artificial' or (r ->> 'coverage_pct')::int <> 100 or v.attention_ms <> 17500 then
    raise exception 'FAIL: pts2: 2x to the end: % %', r, row_to_json(v);
  end if;
  -- Faster than 2x: not counted, not a finding.
  s := pg_temp.session('0002', 202, 4);
  r := pg_temp.report('0002', s, '[[0, 12000, 3]]');
  select * into v from sim.video_sessions where id = s;
  if r ->> 'status' <> 'recorded' or (r ->> 'coverage_pct')::int <> 0 or v.attention_ms <> 0 or v.anomaly is not null then
    raise exception 'FAIL: pts2: 3x playback was counted or flagged: % %', r, row_to_json(v);
  end if;
  -- An older app (no rate) at 1.5x: taken at 2x, so it is not a finding.
  s := pg_temp.session('0002', 203, 10.5);
  r := pg_temp.report('0002', s, '[[0, 15000]]');
  select * into v from sim.video_sessions where id = s;
  if r ->> 'status' <> 'recorded' or v.attention_ms <> 7500 then
    raise exception 'FAIL: pts2: an older app at 1.5x: % %', r, row_to_json(v);
  end if;
  if exists (select 1 from sim.integrity_flags where member_id = pg_temp.g('0002'))
     or exists (select 1 from sim.video_sessions where member_id = pg_temp.g('0002') and outcome = 'artificial') then
    raise exception 'FAIL: pts2: ordinary viewing at speed left a finding';
  end if;
  raise notice 'PASS: pts2: 1.5x and 2x are ordinary viewing (attention = timeline / speed, against real time) and qualify on coverage as at 1x; faster than 2x is not counted and never a finding; an older app without a rate is taken at 2x';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Session-scoped anomalies; the third within 7 days flags the member.
do $$
declare s uuid; r jsonb; v sim.video_sessions;
begin
  -- 15 s at 1x claimed 3 s into the session: over real time (3 s + 2 s).
  s := pg_temp.session('0003', 201, 3);
  r := pg_temp.report('0003', s, '[[0, 15000, 1]]');
  select * into v from sim.video_sessions where id = s;
  if r ->> 'status' <> 'artificial' or v.outcome <> 'artificial' or v.anomaly is null
     or (v.anomaly ->> 'attention_ms')::int <> 15000 or v.anomaly ->> 'rule' <> 'pts2-v1' then
    raise exception 'FAIL: pts2: an artificial session: % %', r, row_to_json(v);
  end if;
  if exists (select 1 from sim.integrity_flags where member_id = pg_temp.g('0003')) then
    raise exception 'FAIL: pts2: one anomalous session flagged the member';
  end if;
  if exists (select 1 from sim.reading_qualifications where member_id = pg_temp.g('0003')) then
    raise exception 'FAIL: pts2: an artificial session qualified';
  end if;
  -- The session stays closed.
  if pg_temp.report('0003', s, '[[15000, 16000, 1]]') ->> 'status' <> 'artificial' then
    raise exception 'FAIL: pts2: a closed artificial session reopened';
  end if;
  -- A second: still the session only.
  s := pg_temp.session('0003', 202, 3);
  perform pg_temp.report('0003', s, '[[0, 15000, 1]]');
  if exists (select 1 from sim.integrity_flags where member_id = pg_temp.g('0003')) then
    raise exception 'FAIL: pts2: two anomalous sessions flagged the member';
  end if;
  -- Legitimate viewing in between is unaffected.
  s := pg_temp.session('0003', 203, 20);
  r := pg_temp.report('0003', s, '[[0, 20000, 1]]');
  if r ->> 'status' <> 'recorded' then raise exception 'FAIL: pts2: legitimate viewing after an anomaly: %', r; end if;
  -- The third within 7 days: the member-level flag, for the founder's review.
  s := pg_temp.session('0003', 204, 3);
  perform pg_temp.report('0003', s, '[[0, 15000, 1]]');
  if not exists (select 1 from sim.integrity_flags where member_id = pg_temp.g('0003') and kind = 'artificial_playback'
                 and (detail ->> 'sessions')::int = 3 and detail ->> 'rule' = 'pts2-v1') then
    raise exception 'FAIL: pts2: three anomalous sessions in 7 days did not flag the member';
  end if;
  raise notice 'PASS: pts2: over real time closes the session as artificial with its anomaly and earns nothing; one or two sessions never flag the member; the third within 7 days writes artificial_playback for review';
end $$;

-- An anomaly older than 7 days does not count towards the escalation.
do $$
declare s uuid;
begin
  s := pg_temp.session('0004', 201, 3);
  perform pg_temp.report('0004', s, '[[0, 15000, 1]]');
  s := pg_temp.session('0004', 202, 3);
  perform pg_temp.report('0004', s, '[[0, 15000, 1]]');
  update sim.video_sessions set finished_at = now() - interval '8 days', started_at = now() - interval '8 days'
  where member_id = pg_temp.g('0004') and post_id = pg_temp.x(201);
  s := pg_temp.session('0004', 203, 3);
  perform pg_temp.report('0004', s, '[[0, 15000, 1]]');
  if exists (select 1 from sim.integrity_flags where member_id = pg_temp.g('0004')) then
    raise exception 'FAIL: pts2: an anomaly older than 7 days counted';
  end if;
  raise notice 'PASS: pts2: only anomalies within 7 days count towards the member-level flag';
end $$;

-- ---------------------------------------------------------------------------
-- 4. Validation.
do $$
declare s uuid;
begin
  s := pg_temp.session('0002', 205, 20);
  if pg_temp.report('0002', s, '[[0, 1000, 0]]') ->> 'error' is null
     or pg_temp.report('0002', s, '[[0, 1000, 17]]') ->> 'error' is null
     or pg_temp.report('0002', s, '[[0, 1000, "2"]]') ->> 'error' is null
     or pg_temp.report('0002', s, '[[0, 1000, 1, 1]]') ->> 'error' is null
     or pg_temp.report('0002', s, '[[0, 40000, 1]]') ->> 'error' is null
     or pg_temp.report('0003', s, '[[0, 1000, 1]]') ->> 'error' is null then
    raise exception 'FAIL: pts2: a malformed rate, an interval past the duration or another member''s report was accepted';
  end if;
  raise notice 'PASS: pts2: a rate must be a number above 0 and at most 16; the timeline bounds and the member''s own session are unchanged';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Integrity evaluation.
do $$
declare a sim.loyalty_configs; b sim.loyalty_configs; r jsonb;
begin
  select * into a from sim.loyalty_configs where version = 'loyalty-eb2-a';
  select * into b from sim.loyalty_configs where version = 'loyalty-eb2-b';
  if b.version is null or b.approved or (select config_version from sim.loyalty_settings where id) = 'loyalty-eb2-b'
     or b.integrity_signal_families ->> 'playback_anomaly' <> 'playback'
     or (b.integrity_signal_families - 'playback_anomaly') <> a.integrity_signal_families
     or b.integrity_strong_kinds <> a.integrity_strong_kinds or b.integrity_min_families <> a.integrity_min_families then
    raise exception 'FAIL: pts2: loyalty-eb2-b is not eb2-a plus the playback family, unapproved and not in force';
  end if;
  -- Z has two anomalous sessions within 7 days (one older): under eb2-a, not evidence.
  r := sim.loyalty_integrity(a, pg_temp.g('0004'), pg_temp.g('0001'), pg_temp.x(206), pg_temp.x(206), now());
  if r ->> 'class' = 'suspicious' or not exists (select 1 from jsonb_array_elements(r -> 'evidence') e
                                                 where e ->> 'kind' = 'playback_anomaly' and e ->> 'weight' = 'not_evidence') then
    raise exception 'FAIL: pts2: under eb2-a an anomaly held or was not recorded: %', r;
  end if;
  -- Under eb2-b alone: corroborating, one family, not suspicious.
  r := sim.loyalty_integrity(b, pg_temp.g('0004'), pg_temp.g('0001'), pg_temp.x(206), pg_temp.x(206), now());
  if r ->> 'class' = 'suspicious' or not (r -> 'families') ? 'playback' then
    raise exception 'FAIL: pts2: under eb2-b an anomaly alone held: %', r;
  end if;
  -- With independent evidence of another family: corroborated, held for review.
  insert into sim.integrity_flags (kind, member_id, day, detail) values ('repetitive_content', pg_temp.g('0004'), current_date, '{"test": true}');
  r := sim.loyalty_integrity(b, pg_temp.g('0004'), pg_temp.g('0001'), pg_temp.x(206), pg_temp.x(206), now());
  if r ->> 'class' <> 'suspicious' or r ->> 'rule' <> 'corroborated_signals' then
    raise exception 'FAIL: pts2: an anomaly with independent content evidence was not corroborated: %', r;
  end if;
  r := sim.loyalty_integrity(a, pg_temp.g('0004'), pg_temp.g('0001'), pg_temp.x(206), pg_temp.x(206), now());
  if r ->> 'class' = 'suspicious' then
    raise exception 'FAIL: pts2: under eb2-a content evidence plus an anomaly held: %', r;
  end if;
  -- Another member's anomalies are never evidence about W.
  r := sim.loyalty_integrity(b, pg_temp.g('0002'), pg_temp.g('0001'), pg_temp.x(206), pg_temp.x(206), now());
  if jsonb_array_length(r -> 'evidence') <> 0 then
    raise exception 'FAIL: pts2: another member''s anomalies were evidence: %', r;
  end if;
  -- The repeated-anomaly flag on Y is strong as before.
  r := sim.loyalty_integrity(a, pg_temp.g('0003'), pg_temp.g('0001'), pg_temp.x(206), pg_temp.x(206), now());
  if r ->> 'class' <> 'suspicious' or r ->> 'rule' <> 'strong_signal' then
    raise exception 'FAIL: pts2: the member-level flag after repeated anomalies did not hold: %', r;
  end if;
  raise notice 'PASS: pts2: integrity: under eb2-a an anomaly is recorded as not evidence; eb2-b (unapproved, not in force) makes it corroborating, holding only with another family; another member''s anomalies are never evidence; the repeated-anomaly flag holds as a strong kind';
end $$;
