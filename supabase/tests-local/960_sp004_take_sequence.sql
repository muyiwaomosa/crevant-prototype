-- TEST ONLY (throwaway databases). SP-PRODUCT-004 3.3 (20270128300000): sequenced takes.
--   1. Created off. While off, nothing is published or read; takes show as ordinary takes.
--   2. On: a take with up to ten pieces (the member's own stored clips or lines of text) before, after, alongside or at
--      pauses in a video original; every shape and limit is checked before anything is stored; the take goes through
--      the ordinary take rules (one per member per post, never one's own, the creator's setting); once per request id.
--   3. Reading: only live, visible takes; clip paths only while video playback is on.
--   4. Files: a take deleted by its author queues its clips; a hidden take keeps them until pilot close queues them.
--   5. Members cannot touch the table. No award, ledger, points or shadow entry changes.
--
--   01 founder   02 creator   03 member taking   04 another member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a96000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 take sequence: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000096' || rq)::uuid $$;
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
select pg_temp.u(n), 'sp4q-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04']) n;
reset role;
update public.profiles set username = 'pkgq_' || right(id::text, 2), display_name = 'Sequence ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a96000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4q-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4q-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp4q-test') from unnest(array['02', '03', '04']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4q test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4q test: none required');
-- Videos and takes on (as the founder would, after the device tests and the cap).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature in ('video_posts', 'video_playback', 'reactions');

create temp table live_before as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;
create temp table ids (name text primary key, id uuid);

\o
do $$
declare
  original uuid;
  textpost uuid;
  c1 uuid; c2 uuid; c3 uuid; other uuid; long1 uuid; long2 uuid;
  r jsonb;
  t uuid;
  good text;
begin
  perform pg_temp.ok(not ops.feature_on('take_sequencing'), 'take_sequencing is created off');
  perform pg_temp.ok(not has_table_privilege('authenticated', 'social.take_segments', 'SELECT')
                     and not has_table_privilege('authenticated', 'social.take_segments', 'INSERT')
                     and not has_table_privilege('anon', 'social.take_segments', 'SELECT'), 'members cannot touch social.take_segments');
  perform pg_temp.ok((pg_temp.q('03', 'select public.app_features()') ->> 'take_sequencing')::boolean = false, 'app_features names the switch, off');

  -- The creator's video post (20 seconds) and a text post.
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Watch this'', %L::uuid, %L::uuid))', pg_temp.rq('01'), pg_temp.clip('02')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the original video post: ' || r::text);
  original := (r #>> '{}')::uuid;
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Just words'', %L::uuid))', pg_temp.rq('02')));
  textpost := (r #>> '{}')::uuid;

  c1 := pg_temp.clip('03', 6000);
  c2 := pg_temp.clip('03', 9000);
  good := pg_catalog.format('[{"placement":"before","upload_id":"%s"},{"placement":"pause","at_ms":5000,"text":"Look at this part"},'
                            '{"placement":"alongside","at_ms":8000,"upload_id":"%s"},{"placement":"after","text":"That is my take."}]', c1, c2);

  -- 1. Off.
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'My take', good, '10')) = 'not_available', 'nothing is published while off');

  update ops.feature_switches set enabled = true where feature = 'take_sequencing';

  -- 2. Shapes and limits, checked before anything is stored.
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[]', '11')) = 'invalid_request', 'no pieces');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', (select jsonb_agg('{"placement":"after","text":"t"}'::jsonb)::text from generate_series(1, 11)), '12')) = 'invalid_request', 'eleven pieces');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"after","text":"t","html":"<b>"}]', '13')) = 'invalid_segments', 'an unknown key');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"pause","text":"t"}]', '14')) = 'invalid_segments', 'a pause without a point');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"before","at_ms":10,"text":"t"}]', '15')) = 'invalid_segments', 'a point on a piece before');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"pause","at_ms":"10","text":"t"}]', '16')) = 'invalid_segments', 'a point that is not a number');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', pg_catalog.format('[{"placement":"after","text":"t","upload_id":"%s"}]', c1), '17')) = 'invalid_segments', 'a clip and text in one piece');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"after"}]', '18')) = 'invalid_segments', 'a piece with nothing in it');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', pg_catalog.format('[{"placement":"after","text":"%s"}]', repeat('a', 281)), '19')) = 'segment_text_invalid', 'text over 280 characters');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"after","text":"   "}]', '20')) = 'segment_text_invalid', 'blank text');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"pause","at_ms":20001,"text":"t"}]', '21')) = 'segment_point_outside', 'a point past the end of the original');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', '[{"placement":"pause","at_ms":3000,"text":"a"},{"placement":"pause","at_ms":3500,"text":"b"}]', '22')) = 'pauses_too_close', 'pauses under a second apart');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', pg_catalog.format('[{"placement":"before","upload_id":"%s"},{"placement":"after","upload_id":"%s"}]', c1, c1), '23')) = 'invalid_segments', 'one clip used twice');
  other := pg_temp.clip('04', 5000);
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', pg_catalog.format('[{"placement":"before","upload_id":"%s"}]', other), '24')) = 'upload_not_ready', 'someone else''s clip');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', pg_catalog.format('[{"placement":"before","upload_id":"%s"}]', gen_random_uuid()), '25')) = 'upload_not_ready', 'a clip that does not exist');
  long1 := pg_temp.clip('03', 160000);
  long2 := pg_temp.clip('03', 150000);
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'x', pg_catalog.format('[{"placement":"before","upload_id":"%s"},{"placement":"after","upload_id":"%s"}]', long1, long2), '26')) = 'segments_too_long', 'clips over 300 seconds together');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('02', original, 'x', '[{"placement":"after","text":"t"}]', '27')) = 'cannot_react_own', 'a take on one''s own post');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', textpost, 'x', '[{"placement":"pause","at_ms":0,"text":"t"}]', '28')) = 'segment_point_outside', 'a point in an original that is not a video');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, '', good, '29')) = 'empty', 'a take needs its caption, as every take');
  perform pg_temp.ok((select count(*) from social.take_segments) = 0 and (select count(*) from social.reactions) = 0, 'nothing was stored by a refused take');
  perform pg_temp.ok((select count(*) from social.media_uploads where id in (c1, c2) and status = 'stored') = 2, 'refused takes leave the clips unpublished');

  -- The creator's setting decides (D3).
  r := pg_temp.q('02', 'select to_jsonb(public.app_set_reaction_setting(''nobody''))');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'My take', good, '30')) = 'reactions_not_allowed', 'the creator''s setting covers sequenced takes');
  r := pg_temp.q('02', 'select to_jsonb(public.app_set_reaction_setting(''everyone''))');

  -- A good take: stored with its pieces, once per request id.
  r := pg_temp.take('03', original, 'My take', good, '31');
  perform pg_temp.ok(pg_temp.err(r) is null, 'a good sequenced take: ' || r::text);
  t := (r #>> '{}')::uuid;
  insert into ids values ('take', t);
  perform pg_temp.ok((select count(*) from social.take_segments where take_id = t) = 4, 'four pieces stored');
  perform pg_temp.ok((select array_agg(placement order by position) from social.take_segments where take_id = t) = array['before', 'pause', 'alongside', 'after'], 'in the member''s order');
  perform pg_temp.ok(exists (select 1 from social.reactions where post_id = t and original_post_id = original and original_creator_id = pg_temp.u('02')), 'the original''s creator is attributed');
  perform pg_temp.ok((select count(*) from social.media_uploads where id in (c1, c2) and status = 'published') = 2, 'the clips are published');
  perform pg_temp.ok((pg_temp.take('03', original, 'My take', good, '31') #>> '{}')::uuid = t, 'a retry returns the same take');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'Again', '[{"placement":"after","text":"t"}]', '32')) = 'already_reacted', 'one take per member per post');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('04', original, 'Mine', pg_catalog.format('[{"placement":"before","upload_id":"%s"}]', c1), '33')) = 'upload_not_ready', 'a published clip cannot be used again');

  -- v8.3 (20270131970000): a text-only sequenced take is a written reaction, refused; with a clip of the member's own,
  -- text pieces around a text post still work (before and after need no video in the original).
  r := pg_temp.take('04', textpost, 'Words on words', '[{"placement":"before","text":"First"},{"placement":"after","text":"Last"}]', '34');
  perform pg_temp.ok(pg_temp.err(r) = 'reaction_video_required', 'text pieces only are refused: ' || r::text);
  r := pg_temp.take('04', textpost, 'Words on words', pg_catalog.format('[{"placement":"before","text":"First"},{"placement":"after","upload_id":"%s"}]', pg_temp.clip('04', 5000)), '35');
  perform pg_temp.ok(pg_temp.err(r) is null, 'text and a clip around a text post: ' || r::text);

  -- 3. Reading.
  r := pg_temp.segs('04', t);
  perform pg_temp.ok(jsonb_array_length(r -> t::text) = 4, 'the pieces are read: ' || r::text);
  perform pg_temp.ok(r #> array[t::text, '0'] = jsonb_build_object('position', 1, 'placement', 'before', 'at_ms', null, 'text', null, 'clip', true, 'duration_ms', 6000), 'a clip piece reads as a clip with its length');
  perform pg_temp.ok(r #> array[t::text, '1'] = jsonb_build_object('position', 2, 'placement', 'pause', 'at_ms', 5000, 'text', 'Look at this part', 'clip', false, 'duration_ms', null), 'a text piece reads with its point');
  perform pg_temp.ok(pg_temp.paths('04', t) = '[1, 3]'::jsonb, 'the two clips have paths to sign');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select public.app_take_segments(array_fill(gen_random_uuid(), array[101]))')) = 'invalid_request', 'at most 100 takes at a time');
  update ops.feature_switches set enabled = false where feature = 'video_playback';
  perform pg_temp.ok(pg_temp.paths('04', t) = '[]'::jsonb, 'no clip paths while video playback is off');
  update ops.feature_switches set enabled = true where feature = 'video_playback';
  update ops.feature_switches set enabled = false where feature = 'take_sequencing';
  perform pg_temp.ok(pg_temp.segs('04', t) = '{}'::jsonb and pg_temp.paths('04', t) = '[]'::jsonb, 'nothing is read while off');
  update ops.feature_switches set enabled = true where feature = 'take_sequencing';

  -- 4. Hidden: not read, clips kept as evidence until pilot close queues them.
  update social.posts set hidden_at = now() where id = t;
  perform pg_temp.ok(pg_temp.segs('04', t) = '{}'::jsonb and pg_temp.paths('04', t) = '[]'::jsonb, 'a hidden take''s pieces are not read');
  perform pg_temp.ok(not exists (select 1 from ops.media_deletions d join social.media_uploads x on x.full_path = d.path where x.id in (c1, c2)), 'hiding keeps the clips');
  perform pg_temp.ok(ops.queue_hidden_media('sp4q test', 'DELETE HIDDEN PILOT PHOTOS') >= 2, 'pilot close counts the hidden clips');
  perform pg_temp.ok((select count(*) from ops.media_deletions d join social.media_uploads x on x.full_path = d.path or x.feed_path = d.path where x.id in (c1, c2)) = 4, 'pilot close queues both clips and their posters');
end $$;

-- Deleted by its author: the clips are queued.
do $$
declare
  c uuid; r jsonb; t uuid;
begin
  -- A second creator post, and a fresh take on it by 04 with one clip.
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Another'', %L::uuid, %L::uuid))', pg_temp.rq('40'), pg_temp.clip('02')));
  c := pg_temp.clip('04', 4000);
  r := pg_temp.take('04', (r #>> '{}')::uuid, 'Quick take', pg_catalog.format('[{"placement":"after","upload_id":"%s"}]', c), '41');
  perform pg_temp.ok(pg_temp.err(r) is null, 'a one-clip take: ' || r::text);
  t := (r #>> '{}')::uuid;
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', t));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the author deletes the take: ' || r::text);
  perform pg_temp.ok((select count(*) from ops.media_deletions d join social.media_uploads x on x.full_path = d.path or x.feed_path = d.path where x.id = c) = 2, 'a deleted take queues its clip');

  perform pg_temp.ok((select awards from live_before) = (select count(*) from sim.loyalty_awards)
                     and (select ledger from live_before) = (select count(*) from sim.loyalty_ledger)
                     and (select points from live_before) = (select count(*) from sim.points_ledger)
                     and (select shadow from live_before) = (select count(*) from sim.shadow_ledger), 'no award, ledger, points or shadow entry changed');
end $$;

\echo 'PASS: sp004 take sequence'
rollback;
