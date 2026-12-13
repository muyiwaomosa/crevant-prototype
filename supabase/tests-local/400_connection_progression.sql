-- TEST ONLY (throwaway databases). The connection economy (20261230000000,
-- SP-GAM-002/003): the gam2-v1 schedule and limits, the Clique multiplier and
-- its 24-hour rule, likes (0 CP), comments, verified shares and video completion, the
-- integrity records, referrals with and without the unified economy, the
-- Connection Score and levels, the API, and (unified economy) monthly
-- settlement, carry-forward, qualification and unlocking. Members and the
-- founder call the same functions as the app.
--
--   F ...f001 founder   A ...a001 member   C ...c001 creator   D ...d001 creator
--   R ...e001 referrer  N ...e002, M ...e003, K ...e004 joined through R's link
--   T ...7001 tester    X ...b001 no membership   G ...9001 member
--   P ...aa01, Q ...aa02 members for settlement   S ...aa03 member for the issuance limit
--   H ...aa04, J ...aa05 members whose points go on integrity hold
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ca0c030' || n)::uuid, 'cp-' || n || '@example.test', now(), '{}'
from unnest(array['f001', 'a001', 'c001', 'd001', 'e001', 'e002', 'e003', 'e004', '7001', 'b001', '9001', 'aa01', 'aa02', 'aa03', 'aa04', 'aa05']) n;
reset role;
update public.profiles p set username = 'cp_' || n, display_name = 'Cp ' || upper(n)
from unnest(array['f001', 'a001', 'c001', 'd001', 'e001', 'e002', 'e003', 'e004', '7001', 'b001', '9001', 'aa01', 'aa02', 'aa03', 'aa04', 'aa05']) n
where p.id = ('00000000-0000-4000-8000-0ca0c030' || n)::uuid;

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ca0c030' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
-- Posts and other ids: ...0ca0c0 followed by 6 hex digits.
create function pg_temp.x(i integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ca0c0' || lpad(to_hex(i), 6, '0'))::uuid $$;
grant execute on function pg_temp.x(integer) to authenticated, anon;
-- Runs q as member n (or anon); a jsonb result, or {"error": ...}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if n = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ca0c030' || n || '","role":"authenticated"}', true);
    set local role authenticated;
  end if;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated, anon;
-- Runs a statement with no result as member n; raises on error.
create function pg_temp.run(n text, q text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ca0c030' || n || '","role":"authenticated"}', true);
  set local role authenticated;
  execute q;
  reset role;
end $$;
grant execute on function pg_temp.run(text, text) to authenticated;
create function pg_temp.pts(m text) returns text language sql as $$
  select coalesce((select string_agg(action || ':' || points || ':' || status || case when clique then ':clique' else '' end, ',' order by id)
                   from sim.points_ledger where member_id = pg_temp.g(m)), '') $$;
create function pg_temp.score(m text) returns bigint language sql as $$ select sim.connection_score(pg_temp.g(m)) $$;
create function pg_temp.latest(m text, p uuid, a text) returns text language sql as $$
  select pg_temp.call(m, format('select public.app_latest_award(%L, %L)', p, a)) ->> 'status' $$;
create function pg_temp.progress(m text) returns jsonb language sql as $$ select pg_temp.call(m, 'select public.app_connection_progress()') $$;
-- A Clique membership that has existed for 25 hours (test only: written directly, with a current follow).
create function pg_temp.aged_clique(fan text, creator text) returns void language sql as $$
  insert into social.follows (follower_id, creator_id) values (pg_temp.g(fan), pg_temp.g(creator)) on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.g(fan), pg_temp.g(creator), now() - interval '25 hours');
$$;

update ops.member_launch_settings set founder_user_id = pg_temp.g('f001') where id;
select ops.grant_member_access(pg_temp.g('f001'), 'founder', 'cp-test');
select ops.grant_member_access(pg_temp.g(n), 'fan', 'cp-test')
from unnest(array['a001', 'c001', 'd001', 'e001', 'e002', 'e003', 'e004', '9001', 'aa01', 'aa02', 'aa03', 'aa04', 'aa05']) n;
select ops.grant_member_access(pg_temp.g('7001'), 'tester', 'cp-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.g(n), 'adult-v1', 'test'
from unnest(array['f001', 'a001', 'c001', 'd001', 'e001', 'e002', 'e003', 'e004', '7001', '9001', 'aa01', 'aa02', 'aa03', 'aa04', 'aa05']) n
on conflict do nothing;

-- Posts: C 1-40, D 41-80, R 81-99, T/N/M/F 100-139.
insert into social.posts (id, author_id, body)
select pg_temp.x(i), pg_temp.g(case when i <= 40 then 'c001' when i <= 80 then 'd001' when i < 100 then 'e001'
                                   else (array['7001', 'e002', 'e003', 'f001'])[(i - 100) / 10 + 1] end),
       'Post number ' || i
from generate_series(1, 139) i;

-- ---------------------------------------------------------------------------
-- 0. gam2-v1 is active; the unified economy is off by default.
do $$
begin
  if (select rule_version from sim.reward_settings where id) <> 'gam2-v1' or (select unified_economy or original_posts_in_pool from sim.reward_settings where id) then
    raise exception 'FAIL: settings: gam2-v1 not active, or an economy setting is on by default';
  end if;
  raise notice 'PASS: settings: gam2-v1 is active; the unified economy and original posts in the pool are off by default';
end $$;

-- ---------------------------------------------------------------------------
-- 1. Original posts earn nothing by default (founder proposal); the rule row stays.
do $$
declare p uuid;
begin
  p := (pg_temp.call('9001', 'select to_jsonb(public.app_create_post(''G post through the app''))') #>> '{}')::uuid;
  if p is null or exists (select 1 from sim.points_ledger where member_id = pg_temp.g('9001')) then
    raise exception 'FAIL: original post: %', pg_temp.pts('9001');
  end if;
  if not exists (select 1 from sim.point_rules where version = 'gam2-v1' and action = 'original_post' and points = 0) then
    raise exception 'FAIL: original post: the rule row is missing';
  end if;
  raise notice 'PASS: original post: publishing earns 0 CP by default; the rule row stays for a later version';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Likes earn 0 CP (founder, Nov 29): no award, general or Clique; the like itself stands.
do $$
begin
  perform pg_temp.run('a001', format('select public.app_like(%L)', pg_temp.x(1)));
  perform pg_temp.run('a001', format('select public.app_unlike(%L)', pg_temp.x(1)));
  perform pg_temp.run('a001', format('select public.app_like(%L)', pg_temp.x(1)));
  perform pg_temp.run('c001', format('select public.app_like(%L)', pg_temp.x(2)));
  if pg_temp.pts('a001') <> '' or pg_temp.pts('c001') <> ''
     or not exists (select 1 from social.likes where user_id = pg_temp.g('a001') and post_id = pg_temp.x(1))
     or exists (select 1 from sim.unrewarded where action = 'like') then
    raise exception 'FAIL: likes: A %, C %', pg_temp.pts('a001'), pg_temp.pts('c001');
  end if;
  if pg_temp.call('a001', format('select public.app_latest_award(%L, %L)', pg_temp.x(1), 'like')) <> '{"status": "none", "points": 0, "clique": false}'::jsonb
     or not exists (select 1 from sim.point_rules where version = 'gam2-v1' and action = 'like' and points = 0 and clique_points is null) then
    raise exception 'FAIL: likes: latest award or the rule row';
  end if;
  raise notice 'PASS: likes: 0 CP (no award, latest award none); the like stands and the rule row stays';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Clique 5x only after 24 continuous hours; removing and re-adding restarts the period.
do $$
begin
  perform pg_temp.run('a001', format('select public.app_follow(%L, %L)', pg_temp.g('c001'), 'profile'));
  perform pg_temp.run('a001', format('select public.app_clique_add(%L)', pg_temp.g('c001')));
  perform pg_temp.run('a001', format('select public.app_save(%L)', pg_temp.x(1)));                 -- 2 (Clique just added)
end $$;
alter table social.clique_members disable trigger clique_members_append_only;
update social.clique_members set added_at = now() - interval '25 hours' where fan_id = pg_temp.g('a001') and creator_id = pg_temp.g('c001') and removed_at is null;
alter table social.clique_members enable trigger clique_members_append_only;
do $$
begin
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', pg_temp.x(1), 'Short'));                                  -- not meaningful
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', pg_temp.x(1), 'This really helped me plan my month.'));   -- 15
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', pg_temp.x(1), 'A second thoughtful comment on one post.')); -- same post: nothing
  perform pg_temp.run('a001', format('select public.app_repost(%L)', pg_temp.x(1)));                                                     -- 25
  perform pg_temp.run('a001', format('select public.app_unrepost(%L)', pg_temp.x(1)));
  perform pg_temp.run('a001', format('select public.app_repost(%L)', pg_temp.x(1)));                                                     -- again: nothing
  perform pg_temp.run('a001', format('select public.app_save(%L)', pg_temp.x(3)));                                                       -- 10
  perform pg_temp.run('a001', format('select public.app_like(%L)', pg_temp.x(3)));                                                       -- a Clique like: still 0
  -- D is not in A's Clique: general.
  perform pg_temp.run('a001', format('select public.app_save(%L)', pg_temp.x(41)));                                                      -- 2
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', pg_temp.x(41), 'A thoughtful note on this post, D.'));    -- 3
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', pg_temp.x(42), 'A thoughtful note on this post, D!'));    -- same text: nothing
  if pg_temp.pts('a001') <> 'save:2:recognized,meaningful_comment:15:recognized:clique,repost:25:recognized:clique,save:10:recognized:clique,save:2:recognized,meaningful_comment:3:recognized'
     or pg_temp.latest('a001', pg_temp.x(3), 'like') <> 'none' then
    raise exception 'FAIL: Clique: %', pg_temp.pts('a001');
  end if;
  if not exists (select 1 from sim.unrewarded where member_id = pg_temp.g('a001') and reason = 'duplicate_comment' and post_id = pg_temp.x(42)) then
    raise exception 'FAIL: duplicate comment not recorded';
  end if;
  -- Removed and added again: the 24 hours start over.
  perform pg_temp.run('a001', format('select public.app_clique_remove(%L)', pg_temp.g('c001')));
  perform pg_temp.run('a001', format('select public.app_clique_add(%L)', pg_temp.g('c001')));
  perform pg_temp.run('a001', format('select public.app_save(%L)', pg_temp.x(4)));
  if (select points || ':' || clique from sim.points_ledger where member_id = pg_temp.g('a001') and post_id = pg_temp.x(4)) <> '2:false' then
    raise exception 'FAIL: Clique: re-adding did not restart the 24 hours';
  end if;
  raise notice 'PASS: Clique: 5x only after 24 continuous hours (removing and re-adding restarts); one reward per member, post and action; the same comment text earns once';
end $$;

-- ---------------------------------------------------------------------------
-- 4. Limits: rewarded actions a day; the action still happens, the app is told.
do $$
declare i integer; n integer;
begin
  -- A has 4 rewarded saves today; 5 more saves on D's posts reward 1 (5 a day).
  for i in 43 .. 47 loop
    perform pg_temp.run('a001', format('select public.app_save(%L)', pg_temp.x(i)));
  end loop;
  n := (select count(*) from sim.points_ledger where member_id = pg_temp.g('a001') and action = 'save' and reverses is null);
  if n <> 5 or not exists (select 1 from social.saves where member_id = pg_temp.g('a001') and post_id = pg_temp.x(47)) then
    raise exception 'FAIL: save limit: % rewarded', n;
  end if;
  if pg_temp.latest('a001', pg_temp.x(47), 'save') <> 'limit_reached' or pg_temp.latest('a001', pg_temp.x(43), 'save') <> 'recognized' then
    raise exception 'FAIL: latest award past the limit: %', pg_temp.latest('a001', pg_temp.x(47), 'save');
  end if;
  -- Likes never count toward a limit: twelve likes, no award and no unrewarded record.
  for i in 43 .. 54 loop
    perform pg_temp.run('a001', format('select public.app_like(%L)', pg_temp.x(i)));
  end loop;
  if exists (select 1 from sim.points_ledger where member_id = pg_temp.g('a001') and action = 'like')
     or exists (select 1 from sim.unrewarded where member_id = pg_temp.g('a001') and action = 'like') then
    raise exception 'FAIL: likes earned or were limited';
  end if;
  raise notice 'PASS: limits: 5 saves a day are rewarded; later saves still count as saves, and the app is told limit_reached; likes never earn';
end $$;
-- The per-creator (100 CP) and overall (200 CP) daily limits, with S keeping C, D and R in an aged Clique.
select pg_temp.aged_clique('aa03', 'c001'), pg_temp.aged_clique('aa03', 'd001'), pg_temp.aged_clique('aa03', 'e001');
do $$
begin
  -- From C: repost 25, comments 15 x 3, save 10 = 80; then repost 25 would make 105 > 100.
  perform sim.award(pg_temp.g('aa03'), 'repost', 'repost:t:1', pg_temp.g('c001'), pg_temp.x(5));
  perform sim.award(pg_temp.g('aa03'), 'meaningful_comment', 'comment:t:' || i, pg_temp.g('c001'), pg_temp.x(5 + i)) from generate_series(1, 3) i;
  perform sim.award(pg_temp.g('aa03'), 'save', 'save:t:1', pg_temp.g('c001'), pg_temp.x(5));
  perform sim.award(pg_temp.g('aa03'), 'repost', 'repost:t:2', pg_temp.g('c001'), pg_temp.x(6));
  if (select reason from sim.unrewarded where source_key = 'repost:t:2') is distinct from 'creator_daily_limit' then
    raise exception 'FAIL: per-creator limit: %', pg_temp.pts('aa03');
  end if;
  -- From D and R: repost 25 + 25, comments 15 x 2, videos 15 x 2 = 110, total 190; another 15 would make 205 > 200.
  perform sim.award(pg_temp.g('aa03'), 'repost', 'repost:t:3', pg_temp.g('d001'), pg_temp.x(45));
  perform sim.award(pg_temp.g('aa03'), 'repost', 'repost:t:4', pg_temp.g('e001'), pg_temp.x(85));
  perform sim.award(pg_temp.g('aa03'), 'meaningful_comment', 'comment:t:4', pg_temp.g('d001'), pg_temp.x(46));
  perform sim.award(pg_temp.g('aa03'), 'meaningful_comment', 'comment:t:5', pg_temp.g('e001'), pg_temp.x(86));
  perform sim.award(pg_temp.g('aa03'), 'video_completion', 'video:t:1', pg_temp.g('d001'), pg_temp.x(47));
  perform sim.award(pg_temp.g('aa03'), 'video_completion', 'video:t:2', pg_temp.g('e001'), pg_temp.x(87));
  if (select sum(points) from sim.points_ledger where member_id = pg_temp.g('aa03')) <> 190 then
    raise exception 'FAIL: issuance: %', pg_temp.pts('aa03');
  end if;
  perform sim.award(pg_temp.g('aa03'), 'video_completion', 'video:t:3', pg_temp.g('d001'), pg_temp.x(48));
  if (select reason from sim.unrewarded where source_key = 'video:t:3') is distinct from 'daily_issuance_limit'
     or (pg_temp.progress('aa03') ->> 'today')::int <> 190 or (pg_temp.progress('aa03') ->> 'daily_limit')::int <> 200 then
    raise exception 'FAIL: daily issuance limit: %', pg_temp.progress('aa03');
  end if;
  raise notice 'PASS: limits: at most 100 CP a day from one creator''s content and 200 CP a day in all; past them nothing more is rewarded';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Verified external share: the click earns nothing; a visit plus engagement by another member verifies it once.
do $$
declare t uuid;
begin
  t := (pg_temp.call('9001', format('select to_jsonb(public.app_share_link(%L, %L))', pg_temp.x(60), 'copy_link')) #>> '{}')::uuid;
  if t is null or exists (select 1 from sim.points_ledger where member_id = pg_temp.g('9001')) then
    raise exception 'FAIL: share: the click earned points or no token';
  end if;
  -- The sharer and the author opening it verify nothing.
  perform pg_temp.call('9001', format('select public.app_open_shared(%L)', t));
  perform pg_temp.call('d001', format('select public.app_open_shared(%L)', t));
  perform pg_temp.run('9001', format('select public.app_save(%L)', pg_temp.x(60)));
  -- Another member opens it: still nothing until they engage.
  if (pg_temp.call('e002', format('select public.app_open_shared(%L)', t)) ->> 'post')::uuid <> pg_temp.x(60)
     or exists (select 1 from sim.points_ledger where member_id = pg_temp.g('9001') and action = 'external_share') then
    raise exception 'FAIL: share: verified by a visit alone, or by the sharer';
  end if;
  -- A like is not engagement enough (it earns nothing).
  perform pg_temp.run('e002', format('select public.app_like(%L)', pg_temp.x(60)));
  if exists (select 1 from sim.points_ledger where member_id = pg_temp.g('9001') and action = 'external_share') then
    raise exception 'FAIL: share: verified by a like';
  end if;
  perform pg_temp.run('e002', format('select public.app_repost(%L)', pg_temp.x(60)));
  perform pg_temp.call('e003', format('select public.app_open_shared(%L)', t));
  perform pg_temp.run('e003', format('select public.app_save(%L)', pg_temp.x(60)));
  if (select count(*) from sim.points_ledger where member_id = pg_temp.g('9001') and action = 'external_share') <> 1
     or pg_temp.latest('9001', pg_temp.x(60), 'external_share') <> 'recognized' then
    raise exception 'FAIL: share: %', pg_temp.pts('9001');
  end if;
  raise notice 'PASS: verified share: the click earns nothing; a visit by another member who then engages verifies it, once per sharer and post; the sharer and author never verify';
end $$;

-- ---------------------------------------------------------------------------
-- 6. Qualified video completion: server sessions, 90% coverage, no faster than real time.
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, stored_at, purpose, duration_ms, codec, declared_bytes)
select pg_temp.x(900 + i), pg_temp.g('d001'), 'video', pg_temp.g('d001') || '/' || pg_temp.x(900 + i) || '.mp4', pg_temp.g('d001') || '/' || pg_temp.x(900 + i) || '-poster.jpg',
       'published', 720, 1280, 1000000, now(), 'post', case when i = 3 then 5000 else 20000 end, 'avc1', 1000000
from generate_series(1, 3) i;
insert into social.posts (id, author_id, body, media_kind) select pg_temp.x(950 + i), pg_temp.g('d001'), 'Video ' || i, 'video' from generate_series(1, 3) i;
insert into social.post_media (post_id, upload_id, kind) select pg_temp.x(950 + i), pg_temp.x(900 + i), 'video' from generate_series(1, 3) i;
do $$
declare r jsonb; s uuid;
begin
  if pg_temp.call('d001', format('select public.app_video_session_start(%L)', pg_temp.x(951))) ->> 'reason' <> 'own_post'
     or pg_temp.call('e002', format('select public.app_video_session_start(%L)', pg_temp.x(953))) ->> 'reason' <> 'too_short' then
    raise exception 'FAIL: video: own or too-short videos started a session';
  end if;
  -- Reporting more playback than real time passed: artificial, nothing awarded. PTS-2 (20270126800000): one such
  -- session is recorded on the session only; the member is not flagged for a single session.
  r := pg_temp.call('e002', format('select public.app_video_session_start(%L)', pg_temp.x(951)));
  if (r ->> 'duration_ms')::int <> 20000 or (r ->> 'required_ms')::int <> 18000 then
    raise exception 'FAIL: video: session %', r;
  end if;
  r := pg_temp.call('e002', format('select public.app_video_session_report(%L, %L)', r ->> 'session', '[[0, 19000]]'));
  if r ->> 'status' <> 'artificial' or exists (select 1 from sim.integrity_flags where kind = 'artificial_playback' and member_id = pg_temp.g('e002'))
     or not exists (select 1 from sim.video_sessions where member_id = pg_temp.g('e002') and outcome = 'artificial' and anomaly is not null) then
    raise exception 'FAIL: video: faster than real time accepted: %', r;
  end if;
  -- Real playback (the session started 30 seconds ago): 50%, then 92.5% of the video.
  s := (pg_temp.call('e002', format('select public.app_video_session_start(%L)', pg_temp.x(951))) ->> 'session')::uuid;
  update sim.video_sessions set started_at = now() - interval '30 seconds' where id = s;
  r := pg_temp.call('e002', format('select public.app_video_session_report(%L, %L)', s, '[[0, 10000]]'));
  if r ->> 'status' <> 'recorded' or (r ->> 'coverage_pct')::int <> 50 then
    raise exception 'FAIL: video: partial report %', r;
  end if;
  r := pg_temp.call('e002', format('select public.app_video_session_report(%L, %L)', s, '[[9000, 18500]]'));
  if r ->> 'status' <> 'recognized' or (r ->> 'points')::int <> 3 or pg_temp.latest('e002', pg_temp.x(951), 'video_completion') <> 'recognized' then
    raise exception 'FAIL: video: completion %', r;
  end if;
  if pg_temp.call('e002', format('select public.app_video_session_start(%L)', pg_temp.x(951))) ->> 'reason' <> 'already_rewarded' then
    raise exception 'FAIL: video: a second award was possible';
  end if;
  -- Seeking to the end, and replaying the start four times: not qualified.
  s := (pg_temp.call('e003', format('select public.app_video_session_start(%L)', pg_temp.x(952))) ->> 'session')::uuid;
  update sim.video_sessions set started_at = now() - interval '30 seconds' where id = s;
  r := pg_temp.call('e003', format('select public.app_video_session_report(%L, %L, true)', s, '[[17000, 20000]]'));
  if r ->> 'status' <> 'not_qualified' then raise exception 'FAIL: video: seeking to the end qualified: %', r; end if;
  s := (pg_temp.call('e003', format('select public.app_video_session_start(%L)', pg_temp.x(952))) ->> 'session')::uuid;
  update sim.video_sessions set started_at = now() - interval '30 seconds' where id = s;
  if pg_temp.call('e003', format('select public.app_video_session_report(%L, %L)', s, '[[5, 2]]')) ->> 'error' is null
     or pg_temp.call('e002', format('select public.app_video_session_report(%L, %L)', s, '[[0, 1000]]')) ->> 'error' is null then
    raise exception 'FAIL: video: a malformed or another member''s report was accepted';
  end if;
  r := pg_temp.call('e003', format('select public.app_video_session_report(%L, %L, true)', s, '[[0, 5000], [0, 5000], [0, 5000], [0, 5000]]'));
  if r ->> 'status' <> 'not_qualified' or (r ->> 'coverage_pct')::int <> 25 then raise exception 'FAIL: video: replays qualified: %', r; end if;
  raise notice 'PASS: video: server sessions; 90%% coverage of the server-known duration; no more playback than real time (the session closed, not the member flagged); seeking or replaying never qualifies; once per member and video; never your own or a video under 10 seconds';
end $$;

-- ---------------------------------------------------------------------------
-- 7. Referrals without the unified economy: the 100 reward-eligible award is unchanged; 20 recognition on approval only.
insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at) values
  (pg_temp.g('e002'), 'referral', pg_temp.g('e001'), 'fan', now()),
  (pg_temp.g('e003'), 'referral', pg_temp.g('e001'), 'fan', now()),
  (pg_temp.g('e004'), 'referral', pg_temp.g('9001'), 'fan', now()),
  (pg_temp.g('b001'), 'referral', pg_temp.g('e001'), 'fan', now());
do $$
declare s0 bigint := pg_temp.score('e001'); a1 bigint; a2 bigint; r jsonb;
begin
  perform pg_temp.run('e002', format('select public.app_follow(%L, %L)', pg_temp.g('c001'), 'profile'));
  perform pg_temp.run('e003', format('select public.app_follow(%L, %L)', pg_temp.g('d001'), 'profile'));
  select id into a1 from sim.points_ledger where source_key = 'referral:' || pg_temp.g('e002');
  select id into a2 from sim.points_ledger where source_key = 'referral:' || pg_temp.g('e003');
  if (select points || ':' || redeemable || ':' || status from sim.points_ledger where id = a1) <> '100:true:pending_review' or pg_temp.score('e001') <> s0 then
    raise exception 'FAIL: referral: the reward-eligible award changed or counted: %', pg_temp.pts('e001');
  end if;
  perform pg_temp.run('f001', format('select public.app_founder_review_referral(%s, true)', a1));
  perform pg_temp.run('f001', format('select public.app_founder_review_referral(%s, false)', a2));
  if (select points || ':' || redeemable || ':' || status from sim.points_ledger where source_key = 'referral-recognition:' || a1) <> '20:false:recognized'
     or exists (select 1 from sim.points_ledger where source_key = 'referral-recognition:' || a2) or pg_temp.score('e001') <> s0 + 20 then
    raise exception 'FAIL: referral: recognition on approval: %', pg_temp.pts('e001');
  end if;
  r := pg_temp.call('e001', 'select public.app_my_referral_journey()');
  if r <> '{"registered": 3, "email_verified": 3, "pending_qualification": 1, "qualified_pending_review": 0, "points_awarded": 1, "rejected": 1}'::jsonb then
    raise exception 'FAIL: referral journey: %', r;
  end if;
  raise notice 'PASS: referral (economy off): the 100 reward-eligible award and review are unchanged and outside the score; 20 recognition on approval only; counts only';
end $$;

-- ---------------------------------------------------------------------------
-- 8. The API: progress, schedule, another member's score, the founder's views.
do $$
declare r jsonb; s bigint := pg_temp.score('a001');
begin
  r := pg_temp.progress('a001');
  if (r ->> 'score')::bigint <> s or (r ->> 'today')::bigint <> s or (r ->> 'this_month')::bigint <> s or (r ->> 'daily_limit')::int <> 200
     or (r ->> 'qualification_target')::int <> 2500 or (r ->> 'clique_multiplier')::int <> 5 or (r ->> 'meets_qualification_target')::boolean
     or r ->> 'qualification_state' <> 'not_eligible' or (r ->> 'qualified')::boolean or (r ->> 'unsettled')::int <> 0
     or jsonb_array_length(r -> 'levels') <> 6 or r -> 'levels' -> 5 <> '{"level": 6, "name": "Champion", "threshold": 25000}'::jsonb then
    raise exception 'FAIL: progress: % (score %)', r, s;
  end if;
  r := pg_temp.call('a001', 'select public.app_points_schedule()');
  if r <> '[{"label": "Save", "action": "save", "clique": 10, "general": 2, "daily_limit": 5},
           {"label": "Meaningful comment", "action": "meaningful_comment", "clique": 15, "general": 3, "daily_limit": 5},
           {"label": "Video completion", "action": "video_completion", "clique": 15, "general": 3, "daily_limit": 5},
           {"label": "Repost", "action": "repost", "clique": 25, "general": 5, "daily_limit": 3},
           {"label": "Verified external share", "action": "external_share", "clique": 25, "general": 5, "daily_limit": 3},
           {"label": "Qualified referral", "action": "qualified_referral", "clique": null, "general": 20, "daily_limit": 2}]'::jsonb then
    raise exception 'FAIL: schedule: %', r;
  end if;
  if coalesce(pg_temp.call('a001', format('select public.app_latest_award(%L, %L)', pg_temp.x(41), 'follow')) ->> 'error', '') !~ 'invalid_request' then
    raise exception 'FAIL: latest award: an unknown action was accepted';
  end if;
  -- Another member's score: off by default; members only, never visitors, nothing financial.
  if pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('a001'))) <> 'null'::jsonb then
    raise exception 'FAIL: profile scores shown while off';
  end if;
  perform pg_temp.run('f001', 'select public.app_founder_set_switch(''profile_scores'', true, ''connection test'')');
  r := pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('a001')));
  if (r ->> 'score')::bigint <> s or (select array_agg(k order by k) from jsonb_object_keys(r) k) <> array['level', 'level_name', 'next_threshold', 'progress_pct', 'score']
     or pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('b001'))) <> 'null'::jsonb
     or coalesce(pg_temp.call('anon', format('select public.app_member_connection(%L)', pg_temp.g('a001'))) ->> 'error', '') !~ 'permission denied' then
    raise exception 'FAIL: profile scores: %', r;
  end if;
  perform pg_temp.run('f001', 'select public.app_founder_set_switch(''profile_scores'', false, ''connection test done'')');
  -- Founder only: overview, reconciliation, integrity.
  r := pg_temp.call('f001', 'select public.app_founder_connection_overview()');
  if r ->> 'error' is not null or (r #>> '{settings,daily_issuance_cap}')::int <> 200 or (r ->> 'video_completion_awards')::int < 1
     or (r #>> '{incentivized,ad_interactions_incentivized}')::boolean or r::text ~ '[0-9a-f]{8}-[0-9a-f]{4}' then
    raise exception 'FAIL: founder overview: %', r;
  end if;
  if (pg_temp.call('f001', 'select public.app_founder_integrity_scan()') ->> 'new_flags') is null
     or pg_temp.call('f001', 'select to_jsonb(count(*)) from public.app_founder_points_reconciliation() where username = ''cp_e001'' and historical_reward_eligible_approved = 100 and referral_recognition = 20') <> '1'::jsonb then
    raise exception 'FAIL: founder: integrity scan or reconciliation';
  end if;
  if coalesce(pg_temp.call('a001', 'select public.app_founder_connection_overview()') ->> 'error', '') !~ 'not_founder'
     or coalesce(pg_temp.call('a001', 'select to_jsonb(count(*)) from public.app_founder_points_reconciliation()') ->> 'error', '') !~ 'not_founder'
     or coalesce(pg_temp.call('a001', 'select public.app_founder_integrity_scan()') ->> 'error', '') !~ 'not_founder' then
    raise exception 'FAIL: a member reached a founder view';
  end if;
  raise notice 'PASS: API: progress (score, today, this month, daily limit, display-only target, qualification state, accounting), the schedule, latest awards, profile scores behind the switch, and founder-only overview, reconciliation and integrity scan';
end $$;

-- ---------------------------------------------------------------------------
-- 9. The unified economy: owner only, recorded; one currency; the 20 CP referral pending approval.
do $$
begin
  if pg_temp.call('f001', 'select to_jsonb(ops.set_economy_setting(''f'', ''unified_economy'', true, ''x''))') ->> 'error' is null then
    raise exception 'FAIL: economy: the founder''s app session could change it (SQL Editor only)';
  end if;
  begin
    perform ops.set_economy_setting('owner', 'unified_economy', true, ' ');
    raise exception 'FAIL: economy: changed without a reason';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  perform ops.set_economy_setting('owner', 'unified_economy', true, 'staging acceptance of SP-GAM-003');
  if not (select unified_economy from sim.reward_settings where id) or (select count(*) from sim.economy_events where setting = 'unified_economy' and value) <> 1 then
    raise exception 'FAIL: economy: not switched on, or not recorded';
  end if;
  raise notice 'PASS: economy: the unified economy is switched on only by the owner (SQL Editor) with an actor and a reason, recorded';
end $$;
do $$
declare a bigint; s0 bigint := pg_temp.score('9001');
begin
  perform pg_temp.run('e003', format('select public.app_save(%L)', pg_temp.x(101)));
  if (select redeemable::text || ':' || economy::text || ':' || status from sim.points_ledger where member_id = pg_temp.g('e003') and post_id = pg_temp.x(101)) <> 'true:true:recognized' then
    raise exception 'FAIL: economy: a new award does not take part in the economy';
  end if;
  -- K joined through G's link (R has had the 2 referrals a day): one 20 CP award pending the founder, no 100, no separate recognition.
  perform pg_temp.run('e004', format('select public.app_follow(%L, %L)', pg_temp.g('d001'), 'profile'));
  select id into a from sim.points_ledger where source_key = 'referral:' || pg_temp.g('e004');
  if (select points || ':' || redeemable || ':' || economy || ':' || status from sim.points_ledger where id = a) <> '20:true:true:pending_review' then
    raise exception 'FAIL: economy referral: %', pg_temp.pts('9001');
  end if;
  perform pg_temp.run('f001', format('select public.app_founder_review_referral(%s, true)', a));
  if exists (select 1 from sim.points_ledger where source_key = 'referral-recognition:' || a) or pg_temp.score('9001') <> s0 + 20 then
    raise exception 'FAIL: economy referral: a second award, or the score';
  end if;
  raise notice 'PASS: economy: new CP takes part in the economy; a qualified referral is one 20 CP award, pending the founder''s approval, with no separate recognition';
end $$;

-- ---------------------------------------------------------------------------
-- 10. Monthly settlement, carry-forward, qualification and unlocking (unified economy).
-- P and Q earn CP (the database, as the capture would).
do $$
begin
  perform sim.award(pg_temp.g('aa01'), 'repost', 'repost:s:' || i, pg_temp.g('d001'), pg_temp.x(60 + i)) from generate_series(1, 3) i;  -- 15
  perform sim.award(pg_temp.g('aa02'), 'meaningful_comment', 'comment:s:' || i, pg_temp.g('d001'), pg_temp.x(60 + i)) from generate_series(1, 5) i;  -- 15
end $$;
create temporary table cp_before as select pg_temp.score('aa01') as p, pg_temp.score('aa02') as q, sim.open_pool_cents() as pool,
  (select count(*) from sim.points_ledger where status = 'settled') as settled;
-- A month without revenue: nothing is settled; every point carries forward.
do $$
declare r jsonb; b cp_before%rowtype;
begin
  select * into b from cp_before;
  if b.pool <> 0 then raise exception 'FAIL: settlement: the test needs an empty pool to start (found % cents)', b.pool; end if;
  r := pg_temp.call('f001', 'select to_jsonb(x) from public.app_founder_close_month(''2025-01-01'') x');
  if r ->> 'error' is not null or (r ->> 'members')::int <> 0 or (r ->> 'allocated_cents')::int <> 0
     or (select count(*) from sim.points_ledger where status = 'settled') <> b.settled
     or (pg_temp.progress('aa01') ->> 'unsettled')::int <> 15 then
    raise exception 'FAIL: zero-revenue month: %', r;
  end if;
  raise notice 'PASS: settlement: a month without funds settles nothing; every point carries forward';
end $$;
-- A funded month: the carried points settle now; the remainder of the pool carries forward.
do $$
declare r jsonb; b cp_before%rowtype; pool bigint; total bigint; lines bigint;
begin
  select * into b from cp_before;
  perform pg_temp.run('f001', format('select public.app_founder_record_sim_revenue(%L, %L, %L, %L, 1001, %L)', '2025-02-01', 'content_ad', pg_temp.g('d001'), pg_temp.x(61), 'cp test'));
  pool := sim.open_pool_cents();
  total := (select sum(points) from sim.outstanding());
  r := pg_temp.call('f001', 'select to_jsonb(x) from public.app_founder_close_month(''2025-02-01'') x');
  lines := (select coalesce(sum(value_cents), 0) from sim.settlement_lines where settlement_id = (r ->> 'settlement_id')::bigint);
  if pool <> 200 or r ->> 'error' is not null or lines > pool
     or (select value_cents from sim.settlement_lines where settlement_id = (r ->> 'settlement_id')::bigint and member_id = pg_temp.g('aa01')) <> pool * 15 / total
     or sim.open_pool_cents() <> pool - lines
     or (pg_temp.progress('aa01') ->> 'unsettled')::int <> 0 or (pg_temp.progress('aa01') ->> 'settled')::int <> 15
     or pg_temp.score('aa01') <> b.p or pg_temp.score('aa02') <> b.q then
    raise exception 'FAIL: funded month: % (pool %, lines %, points %, left %)', r, pool, lines, total, sim.open_pool_cents();
  end if;
  raise notice 'PASS: settlement: carried points settle in the next funded month, in whole cents, never more than the pool; the remainder (% cents) carries forward; the score is unchanged', pool - lines;
end $$;
-- Settlement can't repeat: the same month again, or an award settled twice.
do $$
declare n bigint := (select count(*) from sim.points_ledger where status = 'settled'); a bigint;
begin
  if coalesce(pg_temp.call('f001', 'select to_jsonb(x) from public.app_founder_close_month(''2025-02-01'') x') ->> 'error', '') !~ 'already_closed' then
    raise exception 'FAIL: the same month closed twice';
  end if;
  select reverses into a from sim.points_ledger where status = 'settled' and member_id = pg_temp.g('aa01') limit 1;
  begin
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses)
    values (pg_temp.g('aa01'), 'repost', -5, true, 'settled', 'gam2-v1', 'settle-again:' || a, a);
    raise exception 'FAIL: an award settled twice';
  exception when unique_violation then null;
  end;
  if (select count(*) from sim.points_ledger where status = 'settled') <> n or sim.in_pool(a) then
    raise exception 'FAIL: settlement repeated';
  end if;
  raise notice 'PASS: settlement: a month closes once; an award settles at most once (enforced by the database); settled points never return to the pool';
end $$;
-- Locked before 2,500; the target reached means review, not unlocking.
do $$
declare r jsonb;
begin
  r := pg_temp.progress('aa01');
  if (r ->> 'settled_locked_cents')::int <= 0 or (r ->> 'settled_unlocked_cents')::int <> 0 or r ->> 'qualification_state' <> 'not_eligible' then
    raise exception 'FAIL: locked before the target: %', r;
  end if;
  -- P and Q reach the target (a large recognized economy award, written directly).
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy)
  values (pg_temp.g('aa01'), 'own_audience_referral', 2500, true, 'recognized', 'gam2-v1', 'cp-test:p-big', true),
         (pg_temp.g('aa02'), 'own_audience_referral', 2500, true, 'recognized', 'gam2-v1', 'cp-test:q-big', true);
  r := pg_temp.progress('aa01');
  if r ->> 'qualification_state' <> 'eligible_awaiting_review' or (r ->> 'qualified')::boolean or (r ->> 'settled_unlocked_cents')::int <> 0
     or not (r ->> 'meets_qualification_target')::boolean or (r ->> 'level')::int <> 4 then
    raise exception 'FAIL: at the target: %', r;
  end if;
  raise notice 'PASS: qualification: settled allocations stay locked below 2,500 CP, and reaching it means review, not unlocking';
