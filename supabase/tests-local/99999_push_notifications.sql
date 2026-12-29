-- TEST ONLY (throwaway databases). Phone notifications (20270131990000). One transaction, rolled back. Proves:
--   1. Off by default: the switch is off, nothing is offered, nothing can be registered, and the worker gets nothing.
--   2. Offered only with the switch on, the worker's public key known and privacy notice 1.7 accepted.
--   3. Devices: only a real push service's address; the caller's own; at most 10; a browser moves to whoever turns
--      notifications on there; removing works with the switch off; members can't read or write the tables.
--   4. Right away: a reaction, a comment, a reply and a mention, in words; each window once; nothing from before the
--      first device; nothing the member already saw; nothing from a blocked or muted person; choices respected.
--   5. A private lock screen names nobody; many at once are one line; a busy hour is one silent line.
--   6. Quiet hours send nothing and save nothing up. The daily summary goes once, from 6 pm the member's time.
--   7. A suspended or departed member, or one with a document to accept, gets nothing. A gone device is forgotten.
--   8. No point, ledger or Clique row is written, and no message mentions the Clique.
--
--   02 member M  03 friend F  04 friend G  05 blocked B  06 muted U
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000b0a500' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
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
  if cond is not true then raise exception 'FAIL: phone notifications: %', what; end if;
end $$;
create function pg_temp.key() returns text language sql immutable as $$ select 'B' || repeat('k', 86) $$;
create function pg_temp.claim() returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role service_role;
  r := public.svc_push_claim('B' || repeat('k', 86));
  reset role;
  return r;
end $$;
-- The messages for M in a claim ([] when none).
create function pg_temp.msgs() returns jsonb language sql as $$ select coalesce(pg_temp.claim() -> 'sends' -> 0 -> 'messages', '[]'::jsonb) $$;
create function pg_temp.device(m text, n text, host text default 'https://fcm.googleapis.com/fcm/send/') returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_push_device_add(%L, %L, %L, %L))', host || n, 'B' || repeat('p', 86), repeat('a', 22), 'UTC')) $$;
-- M's clock: the window starts a minute ago, and the local hour is h (a fixed offset zone).
create function pg_temp.at_hour(h int) returns void language sql as $$
  update ops.push_members set instant_through = now() - interval '5 minutes', digest_through = now() - interval '5 minutes', digest_day = null,
         hour_sent = 0, hour_started = now(),
         time_zone = (select case when d = 0 then 'UTC' when d > 12 then 'Etc/GMT+' || (24 - d) else 'Etc/GMT-' || d end
                      from (select ((h - extract(hour from now() at time zone 'UTC')::int) % 24 + 24) % 24 as d) x)
  where member_id = pg_temp.u('02') $$;
create function pg_temp.econ() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from social.clique_members)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'push-' || n || '@example.test', now(), '{}', now() from unnest(array['02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'pushtest_' || right(id::text, 2),
  display_name = case right(id::text, 2) when '03' then 'Theo' when '04' then 'Hana' when '05' then 'Blocked' when '06' then 'Muted' else 'Mina' end
where id::text like '00000000-0000-4000-8000-0000b0a500%';
select ops.set_external_access('push-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('push-test', null, null, null, null, 'push test: none required');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'push-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['02', '03', '04', '05', '06']) n on conflict do nothing;
insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('11'), pg_temp.u('02'), 'Sunrise at the top', now() - interval '2 days'),
  (pg_temp.u('12'), pg_temp.u('03'), 'Another day', now() - interval '2 days');
select pg_temp.econ() as econ_before \gset

-- 1. Off.
select pg_temp.ok(not ops.feature_on('push_notifications'), 'the switch starts off');
select pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'push_notifications')::boolean = false, 'app_features says off');
select pg_temp.ok(pg_temp.q('02', 'select public.app_push_state()') = '{"available": false}', 'nothing is offered while off');
select pg_temp.ok(pg_temp.device('02', 'one') ->> 'error' = 'not_available', 'no device can be added while off');
select pg_temp.ok(pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_likes => false))') ->> 'error' = 'not_available', 'nothing can be saved while off');
select pg_temp.ok(pg_temp.claim() = '{"state": "off", "sends": []}', 'the worker gets nothing while off');
select pg_temp.ok((select public_key from ops.push_settings) = pg_temp.key(), 'the worker''s public key is recorded');

