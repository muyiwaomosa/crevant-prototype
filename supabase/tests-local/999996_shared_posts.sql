-- TEST ONLY (throwaway databases). 20270206000000: shared posts for people without an account (who may open what, with the photo or
-- video) and the picture of a post for phone notifications. Everything is rolled back.
--
--   A = ...01 accepted both    B = ...02 accepted 1.9 only     C = ...03 accepted 1.10, switched previews off
\set ON_ERROR_STOP on
begin;
\o /dev/null
create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-5a5a5a0000' || n)::uuid $$;
create function pg_temp.ok(good boolean, what text) returns void language plpgsql as $$
begin if good is not true then raise exception 'FAIL: shared posts: %', what; end if; end; $$;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin execute sql; return 'none'; exception when others then return sqlerrm; end; $$;
create function pg_temp.opens(n text) returns text language sql as $$ select pg_temp.err(format('select public.svc_public_post(%L)', pg_temp.u(n))) $$;

set local role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (pg_temp.u('01'), 'sh-a@example.test', now(), '{}'), (pg_temp.u('02'), 'sh-b@example.test', now(), '{}'), (pg_temp.u('03'), 'sh-c@example.test', now(), '{}');
reset role;
update public.profiles p set username = 'sh_' || v.u, display_name = 'Sh ' || upper(v.u) from (values ('01', 'a'), ('02', 'b'), ('03', 'c')) v(n, u) where p.id = pg_temp.u(v.n);
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sh-test') from unnest(array['01', '02', '03']) n;
insert into ops.age_attestations (user_id, wording_version, source) select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03']) n on conflict do nothing;
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) values
  (pg_temp.u('01'), 'privacy', '1.10-interim', 'policies-v1', now(), 'registration'), (pg_temp.u('01'), 'terms', '1.2-interim', 'policies-v1', now(), 'registration'),
  (pg_temp.u('02'), 'terms', '1.2-interim', 'policies-v1', now(), 'registration'), (pg_temp.u('03'), 'terms', '2.0', 'policies-v1', now(), 'registration'),
  (pg_temp.u('02'), 'privacy', '1.9-interim', 'policies-v1', now(), 'registration'),
  (pg_temp.u('03'), 'privacy', '2.0', 'policies-v1', now(), 'registration');
insert into social.preview_optouts (member_id) values (pg_temp.u('03'));
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, finished_at, declared_bytes, duration_ms, codec)
select pg_temp.u(x.n), pg_temp.u(x.who), x.kind, pg_temp.u(x.who) || '/' || pg_temp.u(x.n) || case x.kind when 'photo' then '.jpg' else '.mp4' end,
       pg_temp.u(x.who) || '/' || pg_temp.u(x.n) || case x.kind when 'photo' then '-feed.jpg' else '-poster.jpg' end, 'published', 900, 1200, 1000, x.cover, now(), now(), case x.kind when 'video' then 1000 end, case x.kind when 'video' then 9000 end, case x.kind when 'video' then 'avc1' end
from (values ('21', '01', 'photo', 500), ('22', '01', 'video', 400), ('23', '01', 'video', null), ('24', '02', 'photo', 500)) x(n, who, kind, cover);
insert into social.posts (id, author_id, body, topic, media_kind) values
  (pg_temp.u('11'), pg_temp.u('01'), 'Golden hour', 'money', 'photo'), (pg_temp.u('12'), pg_temp.u('01'), '', 'money', 'video'), (pg_temp.u('13'), pg_temp.u('01'), 'No cover', null, 'video'),
  (pg_temp.u('14'), pg_temp.u('02'), 'Older notice', null, 'photo'), (pg_temp.u('15'), pg_temp.u('03'), 'Switched off', null, null), (pg_temp.u('16'), pg_temp.u('01'), 'Only words', null, null);
insert into social.post_media (post_id, upload_id, kind, description) values
  (pg_temp.u('11'), pg_temp.u('21'), 'photo', 'A beach at sunset'), (pg_temp.u('12'), pg_temp.u('22'), 'video', null),
  (pg_temp.u('13'), pg_temp.u('23'), 'video', null), (pg_temp.u('14'), pg_temp.u('24'), 'photo', null);
update ops.feature_switches set enabled = true where feature = 'video_playback';
select set_config('sh.econ', (select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from social.likes), (select count(*) from sim.video_sessions)))::text, true);

-- 1. Off by default.
select ops.set_public_previews('sh-test', false, 'sh');
select pg_temp.ok(pg_temp.opens('11') = 'not_available', 'nothing while previews are off');
select ops.set_public_previews('sh-test', true, 'sh');

-- 2. What a visitor gets.
select pg_temp.ok((select p - 'created_at' = jsonb_build_object('id', pg_temp.u('11'), 'body', 'Golden hour', 'edited', false, 'topic', 'Money & business', 'username', 'sh_a', 'display_name', 'Sh A',
    'media', jsonb_build_object('kind', 'photo', 'full_path', pg_temp.u('01') || '/' || pg_temp.u('21') || '.jpg', 'feed_path', pg_temp.u('01') || '/' || pg_temp.u('21') || '-feed.jpg', 'width', 900, 'height', 1200, 'description', 'A beach at sunset'))
  from public.svc_public_post(pg_temp.u('11')) p), 'a photo post: words, photo, topic and name, and nothing else');
