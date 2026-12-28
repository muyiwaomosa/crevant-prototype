-- TEST ONLY (throwaway databases). SP-PRODUCT-007 Porcelain video thumbnails, posters for existing videos (20270130700000).
--   1. The service role lists published post videos without a poster on live posts, every author's, newest first; never a
--      deleted, hidden or postered one, an open upload or a device test. The limit is 1 to 10; one upload is answered only
--      while it still qualifies.
--   2. Members and anonymous callers cannot list.
--   3. Storing a poster through svc_video_poster_stored, as the founder's Staging poster workflow does through the
--      post-media route, takes the video off the list and never replaces a poster.
--   4. Listing and storing posters write no view, qualified view, video session, award, ledger, impression, post or media
--      row: every count, and every view row, is exactly what it was.
--
--   A 02 creator   B 03 creator   V 04 viewer
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000c7c000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: vpr: %', what; end if;
end $$;
-- The service read, as the post-media route calls it: the rows as JSON, or the error.
create function pg_temp.list(n integer, one uuid default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role service_role;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into r from public.svc_videos_without_poster(n, one) x;
  reset role;
  return r;
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.list(integer, uuid) to authenticated, anon, service_role;
create function pg_temp.as_member(m text, n integer) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.svc_videos_without_poster(n, null);
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
grant execute on function pg_temp.as_member(text, integer) to authenticated, anon, service_role;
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
-- Every count a view, a qualified view or an award could touch, and the view rows themselves.
create function pg_temp.untouched() returns jsonb language sql as $$
  select jsonb_build_array(
    (select count(*) from social.post_views),
    (select md5(coalesce(string_agg(viewer_id::text || post_id::text || basis || viewed_at::text, ',' order by viewer_id, post_id), '')) from social.post_views),
    (select count(*) from sim.video_sessions), (select count(*) from sim.qualifications), (select count(*) from sim.qualification_decisions),
    (select count(*) from sim.reading_qualifications), (select count(*) from sim.shadow_qualifications), (select count(*) from sim.shadow_ledger),
    (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.loyalty_cp_awards),
    (select count(*) from sim.loyalty_awards), (select count(*) from ads.impressions),
    (select count(*) from social.posts), (select count(*) from social.post_media)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'vpr-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04']) n;
reset role;
update public.profiles set username = 'vpr_' || right(id::text, 2), display_name = 'Vpr ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000c7c000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('vpr-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'vpr-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'vpr-test') from unnest(array['02', '03', '04']) n;

\o
do $$
declare
  a1 uuid; a2 uuid; b1 uuid; a_del uuid; a_hid uuid; a_post uuid; a_open uuid; a_test uuid;
  l jsonb; before jsonb;