-- 2. On: only with the key and the notice.
update ops.feature_switches set enabled = true where feature = 'push_notifications';
select pg_temp.ok(pg_temp.q('02', 'select public.app_push_state()') = '{"available": false}', 'not offered without privacy notice 1.7');
select pg_temp.ok(pg_temp.device('02', 'one') ->> 'error' = 'not_available', 'no device without privacy notice 1.7');
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) select pg_temp.u(n), 'privacy', '1.6-interim', 'accept-v1', now(), 'in_app' from unnest(array['02', '03']) n;
select pg_temp.ok(pg_temp.q('02', 'select public.app_push_state()') = '{"available": false}', 'notice 1.6 does not cover it');
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) select pg_temp.u(n), 'privacy', '1.7-interim', 'accept-v1', now(), 'in_app' from unnest(array['02', '03']) n;
update ops.push_settings set public_key = null;
select pg_temp.ok(pg_temp.q('02', 'select public.app_push_state()') = '{"available": false}', 'not offered before the worker has run');
select pg_temp.claim();
select pg_temp.ok(pg_temp.q('02', 'select public.app_push_state()') = jsonb_build_object('available', true, 'public_key', pg_temp.key(), 'this_device', false, 'reactions', true,
  'comments', true, 'mentions', true, 'likes', true, 'follows', true, 'posts', false, 'quiet_hours', true, 'show_words', true), 'offered, with the approved starting choices');

-- 3. Devices.
select pg_temp.ok(pg_temp.device('02', 'x', h) ->> 'error' = 'invalid_request', 'refused address ' || h)
from unnest(array['https://example.com/', 'http://fcm.googleapis.com/', 'https://fcm.googleapis.com.evil.test/', 'https://evilpush.apple.com.test/', 'https://fcm.googleapis.com@evil.test/', 'https://localhost/', 'https://evilnotify.windows.com/', 'https://xpush.apple.com/']) h;
select pg_temp.ok(ops.push_endpoint_ok(h), 'accepted address ' || h)
from unnest(array['https://web.push.apple.com/QAbc', 'https://updates.push.services.mozilla.com/wpush/v2/gAA', 'https://wns2-by3p.notify.windows.com/w/?token=BQ%3d', 'https://fcm.googleapis.com/fcm/send/a:b']) h;
insert into social.likes (post_id, user_id) values (pg_temp.u('11'), pg_temp.u('04'));
select pg_temp.ok(pg_temp.device('02', 'one') -> 'error' is null, 'the first device');
select pg_temp.ok((pg_temp.q('02', $$select public.app_push_state('https://fcm.googleapis.com/fcm/send/one')$$) ->> 'this_device')::boolean, 'this browser is on');
select pg_temp.ok(not (pg_temp.q('03', $$select public.app_push_state('https://fcm.googleapis.com/fcm/send/one')$$) ->> 'this_device')::boolean, 'not for someone else');
select pg_temp.device('02', 'n' || i) from generate_series(1, 12) i;
select pg_temp.ok((select count(*) from ops.push_devices where member_id = pg_temp.u('02')) = 10, 'at most 10 devices');
select pg_temp.device('02', 'one');
delete from ops.push_devices where endpoint not like '%/one';
select pg_temp.q('03', $$select to_jsonb(public.app_push_device_remove('https://fcm.googleapis.com/fcm/send/one'))$$);
select pg_temp.ok((select count(*) from ops.push_devices) = 1, 'nobody removes someone else''s device');
select pg_temp.device('03', 'one');
select pg_temp.ok((select array_agg(member_id) from ops.push_devices) = array[pg_temp.u('03')], 'the browser moves to whoever turned it on last');
update ops.feature_switches set enabled = false where feature = 'push_notifications';
select pg_temp.q('03', $$select to_jsonb(public.app_push_device_remove('https://fcm.googleapis.com/fcm/send/one'))$$);
select pg_temp.ok((select count(*) from ops.push_devices) = 0, 'removing works while the switch is off');
update ops.feature_switches set enabled = true where feature = 'push_notifications';
select pg_temp.ok(pg_temp.q('02', 'select to_jsonb(count(*)) from ops.push_devices') ? 'error', 'members can''t read devices');
select pg_temp.ok(pg_temp.q('02', 'select public.svc_push_claim(''x'')') ? 'error', 'members can''t claim');
select pg_temp.device('02', 'one');
select pg_temp.device('02', 'two');
select pg_temp.device('03', 'three');
select pg_temp.q('02', 'select to_jsonb(public.app_push_device_remove())');
select pg_temp.ok((select array_agg(member_id) from ops.push_devices) = array[pg_temp.u('03')], 'signing out everywhere removes all of one''s own devices, nobody else''s');
delete from ops.push_devices;
select pg_temp.device('02', 'one');