select pg_temp.ok((select p -> 'media' ->> 'kind' = 'video' and p -> 'media' ->> 'feed_path' like '%-poster.jpg' and p ->> 'body' = '' from public.svc_public_post(pg_temp.u('12')) p), 'a video without words, with its cover');
select pg_temp.ok((select p -> 'media' -> 'feed_path' = 'null' from public.svc_public_post(pg_temp.u('13')) p), 'a video without a cover says so');
select pg_temp.ok((select p -> 'media' = 'null' from public.svc_public_post(pg_temp.u('16')) p), 'a post of words alone');

select pg_temp.ok((select views from social.preview_visits where post_id = pg_temp.u('12')) = 1, 'a look is counted');
select public.svc_public_post(pg_temp.u('12'), null, false);
select pg_temp.ok((select views from social.preview_visits where post_id = pg_temp.u('12')) = 1, 'a chat app reading the link is not');

-- 3. Who and what is never shown.
select pg_temp.ok(pg_temp.opens('14') = 'not_found', 'nobody who has not accepted a notice that covers it');
select pg_temp.ok(pg_temp.err(format('select * from public.app_public_post(%L)', pg_temp.u('14'))) = 'not_found', 'nor by the older way');
select pg_temp.ok(pg_temp.opens('15') = 'not_found', 'nobody who switched it off');
savepoint s;
delete from ops.policy_acceptances where user_id = pg_temp.u('01') and document = 'terms';
select pg_temp.ok(pg_temp.opens('11') = 'not_found', 'nobody on Terms that keep posts to members');
rollback to s;
update social.posts set deleted_at = now() where id = pg_temp.u('11');
select pg_temp.ok(pg_temp.opens('11') = 'not_found', 'a deleted post');
rollback to s;
update social.posts set deleted_at = now(), hidden_at = now() where id = pg_temp.u('11');
select pg_temp.ok(pg_temp.opens('11') = 'not_found', 'a hidden post');
rollback to s;
insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority) values (pg_temp.u('02'), 'post', pg_temp.u('11'), pg_temp.u('01'), 'spam', false);
select pg_temp.ok(pg_temp.opens('11') = 'not_found', 'a reported post');
rollback to s;
select ops.revoke_member_access(pg_temp.u('01'), 'sh-test');
select pg_temp.ok(pg_temp.opens('11') = 'not_found', 'a post of someone who left');
rollback to s;
update ops.feature_switches set enabled = false where feature = 'video_playback';
select pg_temp.ok(pg_temp.opens('12') = 'not_found' and (select p -> 'media' = 'null' from public.svc_public_post(pg_temp.u('13')) p), 'no video while videos are paused');
rollback to s;
select pg_temp.ok((select count(*) from generate_series(1, 59) g where pg_temp.opens('16') = 'none') = 59 and pg_temp.opens('16') = 'rate_limited', 'sixty looks a minute at one post');
set local role authenticated;
select pg_temp.ok(pg_temp.opens('11') ~ 'permission denied', 'a member calling it directly');
set local role anon;
select pg_temp.ok(pg_temp.opens('11') ~ 'permission denied', 'a visitor calling it directly');
reset role;

-- 4. The picture for a notification.
insert into social.posts (id, author_id, body) values (pg_temp.u('17'), pg_temp.u('02'), 'My take');
insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (pg_temp.u('17'), pg_temp.u('02'), pg_temp.u('11'), pg_temp.u('01'));
set local role service_role;
select pg_temp.ok((select string_agg(right(post_id::text, 2) || ':' || kind || ':' || right(path, 15), ',' order by post_id)
                   from public.svc_push_pictures(array[pg_temp.u('11'), pg_temp.u('12'), pg_temp.u('13'), pg_temp.u('16'), pg_temp.u('17'), pg_temp.u('99')]))
                  = '11:photo:000021-feed.jpg,12:video:0022-poster.jpg,17:photo:000021-feed.jpg', 'a photo, a cover, and the original''s picture for a take in words; nothing for the rest');
select pg_temp.ok(pg_temp.err('select * from public.svc_push_pictures(null)') = 'invalid_request', 'no list');
reset role;
update social.posts set deleted_at = now() where id = pg_temp.u('11');
select pg_temp.ok((select count(*) from public.svc_push_pictures(array[pg_temp.u('11'), pg_temp.u('17')])) = 0, 'no picture of a deleted post, not even for a take on it');

-- 5. A look is never a view.
select pg_temp.ok(current_setting('sh.econ') = (select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from social.likes), (select count(*) from sim.video_sessions))), 'no point, like or view came of it');
\o
select 'PASS: shared posts: off by default, whole post for a visitor, only creators who accepted the notice and left it on, never deleted, hidden or reported posts, limits; a post''s picture for its notification' as result;
rollback;
