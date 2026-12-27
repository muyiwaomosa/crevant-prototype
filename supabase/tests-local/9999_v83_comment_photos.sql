-- TEST ONLY (throwaway databases). Splitpost v8.3: photos in comments (20270131980000).
-- One transaction, rolled back. Proves:
--   1. Off by default: comment_photos is off, app_features says so, and nothing can be added (photos_unavailable);
--      with conversations off, or photos off, or the photo audience the founder only, still nothing.
--   2. On: a comment with words and a photo, a photo-only comment, a photo-only reply; app_conversation returns each
--      comment's media (kind, width, height, description), never a path; the upload is published; the conversation
--      read; an empty comment without a photo is still refused by the table.
--   3. Refused: someone else's upload, a pending upload, an upload already used, an expired one (stored more than 30
--      minutes ago), a video, too long words, control characters, a long description, a hidden parent for a member who
--      is not the creator, a restricted member; members only; the request id: a repeat returns the same comment, a
--      changed one is request_reused.
--   4. The daily limit: 20 comment photos a day (comment_photo_limit), checked before the upload (app_comment_photo_ready)
--      and when adding; deleted comments still count.
--   5. app_comment_photos: app_conversation's visibility: a blocked author's, a deleted comment's, a reply under a deleted
--      first comment and a creator-hidden comment (except for the creator and its author) are never signed; more than
--      100 is refused; with the switch off, existing photos are still read.
--   6. Deletion and evidence: a moderator's hide queues nothing; an author's delete queues both files; a reported
--      comment's snapshot keeps the photo with the post media keys (ops.snapshot_holds_path) and app_mod_report_media
--      reads it; deleting the post queues its comments' photos; a removed photo record queues its files; the guard drops
--      a queue row naming a live comment's photo; the pilot-close step queues hidden comments' photos only.
--   7. Points: a photo never earns: the same words with and without a photo record the same ledger rows; a photo-only
--      comment records none; no switch changes but comment_photos.
--
--   02 creator C  03 commenter K  04 other O  05 blocked B (O blocks B)  06 restricted R  07 moderator M
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e83000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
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
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: v8.3 comment photos: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select case when jsonb_typeof(r) = 'object' then r ->> 'error' end $$;
-- A stored photo upload of member m, named n, w x h, stored s minutes ago (as post-media leaves it).
create function pg_temp.upload(m text, n text, w int default 1600, h int default 1200, s int default 1, st text default 'stored', k text default 'photo')
returns uuid language sql as $$
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, created_at,
                                    declared_bytes, duration_ms, codec)
  values (pg_temp.u(n), pg_temp.u(m), k,
          pg_temp.u(m)::text || '/' || pg_temp.u(n)::text || case when k = 'photo' then '.jpg' else '.mp4' end,
          pg_temp.u(m)::text || '/' || pg_temp.u(n)::text || case when k = 'photo' then '-feed.jpg' else '-poster.jpg' end,
          st, case when st = 'pending' then null else w end, case when st = 'pending' then null else h end,
          case when st = 'pending' then null else 300000 end, case when st = 'pending' then null else 90000 end,
          case when st = 'pending' then null else now() - make_interval(mins => s) end, now() - make_interval(mins => s + 1),
          case when k = 'video' then 300000 end, case when k = 'video' then 5000 end, case when k = 'video' then 'avc1' end)
  returning id $$;
create function pg_temp.add(m text, post text, body text, req text, media text, parent text default null, descr text default null) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_add_comment_photo(%L::uuid, %L, %L::uuid, %L::uuid, %L::uuid, %L))',
                   pg_temp.u(post), body, pg_temp.u(req), case when media is null then null else pg_temp.u(media) end,
                   case when parent is null then null else pg_temp.u(parent) end, descr)) $$;
create function pg_temp.queued(p text) returns boolean language sql as $$ select exists (select 1 from ops.media_deletions where path = p) $$;
create function pg_temp.econ() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.shadow_ledger),
                   (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'comment_photos')) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'v83-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['02', '03', '04', '05', '06', '07']) n;