end $$;
-- Approval unlocks the whole accumulated settled balance; a rejection keeps it locked.
do $$
declare r jsonb; s bigint := pg_temp.score('aa01');
begin
  if coalesce(pg_temp.call('a001', format('select public.app_founder_decide_connection_qualification(%L, true, %L)', pg_temp.g('aa01'), 'ok')) ->> 'error', '') !~ 'not_founder'
     or coalesce(pg_temp.call('f001', format('select public.app_founder_decide_connection_qualification(%L, false, %L)', pg_temp.g('aa02'), 'concern')) ->> 'error', '') !~ 'evidence_required' then
    raise exception 'FAIL: qualification decisions are not founder only, or a rejection needs no evidence';
  end if;
  r := pg_temp.call('f001', format('select public.app_founder_decide_connection_qualification(%L, true, %L)', pg_temp.g('aa01'), 'integrity review passed'));
  if r ->> 'state' <> 'qualified' then raise exception 'FAIL: approval: %', r; end if;
  r := pg_temp.call('f001', format('select public.app_founder_decide_connection_qualification(%L, false, %L, %L, %L)', pg_temp.g('aa02'), 'review', 'case-1', 'We could not confirm your activity.'));
  if r ->> 'state' <> 'not_approved' then raise exception 'FAIL: rejection: %', r; end if;
  r := pg_temp.progress('aa01');
  if not (r ->> 'qualified')::boolean or (r ->> 'settled_locked_cents')::int <> 0 or (r ->> 'settled_unlocked_cents')::int <= 0 or pg_temp.score('aa01') <> s then
    raise exception 'FAIL: unlock on approval: %', r;
  end if;
  r := pg_temp.progress('aa02');
  if r ->> 'qualification_state' <> 'not_approved' or (r ->> 'settled_locked_cents')::int <= 0 or (r ->> 'settled_unlocked_cents')::int <> 0 then
    raise exception 'FAIL: rejection keeps it locked: %', r;
  end if;
  raise notice 'PASS: qualification: the founder''s approval unlocks the whole settled balance; a rejection (with evidence) keeps it locked; the score is unchanged';