-- 4. Right away, at noon.
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() = '[]', 'nothing happened: nothing sent (a like waits for the evening)');
select pg_temp.at_hour(12);
insert into social.comments (id, post_id, author_id, body, created_at) values
  (pg_temp.u('21'), pg_temp.u('11'), pg_temp.u('04'), E'What a  view!\nWhere is this?', now() - interval '3 minutes'),
  (pg_temp.u('22'), pg_temp.u('11'), pg_temp.u('02'), 'My own comment', now() - interval '3 minutes');
select pg_temp.claim() as c \gset
select pg_temp.ok(jsonb_array_length(:'c'::jsonb -> 'sends') = 1 and jsonb_array_length(:'c'::jsonb #> '{sends,0,messages}') = 1, 'one message for one comment');
select pg_temp.ok(:'c'::jsonb #> '{sends,0,messages,0}' @> jsonb_build_object('title', 'Hana commented', 'body', '“What a view! Where is this?”', 'url', '/app/post/' || pg_temp.u('11') || '?comment=' || pg_temp.u('21')), 'who, their words, and where it opens');
select pg_temp.ok(:'c'::jsonb #>> '{sends,0,devices,0,endpoint}' = 'https://fcm.googleapis.com/fcm/send/one', 'to M''s device');
select pg_temp.ok(pg_temp.claim() -> 'sends' = '[]', 'the same window is never claimed twice');
-- A reply and a mention.
select pg_temp.at_hour(12);
insert into social.comments (id, post_id, author_id, body, created_at) values
  (pg_temp.u('23'), pg_temp.u('12'), pg_temp.u('02'), 'Lovely', now() - interval '30 minutes'),
  (pg_temp.u('24'), pg_temp.u('12'), pg_temp.u('03'), 'Thank you', now() - interval '2 minutes');
insert into social.comment_replies (comment_id, parent_id, root_id, post_id) values (pg_temp.u('24'), pg_temp.u('23'), pg_temp.u('23'), pg_temp.u('12'));
insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('13'), pg_temp.u('03'), 'Look at this @pushtest_02', now() - interval '1 minute');
insert into social.mentions (item_kind, item_id, mentioned_id, author_id, created_at) values ('post', pg_temp.u('13'), pg_temp.u('02'), pg_temp.u('03'), now() - interval '1 minute')
on conflict (item_kind, item_id, mentioned_id) do update set created_at = excluded.created_at;
delete from social.comments where id = pg_temp.u('21');
select pg_temp.ok((select jsonb_agg(m -> 'title') from jsonb_array_elements(pg_temp.msgs()) m) = '["Theo replied to you", "Theo mentioned you"]', 'a reply and a mention, oldest first');
-- A reaction on video, and what M may not or need not hear about.
insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('14'), pg_temp.u('03'), 'My reaction', now() - interval '1 minute');
insert into social.reactions (post_id, original_post_id, original_creator_id, reactor_id, created_at) values (pg_temp.u('14'), pg_temp.u('11'), pg_temp.u('02'), pg_temp.u('03'), now() - interval '1 minute');
delete from social.comments where id = pg_temp.u('24');
delete from social.posts where id = pg_temp.u('13');
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() -> 0 @> jsonb_build_object('title', 'Theo reacted to your post', 'body', 'Tap to watch the reaction.', 'url', '/app/post/' || pg_temp.u('14')), 'a reaction');
select pg_temp.at_hour(12);
update social.posts set hidden_at = now() where id = pg_temp.u('14');
select pg_temp.ok(pg_temp.msgs() = '[]', 'not a reaction a moderator hid');
update social.posts set hidden_at = null where id = pg_temp.u('14');
select pg_temp.at_hour(12);
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_reactions => false))');
select pg_temp.ok(pg_temp.msgs() = '[]', 'not with reactions turned off');
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_reactions => true))');
select pg_temp.at_hour(12);
insert into social.activity_seen (member_id, seen_at) values (pg_temp.u('02'), now());
select pg_temp.ok(pg_temp.msgs() = '[]', 'not what M already saw in Activity');
delete from social.activity_seen where member_id = pg_temp.u('02');
select pg_temp.at_hour(12);
insert into social.activity_item_reads (member_id, item_key)
select pg_temp.u('02'), social.activity_item_key(i.kind, i.at, i.actor_id, i.post_id, i.comment_id) from social.activity_items(pg_temp.u('02'), null, 50) i where i.kind = 'take';
select pg_temp.ok(pg_temp.msgs() = '[]', 'not what M already read');
delete from social.posts where id = pg_temp.u('14');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('05'), pg_temp.u('02'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('02'), pg_temp.u('06'));
insert into social.comments (id, post_id, author_id, body, created_at) values
  (pg_temp.u('25'), pg_temp.u('11'), pg_temp.u('05'), 'From a blocked person', now() - interval '1 minute'),
  (pg_temp.u('26'), pg_temp.u('11'), pg_temp.u('06'), 'From a muted person', now() - interval '1 minute');
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() = '[]', 'nothing about a blocked or a muted person');

