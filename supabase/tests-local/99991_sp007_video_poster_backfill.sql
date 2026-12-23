-- TEST ONLY (throwaway databases). SP-PRODUCT-007 Porcelain video thumbnails, poster backfill (20270130600000).
--   1. The owner lists at most three of their own live video posts without a poster, newest first; never a deleted,
--      hidden or postered one, a device test or someone else's; another member lists only their own. The limit is 1 to 3.
--   2. app_video_upload_paths answers for the owner's posterless published video on a live post (status published, no
--      poster), never to another member, never for a deleted, hidden or postered one; open uploads keep their 24 hours.
--   3. svc_video_poster_stored records that poster once: a second one is refused (never replaced), as are a deleted or
--      hidden post's and a postered one; the 200 KB bound holds; the list then moves on.
--   4. With video playback off the list is empty.
--   5. Reading and adding a poster write no view, video session, award or ledger row; anonymous callers are refused.
--
--   A 02 owner   B 03 another member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000c7b000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon, service_role;
-- The service step, as the post-media Edge Function calls it: null when it succeeds, else the error.
create function pg_temp.svc(upload uuid, bytes integer) returns text language plpgsql as $$
begin
  set local role service_role;
  perform public.svc_video_poster_stored(upload, bytes);
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
grant execute on function pg_temp.svc(uuid, integer) to authenticated, anon, service_role;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: vpb: %', what; end if;
end $$;
create function pg_temp.list(m text, n integer default 3) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.app_my_videos_without_poster(%s) x', n)) $$;
create function pg_temp.paths(m text, upload uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.app_video_upload_paths(%L::uuid) x', upload)) $$;
-- A video upload of the member's own, published on a post of theirs unless status says otherwise; returns the upload.
create function pg_temp.video(m text, tag text, age interval, poster boolean default false, status text default 'published',
                              purpose text default 'post') returns uuid language plpgsql as $$
declare
  up uuid := gen_random_uuid();
  p uuid;
begin
  insert into social.media_uploads (id, user_id, kind, purpose, full_path, feed_path, status, width, height, full_bytes, feed_bytes,
                                    duration_ms, codec, declared_bytes, created_at, stored_at, finished_at)
  values (up, pg_temp.u(m), 'video', purpose, pg_temp.u(m)::text || '/' || up::text || '.mp4', pg_temp.u(m)::text || '/' || up::text || '-poster.jpg',
          status, 1280, 720, 5000000, case when poster then 60000 end, 20000, 'avc1', 5000000,
          now() - age, now() - age, case when status = 'published' then now() - age end);
  if status = 'published' then
    insert into social.posts (author_id, body, client_request_id, media_kind, created_at)
    values (pg_temp.u(m), 'Video ' || tag, gen_random_uuid(), 'video', now() - age) returning id into p;
    insert into social.post_media (post_id, upload_id, kind) values (p, up, 'video');
  end if;
  return up;
end $$;
create function pg_temp.post_of(up uuid) returns uuid language sql as $$ select post_id from social.post_media where upload_id = up $$;
create function pg_temp.untouched() returns jsonb language sql as $$
  select jsonb_build_array((select count(*) from sim.video_sessions), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                           (select count(*) from social.posts), (select count(*) from social.post_media)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'vpb-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03']) n;
reset role;
update public.profiles set username = 'vpb_' || right(id::text, 2), display_name = 'Vpb ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000c7b000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('vpb-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'vpb-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'vpb-test') from unnest(array['02', '03']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'vpb test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'vpb test: none required');
update ops.feature_switches set enabled = true where feature = 'video_playback';

\o
do $$
declare
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a_del uuid; a_hid uuid; a_post uuid; a_test uuid; a_old uuid; a_open uuid; b1 uuid;
  l jsonb; before jsonb;