end $$;
-- After qualifying, a later month unlocks as it settles; a hold locks part of it again.
do $$
declare r jsonb; sid bigint; before jsonb := pg_temp.progress('aa01'); s bigint := pg_temp.score('aa01');
begin
  perform sim.award(pg_temp.g('aa01'), 'save', 'save:s:mar', pg_temp.g('d001'), pg_temp.x(70));
  perform pg_temp.run('f001', format('select public.app_founder_record_sim_revenue(%L, %L, %L, %L, 5000, %L)', '2025-03-01', 'content_ad', pg_temp.g('d001'), pg_temp.x(61), 'cp test'));
  sid := (pg_temp.call('f001', 'select to_jsonb(x) from public.app_founder_close_month(''2025-03-01'') x') ->> 'settlement_id')::bigint;
  r := pg_temp.progress('aa01');
  if sid is null or (r ->> 'settled_locked_cents')::int <> 0 or (r ->> 'settled_unlocked_cents')::int <= (before ->> 'settled_unlocked_cents')::int
     or pg_temp.score('aa01') <> s + 2 then
    raise exception 'FAIL: after qualifying, the new month did not unlock as it settled: %', r;
  end if;
  -- An integrity hold on that month's allocation locks exactly that part.
  perform pg_temp.run('f001', format('select public.app_founder_place_hold(%L, %L, null, %s, %L, %L, null, %L)', pg_temp.g('aa01'), 'consumer_allocation', sid,
                                     'review', 'case-2', 'We are reviewing this month.'));
  r := pg_temp.progress('aa01');
  if (r ->> 'on_hold_cents')::int <> (select value_cents from sim.settlement_lines where settlement_id = sid and member_id = pg_temp.g('aa01'))
     or (r ->> 'settled_unlocked_cents')::int <> (before ->> 'settled_unlocked_cents')::int or pg_temp.score('aa01') <> s + 2 then
    raise exception 'FAIL: hold on part of an unlocked balance: %', r;
  end if;
  raise notice 'PASS: qualification: later months unlock as they settle; a hold locks exactly the held part; the score and level are unaffected';
