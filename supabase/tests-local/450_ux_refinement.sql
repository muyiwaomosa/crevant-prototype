-- TEST ONLY (throwaway databases). SP-UX-001 refinement, migration M2
-- (20261231500000): profile covers (UX-19), Boost your score (UX-22), Post
-- Insights detail and top posts (UX-24), repost resurfacing once (UX-25) and
-- tour progress (UX-21). Storage here is the minimal stand-in from
-- supabase/tests-local/before/20261125000000.sql.
--
-- Covers:   A = ...0ae0450a0001 (owner), B = ...0002, M = ...0003 (moderator),
--           R = ...0004 (reporter), C = ...0005 (reported), D = ...0006 (deleted)
-- Insights: A's posts pp01 (text), pp02 (video), pp03 (below 5), pp04 (older);
--           viewers V1..V6 = ...0011 to ...0016
-- Reposts:  F = ...0021 follows S = ...0022; A's post pp05
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ae0450a' || n)::uuid, 'uxr-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0011', '0012', '0013', '0014', '0015', '0016', '0021', '0022']) n;
reset role;
update public.profiles p set username = 'uxr2_' || v.n, display_name = 'Uxr2 ' || v.n
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0011', '0012', '0013', '0014', '0015', '0016', '0021', '0022']) v(n)
where p.id = ('00000000-0000-4000-8000-0ae0450a' || v.n)::uuid;
select ops.grant_member_access(('00000000-0000-4000-8000-0ae0450a' || n)::uuid, 'fan', 'uxr-test')
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0011', '0012', '0013', '0014', '0015', '0016', '0021', '0022']) n;
select ops.grant_moderator('00000000-0000-4000-8000-0ae0450a0003', 'founder', 'uxr-test');

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ae0450a' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon, service_role;
create function pg_temp.as_member(n uuid) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', n, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(uuid) to authenticated;
create temp table uxr_paths (name text primary key, path text);
grant select, insert, update on uxr_paths to authenticated, service_role;
create temp table uxr_seen (name text primary key, at timestamptz, j jsonb);
grant select, insert, update on uxr_seen to authenticated, service_role;

-- ===========================================================================
-- 1. Profile covers (UX-19)

do $$
begin
  if pg_catalog.to_regclass('storage.buckets') is not null
     and not exists (select 1 from storage.buckets b where b.id = 'profile-covers' and not b.public and b.file_size_limit = 307200
                     and b.allowed_mime_types = array['image/jpeg']) then
    raise exception 'FAIL: covers: the profile-covers bucket must be private, JPEG only, at most 307200 bytes';
  end if;
  if (select enabled from ops.feature_switches where feature = 'profile_covers') is distinct from false then
    raise exception 'FAIL: covers: the profile_covers switch must exist and be off after the migration';
  end if;
  if has_function_privilege('anon', 'public.app_cover_begin()', 'EXECUTE') or has_function_privilege('anon', 'public.app_covers(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.svc_cover_commit(text)', 'EXECUTE') or has_function_privilege('authenticated', 'public.svc_cover_orphan(text, text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.svc_cover_commit(text)', 'EXECUTE') then
    raise exception 'FAIL: covers: visitors call cover functions, or members call the service steps';
  end if;
  raise notice 'PASS: covers: the bucket is private, JPEG only, at most 300 KB; the switch is off after the migration; visitors call nothing and members never the service steps';
end $$;

-- 1.1 The switch is off: no upload or repositioning; nothing to sign; removal still answers.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
begin
  if pg_temp.err('select public.app_cover_begin()') !~ 'covers_unavailable'
     or pg_temp.err('select public.app_cover_set_focus(0.5, 0.5)') !~ 'covers_unavailable' then
    raise exception 'FAIL: covers: with the switch off, an upload or repositioning was accepted';
  end if;
  if (public.app_cover_status() ->> 'enabled')::boolean or public.app_cover_status() -> 'cover' <> 'null'::jsonb
     or (select count(*) from public.app_covers(array[pg_temp.u('0001')])) <> 0 or public.app_cover_remove() then
    raise exception 'FAIL: covers: with the switch off the status or the links are wrong: %', public.app_cover_status();
  end if;
  if pg_temp.err('select count(*) from social.profile_covers') !~ 'permission denied'
     or pg_temp.err('select count(*) from social.cover_uploads') !~ 'permission denied'
     or pg_temp.err('select count(*) from ops.cover_report_holds') !~ 'permission denied' then
    raise exception 'FAIL: covers: a cover table is readable directly';
  end if;
  raise notice 'PASS: covers: switch off blocks uploads (covers_unavailable) and repositioning, signs nothing (the branded default shows), and the tables are private';
end $$;
commit;

update ops.feature_switches set enabled = true where feature = 'profile_covers';

-- 1.2 Ownership: the database chooses a path in the caller's own folder; only the service role commits.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
insert into uxr_paths values ('a1', public.app_cover_begin());
do $$
begin
  if pg_temp.err($q$select public.svc_cover_commit((select path from uxr_paths where name = 'a1'))$q$) !~ 'permission denied' then
    raise exception 'FAIL: covers: a member committed an upload';
  end if;
end $$;
commit;
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
insert into uxr_paths values ('b1', public.app_cover_begin());
commit;
do $$
begin
  if split_part((select path from uxr_paths where name = 'a1'), '/', 1) <> pg_temp.u('0001')::text
     or split_part((select path from uxr_paths where name = 'b1'), '/', 1) <> pg_temp.u('0002')::text
     or (select path from uxr_paths where name = 'a1') !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then
    raise exception 'FAIL: covers: the paths are not in each member''s own folder';
  end if;
  if pg_temp.err($q$insert into social.cover_uploads (path, user_id) values ('$q$ || pg_temp.u('0002') || $q$/00000000-0000-4000-8000-000000000001.jpg', '$q$ || pg_temp.u('0001') || $q$')$q$) !~ 'cover_uploads_path_owner'
     or pg_temp.err($q$insert into social.profile_covers (user_id, path) values ('$q$ || pg_temp.u('0001') || $q$', '$q$ || pg_temp.u('0002') || $q$/00000000-0000-4000-8000-000000000001.jpg')$q$) !~ 'profile_covers_path_format' then
    raise exception 'FAIL: covers: a path outside the owner''s folder was accepted';
  end if;
