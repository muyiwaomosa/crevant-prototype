-- TEST ONLY (throwaway databases). Video measurement and the Monetization Lab (20270202000000). One transaction, rolled back.
-- Proves:
--   1. Off by default: nothing can be recorded; the founder still reads the (empty) totals.
--   2. A play is recorded from the server's own length and size, only grows, and names no member; bad reports are refused.
--   3. Only a video the caller can see; a reaction's clip by its place.
--   4. Ad chances (by 20270205000000's rules): only videos of 3 minutes or more by someone else that were chosen, breaks only where
--      playback passed them.
--   5. The founder's and testers' plays are kept apart. 6. The assumptions: the founder's alone, bounded, each change kept.
--   7. No point, viewing session, view or ad row is written.
--
--   01 founder  02 member  03 author  04 tester
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000f1de00' || n)::uuid $$;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: video measurement: %', what; end if;
end $$;
create function pg_temp.play(m text, id text, post text, chosen boolean, watched bigint, loaded bigint, passed int default 0, piece int default null) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_video_play(%L, %L, %L, %s, %s, %s, %L)::text)', pg_temp.u(id), pg_temp.u(post), chosen, watched, loaded, passed, piece)) $$;
create function pg_temp.save(m text, cpm int, fill int, creator int, watch int, usd numeric, cad numeric, d text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_founder_video_lab_save(%s, %s, %s, %s, %L, %s, %L)::text)', cpm, fill, creator, watch, usd, cad, d)) $$;
create function pg_temp.report() returns jsonb language sql as $$ select pg_temp.q('01', 'select public.app_founder_video_lab(30)') $$;
create function pg_temp.band(n int) returns jsonb language sql as $$ select pg_temp.report() -> 'bands' -> (n - 1) $$;
create function pg_temp.other() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.video_sessions), (select count(*) from social.post_views),
                        (select count(*) from ads.impressions), (select count(*) from ops.ad_test_views)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'vlab-' || n || '@example.test', now(), '{}', now() from unnest(array['01', '02', '03', '04']) n;
reset role;
select ops.set_external_access('video lab', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('video lab', null, null, null, null, 'video lab test: none required');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'video lab');
select ops.grant_member_access(pg_temp.u('04'), 'tester', 'video lab');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'video lab') from unnest(array['02', '03']) n;
update public.profiles set username = 'vlab_' || right(id::text, 2), display_name = 'Video lab ' || right(id::text, 2) where id in (select id from auth.users where email like 'vlab-%');
insert into ops.age_attestations (user_id, wording_version, source) select id, 'adult-v1', 'test' from auth.users where email like 'vlab-%' on conflict do nothing;

-- Longer videos than today's 5 minutes don't exist yet: this test alone lifts the stored limits, to prove the longer lengths.
alter table social.media_uploads drop constraint if exists media_uploads_duration_ms_check;
alter table social.media_uploads drop constraint if exists media_uploads_full_bytes_check;
-- Four videos of 03: 40 seconds, 2 minutes, 9 minutes and 15 minutes, 100,000 bytes a second. 80: a text post. 95: a reaction by 03.
insert into social.posts (id, author_id, body) select pg_temp.u(p), pg_temp.u('03'), 'Video ' || p from unnest(array['91', '92', '93', '94', '80', '95']) p;
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, duration_ms, codec, declared_bytes)
select pg_temp.u(m), pg_temp.u('03'), 'video', pg_temp.u('03') || '/' || pg_temp.u(m) || '.mp4', pg_temp.u('03') || '/' || pg_temp.u(m) || '-poster.jpg', 'published', 1280, 720, s * 100000, 1000, now(), s * 1000, 'avc1', 1000
from (values ('a1', 40), ('a2', 120), ('a3', 540), ('a4', 900), ('a5', 30)) x(m, s);
insert into social.post_media (post_id, upload_id, kind) select pg_temp.u('9' || n), pg_temp.u('a' || n), 'video' from generate_series(1, 4) n;
insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (pg_temp.u('95'), pg_temp.u('03'), pg_temp.u('80'), pg_temp.u('02'));
insert into social.take_segments (take_id, position, placement, upload_id, duration_ms) values (pg_temp.u('95'), 2, 'before', pg_temp.u('a5'), 30000);