-- 5. The lock screen and busy times.
insert into social.comments (id, post_id, author_id, body, created_at) values (pg_temp.u('31'), pg_temp.u('11'), pg_temp.u('03'), 'Private words', now() - interval '1 minute');
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_show_words => false))');
select pg_temp.at_hour(12);
select pg_temp.ok((pg_temp.msgs() -> 0) - 'silent' = '{"title": "New on Splitpost", "body": "Tap to see what''s new.", "url": "/app/activity", "tag": "activity"}', 'a private lock screen names nobody');
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_show_words => true))');
insert into social.comments (id, post_id, author_id, body, created_at)
select pg_temp.u((31 + i)::text), pg_temp.u('11'), pg_temp.u('04'), 'Comment ' || i, now() - interval '1 minute' from generate_series(1, 4) i;
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() = '[{"title": "New on Splitpost", "body": "5 new comments.", "url": "/app/activity", "tag": "activity", "silent": false}]', 'many at once are one line');
select pg_temp.at_hour(12);
delete from social.comments where id in (pg_temp.u('32'), pg_temp.u('33'), pg_temp.u('34'), pg_temp.u('35'));
update ops.push_members set hour_sent = 6 where member_id = pg_temp.u('02');
select pg_temp.ok(pg_temp.msgs() = '[{"title": "New on Splitpost", "body": "1 new comment.", "url": "/app/activity", "tag": "activity", "silent": true}]', 'a busy hour is one silent line');