end $$;
begin;
set local role service_role;
select public.svc_cover_commit((select path from uxr_paths where name = 'a1'));
commit;
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
declare
  s jsonb := public.app_cover_status();
begin
  if not (s ->> 'enabled')::boolean or (s #>> '{cover,focal_x}')::numeric <> 0.5 or (s #>> '{cover,focal_y}')::numeric <> 0.5
     or (s ->> 'width')::int <> 1500 or (s ->> 'height')::int <> 600 or (s ->> 'max_bytes')::int <> 307200 or (s ->> 'changes_left_today')::int <> 9 then
    raise exception 'FAIL: covers: status after the first upload: %', s;
  end if;
  if (select path from public.app_covers(array[pg_temp.u('0001'), pg_temp.u('0002')])) is distinct from (select path from uxr_paths where name = 'a1')
     or (select count(*) from public.app_covers(array[pg_temp.u('0001'), pg_temp.u('0002')])) <> 1 then
    raise exception 'FAIL: covers: the links are not exactly the committed cover';
  end if;
  raise notice 'PASS: covers: each upload''s path is chosen by the database in the caller''s own folder; members cannot commit; only the service role makes it the cover, centred; status and links show it';
end $$;
commit;

-- 1.3 The focal point: 0 to 1 each way, nothing else; repositioning never re-uploads.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
declare
  s jsonb;
begin
  if pg_temp.err('select public.app_cover_set_focus(-0.01, 0.5)') !~ 'invalid_request'
     or pg_temp.err('select public.app_cover_set_focus(0.5, 1.01)') !~ 'invalid_request'
     or pg_temp.err('select public.app_cover_set_focus(null, 0.5)') !~ 'invalid_request'
     or pg_temp.err('select public.app_cover_set_focus(0.5, null)') !~ 'invalid_request'
     or pg_temp.err('select public.app_cover_set_focus(2, -1)') !~ 'invalid_request' then
    raise exception 'FAIL: covers: a focal point outside 0 to 1 was accepted';
  end if;
  s := public.app_cover_set_focus(0, 1);
  if (s #>> '{cover,focal_x}')::numeric <> 0 or (s #>> '{cover,focal_y}')::numeric <> 1 then
    raise exception 'FAIL: covers: the bounds 0 and 1 were not accepted: %', s;
  end if;
  s := public.app_cover_set_focus(0.33333, 0.66666);
  if (s #>> '{cover,focal_x}')::numeric <> 0.333 or (s #>> '{cover,focal_y}')::numeric <> 0.667 or (s ->> 'changes_left_today')::int <> 9 then
    raise exception 'FAIL: covers: repositioning: %', s;
  end if;
end $$;
commit;
do $$
begin
  if (select path from social.profile_covers where user_id = pg_temp.u('0001')) <> (select path from uxr_paths where name = 'a1')
     or exists (select 1 from ops.media_deletions where bucket = 'profile-covers') then
    raise exception 'FAIL: covers: repositioning changed the file or queued something';
  end if;
  raise notice 'PASS: covers: the focal point is 0 to 1 each way (outside, or missing, refuses invalid_request), stored to 3 places; repositioning keeps the file, queues nothing and is not a change against the daily limit';
end $$;

-- 1.4 Replacement queues the old file; the new cover is centred.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
insert into uxr_paths values ('a2', public.app_cover_begin());
commit;
begin;
set local role service_role;
select public.svc_cover_commit((select path from uxr_paths where name = 'a2'));
commit;
do $$
begin
  if (select path from social.profile_covers where user_id = pg_temp.u('0001')) <> (select path from uxr_paths where name = 'a2')
     or (select focal_x from social.profile_covers where user_id = pg_temp.u('0001')) <> 0.5
     or not exists (select 1 from ops.media_deletions q where q.bucket = 'profile-covers' and q.path = (select path from uxr_paths where name = 'a1')
                    and q.reason = 'cover replaced' and q.deleted_at is null)
     or exists (select 1 from ops.media_deletions q where q.path = (select path from uxr_paths where name = 'a2')) then
    raise exception 'FAIL: covers: replacing did not queue exactly the previous file, or did not centre the new one';
  end if;
  raise notice 'PASS: covers: a replacement makes the new file current (centred) and queues the previous file for deletion (profile-covers, "cover replaced")';
end $$;

-- 1.5 An expired authorisation, the switch turned off mid-upload, and a failed step.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
insert into uxr_paths values ('a3', public.app_cover_begin());
insert into uxr_paths values ('a4', public.app_cover_begin());
commit;
update social.cover_uploads set created_at = now() - interval '16 minutes' where path = (select path from uxr_paths where name = 'a3');
update ops.feature_switches set enabled = false where feature = 'profile_covers';
begin;
set local role service_role;
do $$
begin
  if pg_temp.err($q$select public.svc_cover_commit((select path from uxr_paths where name = 'a3'))$q$) !~ 'upload_expired'
     or pg_temp.err($q$select public.svc_cover_commit((select path from uxr_paths where name = 'a4'))$q$) !~ 'covers_unavailable'
     or pg_temp.err($q$select public.svc_cover_commit((select path from uxr_paths where name = 'a2'))$q$) !~ 'not_found' then
    raise exception 'FAIL: covers: an expired upload, an upload after the switch went off, or a second commit was accepted';
  end if;
end $$;
commit;
update ops.feature_switches set enabled = true where feature = 'profile_covers';
begin;
set local role service_role;
do $$
begin
  perform public.svc_cover_orphan((select path from uxr_paths where name = 'a4'), 'test: upload failed');
  -- The current cover is never queued, whatever the caller says.
  perform public.svc_cover_orphan((select path from uxr_paths where name = 'a2'), 'test');
  if pg_temp.err($q$select public.svc_cover_orphan('../etc/passwd', 'x')$q$) !~ 'invalid_request'
     or pg_temp.err($q$select public.svc_cover_orphan(null, 'x')$q$) !~ 'invalid_request' then
    raise exception 'FAIL: covers: an orphan with a malformed path was accepted';
  end if;
end $$;
commit;
do $$
begin
  -- (A refusal rolls back its own status change: the expired upload simply stays uncommitted until the drain sweeps it.)
  if (select status from social.cover_uploads where path = (select path from uxr_paths where name = 'a3')) = 'committed'
     or (select status from social.cover_uploads where path = (select path from uxr_paths where name = 'a4')) <> 'failed'
     or not exists (select 1 from ops.media_deletions q where q.path = (select path from uxr_paths where name = 'a4') and q.reason like 'cover upload failed: %')
     or exists (select 1 from ops.media_deletions q where q.path = (select path from uxr_paths where name = 'a2'))
     or (select path from social.profile_covers where user_id = pg_temp.u('0001')) <> (select path from uxr_paths where name = 'a2') then
    raise exception 'FAIL: covers: failure handling';
  end if;
  raise notice 'PASS: covers: an authorisation older than 15 minutes refuses (upload_expired), the switch turned off before the commit refuses (covers_unavailable), a second commit refuses; a failed step queues its file, never the current cover';
end $$;

-- 1.6 Removal queues the file; a second removal has nothing to do.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
begin
  if not public.app_cover_remove() then
    raise exception 'FAIL: covers: removal did not remove';
  end if;
  if public.app_cover_remove() then
    raise exception 'FAIL: covers: a second removal found a cover';
  end if;
  if public.app_cover_status() -> 'cover' <> 'null'::jsonb then
    raise exception 'FAIL: covers: the status still shows a cover';
  end if;
  if pg_temp.err('select public.app_cover_set_focus(0.5, 0.5)') !~ 'not_found' then
    raise exception 'FAIL: covers: repositioning without a cover was accepted';
  end if;
end $$;
commit;
do $$
begin
  if not exists (select 1 from ops.media_deletions q where q.bucket = 'profile-covers' and q.path = (select path from uxr_paths where name = 'a2')
                 and q.reason = 'cover removed by the member') then
    raise exception 'FAIL: covers: removal did not queue the file';
  end if;
  raise notice 'PASS: covers: removal deletes the record and queues the file ("cover removed by the member"); a second removal returns false; repositioning without a cover refuses (not_found)';
end $$;

-- 1.7 The daily limit: 10 changes (uploads started and removals) in 24 hours.
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
begin
  for i in 1..9 loop
    perform public.app_cover_begin();
  end loop;
  if pg_temp.err('select public.app_cover_begin()') !~ 'rate_limited' or (public.app_cover_status() ->> 'changes_left_today')::int <> 0 then
    raise exception 'FAIL: covers: an eleventh change in a day was accepted';
  end if;
  raise notice 'PASS: covers: at most 10 changes a day (rate_limited after), and the status says none are left';
end $$;
commit;

-- 1.8 Links only for visible members: hidden by moderation, blocked either way, too many ids.
begin;
select pg_temp.as_member(pg_temp.u('0005'));
set local role authenticated;
insert into uxr_paths values ('c1', public.app_cover_begin());
commit;
begin;
set local role service_role;
select public.svc_cover_commit((select path from uxr_paths where name = 'c1'));
commit;
create function pg_temp.covers_seen_by(viewer text, member text) returns bigint language plpgsql as $$
declare
  n bigint;
begin
  perform pg_temp.as_member(pg_temp.u(viewer));
  execute 'set local role authenticated';
  select count(*) into n from public.app_covers(array[pg_temp.u(member)]);
  execute 'reset role';
  return n;
end;
$$;
do $$
begin
  if pg_temp.covers_seen_by('0002', '0005') <> 1 then
    raise exception 'FAIL: covers: a visible member''s cover is not linked';
  end if;
  insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('0005'), now())
  on conflict (user_id) do update set hidden_at = excluded.hidden_at;
  if pg_temp.covers_seen_by('0002', '0005') <> 0 then
    raise exception 'FAIL: covers: a profile hidden by a moderator still shows its cover';
  end if;
  update social.profile_details set hidden_at = null where user_id = pg_temp.u('0005');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0005'), pg_temp.u('0002'));
  if pg_temp.covers_seen_by('0002', '0005') <> 0 then
    raise exception 'FAIL: covers: a member who blocked the viewer still shows their cover';
  end if;
  delete from social.blocks where blocker_id = pg_temp.u('0005');
  perform pg_temp.as_member(pg_temp.u('0002'));
  execute 'set local role authenticated';
  if pg_temp.err($q$select public.app_covers((select array_agg(gen_random_uuid()) from generate_series(1, 101)))$q$) !~ 'too_many' then
    raise exception 'FAIL: covers: more than 100 ids were accepted';
  end if;
  execute 'reset role';
  raise notice 'PASS: covers: links only for visible members: a profile hidden by moderation or a block either way shows the default; at most 100 ids';
end $$;

-- 1.9 Report holds: a kept profile report holds the cover it showed.
begin;
select pg_temp.as_member(pg_temp.u('0004'));
set local role authenticated;
select public.app_report('profile', pg_temp.u('0005'), 'spam', null);
commit;
do $$
begin
  if not exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                 where r.target_id = pg_temp.u('0005') and h.path = (select path from uxr_paths where name = 'c1')) then
    raise exception 'FAIL: covers: a profile report did not hold the cover';
  end if;
end $$;
begin;
select pg_temp.as_member(pg_temp.u('0005'));
set local role authenticated;
insert into uxr_paths values ('c2', public.app_cover_begin());
commit;
begin;
set local role service_role;
select public.svc_cover_commit((select path from uxr_paths where name = 'c2'));
commit;
-- Only this test's files: everything else in the queue is marked done first.
update ops.media_deletions set deleted_at = now() where deleted_at is null and path not in (select path from uxr_paths);
-- Someone's current cover queued by mistake is never handed to the drain.
select ops.queue_media_deletion('profile-covers', (select path from uxr_paths where name = 'c2'), 'test: queued by mistake');
create function pg_temp.claimed() returns text[] language plpgsql as $$
declare
  r text[];
begin
  execute 'set local role service_role';
  select coalesce(array_agg(c.path), '{}') into r from public.svc_media_drain_claim(100) c where c.bucket = 'profile-covers';
  execute 'reset role';
  return r;
end;
$$;
do $$
declare
  got text[] := pg_temp.claimed();
begin
  if (select path from uxr_paths where name = 'c1') = any (got) or (select path from uxr_paths where name = 'c2') = any (got) then
    raise exception 'FAIL: covers: the drain was handed a held cover or a current cover: %', got;
  end if;
  if not ((select path from uxr_paths where name = 'a1') = any (got)) or not ((select path from uxr_paths where name = 'a2') = any (got)) then
    raise exception 'FAIL: covers: the drain was not handed the replaced and removed covers: %', got;
  end if;
end $$;
-- The report's data is purged (90 days after resolution): the hold ends.
update ops.content_reports set status = 'dismissed', resolved_at = now(), details = null, snapshot = null, data_purged_at = now()
where target_type = 'profile' and target_id = pg_temp.u('0005');
do $$
declare
  got text[] := pg_temp.claimed();
begin
  if not ((select path from uxr_paths where name = 'c1') = any (got)) or (select path from uxr_paths where name = 'c2') = any (got) then
    raise exception 'FAIL: covers: after the report was purged the held cover was not released (or the current one was): %', got;
  end if;
  raise notice 'PASS: covers: a profile report holds the cover it showed; replaced, it is queued but never handed to the drain while the report keeps its data; released after the purge; a current cover is never handed over; replaced and removed covers are';
end $$;
delete from ops.media_deletions where path = (select path from uxr_paths where name = 'c2');

-- 1.10 A moderator's removal: the action is recorded and the member told.
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_mod_cover_remove('00000000-0000-4000-8000-0ae0450a0005', 'Not allowed here')$q$) !~ 'not_moderator' then
    raise exception 'FAIL: covers: a non-moderator removed a cover';
  end if;