-- 1. Off.
select pg_temp.ok(not ops.feature_on('video_measurement'), 'the switch starts off');
select pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'video_measurement')::boolean = false, 'app_features says off');
select pg_temp.ok(pg_temp.play('02', 'b1', '91', true, 5000, 5000) ->> 'error' = 'not_available', 'nothing is recorded while off');
select pg_temp.ok(pg_temp.report() @> '{"on": false, "since": null, "team": {"plays": 0, "bytes": 0, "watched": 0}, "settings": {"cpm_cents": 600, "fill": 100, "creator": 50, "watch": 50, "usd_per_gb": 0.09, "cad_per_usd": 1.4426, "rate_date": "2026-12-30"}}'
                  and jsonb_array_length(pg_temp.report() -> 'bands') = 4, 'the founder reads empty totals: ' || pg_temp.report()::text);

-- 2. On. The whole play is reported each time; only the highest stands.
update ops.feature_switches set enabled = true where feature = 'video_measurement';
select pg_temp.other() as other_before \gset
select pg_temp.ok(not (pg_temp.play('02', 'b1', '91', false, 5000, 10000) ? 'error'), 'a play is recorded');
select pg_temp.play('02', 'b1', '91', true, 20000, 40000), pg_temp.play('02', 'b1', '91', false, 3000, 1000);
select pg_temp.ok((select (day, band, minutes, team, own, reaction, chosen, watched_s, bytes) = ((now() at time zone 'America/Toronto')::date, 1::smallint, 0::smallint, false, false, false, true, 20, 4000000::bigint)
                   from ops.video_plays where id = pg_temp.u('b1')), 'numbers only grow');
select pg_temp.play('02', 'b2', '91', true, 9000000, 9000000);
select pg_temp.ok((select watched_s = 160 and bytes = 4000000 from ops.video_plays where id = pg_temp.u('b2')), 'at most four times the video, and never more than its file');
select pg_temp.play('02', 'b1', '92', true, 60000, 60000);
select pg_temp.ok((select band = 1 and watched_s = 20 from ops.video_plays where id = pg_temp.u('b1')), 'a play can''t turn into one of a video of another length');
select pg_temp.ok(pg_temp.play('02', 'b9', '91', true, -1, 0) ->> 'error' = 'invalid_request' and pg_temp.play('02', 'b9', '91', true, 1, 1, -1) ->> 'error' = 'invalid_request', 'bad numbers are refused');
select pg_temp.ok(pg_temp.q('02', 'select count(*) from ops.' || t) ->> 'error' like '%denied%', 'members can''t read ' || t) from unnest(array['video_plays', 'video_lab_settings']) t;
delete from ops.video_plays;

-- 3. Only a video the caller can see.
select pg_temp.ok(pg_temp.play('02', 'b3', '80', true, 5000, 5000) ->> 'error' = 'not_found', 'not a video');
select pg_temp.ok(pg_temp.play('02', 'b3', '95', true, 5000, 5000, 0, 1) ->> 'error' = 'not_found', 'a place with no clip');
select pg_temp.play('02', 'b3', '95', true, 30000, 30000, 0, 2);
select pg_temp.ok((select reaction and band = 1 and bytes = 3000000 from ops.video_plays where id = pg_temp.u('b3')), 'a reaction''s clip');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('03'), pg_temp.u('02'));
select pg_temp.ok(pg_temp.play('02', 'b4', '91', true, 5000, 5000) ->> 'error' = 'not_found', 'never across a block');
delete from social.blocks where blocker_id = pg_temp.u('03');
delete from ops.video_plays;

