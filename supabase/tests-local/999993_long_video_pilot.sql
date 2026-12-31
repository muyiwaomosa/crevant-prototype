-- TEST ONLY (throwaway databases). Longer videos pilot (20270203000000). One transaction, rolled back. Proves:
--   1. Off, or not in the pilot: 5 minutes, 110 MB and 1 GB, exactly as before, for the founder too.
--   2. On: the founder and listed members go to 20 minutes and 250 MiB, never past them; the larger size only past 5 minutes.
--   3. The same limits hold when the file arrives, also if the member left the pilot or the switch went off meanwhile.
--   4. 3 GB of space in all. 5. Reactions stay within 5 minutes; a piece can point past minute 5 of a longer original.
--   6. The list: the founder's alone, active members only, at most 10, gone with the account; no point is written by any of it.
--
--   01 founder  02 pilot member  03 other member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000101de0' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: longer videos: %', what; end if;
end $$;
create function pg_temp.begin_(m text, bytes int, ms int) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(x) from public.app_video_upload_begin(%s, %s, ''post'') x', bytes, ms)) $$;
create function pg_temp.stored(id uuid, bytes int, ms int) returns text language plpgsql as $$
begin
  perform public.svc_video_upload_stored(id, bytes, 1280, 720, ms, 'avc1');
  return 'ok';
exception when others then return sqlerrm;
end $$;
create function pg_temp.member(m text, name text, yes boolean) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_founder_long_video_member(%L, %L)::text)', name, yes)) $$;
create function pg_temp.err(j jsonb) returns text language sql as $$ select coalesce(j ->> 'error', 'ok') $$;
-- Nothing left of earlier uploads, so the daily limit and the space start afresh.
create function pg_temp.clear() returns void language sql as $$ delete from social.media_uploads where user_id in (pg_temp.u('01'), pg_temp.u('02'), pg_temp.u('03')) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'longv-' || n || '@example.test', now(), '{}', now() from unnest(array['01', '02', '03', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19']) n;
reset role;
select ops.set_external_access('long video', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('long video', null, null, null, null, 'long video test: none required');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'long video');
select ops.grant_member_access(id, 'fan', 'long video') from auth.users where email like 'longv-%' and id <> pg_temp.u('01');
update public.profiles set username = 'longv_' || right(id::text, 2), display_name = 'Long ' || right(id::text, 2) where id in (select id from auth.users where email like 'longv-%');
insert into ops.age_attestations (user_id, wording_version, source) select id, 'adult-v1', 'test' from auth.users where email like 'longv-%' on conflict do nothing;
update ops.media_settings set video_storage_cap_bytes = 1000::bigint * 1073741824 where id;
update ops.feature_switches set enabled = true where feature in ('video_posts', 'video_playback', 'take_sequencing', 'conversations', 'reactions');
select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger)) as ledgers \gset

-- 1. Off, even for the founder and a listed member.
select pg_temp.ok(not ops.feature_on('long_videos'), 'the switch starts off');
select pg_temp.ok(pg_temp.err(pg_temp.member('01', ' @LongV_02', true)) = 'ok', 'the founder adds a member: ' || pg_temp.err(pg_temp.member('01', '@longv_02', true)));
select pg_temp.ok(pg_temp.q(m, 'select public.app_video_status()') @> '{"max_seconds": 300, "max_bytes": 115343360, "max_source_bytes": 2147483648, "member_cap_bytes": 1073741824}', 'today''s limits while off, ' || m)
from unnest(array['01', '02', '03']) m;
select pg_temp.ok(pg_temp.err(pg_temp.begin_(m, 1000, 300001)) = 'video_too_long' and pg_temp.err(pg_temp.begin_(m, 115343361, 300000)) = 'video_too_large', 'nothing longer or larger while off, ' || m)
from unnest(array['01', '02', '03']) m;

-- 2. On.
update ops.feature_switches set enabled = true where feature = 'long_videos';
select pg_temp.ok(pg_temp.q(m, 'select public.app_video_status()') @> '{"max_seconds": 1200, "max_bytes": 262144000, "max_source_bytes": 6442450944, "member_cap_bytes": 3221225472}', 'the pilot''s limits, ' || m)
from unnest(array['01', '02']) m;
select pg_temp.ok(pg_temp.q('03', 'select public.app_video_status()') @> '{"max_seconds": 300, "max_bytes": 115343360, "member_cap_bytes": 1073741824}', 'today''s limits for everyone else');
select pg_temp.ok(pg_temp.err(pg_temp.begin_('03', 1000, 300001)) = 'video_too_long' and pg_temp.err(pg_temp.begin_('03', 115343361, 300000)) = 'video_too_large', 'and no way past them');
select pg_temp.ok(pg_temp.err(pg_temp.begin_('02', 262144000, 1200000)) = 'ok' and pg_temp.err(pg_temp.begin_('01', 262144000, 1200000)) = 'ok', '20 minutes and 250 MiB');
select pg_temp.ok(pg_temp.err(pg_temp.begin_('02', 1000, 1200001)) = 'video_too_long' and pg_temp.err(pg_temp.begin_('02', 262144001, 1200000)) = 'video_too_large', 'never past them');
select pg_temp.ok(pg_temp.err(pg_temp.begin_('02', 115343361, 300000)) = 'video_too_large', 'the larger size only past 5 minutes');
select pg_temp.clear();