end $$;
commit;
begin;
select pg_temp.as_member(pg_temp.u('0003'));
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_mod_cover_remove('00000000-0000-4000-8000-0ae0450a0005', 'no')$q$) !~ 'invalid_request' then
    raise exception 'FAIL: covers: a moderator removal without a reason was accepted';
  end if;
  if not public.app_mod_cover_remove(pg_temp.u('0005'), 'Graphic imagery is not allowed on profiles') then
    raise exception 'FAIL: covers: the moderator removal did not remove';
  end if;
end $$;
commit;
do $$
begin
  if exists (select 1 from social.profile_covers where user_id = pg_temp.u('0005'))
     or not exists (select 1 from ops.media_deletions q where q.path = (select path from uxr_paths where name = 'c2') and q.reason = 'cover removed by a moderator')
     or not exists (select 1 from ops.moderation_actions a where a.action = 'cover_removed' and a.target_type = 'profile' and a.target_id = pg_temp.u('0005') and a.actor_id = pg_temp.u('0003'))
     or not exists (select 1 from ops.member_notices n where n.member_id = pg_temp.u('0005') and n.kind = 'cover_removed' and n.target_type = 'profile'
                    and n.reason = 'Graphic imagery is not allowed on profiles') then
    raise exception 'FAIL: covers: the moderator removal did not queue the file, record the action and notify the member';
  end if;
  raise notice 'PASS: covers: only moderators remove a member''s cover, with a reason; the file is queued, the action recorded (cover_removed) and the member notified';