reset role;
update public.profiles set username = 'veightthree_' || right(id::text, 2), display_name = 'Veight Three ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e83000%';
select ops.set_external_access('v83-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'v83-test') from unnest(array['02', '03', '04', '05', '06', '07']) n;
select ops.grant_moderator(pg_temp.u('07'), 'v83-test', 'comment photo test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['02', '03', '04', '05', '06', '07']) n
on conflict do nothing;
select ops.set_policy_requirements(c, null, null, null, null, 'v83 test: none required') from unnest(array['fan', 'founder', 'tester']) c;

-- C's posts P1 (the conversation), P2 (deleted later); B's post P3.
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('11'), pg_temp.u('02'), 'Made it to the top before sunrise.', now() - interval '2 hours'),
  (pg_temp.u('12'), pg_temp.u('02'), 'Soon gone', now() - interval '3 hours'),
  (pg_temp.u('13'), pg_temp.u('05'), 'Blocked author', now() - interval '3 hours');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('04'), pg_temp.u('05'));
-- Earlier local tests may leave photos on: start from photos off, as Production is until the founder's decision.
update ops.media_settings set photos_enabled = false;

-- 1. Off by default.
select pg_temp.ok(not ops.feature_on('comment_photos'), 'comment_photos starts off');
select pg_temp.ok((pg_temp.q('03', 'select public.app_features()') ->> 'comment_photos')::boolean = false, 'app_features says comment_photos is off');
select pg_temp.upload('03', '41');
select pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(public.app_comment_photo_ready())')) = 'photos_unavailable', 'ready refuses while off');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'Words', '61', '41')) = 'photos_unavailable', 'adding refuses while off');
update ops.feature_switches set enabled = true where feature in ('conversations', 'comment_photos');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'Words', '61', '41')) = 'photos_unavailable', 'adding refuses while photos are off');
update ops.media_settings set photos_enabled = true, photo_storage_cap_bytes = 10000000000, egress_review_gb = 10, egress_pause_gb = 20, photos_audience = 'founder';
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'Words', '61', '41')) = 'photos_unavailable', 'adding refuses while the photo audience is the founder only');
update ops.media_settings set photos_audience = 'members';
update ops.feature_switches set enabled = false where feature = 'conversations';
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'Words', '61', '41')) = 'photos_unavailable', 'adding refuses while conversations is off');
update ops.feature_switches set enabled = true where feature = 'conversations';
select pg_temp.ok((pg_temp.q('03', 'select public.app_features()') ->> 'comment_photos')::boolean, 'app_features says comment_photos is on');
select pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(public.app_comment_photo_ready())')) is null, 'ready answers once on');
-- Every ledger and every other switch, as they stand with photos and conversations on (compared in 7).
select pg_temp.econ() as econ_before \gset