-- 6. Quiet hours and the day's summary.
select pg_temp.at_hour(h), pg_temp.ok(pg_temp.msgs() = '[]', 'quiet at ' || h) from unnest(array[22, 23, 0, 7]) h;
select pg_temp.ok((select instant_through > now() - interval '20 seconds' from ops.push_members where member_id = pg_temp.u('02')), 'nothing is saved up in quiet hours');
select pg_temp.at_hour(8);
select pg_temp.ok(jsonb_array_length(pg_temp.msgs()) = 1, 'back at 8');
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_quiet_hours => false))');
select pg_temp.at_hour(23);
select pg_temp.ok(pg_temp.msgs() -> 0 ->> 'title' = 'Theo commented', 'no quiet hours when turned off');
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_quiet_hours => true))');
delete from social.comments where id = pg_temp.u('31');
update social.likes set created_at = now() - interval '2 minutes' where post_id = pg_temp.u('11');
insert into social.likes (post_id, user_id, created_at) values (pg_temp.u('11'), pg_temp.u('03'), now() - interval '2 minutes'), (pg_temp.u('11'), pg_temp.u('05'), now() - interval '2 minutes');
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('03'), pg_temp.u('02'), now() - interval '2 minutes');
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('02'), pg_temp.u('03'), now() - interval '2 minutes');
insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('15'), pg_temp.u('03'), 'New today', now() - interval '2 minutes');
update social.posts set listable = true where id = pg_temp.u('15');
select pg_temp.at_hour(17);
select pg_temp.ok(pg_temp.msgs() = '[]', 'the day''s summary waits for the evening');
select pg_temp.at_hour(18);
select pg_temp.ok(pg_temp.msgs() = '[{"title": "Your day on Splitpost", "body": "2 likes and 1 new follower.", "url": "/app/activity", "tag": "day"}]', 'the day''s summary, without the blocked person');
update ops.push_members set instant_through = now() - interval '5 minutes', digest_through = now() - interval '5 minutes' where member_id = pg_temp.u('02');
select pg_temp.ok(pg_temp.msgs() = '[]', 'once a day');
select pg_temp.q('02', 'select to_jsonb(public.app_push_save(p_likes => false, p_follows => false, p_posts => true))');
select pg_temp.at_hour(20);
select pg_temp.ok(pg_temp.msgs() = '[{"title": "Your day on Splitpost", "body": "1 new post from people you follow.", "url": "/app", "tag": "day"}]', 'new posts when chosen');

-- 7. Who gets nothing.
insert into social.comments (id, post_id, author_id, body, created_at) values (pg_temp.u('41'), pg_temp.u('11'), pg_temp.u('03'), 'Hello', now() - interval '1 minute');
savepoint s;
update ops.member_access set status = 'revoked', revoked_at = now() where user_id = pg_temp.u('02');
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() = '[]', 'nothing for someone who left');
rollback to s;
select ops.set_policy_requirements('push-test', '9.9-test', '9.9-test', '9.9-test', '9.9-test', 'push test');
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() = '[]', 'nothing while a document waits to be accepted');
rollback to s;
delete from ops.policy_acceptances where user_id = pg_temp.u('02') and version = '1.7-interim';
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.msgs() = '[]', 'nothing without privacy notice 1.7');
rollback to s;
select pg_temp.at_hour(12);
select pg_temp.ok(jsonb_array_length(pg_temp.msgs()) = 1, 'and otherwise it is sent');
set local role service_role;
select pg_temp.ok(public.svc_push_gone(array[pg_temp.u('99')]) = 0, 'an unknown device');
reset role;
select id as dev from ops.push_devices \gset
set local role service_role;
select pg_temp.ok(public.svc_push_gone(array[:'dev']::uuid[]) = 1, 'a gone device is forgotten');
reset role;
select pg_temp.at_hour(12);
select pg_temp.ok(pg_temp.claim() -> 'sends' = '[]', 'no device, nothing claimed');

-- 8. Nothing economic, nothing about the Clique.
select pg_temp.ok((select prosrc !~* 'clique|points|ledger' from pg_proc where oid = 'public.svc_push_claim(text, integer)'::regprocedure), 'the worker''s claim reads no Clique and no points');
select pg_temp.ok((select count(*) from social.clique_members) = split_part(:'econ_before', '|', 3)::bigint, 'no Clique row written');

\o
select 'PASS: phone notifications: off by default, own devices only, each window once, blocks, mutes, choices, quiet hours, one evening summary, nothing for someone who cannot use Splitpost' as result;
rollback;
