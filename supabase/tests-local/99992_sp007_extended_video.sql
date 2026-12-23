-- TEST ONLY (throwaway databases). SP-PRODUCT-007 extended video (20270130700000).
--   1. app_video_status: 900 seconds and 314572800 bytes for originals, 300 seconds for reactions, the member allowance
--      from ops.media_settings (1 GiB by default).
--   2. app_video_upload_begin accepts 899999 and 900000 ms and 314572800 bytes; refuses 900001 ms and 314572801 bytes.
--   3. svc_video_upload_stored accepts 900000 ms at 314572800 bytes (exactly as declared); refuses 900001 ms and a size
--      over 314572800 or other than declared.
--   4. Uploads on their way count at 300 MiB: four leave no room in the default 1 GiB; at 3 GiB (the Staging allowance),
--      eleven.
--   5. A reaction's own video: 300000 ms accepted, 300001 ms refused (video_too_long), the refused reaction leaving no
--      row; a reaction without video unaffected. Sequenced takes keep 300 seconds of clips (each and in all); a moment
--      may sit at 899999 ms in a 15-minute original, never past 900000.
--   6. Nothing here writes a view, video session, award or ledger row.
--
--   01 founder (and video tester)   02 member   03 reactor
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e7f000' || n)::uuid $$;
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
create function pg_temp.svc(upload uuid, bytes integer, ms integer) returns text language plpgsql as $$
begin
  set local role service_role;
  perform public.svc_video_upload_stored(upload, bytes, 1280, 720, ms, 'avc1');
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
grant execute on function pg_temp.svc(uuid, integer, integer) to authenticated, anon, service_role;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: extended video: %', what; end if;
end $$;
create function pg_temp.begin_upload(m text, bytes bigint, ms bigint) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(x) from public.app_video_upload_begin(%s, %s, ''device_test'') x', bytes, ms)) $$;
-- A stored or published video of the member's own, of the given length; returns the upload.
create function pg_temp.video(m text, ms integer, publish boolean) returns uuid language plpgsql as $$
declare
  up uuid := gen_random_uuid();
  p uuid;
begin
  insert into social.media_uploads (id, user_id, kind, purpose, full_path, feed_path, status, width, height, full_bytes, feed_bytes,
                                    duration_ms, codec, declared_bytes, created_at, stored_at, finished_at)
  values (up, pg_temp.u(m), 'video', 'post', pg_temp.u(m)::text || '/' || up::text || '.mp4', pg_temp.u(m)::text || '/' || up::text || '-poster.jpg',
          case when publish then 'published' else 'stored' end, 1280, 720, 5000000, 60000, ms, 'avc1', 5000000,
          now(), now(), case when publish then now() end);
  if publish then
    insert into social.posts (author_id, body, client_request_id, media_kind) values (pg_temp.u(m), 'Video', gen_random_uuid(), 'video') returning id into p;
    insert into social.post_media (post_id, upload_id, kind) values (p, up, 'video');
  end if;
  return up;
end $$;
create function pg_temp.post_of(up uuid) returns uuid language sql as $$ select post_id from social.post_media where upload_id = up $$;
-- A reaction row on a post, as app_create_reaction and sequenced takes insert it: null when accepted, else the error.
create function pg_temp.react(post uuid, original uuid) returns text language plpgsql as $$
begin
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  values (post, pg_temp.u('03'), original, pg_temp.u('02'));
  return null;
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.untouched() returns jsonb language sql as $$
  select jsonb_build_array((select count(*) from sim.video_sessions), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'evx-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03']) n;
reset role;
update public.profiles set username = 'evx_' || right(id::text, 2), display_name = 'Evx ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e7f000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('evx-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'evx-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'evx-test') from unnest(array['02', '03']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'evx test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'evx test: none required');

\o
do $$
declare
  s jsonb; r jsonb; before jsonb := pg_temp.untouched();
  up_ok uuid; up_long uuid; original uuid; take_ok uuid; take_long uuid; take_text uuid; n integer;
