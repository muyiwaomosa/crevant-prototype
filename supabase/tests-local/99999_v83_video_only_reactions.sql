-- TEST ONLY (throwaway databases). Splitpost v8.3 (20270131970000): reactions are videos.
--   1. Every way a take is created still works with a video of the reactor's own: a single video (uploaded or
--      recorded: both reach the server as a stored video upload through the real upload steps), a sequence with a
--      clip (text pieces beside it allowed), and a comment shared with a video. Each is attributed and linked for the
--      simulation exactly as before; no live award, ledger, points or shadow entry changes.
--   2. Refused with reaction_video_required, storing nothing: words only, a photo, someone else's video, a sequence of
--      text pieces only, a comment shared with no video or with a photo. The take rules keep their codes and order
--      (reactions off, own post, already reacted), and a repeat of a request stored before still returns its take.
--   3. Existing written and photo takes (stored before this migration) are kept and read exactly as before.
--   4. No way around it: members cannot insert into the take tables; neither can the server key.
--
--   01 founder   02 creator   03 reactor   04 second reactor   05 third reactor   06 commenter
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e83000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: v83 video-only reactions: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-00000000e8' || rq)::uuid $$;
-- A stored video of member m's own, through the real upload steps (the post-media function's service step included).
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
-- A stored photo of member m's own (made directly: photo posting stays as the database creates it).
create function pg_temp.photo(m text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at)
  values (v, pg_temp.u(m), 'photo', pg_temp.u(m) || '/' || v || '.jpg', pg_temp.u(m) || '/' || v || '-feed.jpg', 'stored', 640, 480, 1000, 500, now());
  return v;
end $$;
create function pg_temp.take(m text, p uuid, body text, rq text, media uuid default null) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', p, body, pg_temp.rq(rq), media));
$$;
create function pg_temp.seq(m text, p uuid, body text, segs text, rq text) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_sequenced_reaction(%L::uuid, %L, %L::uuid, %L::jsonb))', p, body, pg_temp.rq(rq), segs));
$$;
create function pg_temp.share(m text, c uuid, body text, rq text, media uuid default null) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_comment_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', c, body, pg_temp.rq(rq), media));
$$;
-- A take as stored before 20270131970000 (written, or with a photo), written directly.
create function pg_temp.legacy_take(m text, original uuid, body text, media_kind text default null, rq uuid default gen_random_uuid())
returns uuid language plpgsql as $$
declare v uuid; up uuid;
begin
  insert into social.posts (author_id, body, client_request_id, media_kind) values (pg_temp.u(m), body, rq, media_kind) returning id into v;
  if media_kind = 'photo' then
    up := pg_temp.photo(m);
    update social.media_uploads set status = 'published', finished_at = now() where id = up;
    insert into social.post_media (post_id, upload_id, kind, description) values (v, up, 'photo', 'A described photo');
  end if;
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  select v, pg_temp.u(m), s.id, s.author_id from social.posts s where s.id = original;
  return v;
end $$;
-- Everything a refused take could have stored.
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.take_segments),
                   (select count(*) from social.comment_shares), (select count(*) from social.post_media),
                   (select count(*) from social.media_uploads where status = 'published'), (select count(*) from sim.shadow_reaction_links));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'v83vr-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'v83vr_' || right(id::text, 2), display_name = 'Video reactions ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e83000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('v83vr-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'v83vr-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'v83vr-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'v83vr test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'v83vr test: none required');
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature in ('video_posts', 'video_playback', 'take_sequencing', 'conversations');
update ops.feature_switches set enabled = false where feature = 'reactions';

create temp table live_before as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;

\o
do $$
declare
  r jsonb;
  original uuid; words uuid; second uuid; third uuid;
  w_old uuid; p_old uuid;
  c uuid;
  v uuid;
  before text;
  t_up uuid; t_rec uuid; t_seq uuid; t_share uuid;
