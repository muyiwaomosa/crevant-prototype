-- TEST ONLY (throwaway databases). SP-PRODUCT-004 (20270128400000): reports of a sequenced take keep its pieces.
--   1. A report of a take with pieces stores them all, in order (text as written, clips' paths); other reports unchanged.
--   2. Moderators read them, also after the take is deleted; members and visitors cannot.
--   3. A deleted take's clips are queued but held while the report keeps its snapshot; the storage panel counts them.
--   4. A clip of a live take is never deleted.
--   5. A legal hold keeps them past retention; once retention erases the snapshot, they can be deleted.
--   No award, ledger, points or shadow entry changes.
--
--   01 founder and moderator   02 creator   03 member taking   04 reporter
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a97000' || n)::uuid $$;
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
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: sp004 take report evidence: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000097' || rq)::uuid $$;
-- A stored video upload of the member's, with the given length.
create function pg_temp.clip(m text, ms integer default 20000) returns uuid language plpgsql as $$
declare r jsonb; v uuid;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(b.upload_id) from public.app_video_upload_begin(2000000, %s, ''post'') b', ms));
  perform pg_temp.ok(pg_temp.err(r) is null, 'upload by ' || m || ': ' || r::text);
  v := (r #>> '{}')::uuid;
  set local role service_role;
  perform public.svc_video_upload_stored(v, 2000000, 1280, 720, ms, 'avc1');
  perform public.svc_video_poster_stored(v, 60000);
  reset role;
  return v;
end $$;
create function pg_temp.take(m text, original uuid, body text, segs text, rq text) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_sequenced_reaction(%L::uuid, %L, %L::uuid, %L::jsonb))',
                                        original, body, pg_temp.rq(rq), segs));
