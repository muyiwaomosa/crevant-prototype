-- TEST ONLY (throwaway databases). The creator path and active points (20270207000000). One transaction, rolled back. Proves:
--   1. Off by default; the founder alone sees the path; active points wait for the switch AND Rewards Rules 1.6 and Privacy Notice 1.11.
--   2. Creators: 1 point for each person, once a post, in or out of the Clique; never their own view; at most 10 posts a day for the
--      same person; never for a sample creator. The row never says who.
--   3. Supporters: 10 once ever for each creator added; 2 for a real comment, once a post, never a copy or outside the Clique;
--      2 for coming back on another day, once a day. Daily limits.
--   4. Points stay when earning stops; a pause stops earning; an error never stops the view; no other ledger changes.
--   5. The path: weeks with one forgiven, regulars only from 5, comments waiting, this week's posts.
--
--   01 founder  02 creator  03 supporter  04 creator  05 to 12 more members
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000c4ea70' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: creator path: %', what; end if;
end $$;
create function pg_temp.pts(m text) returns jsonb language sql as $$ select pg_temp.q(m, 'select public.app_active_points()') $$;
create function pg_temp.path(m text) returns jsonb language sql as $$ select pg_temp.q(m, 'select public.app_my_creator_path()') $$;
create function pg_temp.see(m text, variadic posts uuid[]) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_mark_viewed(%L::uuid[]))', posts)) $$;
create function pg_temp.post(id text, m text, at timestamptz default now()) returns uuid language sql as $$
  insert into social.posts (id, author_id, body, created_at) values (pg_temp.u(id), pg_temp.u(m), 'Post ' || id, at) returning id $$;
create function pg_temp.seen(m text, post text, at timestamptz) returns void language sql as $$
  insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u(m), pg_temp.u(post), at, 'visible') $$;
create function pg_temp.add(m text, c text) returns void language sql as $$
  insert into social.follows (follower_id, creator_id) values (pg_temp.u(m), pg_temp.u(c)) on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id) values (pg_temp.u(m), pg_temp.u(c)) $$;
create function pg_temp.say(m text, post text, words text) returns void language sql as $$
  insert into social.comments (post_id, author_id, body) values (pg_temp.u(post), pg_temp.u(m), words) $$;
create function pg_temp.other() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.settlement_lines), (select count(*) from ads.impressions)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'path-' || n || '@example.test', now(), '{}', now() from generate_series(1, 12) n;
reset role;
select ops.set_external_access('creator-path', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('creator-path', null, null, null, null, 'creator path test: none required');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'creator-path');
select ops.grant_member_access(id, 'fan', 'creator-path') from auth.users where email like 'path-%' and id <> pg_temp.u('01');
update public.profiles set username = 'path_' || right(id::text, 2), display_name = 'Path ' || right(id::text, 2) where id in (select id from auth.users where email like 'path-%');
insert into ops.age_attestations (user_id, wording_version, source) select id, 'adult-v1', 'test' from auth.users where email like 'path-%' on conflict do nothing;
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
select u.id, d.document, d.version, 'accept-v1', now(), 'in_app' from auth.users u
cross join (values ('terms', '1.2-interim'), ('privacy', '1.11-interim'), ('standards', '1.0-interim'), ('rewards', '1.5-interim'), ('rewards', '1.6-interim')) d(document, version)
where u.email like 'path-%';

-- The engine member Production runs, so the older one adds nothing for a comment.
update ops.feature_switches set enabled = true where feature = 'clique_loyalty';

-- 1. Off.
select pg_temp.ok(not ops.feature_on('creator_path') and not ops.feature_on('active_points'), 'both start off');
select pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'creator_path')::boolean = false and (pg_temp.q('01', 'select public.app_features()') ->> 'creator_path')::boolean, 'only the founder sees the path');
select pg_temp.ok(pg_temp.path('02') ->> 'error' = 'not_available' and (pg_temp.path('01') ->> 'available')::boolean, 'the path answers the founder only');
select pg_temp.post('20', '02'), pg_temp.post('21', '02'), pg_temp.post('40', '04');
select pg_temp.see('03', pg_temp.u('20'));
update ops.feature_switches set enabled = true where feature = 'active_points';
select pg_temp.see('05', pg_temp.u('20'));
select ops.set_policy_requirements('creator-path', '1.2-interim', '1.11-interim', '1.0-interim', '1.5-interim', 'creator path test: the older rules');
select pg_temp.see('06', pg_temp.u('20'));
select pg_temp.ok((select count(*) from sim.active_points) = 0 and pg_temp.pts('02') = '{"available": false}', 'nothing counts before the switch and the documents');
select pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'active_points')::boolean = false, 'the app is told it is off until then');
select ops.set_policy_requirements('creator-path', '1.2-interim', '1.11-interim', '1.0-interim', '1.6-interim', 'creator path test: the new rules');
select pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'active_points')::boolean and (pg_temp.pts('02') ->> 'earning')::boolean and (pg_temp.pts('02') ->> 'total')::int = 0, 'on, from zero');
create temp table before_rows as select pg_temp.other() as o;