begin
  -- Earlier test files leave posterless videos of their own behind; inside this transaction (rolled back at the end) they
  -- count as postered, so the list holds this file's videos only.
  update social.media_uploads set feed_bytes = 1
  where kind = 'video' and feed_bytes is null and user_id::text not like '00000000-0000-4000-8000-0000c7c000%';
  a1 := pg_temp.video('02', 'a1', interval '1 hour');
  b1 := pg_temp.video('03', 'b1', interval '2 hours');
  a2 := pg_temp.video('02', 'a2', interval '3 hours');
  a_del := pg_temp.video('02', 'deleted', interval '10 minutes');
  update social.posts set deleted_at = now() where id = pg_temp.post_of(a_del);
  a_hid := pg_temp.video('03', 'hidden', interval '20 minutes');
  update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.post_of(a_hid);
  a_post := pg_temp.video('02', 'postered', interval '30 minutes', true);
  a_open := pg_temp.video('02', 'open', interval '40 minutes', false, 'stored');
  a_test := pg_temp.video('02', 'device test', interval '50 minutes', false, 'stored', 'device_test');
  -- A viewer has seen two of the posts already: their rows must stay exactly as they are.
  insert into social.post_views (viewer_id, post_id, basis, viewed_at)
  values (pg_temp.u('04'), pg_temp.post_of(a1), 'played', now() - interval '5 minutes'),
         (pg_temp.u('04'), pg_temp.post_of(b1), 'visible', now() - interval '6 minutes');

  -- 1. The service list.
  before := pg_temp.untouched();
  l := pg_temp.list(10);
  perform pg_temp.ok(jsonb_array_length(l) = 3, 'three listed: ' || l::text);
  perform pg_temp.ok((l -> 0 ->> 'upload_id')::uuid = a1 and (l -> 1 ->> 'upload_id')::uuid = b1 and (l -> 2 ->> 'upload_id')::uuid = a2,
                     'every author''s, newest first: ' || l::text);
  perform pg_temp.ok(l -> 0 ->> 'video_path' = pg_temp.u('02')::text || '/' || a1::text || '.mp4'
                     and l -> 0 ->> 'poster_path' = pg_temp.u('02')::text || '/' || a1::text || '-poster.jpg', 'the paths chosen at upload');
  perform pg_temp.ok(jsonb_array_length(pg_temp.list(1)) = 1, 'a limit of one lists one');
  perform pg_temp.ok(pg_temp.list(0) ->> 'error' = 'invalid_request' and pg_temp.list(11) ->> 'error' = 'invalid_request', 'the limit is 1 to 10');
  perform pg_temp.ok((pg_temp.list(1, b1) -> 0 ->> 'upload_id')::uuid = b1 and jsonb_array_length(pg_temp.list(1, b1)) = 1, 'one upload, while it qualifies');
  foreach l in array array[to_jsonb(a_del), to_jsonb(a_hid), to_jsonb(a_post), to_jsonb(a_open), to_jsonb(a_test)] loop
    perform pg_temp.ok(pg_temp.list(1, (l #>> '{}')::uuid) = '[]'::jsonb, 'never a deleted, hidden, postered, open or device test video: ' || l::text);
  end loop;
  raise notice 'PASS: vpr: the service role lists posterless live post videos, newest first, at most ten; never a removed, postered or open one';

  -- 2. Members and anonymous callers cannot.
  perform pg_temp.ok(pg_temp.as_member('02', 3) ~ 'permission denied', 'a creator cannot list');
  perform pg_temp.ok(pg_temp.as_member('01', 3) ~ 'permission denied', 'the founder''s member session cannot list');
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin
    perform public.svc_videos_without_poster(1, null);
    reset role;
    raise exception 'FAIL: vpr: anonymous callers listed';
  exception when insufficient_privilege then
    reset role;
  end;
  raise notice 'PASS: vpr: members and anonymous callers cannot list';

  -- 3. Storing posters, as the workflow does.
  perform pg_temp.ok(pg_temp.svc(a1, 48000) is null and pg_temp.svc(b1, 52000) is null, 'the posters are recorded');
  perform pg_temp.ok(pg_temp.svc(a1, 30000) ~ 'not_found' and (select feed_bytes from social.media_uploads where id = a1) = 48000, 'a poster is never replaced');
  l := pg_temp.list(10);
  perform pg_temp.ok(jsonb_array_length(l) = 1 and (l -> 0 ->> 'upload_id')::uuid = a2, 'the list moves on to a2: ' || l::text);
  perform pg_temp.ok(pg_temp.list(1, a1) = '[]'::jsonb, 'a postered upload is no longer answered');
  raise notice 'PASS: vpr: a stored poster takes the video off the list and is never replaced';

  -- 4. Nothing else written.
  perform pg_temp.ok(pg_temp.untouched() = before, 'views, qualified views, sessions, awards, ledgers, impressions, posts and media unchanged: '
                     || before::text || ' then ' || pg_temp.untouched()::text);
  raise notice 'PASS: vpr: listing and storing posters change no view, qualified view, video session, award, ledger, impression, post or media row';
end $$;
\o /dev/null

rollback;