-- 2. Words and a photo; a photo only; a reply that is a photo only.
select pg_temp.ok(jsonb_typeof(pg_temp.add('03', '11', '  Same trail!  ', '61', '41', null, 'A valley at dawn')) = 'string', 'a comment with words and a photo');
select (select id from social.comments where client_request_id = pg_temp.u('61')) as c1 \gset
select pg_temp.ok((select body = 'Same trail!' and attachment_kind = 'photo' from social.comments where id = :'c1'), 'stored trimmed, with attachment_kind');
select pg_temp.ok((select status = 'published' from social.media_uploads where id = pg_temp.u('41')), 'the upload is published');
select pg_temp.ok(exists (select 1 from social.conversation_reads where member_id = pg_temp.u('03') and post_id = pg_temp.u('11')), 'the conversation is marked read');
select pg_temp.upload('04', '42', 1080, 1350);
select pg_temp.add('04', '11', '', '62', '42');
select (select id from social.comments where client_request_id = pg_temp.u('62')) as c2 \gset
select pg_temp.ok((select body = '' and attachment_kind = 'photo' from social.comments where id = :'c2'), 'a photo-only comment has an empty body');
select pg_temp.upload('02', '43', 1080, 1350);
select pg_temp.add('02', '11', null, '63', '43', null, null);
select pg_temp.ok(pg_temp.err(pg_temp.add('02', '11', null, '63', '43')) is null, 'a repeat of the request answers');
-- (63 was a first comment; a reply is next.)
select pg_temp.upload('02', '44', 1200, 1600);
select pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_add_comment_photo(%L::uuid, '''', %L::uuid, %L::uuid, %L::uuid))', pg_temp.u('11'), pg_temp.u('64'), pg_temp.u('44'), :'c1')) as r64 \gset
select pg_temp.ok(:'r64'::jsonb = to_jsonb((select id from social.comments where client_request_id = pg_temp.u('64'))::text), 'the creator replies with a photo only');
select (select id from social.comments where client_request_id = pg_temp.u('64')) as c4 \gset
select pg_temp.ok((select parent_id = :'c1'::uuid and root_id = :'c1'::uuid from social.comment_replies where comment_id = :'c4'), 'the reply is in the thread');
select pg_temp.q('04', format('select public.app_conversation(%L::uuid)', pg_temp.u('11'))) as conv \gset
select pg_temp.ok((select x -> 'media' = jsonb_build_object('kind', 'photo', 'width', 1600, 'height', 1200, 'description', 'A valley at dawn')
                   from jsonb_array_elements(:'conv'::jsonb -> 'comments') x where x ->> 'id' = :'c1'), 'the conversation carries the photo''s shape and description');
select pg_temp.ok((select x -> 'media' ->> 'description' is null and (x -> 'media' ->> 'height')::int = 1350 from jsonb_array_elements(:'conv'::jsonb -> 'comments') x where x ->> 'id' = :'c2'), 'no description: null');
select pg_temp.ok(position('.jpg' in :'conv') = 0, 'the conversation never names a path');
insert into social.comments (post_id, author_id, body) values (pg_temp.u('11'), pg_temp.u('04'), 'plain words');
select pg_temp.ok((select x -> 'media' = 'null'::jsonb from jsonb_array_elements(pg_temp.q('04', format('select public.app_conversation(%L::uuid)', pg_temp.u('11'))) -> 'comments') x where x ->> 'body' = 'plain words'), 'a comment without a photo has media null');
do $$ begin
  begin
    insert into social.comments (post_id, author_id, body) values (pg_temp.u('11'), pg_temp.u('04'), '');
    raise exception 'FAIL: v8.3 comment photos: an empty comment without a photo was stored';
  exception when check_violation then null;
  end;
end $$;

-- 3. Refusals.
select pg_temp.upload('04', '45');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '65', '45')) = 'upload_not_ready', 'someone else''s upload');
select pg_temp.upload('03', '46', st => 'pending');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '66', '46')) = 'upload_not_ready', 'a pending upload');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '67', '41')) = 'upload_not_ready', 'an upload already used');
select pg_temp.upload('03', '47', s => 31);
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '68', '47')) = 'upload_expired', 'an upload stored more than 30 minutes ago');
select pg_temp.upload('03', '48', k => 'video');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '69', '48')) = 'upload_not_ready', 'a video upload');
select pg_temp.upload('03', '49');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', repeat('a', 1001), '70', '49')) = 'too_long', 'words over 1,000 characters');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', E'bell\u0007', '70', '49')) = 'invalid_text', 'a control character');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '70', '49', null, repeat('d', 251))) = 'invalid_description', 'a description over 250 characters');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '70', '49', '99')) = 'not_found', 'an unknown parent');
select pg_temp.ok(jsonb_typeof(pg_temp.add('03', '13', 'x', '70', '49')) = 'string', 'a photo comment on another member''s visible post');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '70', '49')) = 'request_reused', 'the same request id on another post is request_reused');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '13', 'changed', '70', '49')) = 'request_reused', 'the same request id with other words is request_reused');
select pg_temp.ok(pg_temp.err(pg_temp.q('99', 'select to_jsonb(public.app_comment_photo_ready())')) is not null, 'members only (ready)');
select pg_temp.ok(pg_temp.err(pg_temp.add('99', '11', 'x', '71', '49')) is not null, 'members only (add)');
select pg_temp.ok(pg_temp.err(pg_temp.q('99', 'select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.app_comment_photos(''{}''::uuid[]) t')) is not null, 'members only (read)');
do $$ begin
  if has_function_privilege('anon', 'public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.app_comment_photos(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.app_comment_photo_ready()', 'EXECUTE') then
    raise exception 'FAIL: v8.3 comment photos: anon may call them';
  end if;
end $$;
insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.u('06'), 'restriction', 'spam', now() + interval '7 days');
select pg_temp.upload('06', '50');
select pg_temp.ok(pg_temp.err(pg_temp.add('06', '11', 'x', '72', '50')) = 'restricted', 'a restricted member');
select pg_temp.ok((select status = 'stored' from social.media_uploads where id = pg_temp.u('50')), 'a refused upload is left unused (it expires)');
-- A hidden first comment: only the creator may reply to it.
insert into social.comment_moderation (comment_id, post_id, hidden_by) values (:'c2', pg_temp.u('11'), pg_temp.u('02'));
select pg_temp.upload('03', '51');
select pg_temp.ok(pg_temp.err(pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_add_comment_photo(%L::uuid, ''x'', %L::uuid, %L::uuid, %L::uuid))', pg_temp.u('11'), pg_temp.u('73'), pg_temp.u('51'), :'c2'))) = 'not_found', 'a member who is not the creator cannot reply to a hidden comment');

-- 4. The daily limit (20; deleted comments still count).
insert into social.comments (id, post_id, author_id, body, attachment_kind, created_at)
select ('00000000-0000-4000-8000-0000e8310' || lpad(i::text, 3, '0'))::uuid, pg_temp.u('11'), pg_temp.u('03'), 'old ' || i, 'photo', now() - interval '2 hours' from generate_series(1, 18) i;
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, created_at)
select ('00000000-0000-4000-8000-0000e8320' || lpad(i::text, 3, '0'))::uuid, pg_temp.u('03'), 'photo',
       pg_temp.u('03')::text || '/00000000-0000-4000-8000-0000e8320' || lpad(i::text, 3, '0') || '.jpg',
       pg_temp.u('03')::text || '/00000000-0000-4000-8000-0000e8320' || lpad(i::text, 3, '0') || '-feed.jpg',
       'published', 100, 100, 1, 1, now() - interval '2 hours', now() - interval '2 hours' from generate_series(1, 18) i;
insert into social.comment_media (comment_id, upload_id, kind, created_at)
select ('00000000-0000-4000-8000-0000e8310' || lpad(i::text, 3, '0'))::uuid, ('00000000-0000-4000-8000-0000e8320' || lpad(i::text, 3, '0'))::uuid, 'photo', now() - interval '2 hours'
from generate_series(1, 18) i;
-- 18 plus the first comment (c1) and the photo comment on P3 is 20.
select pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(public.app_comment_photo_ready())')) = 'comment_photo_limit', 'ready refuses at 20 a day');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '74', '51')) = 'comment_photo_limit', 'adding refuses at 20 a day');
update social.comments set deleted_at = now() where id = '00000000-0000-4000-8000-0000e8310001';
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '74', '51')) = 'comment_photo_limit', 'a deleted comment still counts');
update social.comment_media set created_at = now() - interval '25 hours' where comment_id = '00000000-0000-4000-8000-0000e8310002';
select pg_temp.ok(pg_temp.add('03', '11', 'x', '74', '51') ? 'error' is not true, 'older than a day no longer counts');
select pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(public.app_comment_photo_ready())')) is null, 'the limit is each member''s own');

-- 5. Who may read the paths.
select pg_temp.ok(pg_temp.q('04', pg_catalog.format('select coalesce(jsonb_agg(t.comment_id), ''[]'') from public.app_comment_photos(%L::uuid[]) t', array[:'c1', :'c4', :'c2']::uuid[]))
                  @> to_jsonb(array[:'c1', :'c4']), 'a member reads the visible photos');
select pg_temp.ok(pg_temp.q('04', pg_catalog.format('select jsonb_agg(t.comment_id) from public.app_comment_photos(%L::uuid[]) t', array[:'c2']::uuid[])) = to_jsonb(array[:'c2']), 'the author of a creator-hidden photo still reads it');
select pg_temp.ok(pg_temp.q('02', pg_catalog.format('select jsonb_agg(t.comment_id) from public.app_comment_photos(%L::uuid[]) t', array[:'c2']::uuid[])) = to_jsonb(array[:'c2']), 'the creator reads a hidden photo');
select pg_temp.ok(pg_temp.q('03', pg_catalog.format('select coalesce(jsonb_agg(t.comment_id), ''[]'') from public.app_comment_photos(%L::uuid[]) t', array[:'c2']::uuid[])) = '[]'::jsonb, 'a creator-hidden photo is not read by anyone else');
delete from social.comment_moderation where comment_id = :'c2';
select (select full_path from social.media_uploads where id = pg_temp.u('41')) as p41, (select feed_path from social.media_uploads where id = pg_temp.u('41')) as f41 \gset
select pg_temp.ok((select x ->> 'full_path' = :'p41' and x ->> 'feed_path' = :'f41' from jsonb_array_elements(pg_temp.q('04', pg_catalog.format('select jsonb_agg(to_jsonb(t)) from public.app_comment_photos(%L::uuid[]) t', array[:'c1']::uuid[]))) x), 'the two stored paths');
-- B's photo on B's own post, then O (who blocks B) reads nothing of it.
select pg_temp.upload('05', '52');
select pg_temp.add('05', '13', 'mine', '75', '52');
select (select id from social.comments where client_request_id = pg_temp.u('75')) as c5 \gset
select pg_temp.ok(pg_temp.q('04', pg_catalog.format('select coalesce(jsonb_agg(t.comment_id), ''[]'') from public.app_comment_photos(%L::uuid[]) t', array[:'c5']::uuid[])) = '[]'::jsonb, 'a blocked author''s photo is not read');
select pg_temp.ok(pg_temp.q('03', pg_catalog.format('select jsonb_agg(t.comment_id) from public.app_comment_photos(%L::uuid[]) t', array[:'c5']::uuid[])) = to_jsonb(array[:'c5']), 'others read it');
select pg_temp.ok(pg_temp.err(pg_temp.q('03', pg_catalog.format('select jsonb_agg(t) from public.app_comment_photos(%L::uuid[]) t', (select array_agg(gen_random_uuid()) from generate_series(1, 101))))) = 'invalid_request', 'more than 100');
update ops.feature_switches set enabled = false where feature = 'comment_photos';
select pg_temp.ok(pg_temp.q('03', pg_catalog.format('select jsonb_agg(t.comment_id) from public.app_comment_photos(%L::uuid[]) t', array[:'c5']::uuid[])) = to_jsonb(array[:'c5']), 'with the switch off, existing photos are still read');
select pg_temp.ok((select x -> 'media' ->> 'kind' = 'photo' from jsonb_array_elements(pg_temp.q('03', format('select public.app_conversation(%L::uuid)', pg_temp.u('11'))) -> 'comments') x where x ->> 'id' = :'c1'), 'with the switch off, the conversation still shows them');
select pg_temp.upload('03', '53');
select pg_temp.ok(pg_temp.err(pg_temp.add('03', '11', 'x', '76', '53')) = 'photos_unavailable', 'with the switch off, no new photo comment');
update ops.feature_switches set enabled = true where feature = 'comment_photos';

-- 6. Deletion and evidence.
-- A report keeps the photo; a moderator's hide queues nothing.
select pg_temp.ok(pg_temp.err(pg_temp.q('04', format('select to_jsonb(public.app_report(''comment'', %L::uuid, ''other'', null))', :'c5'))) is null, 'O reports B''s photo comment');
select pg_temp.ok((select snapshot ->> 'media_full_path' = (select full_path from social.media_uploads where id = pg_temp.u('52'))
                          and snapshot ->> 'media_kind' = 'photo' and snapshot ->> 'body' = 'mine'
                   from ops.content_reports where target_id = :'c5'), 'the report snapshot keeps the photo with the post media keys');
select (select id from ops.content_reports where target_id = :'c5') as rep \gset
select pg_temp.ok((select ops.snapshot_holds_path(snapshot, (select feed_path from social.media_uploads where id = pg_temp.u('52'))) from ops.content_reports where id = :'rep'), 'the snapshot holds the files as evidence');
select pg_temp.ok(pg_temp.q('07', format('select jsonb_agg(to_jsonb(t)) from public.app_mod_report_media(%L::uuid) t', :'rep')) -> 0 ->> 'full_path' = (select full_path from social.media_uploads where id = pg_temp.u('52')), 'the moderator reads the reported photo');
select pg_temp.ok(pg_temp.q('07', format('select to_jsonb(public.app_mod_hide(%L::uuid, null))', :'rep')) ? 'error' is not true, 'the moderator hides it');
select pg_temp.ok((select hidden_at is not null and deleted_at is not null from social.comments where id = :'c5'), 'hidden');
select pg_temp.ok(not pg_temp.queued((select full_path from social.media_uploads where id = pg_temp.u('52'))), 'a moderator''s hide queues nothing');
-- The pilot-close step queues hidden comments' photos only.
select pg_temp.ok(ops.queue_hidden_comment_media('v83 test', 'DELETE HIDDEN PILOT COMMENT PHOTOS') = 1, 'pilot close queues one hidden comment photo');
select pg_temp.ok(pg_temp.queued((select full_path from social.media_uploads where id = pg_temp.u('52'))) and pg_temp.queued((select feed_path from social.media_uploads where id = pg_temp.u('52'))), 'its files are queued');
select pg_temp.ok(exists (select 1 from ops.media_admin_events where actor = 'v83 test' and action = 'hidden_media_queued'), 'recorded');
do $$ begin
  begin
    perform ops.queue_hidden_comment_media('v83 test', 'yes');
    raise exception 'FAIL: v8.3 comment photos: the pilot-close step ran without its phrase';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
-- The guard: a mistaken queue row for a live comment's photo is dropped.
select pg_temp.ok(not pg_temp.queued(:'p41'), 'c1''s photo is not queued');
select ops.queue_media_deletion('post-photos', :'p41', 'a mistake');
insert into ops.media_deletions (bucket, path, reason) values ('post-photos', :'f41', 'another mistake');
select pg_temp.ok(not pg_temp.queued(:'p41') and not pg_temp.queued(:'f41'), 'the guard drops queue rows naming a live comment''s photo');
-- The author deletes c1: both files queued.
select pg_temp.ok(pg_temp.q('03', format('select to_jsonb(public.app_delete_comment(%L::uuid))', :'c1')) ? 'error' is not true, 'the author deletes c1');
select pg_temp.ok(pg_temp.queued(:'p41') and pg_temp.queued(:'f41'), 'an author''s delete queues both files');
select pg_temp.ok(pg_temp.q('04', pg_catalog.format('select coalesce(jsonb_agg(t.comment_id), ''[]'') from public.app_comment_photos(%L::uuid[]) t', array[:'c1', :'c4']::uuid[])) = '[]'::jsonb, 'a deleted comment''s photo, and a reply''s under it, are no longer read');
-- A removed photo record queues its files.
select (select full_path from social.media_uploads where id = pg_temp.u('42')) as p42 \gset
delete from social.comments where id = :'c2';
select pg_temp.ok(pg_temp.queued(:'p42'), 'a removed comment''s photo is queued');
-- The author deletes post P1: the photos of its comments are queued.
select (select full_path from social.media_uploads where id = pg_temp.u('43')) as p43 \gset
select pg_temp.ok(not pg_temp.queued(:'p43'), 'before');
update social.posts set deleted_at = now() where id = pg_temp.u('11');
select pg_temp.ok(pg_temp.queued(:'p43'), 'deleting the post queues its comments'' photos');

-- 7. Points: a photo never earns. (The limit fixtures move out of the last day first.)
update social.comment_media set created_at = now() - interval '25 hours' where comment_id::text like '00000000-0000-4000-8000-0000e8310%';
select pg_temp.ok(pg_temp.econ() = :'econ_before', 'no ledger row or switch changed (comment_photos aside)');
-- The same long words with and without a photo record the same rows (the legacy rule reads only the words).
insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('14'), pg_temp.u('02'), 'Another post', now() - interval '1 hour');
select pg_temp.q('04', format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid))', pg_temp.u('14'), 'This is a long and thoughtful comment about the climb', pg_temp.u('81')));
select pg_temp.upload('03', '54');
select pg_temp.add('03', '14', 'This is a long and thoughtful comment about the climb', '82', '54');
select pg_temp.upload('03', '55');
select pg_temp.add('03', '14', '', '83', '55');
select pg_temp.ok((select count(*) from social.comments where post_id = pg_temp.u('14')) = 3, 'three comments on P4');
select pg_temp.ok((select count(*) from sim.points_ledger l join social.comments c on l.source_key = 'comment:' || c.id where c.client_request_id = pg_temp.u('81'))
                  = (select count(*) from sim.points_ledger l join social.comments c on l.source_key = 'comment:' || c.id where c.client_request_id = pg_temp.u('82')),
                  'the same words with and without a photo record the same ledger rows');
select pg_temp.ok((select count(*) from sim.points_ledger l join social.comments c on l.source_key = 'comment:' || c.id where c.client_request_id = pg_temp.u('83')) = 0, 'a photo-only comment records none');

\o
select 'PASS: v8.3 comment photos: off by default, words and photos, photo only and replies, every refusal, 20 a day, visibility of the paths, deletion and evidence, nothing earned' as result;
rollback;