end $$;

-- 1.11 Account deletion queues the current cover.
begin;
select pg_temp.as_member(pg_temp.u('0006'));
set local role authenticated;
insert into uxr_paths values ('d1', public.app_cover_begin());
commit;
begin;
set local role service_role;
select public.svc_cover_commit((select path from uxr_paths where name = 'd1'));
commit;
delete from auth.users where id = pg_temp.u('0006');
do $$
begin
  if exists (select 1 from social.profile_covers where user_id = pg_temp.u('0006'))
     or not exists (select 1 from ops.media_deletions q where q.bucket = 'profile-covers' and q.path = (select path from uxr_paths where name = 'd1')
                    and q.reason = 'cover of a deleted account') then
    raise exception 'FAIL: covers: deleting the account did not queue its cover';
  end if;
  raise notice 'PASS: covers: deleting an account removes its cover record and queues the file ("cover of a deleted account")';
end $$;

-- 1.12 Uploads never committed within 24 hours are queued by the drain.
update social.cover_uploads set created_at = now() - interval '25 hours' where path = (select path from uxr_paths where name = 'b1');
do $$
begin
  perform pg_temp.claimed();
  if (select status from social.cover_uploads where path = (select path from uxr_paths where name = 'b1')) <> 'failed'
     or not exists (select 1 from ops.media_deletions q where q.path = (select path from uxr_paths where name = 'b1') and q.reason = 'cover upload never committed') then
    raise exception 'FAIL: covers: an upload never committed within 24 hours was not queued';
  end if;
  raise notice 'PASS: covers: an authorised upload never committed within 24 hours is closed and its file queued';
end $$;

-- ===========================================================================
-- 2. Boost your score (UX-22)

insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('bb01'), pg_temp.u('0001'), 'Uxr a post to save', 'food', now() - interval '1 hour');
update sim.reward_settings set paused = false where id and paused;
begin;
select pg_temp.as_member(pg_temp.u('0011'));
set local role authenticated;
select public.app_save(pg_temp.u('bb01'));
commit;
create function pg_temp.boost_of(n text) returns jsonb language plpgsql as $$
declare
  j jsonb;