end $$;
-- A held award leaves the pool but stays in the score.
do $$
declare a bigint; s bigint;
begin
  perform sim.award(pg_temp.g('aa02'), 'save', 'save:s:hold', pg_temp.g('d001'), pg_temp.x(71));
  select id into a from sim.points_ledger where source_key = 'save:s:hold';
  s := pg_temp.score('aa02');
  perform pg_temp.run('f001', format('select public.app_founder_hold_award(%s, %L)', a, 'reciprocal pattern'));
  if sim.in_pool(a) or pg_temp.score('aa02') <> s or (pg_temp.progress('aa02') ->> 'on_hold')::int <> 2
     or pg_temp.latest('aa02', pg_temp.x(71), 'save') <> 'held' then
    raise exception 'FAIL: award hold';
  end if;
  perform pg_temp.run('f001', format('select public.app_founder_release_award(%s, %L)', a, 'reviewed'));
  if not sim.in_pool(a) then raise exception 'FAIL: award release'; end if;
  raise notice 'PASS: holds: a held award leaves the pool and settlement, stays in the score, and returns when released';
end $$;

-- Points on integrity hold never enable qualification or settlement (founder, Nov 29).
-- The displayed lifetime score still includes them; the qualifying score does not.
do $$
declare h bigint; j bigint; r jsonb;
begin
  -- H: 200 CP goes on hold, then 2,400 more: 2,600 lifetime, 2,400 qualifying, so not eligible.
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy)
  values (pg_temp.g('aa04'), 'own_audience_referral', 200, true, 'recognized', 'gam2-v1', 'cp-test:h-held', true) returning id into h;
  perform pg_temp.run('f001', format('select public.app_founder_hold_award(%s, %L)', h, 'pair concentration under review'));
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy)
  values (pg_temp.g('aa04'), 'own_audience_referral', 2400, true, 'recognized', 'gam2-v1', 'cp-test:h-rest', true);
  r := pg_temp.progress('aa04');
  if (r ->> 'score')::int <> 2600 or (r ->> 'qualifying_score')::int <> 2400 or (r ->> 'meets_qualification_target')::boolean
     or r ->> 'qualification_state' <> 'not_eligible' or (r ->> 'on_hold')::int <> 200 then
    raise exception 'FAIL: held points created eligibility: %', r;
  end if;
  raise notice 'PASS: holds: held points stay in the displayed lifetime score (2,600) but not in the qualifying score (2,400), so they create no eligibility';
  -- J: eligible at 2,500, then 200 of it goes on hold: the founder can't approve at 2,300 qualifying.
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy)
  values (pg_temp.g('aa05'), 'own_audience_referral', 2300, true, 'recognized', 'gam2-v1', 'cp-test:j-rest', true);
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy)
  values (pg_temp.g('aa05'), 'own_audience_referral', 200, true, 'recognized', 'gam2-v1', 'cp-test:j-held', true) returning id into j;
  if pg_temp.progress('aa05') ->> 'qualification_state' <> 'eligible_awaiting_review' then
    raise exception 'FAIL: J did not become eligible at 2,500';
  end if;
  perform pg_temp.run('f001', format('select public.app_founder_hold_award(%s, %L)', j, 'reciprocal engagement under review'));
  if coalesce(pg_temp.call('f001', format('select public.app_founder_decide_connection_qualification(%L, true, %L)', pg_temp.g('aa05'), 'review')) ->> 'error', '')
     !~ 'below_target_without_held_points' or pg_temp.progress('aa05') ->> 'qualification_state' <> 'eligible_awaiting_review' then
    raise exception 'FAIL: a member at the target only with held points was approved';
  end if;
  raise notice 'PASS: holds: a member at 2,500 only with held points can''t be approved';
  -- Releasing H's hold: H reaches the target without held points and becomes eligible.
  perform pg_temp.run('f001', format('select public.app_founder_release_award(%s, %L)', h, 'reviewed, legitimate'));
  r := pg_temp.progress('aa04');
  if r ->> 'qualification_state' <> 'eligible_awaiting_review' or (r ->> 'qualifying_score')::int <> 2600 or not (r ->> 'meets_qualification_target')::boolean then
    raise exception 'FAIL: releasing the hold did not make H eligible: %', r;
  end if;
  raise notice 'PASS: holds: releasing the hold makes the member eligible for review';