-- 3. When the file arrives.
select (pg_temp.begin_('02', 200000000, 1200000) ->> 'upload_id')::uuid as a \gset
select pg_temp.ok(pg_temp.stored(:'a', 200000000, 1200501) = 'video_too_long', 'half a second of rounding, no more');
select pg_temp.ok(pg_temp.stored(:'a', 200000000, 290000) = 'video_size', 'a large file must be a long video');
update ops.feature_switches set enabled = false where feature = 'long_videos';
select pg_temp.ok(pg_temp.stored(:'a', 200000000, 1200400) = 'video_too_long', 'switched off meanwhile');
update ops.feature_switches set enabled = true where feature = 'long_videos';
select pg_temp.member('01', 'longv_02', false);
select pg_temp.ok(pg_temp.stored(:'a', 200000000, 1200400) = 'video_too_long', 'left the pilot meanwhile');
select pg_temp.member('01', 'longv_02', true);
select pg_temp.ok(pg_temp.stored(:'a', 200000000, 1200400) = 'ok', 'stored: ' || pg_temp.stored(:'a', 200000000, 1200400));
select (pg_temp.begin_('03', 100000, 200000) ->> 'upload_id')::uuid as b \gset
select pg_temp.ok(pg_temp.stored(:'b', 100000, 300001) = 'video_too_long', 'a member outside can''t declare 200 seconds and send more');
select pg_temp.ok(pg_temp.stored(:'b', 100000, 200000) = 'ok', 'and posts as always');

-- 5a. The longer one can't be a reaction; it can be a post.
select pg_temp.q('03', format('select to_jsonb(public.app_create_post(''An original'', %L, %L))', gen_random_uuid(), :'b')) #>> '{}' as post3 \gset
select pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(public.app_create_reaction(%L, ''r'', %L, %L))', :'post3', gen_random_uuid(), :'a'))) = 'video_too_long', 'a single video reaction past 5 minutes, on ' || :'post3');
select pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select to_jsonb(public.app_create_sequenced_reaction(%L, ''r'', %L, %L))', :'post3', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('placement', 'before', 'upload_id', :'a'))))) = 'segments_too_long', 'nor pieces');
select pg_temp.q('02', format('select to_jsonb(public.app_create_post(''A long original'', %L, %L))', gen_random_uuid(), :'a')) #>> '{}' as post2 \gset
select pg_temp.ok(:'post2' ~ '^[0-9a-f-]{36}$', 'a post of 20 minutes: ' || :'post2');

-- 5b. A piece at minute 18 of it, by a member outside the pilot.
select (pg_temp.begin_('03', 100000, 20000) ->> 'upload_id')::uuid as c \gset
select pg_temp.stored(:'c', 100000, 20000);
select pg_temp.q('03', format('select to_jsonb(public.app_create_sequenced_reaction(%L, ''Look at this part'', %L, %L))', :'post2', gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('placement', 'pause', 'at_ms', 1080000, 'upload_id', :'c')))) as take \gset
select pg_temp.ok((select at_ms = 1080000 from social.take_segments where upload_id = :'c'), 'a reaction at minute 18: ' || :'take');

-- 4. Space. 02 holds 200 MB; eleven more of 250 MiB make 3,083,584,000, one more would pass 3 GB.
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, stored_at, duration_ms, codec, declared_bytes, created_at)
select i, pg_temp.u('02'), 'video', pg_temp.u('02') || '/' || i || '.mp4', pg_temp.u('02') || '/' || i || '-poster.jpg', 'stored', 1280, 720, 262144000, now(), 1200000, 'avc1', 262144000, now() - interval '2 days'
from (select gen_random_uuid() as i from generate_series(1, 11)) x;
select pg_temp.ok(pg_temp.err(pg_temp.begin_('02', 262144000, 1200000)) = 'video_quota', '3 GB in all');
select pg_temp.ok(pg_temp.err(pg_temp.begin_('02', 137000000, 1200000)) = 'ok', 'up to it');
select pg_temp.ok(pg_temp.q('01', 'select public.app_founder_long_videos()') @> '{"on": true, "members": [{"username": "longv_02", "display_name": "Long 02", "videos": 1}]}', 'the founder''s list');

-- 6. The list.
select pg_temp.ok(pg_temp.err(pg_temp.member('02', 'longv_03', true)) <> 'ok' and pg_temp.err(pg_temp.q('02', 'select public.app_founder_long_videos()')) <> 'ok', 'a member can''t read or change it');
select pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from ops.long_video_members')) like '%denied%', 'nor its table');
select pg_temp.ok(pg_temp.err(pg_temp.member('01', 'nobody_here', true)) = 'member_not_found', 'an unknown name');
select pg_temp.member('01', 'longv_' || n, true) from generate_series(10, 18) n;
select pg_temp.ok((select count(*) = 10 from ops.long_video_members) and pg_temp.err(pg_temp.member('01', 'longv_19', true)) = 'pilot_full', 'at most 10');
select pg_temp.ok(pg_temp.err(pg_temp.member('01', 'longv_18', true)) = 'ok', 'adding someone again is fine');
set role supabase_auth_admin;
delete from auth.users where id = pg_temp.u('18');
reset role;
select pg_temp.ok((select count(*) = 9 from ops.long_video_members), 'gone with the account');
select pg_temp.ok(concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger)) = :'ledgers', 'no ledger row');

\o
select 'PASS: longer videos: off by default, the founder and listed members only, limits held twice, 3 GB, reactions within 5 minutes, a moment past minute 5, the list the founder''s alone' as result;
rollback;