begin
  perform pg_temp.as_member(pg_temp.u(n));
  execute 'set local role authenticated';
  j := public.app_boost_overview();
  execute 'reset role';
  return j;
end;
$$;
do $$
declare
  b jsonb := pg_temp.boost_of('0011');
  o jsonb := pg_temp.boost_of('0012');
  v text := (select rule_version from sim.reward_settings where id);
  c sim.connection_rules := sim.connection_settings();
  r record;
  e jsonb;
  n int;
  ledger_before bigint := (select count(*) from sim.points_ledger);
begin
  -- Every listed rule of the version in force, with its values; zero-point actions flagged.
  if jsonb_array_length(b -> 'actions') <> (select count(*) from sim.point_rules where version = v and label is not null) then
    raise exception 'FAIL: boost: not every listed rule: %', b -> 'actions';
  end if;
  for r in select * from sim.point_rules where version = v and label is not null loop
    select x into e from jsonb_array_elements(b -> 'actions') x
    where x ->> 'action' = case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end;
    if e is null or (e ->> 'general')::int <> r.points or (e ->> 'earns')::boolean <> (r.points > 0) or e ->> 'label' <> r.label
       or (r.points > 0 and ((e ->> 'clique')::int is distinct from r.clique_points or (e ->> 'daily_limit')::int is distinct from r.daily_cap)) then
      raise exception 'FAIL: boost: % does not match the rule (%)', r.action, e;
    end if;
  end loop;
  select x into e from jsonb_array_elements(b -> 'actions') x where x ->> 'action' = 'like';
  if e is null or (e ->> 'earns')::boolean or (e ->> 'general')::int <> 0 or e -> 'clique' <> 'null'::jsonb or e -> 'left_today' <> 'null'::jsonb then
    raise exception 'FAIL: boost: Like must be listed as earning 0: %', e;
  end if;
  -- The earning ones are exactly app_points_schedule.
  select count(*) into n from jsonb_array_elements(b -> 'actions') x where (x ->> 'earns')::boolean;
  if n <> jsonb_array_length(public.app_points_schedule()) then
    raise exception 'FAIL: boost: the earning actions differ from the points schedule';
  end if;
  -- The connection rules of the version, never restated.
  if (b #>> '{daily_issuance,limit}')::int <> c.daily_issuance_cap or (b ->> 'creator_daily_limit')::int <> c.creator_daily_cap
     or (b #>> '{clique,multiplier}')::int <> c.clique_multiplier or (b #>> '{clique,min_age_hours}')::numeric * interval '1 hour' <> c.clique_min_age
     or (b #>> '{video,min_seconds}')::int <> c.video_min_seconds or (b #>> '{video,required_share}')::numeric <> c.video_required_share
     or (b ->> 'share_requires_verification')::boolean <> c.share_requires_verification
     or (b ->> 'duplicate_window_days')::numeric * interval '1 day' <> c.duplicate_window
     or (b #>> '{progress,qualification_target}')::int <> c.qualification_target
     or (b -> 'levels') <> (select jsonb_agg(jsonb_build_object('level', l.level, 'name', l.name, 'threshold', l.threshold) order by l.level) from sim.connection_levels l where l.version = c.version) then
    raise exception 'FAIL: boost: a connection rule differs from the version in force: %', b;
  end if;
  -- The comment length is the rule's own boundary.
  if social.meaningful_comment(repeat('a', (b ->> 'comment_min_chars')::int - 1)) or not social.meaningful_comment(repeat('a', (b ->> 'comment_min_chars')::int)) then
    raise exception 'FAIL: boost: the comment length is not the rule''s boundary: %', b ->> 'comment_min_chars';
  end if;
  -- Per caller: V1 saved once today; V2 did nothing.
  select x into e from jsonb_array_elements(b -> 'actions') x where x ->> 'action' = 'save';
  if (e ->> 'used_today')::int <> 1 or (e ->> 'left_today')::int <> (e ->> 'daily_limit')::int - 1
     or (b #>> '{daily_issuance,used_today}')::int <> (e ->> 'general')::int
     or (b #>> '{progress,score}')::int <> (e ->> 'general')::int or jsonb_array_length(b -> 'recent') <> 1 or b #>> '{recent,0,action}' <> 'save' then
    raise exception 'FAIL: boost: V1''s use of the save limit is wrong: % / %', e, b -> 'daily_issuance';
  end if;
  select x into e from jsonb_array_elements(o -> 'actions') x where x ->> 'action' = 'save';
  if (e ->> 'used_today')::int <> 0 or (e ->> 'left_today')::int <> (e ->> 'daily_limit')::int
     or (o #>> '{daily_issuance,used_today}')::int <> 0 or jsonb_array_length(o -> 'recent') <> 0 or (o #>> '{progress,score}')::int <> 0 then
    raise exception 'FAIL: boost: V2 sees someone else''s figures: %', e;
  end if;
  if (b #>> '{progress,score}')::bigint <> sim.connection_score(pg_temp.u('0011')) or (b #>> '{progress,level}')::int <> (sim.connection_level(sim.connection_score(pg_temp.u('0011'))) ->> 'level')::int then
    raise exception 'FAIL: boost: score or level differ from the server''s';
  end if;
  if (b::text || o::text) ~* '"(points_to_cash|cents|money|payout)' or (select count(*) from sim.points_ledger) <> ledger_before then
    raise exception 'FAIL: boost: a money figure appears, or reading changed the ledger';
  end if;
  if has_function_privilege('anon', 'public.app_boost_overview()', 'EXECUTE')
     or (select provolatile from pg_proc where oid = 'public.app_boost_overview()'::regprocedure) <> 's' then
    raise exception 'FAIL: boost: visitors can call it, or it is not read-only';
  end if;
  raise notice 'PASS: boost: every rule of the version in force with its own values (points, Clique rate and wait, daily and per-creator limits, video, share, duplicate and comment rules, target, levels); Like and Original post listed as earning 0; the earning set equals the points schedule';
  raise notice 'PASS: boost: per caller: V1''s save today counts against the save and issuance limits and shows as a recent contribution; V2 sees only their own zeros; read only, no money figure, members only';
end $$;

-- ===========================================================================
-- 3. Post Insights detail and top posts (UX-24)

insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('cc01'), pg_temp.u('0001'), 'Uxr text post with insights', 'food', now() - interval '2 days'),
  (pg_temp.u('cc02'), pg_temp.u('0001'), 'Uxr video post', 'food', now() - interval '2 days'),
  (pg_temp.u('cc03'), pg_temp.u('0001'), 'Uxr quiet post', 'food', now() - interval '1 day'),
  (pg_temp.u('cc04'), pg_temp.u('0001'), 'Uxr older post', 'food', now() - interval '10 days');
update social.posts set media_kind = 'video' where id = pg_temp.u('cc02');
insert into social.follow_events (follower_id, creator_id, action, occurred_at) values (pg_temp.u('0012'), pg_temp.u('0001'), 'followed', now() - interval '5 days');
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('0012'), pg_temp.u('0001'), now() - interval '5 days');
-- cc01, first four members: V1 views (and had viewed cc04 before: returning), V2 views and likes, V3 opens, V4 likes only.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values
  (pg_temp.u('0011'), pg_temp.u('cc04'), now() - interval '9 days', 'visible'),
  (pg_temp.u('0001'), pg_temp.u('cc01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0011'), pg_temp.u('cc01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0012'), pg_temp.u('cc01'), now() - interval '1 day', 'visible');
insert into social.post_opens (viewer_id, post_id, opened_at) values (pg_temp.u('0013'), pg_temp.u('cc01'), now() - interval '1 day');
insert into social.likes (user_id, post_id, created_at) values
  (pg_temp.u('0012'), pg_temp.u('cc01'), now() - interval '20 hours'),
  (pg_temp.u('0014'), pg_temp.u('cc01'), now() - interval '20 hours');
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('0011'), pg_temp.u('cc03'), now() - interval '5 hours', 'visible');
create function pg_temp.detail_as(n text, post text) returns jsonb language plpgsql as $$
declare
  j jsonb;
begin
  perform pg_temp.as_member(pg_temp.u(n));
  execute 'set local role authenticated';
  j := public.app_post_insights_detail(pg_temp.u(post));
  execute 'reset role';
  return j;
end;
$$;
do $$
declare
  d jsonb := pg_temp.detail_as('0001', 'cc01');
begin
  if d <> '{"suppressed": true, "threshold": 5, "media_kind": null, "overview": null, "audience": null, "attention": null,
            "not_measured": ["total_views", "repeat_viewing", "viewing_time"]}'::jsonb then
    raise exception 'FAIL: insights detail: four members must suppress every figure: %', d;
  end if;
  if pg_temp.err($q$select pg_temp.detail_as('0012', 'cc01')$q$) !~ 'not_found'
     or pg_temp.err($q$select pg_temp.detail_as('0001', 'ffff')$q$) !~ 'not_found' then
    raise exception 'FAIL: insights detail: a non-author (a follower who liked it) or a missing post was not refused';
  end if;
  raise notice 'PASS: insights detail: below 5 unique viewers every figure is null; non-authors (even engaged followers) and missing posts refuse (not_found)';
end $$;
-- V5 views, saves and taps Share; V6 views and comments; V1 opened V5's share link.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values
  (pg_temp.u('0015'), pg_temp.u('cc01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0016'), pg_temp.u('cc01'), now() - interval '1 day', 'visible');
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('0015'), pg_temp.u('cc01'), now() - interval '20 hours');
insert into social.shares (member_id, post_id, channel, created_at) values (pg_temp.u('0015'), pg_temp.u('cc01'), 'copy_link', now() - interval '20 hours');
insert into sim.share_links (token, member_id, post_id) values ('00000000-0000-4000-8000-0ae0450af001', pg_temp.u('0015'), pg_temp.u('cc01'));
insert into sim.share_opens (token, opener_id, opened_at) values ('00000000-0000-4000-8000-0ae0450af001', pg_temp.u('0011'), now() - interval '19 hours');
insert into social.comments (post_id, author_id, body, created_at) values (pg_temp.u('cc01'), pg_temp.u('0016'), 'Uxr a thoughtful comment here', now() - interval '20 hours');
do $$
declare
  d jsonb := pg_temp.detail_as('0001', 'cc01');
  expected jsonb := '{"suppressed": false, "threshold": 5, "media_kind": null,
    "overview": {"unique_viewers": 6, "engaged_viewers": 4, "passive_viewers": 2, "engagement_rate": 0.6667, "likes": 2, "comments": 1, "saves": 1,
                 "reposts": 0, "share_taps": 1, "sharers": 1, "verified_shares": 0, "share_link_visitors": 1, "share_link_visitors_engaged": 0, "total_views": null},
    "audience": {"existing_connection_viewers": 1, "discovery_viewers": 5, "clique_viewers": 0, "general_viewers": 6, "new_viewers": 5, "returning_viewers": 1},
    "attention": {"video": null, "viewing_time": null},
    "not_measured": ["total_views", "repeat_viewing", "viewing_time"]}';
begin
  if d <> expected then
    raise exception 'FAIL: insights detail: the known fixture gives % (expected %)', d, expected;
  end if;
  if d::text ~* '0ae0450a00' then
    raise exception 'FAIL: insights detail: a member id appears';
  end if;
  raise notice 'PASS: insights detail: exact figures on the fixture: 6 unique (a like-only member counts), 4 engaged including likes, rate 0.6667; likes, comments, saves, reposts; 1 share tap by 1 sharer (taps, not completed shares), a share-link visitor who did not engage, no verified share';
  raise notice 'PASS: insights detail: existing connection (following at view time) 1, discovery 5; returning 1 (viewed an earlier post first), new 5; total views and viewing time null (not measured), no video figures for a text post; no member id';
end $$;
-- The video post: five viewers, then first-watch sessions (estimates) at 5 or more.
insert into social.post_views (viewer_id, post_id, viewed_at, basis)
select pg_temp.u(n), pg_temp.u('cc02'), now() - interval '1 day', 'played' from unnest(array['0011', '0012', '0013', '0014', '0015']) n;
insert into sim.video_sessions (member_id, post_id, duration_ms, started_at, covered, outcome, finished_at) values
  (pg_temp.u('0011'), pg_temp.u('cc02'), 10000, now() - interval '1 day', '[[0, 10000]]', 'recognized', now() - interval '1 day'),
  (pg_temp.u('0012'), pg_temp.u('cc02'), 10000, now() - interval '1 day', '[[0, 5000]]', 'not_qualified', now() - interval '1 day'),
  (pg_temp.u('0013'), pg_temp.u('cc02'), 10000, now() - interval '1 day', '[[0, 2500], [5000, 7500]]', null, null),
  (pg_temp.u('0014'), pg_temp.u('cc02'), 10000, now() - interval '1 day', '[[0, 9500]]', null, null);
do $$
declare
  d jsonb := pg_temp.detail_as('0001', 'cc02');
begin
  if d ->> 'suppressed' <> 'false' or d ->> 'media_kind' <> 'video'
     or d #> '{attention,video}' <> '{"estimate": true, "suppressed": true, "threshold": 5, "sessions": null, "average_watch_ms": null, "total_watch_ms": null,
                                     "completion_rate": null, "average_pct_watched": null, "retention": null}'::jsonb then
    raise exception 'FAIL: insights detail: four video sessions must suppress the watch estimates: %', d -> 'attention';
  end if;
end $$;
insert into sim.video_sessions (member_id, post_id, duration_ms, started_at, covered, outcome, finished_at) values
  (pg_temp.u('0015'), pg_temp.u('cc02'), 10000, now() - interval '1 day', '[[0, 1000]]', 'not_qualified', now() - interval '1 day');
do $$
declare
  v jsonb := pg_temp.detail_as('0001', 'cc02') #> '{attention,video}';
begin
  if (v ->> 'estimate')::boolean is not true or (v ->> 'sessions')::int <> 5 or (v ->> 'total_watch_ms')::int <> 30500 or (v ->> 'average_watch_ms')::int <> 6100
     or (v ->> 'completion_rate')::numeric <> 0.4 or (v ->> 'average_pct_watched')::numeric <> 0.61
     or jsonb_array_length(v -> 'retention') <> 20 or (v #>> '{retention,0}')::numeric <> 1 or (v #>> '{retention,10}')::numeric <> 0.6
     or (v #>> '{retention,19}')::numeric <> 0.2 then
    raise exception 'FAIL: insights detail: video first-watch estimates %', v;
  end if;
  raise notice 'PASS: insights detail: video first-watch figures are labelled estimates and withheld below 5 sessions; at 5: total 30.5 s, average 6.1 s, completion 0.4 (recognized or 90%% covered), 61%% watched, a 20-point retention curve';
end $$;
-- Top posts: only posts at or above the threshold, with the count of those below.
do $$
declare
  t jsonb;
begin
  perform pg_temp.as_member(pg_temp.u('0001'));
  execute 'set local role authenticated';
  t := public.app_my_top_posts(30);
  execute 'reset role';
  -- Under the aggregate figures (a like-only member is not a viewer there) cc01 and cc02 have 5 viewers each;
  -- cc03, cc04 and bb01 have fewer.
  if (t ->> 'threshold')::int <> 5 or (t ->> 'days')::int <> 30
     or (select array_agg(x ->> 'id' order by x ->> 'id') from jsonb_array_elements(t -> 'posts') x) <> array[pg_temp.u('cc01')::text, pg_temp.u('cc02')::text]
     or exists (select 1 from jsonb_array_elements(t -> 'posts') x where (x ->> 'unique_viewers')::int <> 5)
     or (t ->> 'below_threshold')::int <> 3 then
    raise exception 'FAIL: top posts: %', t;
  end if;
  if (select x from jsonb_array_elements(t -> 'posts') x where x ->> 'id' = pg_temp.u('cc01')::text)
     <> jsonb_build_object('id', pg_temp.u('cc01'), 'excerpt', 'Uxr text post with insights', 'topic', 'food',
                           'created_at', (select created_at from social.posts where id = pg_temp.u('cc01')),
                           'unique_viewers', 5, 'engaged_viewers', 2, 'engagement_rate', 0.4000, 'likes', 2, 'comments', 1, 'saves', 1, 'reposts', 0, 'share_taps', 1) then
    raise exception 'FAIL: top posts: cc01 figures %', t;
  end if;
  if t::text ~* '0ae0450a00' then
    raise exception 'FAIL: top posts: a member id appears';
  end if;
  raise notice 'PASS: top posts: only the creator''s posts at or above 5 unique viewers are listed (by viewers), those below are only counted; no member id';
end $$;

-- ===========================================================================
-- 4. Repost resurfacing once (UX-25)

insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('dd05'), pg_temp.u('0001'), 'Uxr a post that gets reposted', 'food', now() - interval '1 day');
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('0021'), pg_temp.u('0022'), now() - interval '3 days');
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0022'), pg_temp.u('dd05'), now() - interval '2 hours');
create function pg_temp.resurfaced_at(n text, post text) returns timestamptz language plpgsql as $$
declare
  t timestamptz;
begin
  perform pg_temp.as_member(pg_temp.u(n));
  execute 'set local role authenticated';
  select r.resurfaced_at into t from public.app_feed_resurfaced(50) r where r.id = pg_temp.u(post);
  execute 'reset role';
  return t;
end;
$$;
insert into uxr_seen values ('first', pg_temp.resurfaced_at('0021', 'dd05'), null);
-- Undo: nothing resurfaces. Redo two hours later: the card keeps its first place in time.
delete from social.reposts where reposter_id = pg_temp.u('0022') and post_id = pg_temp.u('dd05');
insert into uxr_seen values ('undone', pg_temp.resurfaced_at('0021', 'dd05'), null);
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0022'), pg_temp.u('dd05'), now());
do $$
declare
  v_first timestamptz := (select at from uxr_seen where name = 'first');
begin
  if v_first is null or abs(extract(epoch from v_first - (now() - interval '2 hours'))) > 1 then
    raise exception 'FAIL: reposts: the first repost did not resurface at its time (%)', v_first;
  end if;
  if (select at from uxr_seen where name = 'undone') is not null then
    raise exception 'FAIL: reposts: an undone repost still resurfaces';
  end if;
  if pg_temp.resurfaced_at('0021', 'dd05') is distinct from v_first then
    raise exception 'FAIL: reposts: undo and redo moved the card to % (first %)', pg_temp.resurfaced_at('0021', 'dd05'), v_first;
  end if;
  if (select count(*) from social.repost_firsts where reposter_id = pg_temp.u('0022') and post_id = pg_temp.u('dd05')) <> 1
     or (select first_at from social.repost_firsts where reposter_id = pg_temp.u('0022') and post_id = pg_temp.u('dd05')) <> v_first then
    raise exception 'FAIL: reposts: the first-time record is not exactly one row at the first time';
  end if;
  if pg_temp.err($q$update social.repost_firsts set first_at = now() where post_id = '00000000-0000-4000-8000-0ae0450add05'$q$) !~ 'append-only'
     or pg_temp.err($q$delete from social.repost_firsts where post_id = '00000000-0000-4000-8000-0ae0450add05'$q$) !~ 'append-only' then
    raise exception 'FAIL: reposts: the first-time record can be rewritten';
  end if;
  -- Backfilled: every active repost has its first time.
  if exists (select 1 from social.reposts r where not exists (select 1 from social.repost_firsts f where f.reposter_id = r.reposter_id and f.post_id = r.post_id and f.first_at <= r.created_at)) then
    raise exception 'FAIL: reposts: an active repost has no first time';
  end if;
  raise notice 'PASS: reposts: a followed member''s repost resurfaces at its time; undone, it does not resurface; redone, the card stays at the first time (never back to the top); the first time is one append-only row per member and post';
end $$;

-- ===========================================================================
-- 5. Tour progress (UX-21)

begin;
select pg_temp.as_member(pg_temp.u('0012'));
set local role authenticated;
do $$
declare
  t jsonb;
begin
  t := public.app_my_tour_progress();
  if t <> '{"tour_version": null, "tour_step": null, "tour_step_at": null, "tour_completed_at": null, "tour_dismissed_at": null}'::jsonb then
    raise exception 'FAIL: tour: a new member starts with progress: %', t;
  end if;
  t := public.app_mark_tour_step('v2', 'clique');
  if t ->> 'tour_version' <> 'v2' or t ->> 'tour_step' <> 'clique' or t ->> 'tour_step_at' is null then
    raise exception 'FAIL: tour: the step was not recorded: %', t;
  end if;
  if pg_temp.err($q$select public.app_mark_tour_step('V2!', 'home')$q$) !~ 'invalid_request'
     or pg_temp.err($q$select public.app_mark_tour_step('v2', null)$q$) !~ 'invalid_request'
     or pg_temp.err($q$select public.app_mark_tour_step(null, 'home')$q$) !~ 'invalid_request'
     or pg_temp.err($q$select public.app_mark_tour_step('v2', repeat('x', 41))$q$) !~ 'invalid_request' then
    raise exception 'FAIL: tour: an invalid version or step was accepted';
  end if;
end $$;
commit;
insert into uxr_seen select 'step', (public_t ->> 'tour_step_at')::timestamptz, public_t
from (select tour_step_at, jsonb_build_object('tour_step_at', tour_step_at) as public_t from social.member_milestones where user_id = pg_temp.u('0012')) x;
-- "Another device": a new session marks the same step (nothing moves), then the next one; reading resumes there.
begin;
select pg_temp.as_member(pg_temp.u('0012'));
set local role authenticated;
do $$
declare
  t jsonb;
begin
  t := public.app_mark_tour_step('v2', 'clique');
  if (t ->> 'tour_step_at')::timestamptz is distinct from (select at from uxr_seen where name = 'step') then
    raise exception 'FAIL: tour: marking the same step again moved its time';
  end if;
  perform public.app_mark_milestone('tour_dismissed');
end $$;
commit;
begin;
select pg_temp.as_member(pg_temp.u('0012'));
set local role authenticated;
do $$
declare
  t jsonb;
begin
  t := public.app_mark_tour_step('v2', 'discover');
  t := public.app_my_tour_progress();
  if t ->> 'tour_step' <> 'discover' or t ->> 'tour_version' <> 'v2' or t ->> 'tour_dismissed_at' is null then
    raise exception 'FAIL: tour: resume reads %', t;
  end if;
  if public.app_my_milestones() ->> 'tour_dismissed_at' is null then
    raise exception 'FAIL: tour: the milestones changed';
  end if;
  if pg_temp.err('select count(*) from social.member_milestones') !~ 'permission denied' then
    raise exception 'FAIL: tour: the table is readable directly';
  end if;
end $$;
commit;
begin;
select pg_temp.as_member(pg_temp.u('0013'));
set local role authenticated;
do $$
begin
  if public.app_my_tour_progress() ->> 'tour_step' is not null then
    raise exception 'FAIL: tour: another member sees someone else''s progress';
  end if;
  raise notice 'PASS: tour: the step is recorded per account (version and step, validated), the same step again changes nothing, the next step on another session resumes there; dismissal stays a milestone; own data only; the table is private';
end $$;
commit;
do $$
begin
  if pg_temp.err('select public.app_my_tour_progress()') !~ 'not_signed_in' or pg_temp.err($q$select public.app_mark_tour_step('v2', 'home')$q$) !~ 'not_signed_in'
     or has_function_privilege('anon', 'public.app_mark_tour_step(text, text)', 'EXECUTE') then
    raise exception 'FAIL: tour: callable without a signed-in member';
  end if;
end $$;

update ops.feature_switches set enabled = false where feature = 'profile_covers';