begin
  -- The creator's video original, a words post, and two more originals; a comment by 06 on the original.
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Watch this'', %L::uuid, %L::uuid))', pg_temp.rq('01'), pg_temp.clip('02')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the original: ' || r::text);
  original := (r #>> '{}')::uuid;
  words := (pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Just words'', %L::uuid))', pg_temp.rq('02'))) #>> '{}')::uuid;
  second := (pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Second'', %L::uuid))', pg_temp.rq('03'))) #>> '{}')::uuid;
  third := (pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_create_post(''Third'', %L::uuid))', pg_temp.rq('04'))) #>> '{}')::uuid;
  r := pg_temp.q('06', pg_catalog.format('select to_jsonb(public.app_add_comment(%L::uuid, %L, %L::uuid))', original, 'Worth a reaction', pg_temp.rq('05')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the comment: ' || r::text);
  c := (r #>> '{}')::uuid;

  -- 3 (setup). Takes stored before this migration: 05's written take on the words post, 04's photo take on the third.
  w_old := pg_temp.legacy_take('05', words, 'An old written take', null, pg_temp.rq('06'));
  p_old := pg_temp.legacy_take('04', third, 'An old photo take', 'photo');

  -- 2. The take rules keep their codes and order.
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'Words only', '10')) = 'not_available', 'reactions off: not_available first');
  update ops.feature_switches set enabled = true where feature = 'reactions';
  perform pg_temp.ok(pg_temp.err(pg_temp.take('02', original, 'Own', '11')) = 'cannot_react_own', 'own post: cannot_react_own first');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('05', words, 'Again', '12')) = 'already_reacted', 'already reacted: already_reacted first');
  perform pg_temp.ok(pg_temp.take('05', words, 'An old written take', '06') #>> '{}' = w_old::text, 'a repeat of a request stored before returns its written take');

  -- 2. Refusals, storing nothing.
  v := pg_temp.clip('04');
  before := pg_temp.stored();
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'Words only', '13')) = 'reaction_video_required', 'words only are refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, '', '14')) = 'reaction_video_required', 'an empty take is refused as needing a video');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'A photo', '15', pg_temp.photo('03'))) = 'reaction_video_required', 'a photo take is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'Not mine', '16', v)) = 'reaction_video_required', 'someone else''s video is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', original, 'No such', '17', gen_random_uuid())) = 'reaction_video_required', 'an unknown upload is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.seq('03', original, 'Lines', '[{"placement":"before","text":"First"},{"placement":"after","text":"Last"}]', '18')) = 'reaction_video_required',
                     'a sequence of text pieces only is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.seq('03', original, 'x', '[{"placement":"pause","at_ms":3000,"text":"a"},{"placement":"pause","at_ms":3500,"text":"b"}]', '19')) = 'pauses_too_close',
                     'the piece checks keep their codes before it');
  perform pg_temp.ok(pg_temp.err(pg_temp.share('03', c, 'Quote', '20')) = 'reaction_video_required', 'a comment shared with no video is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.share('03', c, 'Quote', '21', pg_temp.photo('03'))) = 'reaction_video_required', 'a comment shared with a photo is refused');
  perform pg_temp.ok(pg_temp.stored() = before, 'the refusals stored nothing: ' || before || ' then ' || pg_temp.stored());
  perform pg_temp.ok(coalesce(current_setting('splitpost.sequenced_take_clips', true), '') = '', 'no mark is left behind');
  raise notice 'PASS: v83 video-only reactions: words only, a photo, another member''s or an unknown upload, text pieces only and a comment shared without a video are refused with reaction_video_required, storing nothing; the take rules and piece checks keep their codes; a stored request still returns its take';

  -- 1. Video takes, every path.
  t_up := (pg_temp.take('03', original, 'My uploaded video take', '30', pg_temp.clip('03')) #>> '{}')::uuid;
  perform pg_temp.ok(t_up is not null and (select media_kind = 'video' from social.posts where id = t_up)
                     and exists (select 1 from social.reactions where post_id = t_up and reactor_id = pg_temp.u('03') and original_post_id = original and original_creator_id = pg_temp.u('02'))
                     and exists (select 1 from sim.shadow_reaction_links where reaction_post_id = t_up and original_creator_id = pg_temp.u('02')),
                     'an uploaded video take publishes, attributed and linked for the simulation');
  t_rec := (pg_temp.take('04', second, '', '31', pg_temp.clip('04', 8000)) #>> '{}')::uuid;
  perform pg_temp.ok(t_rec is not null and (select media_kind = 'video' and body = '' from social.posts where id = t_rec),
                     'a recorded video take publishes, its caption optional as for every video post');
  perform pg_temp.ok((pg_temp.take('04', second, '', '31', v) #>> '{}')::uuid = t_rec, 'a retry returns the same video take');
  r := pg_temp.seq('05', original, 'My sequence',
                   pg_catalog.format('[{"placement":"before","text":"Wait for it"},{"placement":"after","upload_id":"%s"}]', pg_temp.clip('05', 6000)), '32');
  perform pg_temp.ok(pg_temp.err(r) is null, 'a sequence with a clip publishes: ' || r::text);
  t_seq := (r #>> '{}')::uuid;
  perform pg_temp.ok((select count(*) from social.take_segments where take_id = t_seq) = 2
                     and exists (select 1 from sim.shadow_reaction_links where reaction_post_id = t_seq), 'its pieces are stored and it is linked for the simulation');
  perform pg_temp.ok(coalesce(current_setting('splitpost.sequenced_take_clips', true), '') = '', 'the sequenced mark is cleared after the call');
  r := pg_temp.share('06', c, 'I said this', '33', pg_temp.clip('06'));
  perform pg_temp.ok(pg_temp.err(r) is null, 'a comment shared with a video of one''s own publishes: ' || r::text);
  t_share := (r #>> '{}')::uuid;
  perform pg_temp.ok(exists (select 1 from social.comment_shares where take_post_id = t_share and comment_id = c)
                     and (select media_kind = 'video' from social.posts where id = t_share), 'it quotes the comment and carries the video');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_before),
                     'no live award, ledger, points or shadow entry changed');
  raise notice 'PASS: v83 video-only reactions: uploaded and recorded video takes, a sequence with a clip and a comment shared with a video publish, attributed and linked as before; nothing live changed';

  -- 3. Existing written and photo takes read exactly as before.
  r := pg_temp.q('03', pg_catalog.format('select public.app_post_reactions(array[%L::uuid, %L::uuid])', w_old, p_old));
  perform pg_temp.ok(r -> w_old::text -> 'reaction' ->> 'state' = 'available' and r -> p_old::text -> 'reaction' ->> 'state' = 'available',
                     'the old written and photo takes still show their originals: ' || r::text);
  r := pg_temp.q('03', pg_catalog.format('select coalesce(jsonb_agg(t.id), ''[]'') from public.app_post_takes(%L::uuid) t', words));
  perform pg_temp.ok(r @> to_jsonb(array[w_old]), 'the old written take is still listed under its original: ' || r::text);
  r := pg_temp.q('03', pg_catalog.format('select coalesce(jsonb_agg(t.id), ''[]'') from public.app_post_takes(%L::uuid) t', third));
  perform pg_temp.ok(r @> to_jsonb(array[p_old]), 'the old photo take is still listed under its original: ' || r::text);
  perform pg_temp.ok((select body = 'An old written take' and media_kind is null from social.posts where id = w_old)
                     and (select media_kind = 'photo' from social.posts where id = p_old), 'the old takes are unchanged');
  raise notice 'PASS: v83 video-only reactions: existing written and photo takes are kept and read as before';

  -- 4. No way around the functions.
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', pg_catalog.format('insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (%L, %L, %L, %L) returning to_jsonb(post_id)',
                                                                   second, pg_temp.u('03'), words, pg_temp.u('02')))) is not null, 'a member cannot insert a take');
  begin
    set local role service_role;
    insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (second, pg_temp.u('03'), words, pg_temp.u('02'));
    reset role;
    perform pg_temp.ok(false, 'the server key inserted a take directly');
  exception when insufficient_privilege then
    reset role;
  end;
  begin
    set local role service_role;
    insert into social.take_segments (take_id, position, placement, body) values (t_up, 9, 'after', 'sneaked in');
    reset role;
    perform pg_temp.ok(false, 'the server key inserted a take piece directly');
  exception when insufficient_privilege then
    reset role;
  end;
  begin
    set local role service_role;
    insert into social.comment_shares (take_post_id, comment_id, comment_author_id) values (t_up, c, pg_temp.u('06'));
    reset role;
    perform pg_temp.ok(false, 'the server key inserted a comment share directly');
  exception when insufficient_privilege then
    reset role;
  end;
  raise notice 'PASS: v83 video-only reactions: neither members nor the server key can insert into the take tables';
end $$;
\o /dev/null

rollback;