end $$;
-- Held points never settle: J's held 200 gets no allocation while the rest of the pool settles.
do $$
declare j bigint := (select id from sim.points_ledger where source_key = 'cp-test:j-held'); sid bigint; total bigint; pool bigint;
begin
  perform pg_temp.run('f001', format('select public.app_founder_record_sim_revenue(%L, %L, %L, %L, 5000, %L)', '2025-04-01', 'content_ad', pg_temp.g('d001'), pg_temp.x(61), 'cp test'));
  pool := sim.open_pool_cents();
  total := (select sum(points) from sim.outstanding());
  sid := (pg_temp.call('f001', 'select to_jsonb(x) from public.app_founder_close_month(''2025-04-01'') x') ->> 'settlement_id')::bigint;
  if sid is null or exists (select 1 from sim.points_ledger where reverses = j and status = 'settled')
     or (select points from sim.settlement_lines where settlement_id = sid and member_id = pg_temp.g('aa05')) <> 2300
     or (select value_cents from sim.settlement_lines where settlement_id = sid and member_id = pg_temp.g('aa05')) <> pool * 2300 / total
     or not exists (select 1 from sim.points_ledger where reverses = (select id from sim.points_ledger where source_key = 'cp-test:j-rest') and status = 'settled')
     or pg_temp.score('aa05') <> 2500 then
    raise exception 'FAIL: held points settled, or the rest did not';
  end if;
  raise notice 'PASS: holds: held points get no allocation and never settle while the member''s other points settle; the lifetime score keeps them';