-- 4. Ad chances. 9 minutes: before it, and at 4 minutes. 15 minutes: before it, at 5 and at 10.
select pg_temp.play('02', 'c1', '93', true, 60000, 90000, 2),                  -- stopped after a minute: before only
       pg_temp.play('02', 'c2', '93', true, 500000, 540000, 510),              -- minutes 1 to 8: before and at 4
       pg_temp.play('02', 'c3', '93', false, 500000, 540000, 510),             -- Home playing by itself: none
       pg_temp.play('03', 'c4', '93', true, 500000, 540000, 510),              -- the author's own: none
       pg_temp.play('02', 'c5', '94', true, 900000, 900000, (1 << 15) - 2),    -- all of it: before, at 5 and at 10
       pg_temp.play('02', 'c6', '92', true, 120000, 120000, 2);                -- 2 minutes: none
select pg_temp.ok(pg_temp.band(3) = '{"band": 3, "plays": 4, "chosen": 3, "watched": 1560, "watched_chosen": 1060, "bytes": 171000000, "before_ads": 2, "break_ads": 1, "videos": 1, "file_bytes": 54000000, "file_seconds": 540}', '8 to 14 minutes: ' || pg_temp.band(3)::text);
select pg_temp.ok(pg_temp.band(4) @> '{"plays": 1, "before_ads": 1, "break_ads": 2, "bytes": 90000000}', 'from 15 minutes: ' || pg_temp.band(4)::text);
select pg_temp.ok(pg_temp.band(1) @> '{"plays": 1, "before_ads": 0, "break_ads": 0}', 'under 3 minutes no video ad');

-- 5. The founder and testers.
select pg_temp.play('01', 'd1', '94', true, 900000, 900000, (1 << 15) - 2), pg_temp.play('04', 'd2', '91', true, 40000, 40000);
select pg_temp.ok(pg_temp.report() -> 'team' = '{"plays": 2, "watched": 940, "bytes": 94000000}' and pg_temp.band(4) @> '{"plays": 1, "before_ads": 1}', 'the founder and testers are kept apart');
select pg_temp.ok(pg_temp.other() = :'other_before', 'nothing economic, no viewing session, view or ad is written');

-- 6. The assumptions.
select pg_temp.ok(pg_temp.q('02', 'select public.app_founder_video_lab(30)') ? 'error' and pg_temp.save('02', 600, 100, 50, 50, 0.09, 1.4, '2026-12-30') ? 'error', 'a member can''t read the lab or change it');
select pg_temp.ok(bool_and(pg_temp.save('01', c, f, r, w, u, x, d) ->> 'error' = 'invalid_request'), 'out of bounds is refused')
from (values (-1, 100, 50, 50, 0.09, 1.4, '2026-12-30'), (600, 101, 50, 50, 0.09, 1.4, '2026-12-30'), (600, 100, 101, 50, 0.09, 1.4, '2026-12-30'), (600, 100, 50, 0, 0.09, 1.4, '2026-12-30'),
             (600, 100, 50, 50, 11, 1.4, '2026-12-30'), (600, 100, 50, 50, 0.09, 0.1, '2026-12-30'), (600, 100, 50, 50, 0.09, 1.4, '2999-01-01'), (600, 100, 50, 50, 'NaN', 1.4, '2026-12-30')) x(c, f, r, w, u, x, d);
select pg_temp.save('01', 600, 100, 50, 50, 0.09, 1.4426, '2026-12-30'), pg_temp.save('01', 1200, 70, 45, 40, 0.03, 1.39, '2026-12-31');
select pg_temp.ok((select count(*) from ops.video_lab_settings) = 2, 'a change is a new row, no change is none');
select pg_temp.ok(pg_temp.report() -> 'settings' = '{"cpm_cents": 1200, "fill": 70, "creator": 45, "watch": 40, "usd_per_gb": 0.03, "cad_per_usd": 1.39, "rate_date": "2026-12-31"}', 'the assumptions are read back: ' || (pg_temp.report() ->> 'settings'));
update ops.feature_switches set enabled = false where feature = 'video_measurement';
select pg_temp.ok((pg_temp.report() -> 'team' ->> 'plays')::int = 2, 'still readable once off');

\o
select 'PASS: video measurement: off by default, plays without a member, post or time, the server''s own length and size, ad chances only on long chosen videos, the founder and testers apart, assumptions bounded and kept, nothing economic' as result;
rollback;