$$;
create function pg_temp.segs(m text, take uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select public.app_take_segments(array[%L::uuid])', take));
$$;
create function pg_temp.paths(m text, take uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select coalesce(jsonb_agg(v.piece order by v.piece), ''[]'') from public.app_take_segment_videos(array[%L::uuid]) v', take));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp4r-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04']) n;
reset role;
update public.profiles set username = 'pkgr_' || right(id::text, 2), display_name = 'Evidence ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a97000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4r-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4r-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp4r-test') from unnest(array['02', '03', '04']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4r test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4r test: none required');
-- Videos and takes on (as the founder would, after the device tests and the cap).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature in ('video_posts', 'video_playback', 'reactions');

create temp table live_before as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;
select ops.grant_moderator(pg_temp.u('01'), 'test', 'sp4r test');
update ops.feature_switches set enabled = true where feature = 'take_sequencing';

do $$
declare
  r jsonb; original uuid; plain uuid; c1 uuid; c2 uuid; c3 uuid; t uuid; t2 uuid; rid uuid; rplain uuid;
  paths text[]; live_paths text[]; snap jsonb;
begin
  -- The creator's video post, and a taker's sequenced take: a clip, a line of text, a clip alongside.
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Watch this'', %L::uuid, %L::uuid))', pg_temp.rq('01'), pg_temp.clip('02')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the original: ' || r::text);
  original := (r #>> '{}')::uuid;
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Just words'', %L::uuid))', pg_temp.rq('02')));
  plain := (r #>> '{}')::uuid;
  c1 := pg_temp.clip('03', 6000);
  c2 := pg_temp.clip('03', 9000);
  r := pg_temp.take('03', original, 'My take',
                    pg_catalog.format('[{"placement":"before","upload_id":"%s"},{"placement":"pause","at_ms":5000,"text":"The line that was reported"},'
                                      '{"placement":"alongside","at_ms":8000,"upload_id":"%s"}]', c1, c2), '10');
  perform pg_temp.ok(pg_temp.err(r) is null, 'the take: ' || r::text);
  t := (r #>> '{}')::uuid;
  select array_agg(p order by p) into paths from social.media_uploads x, lateral unnest(array[x.full_path, x.feed_path]) p where x.id in (c1, c2);

  -- 1. The report keeps every piece, in order.
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_report(''post'', %L::uuid, ''harassment''))', t));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the take is reported: ' || r::text);
  select id, snapshot into rid, snap from ops.content_reports where target_id = t;
  perform pg_temp.ok(jsonb_array_length(snap -> 'segments') = 3, 'the snapshot holds the three pieces: ' || snap::text);
  perform pg_temp.ok((select array_agg(e ->> 'placement' order by (e ->> 'position')::int) from jsonb_array_elements(snap -> 'segments') e) = array['before', 'pause', 'alongside'], 'in the take''s order');
  perform pg_temp.ok(snap #>> '{segments,1,body}' = 'The line that was reported' and (snap #>> '{segments,1,at_ms}')::int = 5000, 'a line of text as written, with its moment');
  perform pg_temp.ok((select array_agg(p order by p) from jsonb_array_elements(snap -> 'segments') e, lateral unnest(array[e ->> 'full_path', e ->> 'feed_path']) p where p is not null) = paths, 'both clips'' paths');
  perform pg_temp.ok(snap ->> 'body' = 'My take' and snap ? 'author_username', 'the caption and author as before');
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_report(''post'', %L::uuid, ''spam''))', plain));
  select snapshot into snap from ops.content_reports where target_id = plain;
  perform pg_temp.ok(not snap ? 'segments' and snap ->> 'body' = 'Just words', 'a report of an ordinary post is unchanged');

  -- 2. Moderators read the pieces; nobody else does.
  r := pg_temp.q('01', pg_catalog.format('select jsonb_agg(to_jsonb(s) order by s.piece) from public.app_mod_report_segments(%L::uuid) s', rid));
  perform pg_temp.ok(jsonb_array_length(r) = 3 and r #>> '{1,body}' = 'The line that was reported' and r #>> '{0,full_path}' is not null and r #>> '{1,full_path}' is null, 'the moderator reads the pieces: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', pg_catalog.format('select jsonb_agg(to_jsonb(s)) from public.app_mod_report_segments(%L::uuid) s', rid))) is not null, 'a member who is not a moderator is refused');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_mod_report_segments(uuid)', 'execute'), 'visitors cannot call it');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.snapshot_holds_path(jsonb, text)', 'execute'), 'members cannot call the hold rule');

  -- 3. The author deletes the take: the clips are queued but held as evidence.
  r := pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', t));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the author deletes the take: ' || r::text);
  perform pg_temp.ok((select count(*) from ops.media_deletions where path = any (paths) and deleted_at is null) = 4, 'the clips and posters are queued');
  set local role service_role;
  perform pg_temp.ok(not exists (select 1 from public.svc_media_drain_claim(100) c where c.path = any (paths)), 'the drain holds them while the report keeps its snapshot');
  reset role;
  r := pg_temp.q('01', pg_catalog.format('select jsonb_agg(to_jsonb(s)) from public.app_mod_report_segments(%L::uuid) s', rid));
  perform pg_temp.ok(jsonb_array_length(r) = 3, 'the moderator still reads them after the deletion');
  r := pg_temp.q('01', 'select public.app_mod_media_status()');
  perform pg_temp.ok((r ->> 'held')::int >= 4, 'the storage panel counts them as held: ' || r::text);

  -- 4. A clip of a live take is never deleted, even if queued by mistake.
  c3 := pg_temp.clip('04', 4000);
  r := pg_temp.take('04', original, 'Live take', pg_catalog.format('[{"placement":"after","upload_id":"%s"}]', c3), '11');
  perform pg_temp.ok(pg_temp.err(r) is null, 'a live take: ' || r::text);
  t2 := (r #>> '{}')::uuid;
  select array[x.full_path, x.feed_path] into live_paths from social.media_uploads x where x.id = c3;
  perform ops.queue_media_deletion('post-videos', live_paths[1], 'test: queued by mistake');
  set local role service_role;
  perform pg_temp.ok(not exists (select 1 from public.svc_media_drain_claim(100) c where c.path = live_paths[1]), 'the drain never takes a live take''s clip');
  reset role;

  -- 5. A legal hold keeps them past retention; without one, retention releases them.
  update ops.content_reports set status = 'dismissed', resolved_at = now() - interval '100 days' where id = rid;
  perform ops.set_report_hold(rid, true, 'sp4r test', 'test hold');
  perform ops.purge_expired_report_data();
  perform pg_temp.ok((select snapshot is not null from ops.content_reports where id = rid), 'a legal hold keeps the snapshot');
  set local role service_role;
  perform pg_temp.ok(not exists (select 1 from public.svc_media_drain_claim(100) c where c.path = any (paths)), 'and the clips');
  reset role;
  perform ops.set_report_hold(rid, false, 'sp4r test', 'test hold cleared');
  perform ops.purge_expired_report_data();
  perform pg_temp.ok((select snapshot is null and data_purged_at is not null from ops.content_reports where id = rid), 'retention erases the snapshot');
  r := pg_temp.q('01', pg_catalog.format('select coalesce(jsonb_agg(to_jsonb(s)), ''[]'') from public.app_mod_report_segments(%L::uuid) s', rid));
  perform pg_temp.ok(r = '[]'::jsonb, 'nothing to read once erased');
  set local role service_role;
  perform pg_temp.ok((select count(*) from public.svc_media_drain_claim(100) c where c.path = any (paths)) = 4, 'the clips can be deleted once retention ends');
  reset role;

  perform pg_temp.ok((select awards from live_before) = (select count(*) from sim.loyalty_awards)
                     and (select ledger from live_before) = (select count(*) from sim.loyalty_ledger)
                     and (select points from live_before) = (select count(*) from sim.points_ledger)
                     and (select shadow from live_before) = (select count(*) from sim.shadow_ledger), 'no award, ledger, points or shadow entry changed');
end $$;

\echo 'PASS: sp004 take report evidence'
rollback;