end $$;

-- ---------------------------------------------------------------------------
-- 11. Append-only; every row has a rule version; d6-v1 behaves as before.
do $$
begin
  if not (select bool_and(rule_version is not null) from sim.points_ledger) then
    raise exception 'FAIL: a ledger row has no rule version';
  end if;
  begin
    update sim.connection_rules set daily_issuance_cap = 1000;
    raise exception 'FAIL: the connection rules could be edited';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    update sim.unrewarded set reason = 'daily_limit';
    raise exception 'FAIL: the unrewarded record could be edited';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'PASS: rules, unrewarded records and the ledger stay append-only; every row names its rule version';
end $$;
select ops.set_economy_setting('owner', 'unified_economy', false, 'end of the connection test');
update sim.reward_settings set rule_version = 'd6-v1' where id;
insert into social.posts (id, author_id, body) values (pg_temp.x(990), pg_temp.g('c001'), 'C post under d6-v1');
do $$
begin
  perform pg_temp.run('9001', format('select public.app_like(%L)', pg_temp.x(990)));
  if exists (select 1 from sim.points_ledger where post_id = pg_temp.x(990)) then
    raise exception 'FAIL: d6-v1: a like or post earned points';
  end if;
  raise notice 'PASS: d6-v1 behaves as before (no like or post points)';
end $$;
update sim.reward_settings set rule_version = 'gam2-v1' where id;