begin
  -- Newest first: a1 is the newest posterless live video.
  a1 := pg_temp.video('02', 'a1', interval '1 hour');
  a2 := pg_temp.video('02', 'a2', interval '2 hours');
  a3 := pg_temp.video('02', 'a3', interval '3 hours');
  a4 := pg_temp.video('02', 'a4', interval '4 hours');
  a_del := pg_temp.video('02', 'deleted', interval '10 minutes');
  update social.posts set deleted_at = now() where id = pg_temp.post_of(a_del);
  a_hid := pg_temp.video('02', 'hidden', interval '20 minutes');
  update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.post_of(a_hid);
  a_post := pg_temp.video('02', 'postered', interval '30 minutes', true);
  a_test := pg_temp.video('02', 'device test', interval '40 minutes', false, 'stored', 'device_test');
  a_old := pg_temp.video('02', 'open, older than a day', interval '25 hours', false, 'stored');
  a_open := pg_temp.video('02', 'open', interval '50 minutes', false, 'stored');
  b1 := pg_temp.video('03', 'b1', interval '5 minutes');

  -- 1. The owner's list.
  l := pg_temp.list('02');
  perform pg_temp.ok(jsonb_array_length(l) = 3, 'three listed: ' || l::text);
  perform pg_temp.ok((l -> 0 ->> 'upload_id')::uuid = a1 and (l -> 1 ->> 'upload_id')::uuid = a2 and (l -> 2 ->> 'upload_id')::uuid = a3,
                     'newest first, a1 a2 a3: ' || l::text);
  perform pg_temp.ok((l -> 0 ->> 'post_id')::uuid = pg_temp.post_of(a1), 'the post id is the post''s');
  perform pg_temp.ok(jsonb_array_length(pg_temp.list('02', 1)) = 1, 'a limit of one lists one');
  perform pg_temp.ok(pg_temp.list('02', 4) ->> 'error' = 'invalid_request' and pg_temp.list('02', 0) ->> 'error' = 'invalid_request', 'the limit is 1 to 3');
  l := pg_temp.list('03');
  perform pg_temp.ok(jsonb_array_length(l) = 1 and (l -> 0 ->> 'upload_id')::uuid = b1, 'B lists only B''s own: ' || l::text);
  raise notice 'PASS: vpb: the owner lists at most three of their own posterless live videos, newest first; another member only their own';

  -- 2. Paths: the owner's posterless published video on a live post, and nothing else new.
  l := pg_temp.paths('02', a1);
  perform pg_temp.ok(jsonb_array_length(l) = 1 and l -> 0 ->> 'status' = 'published' and (l -> 0 ->> 'has_poster')::boolean = false
                     and l -> 0 ->> 'poster_path' = pg_temp.u('02')::text || '/' || a1::text || '-poster.jpg', 'the owner gets the poster path: ' || l::text);
  perform pg_temp.ok(pg_temp.paths('03', a1) = '[]'::jsonb, 'another member gets nothing');
  perform pg_temp.ok(pg_temp.paths('02', a_del) = '[]'::jsonb, 'nothing for a deleted post');
  perform pg_temp.ok(pg_temp.paths('02', a_hid) = '[]'::jsonb, 'nothing for a hidden post');
  perform pg_temp.ok(pg_temp.paths('02', a_post) = '[]'::jsonb, 'nothing for a video with a poster');
  perform pg_temp.ok(pg_temp.paths('02', a_old) = '[]'::jsonb, 'an open upload older than a day stays closed');
  perform pg_temp.ok(jsonb_array_length(pg_temp.paths('02', a_open)) = 1 and jsonb_array_length(pg_temp.paths('02', a_test)) = 1,
                     'open uploads and device tests answer as before');
  raise notice 'PASS: vpb: paths answer for the owner''s posterless live video only; open uploads keep their 24 hours';

  -- 5 (first half). Reads write nothing.
  before := pg_temp.untouched();
  perform pg_temp.list('02'); perform pg_temp.list('03'); perform pg_temp.paths('02', a1); perform pg_temp.paths('03', a1);

  -- 3. The poster, once.
  perform pg_temp.ok(pg_temp.svc(a1, 204801) ~ 'invalid_request', 'over 200 KB is refused');
  perform pg_temp.ok(pg_temp.svc(a1, 50000) is null, 'the owner''s missing poster is recorded');
  perform pg_temp.ok((select feed_bytes from social.media_uploads where id = a1) = 50000, 'its size is kept');
  perform pg_temp.ok(pg_temp.svc(a1, 40000) ~ 'not_found' and (select feed_bytes from social.media_uploads where id = a1) = 50000, 'a poster is never replaced');
  perform pg_temp.ok(pg_temp.svc(a_del, 40000) ~ 'not_found', 'a deleted post''s video is refused');
  perform pg_temp.ok(pg_temp.svc(a_hid, 40000) ~ 'not_found', 'a hidden post''s video is refused');
  perform pg_temp.ok(pg_temp.svc(a_post, 40000) ~ 'not_found' and (select feed_bytes from social.media_uploads where id = a_post) = 60000, 'a postered video is refused');
  perform pg_temp.ok(pg_temp.paths('02', a1) = '[]'::jsonb, 'once postered, paths are closed again');
  l := pg_temp.list('02');
  perform pg_temp.ok((l -> 0 ->> 'upload_id')::uuid = a2 and (l -> 2 ->> 'upload_id')::uuid = a4, 'the list moves on to a2 a3 a4: ' || l::text);
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(public.svc_video_poster_stored(gen_random_uuid(), 1))') ->> 'error' ~ 'permission denied', 'members cannot call the service step');
  raise notice 'PASS: vpb: a missing poster is recorded once and never replaced; removed posts and postered videos are refused; 200 KB holds';

  -- 5. Nothing else written.
  perform pg_temp.ok(pg_temp.untouched() = before, 'no view, session, award, ledger, post or media row written');
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin
    perform public.app_my_videos_without_poster(3);
    reset role;
    raise exception 'FAIL: vpb: anonymous callers listed';
  exception when insufficient_privilege then
    reset role;
  end;
  raise notice 'PASS: vpb: reading and adding a poster write nothing else; anonymous callers are refused';

  -- 4. Playback off: nothing listed.
  update ops.feature_switches set enabled = false where feature = 'video_playback';
  perform pg_temp.ok(pg_temp.list('02') = '[]'::jsonb, 'nothing while video playback is off');
  update ops.feature_switches set enabled = true where feature = 'video_playback';
  raise notice 'PASS: vpb: nothing is listed while video playback is off';
end $$;
\o /dev/null

rollback;