begin
  -- 1. The limits the app reads.
  s := pg_temp.q('02', 'select public.app_video_status()');
  perform pg_temp.ok((s->>'max_seconds')::int = 900 and (s->>'max_bytes')::bigint = 314572800 and (s->>'reaction_max_seconds')::int = 300
                     and (s->>'member_cap_bytes')::bigint = 1073741824 and (s->>'daily_limit')::int = 5 and (s->>'max_source_bytes')::bigint = 2147483648,
                     'app_video_status answers ' || s::text);

  -- 2. Authorising an upload: 15 minutes and 300 MiB, not a byte or a millisecond more.
  r := pg_temp.begin_upload('01', 314572801, 1000);
  perform pg_temp.ok(r->>'error' = 'video_too_large', '314572801 bytes: ' || r::text);
  r := pg_temp.begin_upload('01', 1000, 900001);
  perform pg_temp.ok(r->>'error' = 'video_too_long', '900001 ms: ' || r::text);
  r := pg_temp.begin_upload('01', 1000, 899999);
  perform pg_temp.ok(r ? 'upload_id', '899999 ms: ' || r::text);
  r := pg_temp.begin_upload('01', 314572800, 900000);
  perform pg_temp.ok(r ? 'upload_id', '900000 ms at 314572800 bytes: ' || r::text);
  up_ok := (r->>'upload_id')::uuid;

  -- 3. The stored file's header, as the post-media Edge Function reports it.
  perform pg_temp.ok(pg_temp.svc(up_ok, 314572800, 900001) = 'video_too_long', 'a stored 900001 ms video is refused');
  perform pg_temp.ok(pg_temp.svc(up_ok, 314572801, 900000) = 'video_size', 'a stored file over 314572800 bytes is refused');
  perform pg_temp.ok(pg_temp.svc(up_ok, 314572799, 900000) = 'video_size', 'a stored file other than declared is refused');
  perform pg_temp.ok(pg_temp.svc(up_ok, 314572800, 900000) is null, 'a stored 900000 ms video of 314572800 bytes is accepted');
  perform pg_temp.ok((select duration_ms = 900000 and full_bytes = 314572800 and status = 'stored' from social.media_uploads where id = up_ok), 'the stored row');

  -- 4. Uploads on their way count at 300 MiB, like a stored 300 MiB video. 01 holds two (the stored one and the pending
  -- 899999 ms one); an upload is allowed while what they hold plus its declared size stays within the allowance, so two
  -- more fit in 1 GiB and a fifth does not.
  r := pg_temp.begin_upload('01', 1000, 1000);
  perform pg_temp.ok(r ? 'upload_id', 'a third upload within 1 GiB: ' || r::text);
  r := pg_temp.begin_upload('01', 1000, 1000);
  perform pg_temp.ok(r ? 'upload_id', 'a fourth upload within 1 GiB: ' || r::text);
  r := pg_temp.begin_upload('01', 1000, 1000);
  perform pg_temp.ok(r->>'error' = 'video_quota', 'a fifth upload is over 1 GiB: ' || r::text);
  -- The Staging allowance (scripts/db/staging-video-member-cap.sql sets this value): eleven in all fit in 3 GiB.
  update ops.media_settings set video_member_cap_bytes = 3221225472 where id;
  perform pg_temp.ok((pg_temp.q('01', 'select public.app_video_status()')->>'member_cap_bytes')::bigint = 3221225472, 'the status reads the allowance');
  loop
    r := pg_temp.begin_upload('01', 1000, 1000);
    exit when r ? 'error';
  end loop;
  n := (select count(*) from social.media_uploads where user_id = pg_temp.u('01') and kind = 'video' and status in ('pending', 'stored'));
  perform pg_temp.ok(n = 11 and r->>'error' = 'video_quota', format('at 3 GiB, %s uploads in all (expected 11), then %s', n, r));
  update ops.media_settings set video_member_cap_bytes = 1073741824 where id;
  begin
    update ops.media_settings set video_member_cap_bytes = 1073741823 where id;
    raise exception 'FAIL: extended video: an allowance under 1 GiB was accepted';
  exception when check_violation then null;
  end;

  -- 5. Reactions stay at 5 minutes, whatever path inserts them.
  original := pg_temp.post_of(pg_temp.video('02', 900000, true));
  take_ok := pg_temp.post_of(pg_temp.video('03', 300000, true));
  take_long := pg_temp.post_of(pg_temp.video('03', 300001, true));
  insert into social.posts (author_id, body, client_request_id) values (pg_temp.u('03'), 'A written take', gen_random_uuid()) returning id into take_text;
  perform pg_temp.ok(pg_temp.react(take_long, original) = 'video_too_long', 'a 300001 ms video reaction is refused');
  perform pg_temp.ok(not exists (select 1 from social.reactions where post_id = take_long), 'the refused reaction left no row');
  perform pg_temp.ok(pg_temp.react(take_ok, original) is null, 'a 300000 ms video reaction is accepted');
  -- One take per member per original, so the written take reacts to another 15-minute original.
  r := coalesce(to_jsonb(pg_temp.react(take_text, pg_temp.post_of(pg_temp.video('02', 900000, true)))), 'null'::jsonb);
  perform pg_temp.ok(r = 'null'::jsonb, 'a written reaction is unaffected: ' || r::text);
  perform pg_temp.ok(position('social.reactions' in pg_get_functiondef('public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) > 0,
                     'app_create_reaction inserts the reaction row the check guards');
  -- Sequenced takes: clips keep 300 seconds each and in all; a moment may sit anywhere in a 15-minute original.
  perform pg_temp.ok(position('v_total > 300000' in pg_get_functiondef('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure)) > 0
                     and pg_get_constraintdef((select oid from pg_constraint where conname = 'take_segments_duration_ms_check')) ~ '300000',
                     'sequenced clips keep their 300 second limits');
  insert into social.take_segments (take_id, position, placement, at_ms, body) values (take_text, 1, 'alongside', 899999, 'At 14:59');
  insert into social.take_segments (take_id, position, placement, at_ms, body) values (take_text, 2, 'pause', 900000, 'At 15:00');
  begin
    insert into social.take_segments (take_id, position, placement, at_ms, body) values (take_text, 3, 'pause', 900001, 'Past 15:00');
    raise exception 'FAIL: extended video: a moment past 900000 ms was accepted';
  exception when check_violation then null;
  end;

  -- 6. Nothing counted, awarded or recorded.
  perform pg_temp.ok(pg_temp.untouched() = before, 'no view, video session, award or ledger row was written');
  raise notice 'PASS: extended video: originals 15 minutes and 300 MiB at every server step (14:59, 15:00 in, 15:01 out); uploads on their way count at 300 MiB within the member allowance (1 GiB default, 3 GiB when set); video reactions stay at 5 minutes; sequenced clips keep 300 seconds; moments up to 15:00; nothing awarded';
end $$;

rollback;