-- 2. Creators.
select pg_temp.ok(pg_temp.see('07', pg_temp.u('20')) = '1', 'a view is kept');
select pg_temp.see('07', pg_temp.u('20')), pg_temp.see('02', pg_temp.u('20')), pg_temp.see('08', pg_temp.u('20'), pg_temp.u('21'));
select pg_temp.ok((pg_temp.pts('02') ->> 'total')::int = 3 and (pg_temp.pts('02') #>> '{kinds,view,times_today}')::int = 3, 'one point for each person and post, never their own: ' || pg_temp.pts('02')::text);
select pg_temp.ok((select count(*) = 2 and bool_and(creator_id is null) from sim.active_points where kind = 'view'), 'one row a post and day, naming nobody');
select pg_temp.ok((pg_temp.pts('07') ->> 'total')::int = 0, 'the viewer earns nothing outside their Clique');
select pg_temp.post('a' || n, '04') from generate_series(0, 9) n;
select pg_temp.post('b' || n, '04') from generate_series(0, 4) n;
select pg_temp.q('09', format('select to_jsonb(public.app_mark_viewed(%L::uuid[]))', (select array_agg(id) from social.posts where author_id = pg_temp.u('04') and right(id::text, 2) like 'a%')));
select pg_temp.q('09', format('select to_jsonb(public.app_mark_viewed(%L::uuid[]))', (select array_agg(id) from social.posts where author_id = pg_temp.u('04') and right(id::text, 2) like 'b%')));
select pg_temp.ok((pg_temp.pts('04') ->> 'total')::int = 10, 'at most 10 posts a day from the same person: ' || (pg_temp.pts('04') ->> 'total'));
select pg_temp.see('10', pg_temp.u('a0'));
select pg_temp.ok((pg_temp.pts('04') ->> 'total')::int = 11, 'the next person counts');

-- 3. Supporters.
select pg_temp.add('03', '02');
select pg_temp.ok((pg_temp.pts('03') ->> 'total')::int = 10, '10 for adding someone to the Clique');
update social.clique_members set removed_at = now(), removal_reason = 'removed' where fan_id = pg_temp.u('03') and creator_id = pg_temp.u('02');
select pg_temp.add('03', '02');
select pg_temp.ok((pg_temp.pts('03') ->> 'total')::int = 10, 'never again for the same creator');
select pg_temp.say('03', '20', 'Nice'), pg_temp.say('03', '40', 'This one is not in my Clique at all');
select pg_temp.ok((pg_temp.pts('03') ->> 'total')::int = 10, 'not a word or two, not outside the Clique');
select pg_temp.say('03', '20', 'The second tip helped me plan my week'), pg_temp.say('03', '20', 'And the third one I will try on Sunday'), pg_temp.say('03', '21', 'the second tip helped me plan my week ');
select pg_temp.ok((pg_temp.pts('03') #>> '{kinds,comment,points}')::int = 2, 'once a post, never a copy');
select pg_temp.seen('03', '21', now() - interval '2 days');
select pg_temp.ok((pg_temp.pts('03') #>> '{kinds,return,points}')::int = 0, 'an earlier view alone is no repeat visit');
select pg_temp.post('22', '02'), pg_temp.post('23', '02');
select pg_temp.see('03', pg_temp.u('22')), pg_temp.see('03', pg_temp.u('23'));
select pg_temp.ok((pg_temp.pts('03') #>> '{kinds,return,points}')::int = 2 and (pg_temp.pts('03') ->> 'total')::int = 14, 'back on another day: once a day: ' || pg_temp.pts('03')::text);
select pg_temp.add('11', lpad(n::text, 2, '0')) from generate_series(2, 8) n;
select pg_temp.ok((pg_temp.pts('11') ->> 'total')::int = 50, 'at most 5 additions a day');

-- 4. Pauses, errors, the switch off.
update sim.reward_settings set paused = true where id;
select pg_temp.see('10', pg_temp.u('20'));
select pg_temp.ok((pg_temp.pts('02') ->> 'earning')::boolean = false and (pg_temp.pts('02') ->> 'available')::boolean, 'a pause stops earning and keeps the points');
update sim.reward_settings set paused = false where id;
create function pg_temp.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
create trigger boom before insert on sim.active_points for each row execute function pg_temp.boom();
set local client_min_messages = error;
select pg_temp.see('12', pg_temp.u('20'));
select pg_temp.ok(exists (select 1 from social.post_views where viewer_id = pg_temp.u('12')), 'an error in points never stops a view');
reset client_min_messages;
drop trigger boom on sim.active_points;
create temp table had as select (pg_temp.pts('02') ->> 'total')::int as n;
update ops.feature_switches set enabled = false where feature = 'active_points';
select pg_temp.see('11', pg_temp.u('20'));
select pg_temp.ok((pg_temp.pts('02') ->> 'total')::int = (select n from had), 'off: nothing more, nothing less');
select pg_temp.ok((select o from before_rows) = pg_temp.other(), 'no other ledger, settlement or ad row changed');

-- 5. The path, for member 12 with the switch on.
update ops.feature_switches set enabled = true where feature = 'creator_path';
select pg_temp.ok((pg_temp.path('12') ->> 'weeks')::int = 0 and not (pg_temp.path('12') ->> 'has_posted')::boolean, 'a new member starts at nothing');
select pg_temp.post('c0', '12', ops.week_start(now(), -1) + interval '1 day'), pg_temp.post('c1', '12', ops.week_start(now(), -3) + interval '1 day');
select pg_temp.ok((pg_temp.path('12') ->> 'weeks')::int = 2 and (pg_temp.path('12') ->> 'posts_this_week')::int = 0, 'this week is not missed yet, and one missed week is forgiven');
select pg_temp.post('c2', '12', ops.week_start(now(), -5) + interval '1 day');
select pg_temp.ok((pg_temp.path('12') ->> 'weeks')::int = 2, 'a second missed week is not');
select pg_temp.post('c3', '12');
select pg_temp.ok((pg_temp.path('12') ->> 'weeks')::int = 3 and (pg_temp.path('12') ->> 'posts_this_week')::int = 1, 'this week counts once there is a post');
select pg_temp.seen(lpad(n::text, 2, '0'), p, a) from generate_series(3, 6) n, (values ('c0', ops.week_start(now(), -1) + interval '2 days'), ('c1', ops.week_start(now(), -3) + interval '2 days'), ('c3', now())) v(p, a);
select pg_temp.seen('08', 'c1', ops.week_start(now(), -3) + interval '2 days'), pg_temp.seen('08', 'c3', now());
select pg_temp.ok(pg_temp.path('12') -> 'regulars' = 'null' and (pg_temp.path('12') ->> 'few')::int = 5, 'four regulars are fewer than 5');
select pg_temp.seen('07', p, a) from (values ('c0', ops.week_start(now(), -1) + interval '2 days'), ('c1', ops.week_start(now(), -3) + interval '2 days'), ('c3', now())) v(p, a);
select pg_temp.ok((pg_temp.path('12') ->> 'regulars')::int = 5, 'from 5 the number shows; two weeks are not enough');
select pg_temp.say('03', 'c3', 'How did you start?');
select pg_temp.ok((pg_temp.path('12') ->> 'waiting')::int = 1 and pg_temp.path('12') ->> 'waiting_post' = pg_temp.u('c3')::text, 'a comment waits for an answer');
select pg_temp.say('12', 'c3', 'With one photo a week');
select pg_temp.ok((pg_temp.path('12') ->> 'waiting')::int = 0, 'until the creator answers');
select pg_temp.ok(not exists (select 1 from jsonb_object_keys(pg_temp.path('12')) k where k ~ 'member|viewer|name|who'), 'totals only, nobody named');
rollback;
\o
\echo 'PASS: creator path and active points (off by default, founder first; points wait for the switch and the documents; once each, with limits; errors never stop a view; nothing else changed; steps, regulars and waiting comments as totals)'
