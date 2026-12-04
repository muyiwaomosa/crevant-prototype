-- LOCAL TEST DATABASES ONLY (scripts/db/members-out-of-order-release-test.sh
-- refuses any other URL): representative member Production data for the out
-- of order release rehearsal of 20261225000000. Run after the launch gate is
-- opened for local tests (scripts/db/local-open-launch-gate.sh).
--
-- 40 accounts: the launch founder and 39 members (creators, fans, testers),
-- each made the way the app makes them (Auth creates the profile; membership
-- through ops.grant_member_access; posts, follows, likes, comments, saves,
-- reposts, shares, Clique additions and first-time setup through the member
-- functions, as the member). Two members finished setup before the release,
-- so they must not be followed to anything by it; one member has a name that
-- reads as "splitpost" (allowed before the release, kept after it). Five
-- waitlist rows stand for data the release must neither read nor change
-- (member Production holds none; the test removes them before the member
-- Production check).
\set ON_ERROR_STOP on
begin;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Runs one statement as member n, as the API does (role authenticated, JWT sub).
create function pg_temp.as_member(n integer, p_sql text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql;
  reset role;
end;
$$;


insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'oor-' || n || '@example.invalid', now() - make_interval(days => 60 - n), '{}', now() - make_interval(days => 60 - n)
from generate_series(1, 40) n;

update public.profiles p set username = case when n = 33 then 'spl1t_post_fan' else 'member_' || n end,
                             display_name = case when n = 1 then 'Launch Founder' when n = 33 then 'Split Post Fan' else 'Member ' || n end
from generate_series(1, 40) n where p.id = pg_temp.u(n);

update ops.member_launch_settings set founder_user_id = pg_temp.u(1) where id;
select ops.grant_member_access(pg_temp.u(1), 'founder', 'oor-fixture');
select ops.grant_member_access(pg_temp.u(n), case when n <= 12 then 'creator' when n >= 38 then 'tester' else 'fan' end, 'oor-fixture')
from generate_series(2, 40) n;

-- Creators (2 to 12) post three times each; the founder once.
select pg_temp.as_member(n, format($q$select public.app_create_post(%L, %L::uuid, null, null)$q$, 'Post ' || k || ' by member ' || n, gen_random_uuid()))
from generate_series(2, 12) n, generate_series(1, 3) k;
select pg_temp.as_member(1, $q$select public.app_create_post('Hello from the founder', gen_random_uuid(), null, null)$q$);

-- Fans (13 to 40) follow four creators each; some like, comment, save, repost, share and add to their Clique.
select pg_temp.as_member(f, format('select public.app_follow(%L::uuid)', pg_temp.u(2 + ((f + k) % 11))))
from generate_series(13, 40) f, generate_series(0, 3) k;
select pg_temp.as_member(f, format('select public.app_like(%L::uuid)', p.id))
from generate_series(13, 40) f
join lateral (select s.id from social.posts s where s.author_id = pg_temp.u(2 + (f % 11)) order by s.created_at limit 1) p on true;
select pg_temp.as_member(f, format('select public.app_add_comment(%L::uuid, %L)', p.id, 'Thanks, this was really useful for me today'))
from generate_series(13, 30) f
join lateral (select s.id from social.posts s where s.author_id = pg_temp.u(2 + (f % 11)) order by s.created_at desc limit 1) p on true;
select pg_temp.as_member(f, format('select public.app_save(%L::uuid)', p.id))
from generate_series(13, 25) f
join lateral (select s.id from social.posts s where s.author_id = pg_temp.u(2 + ((f + 1) % 11)) order by s.created_at limit 1) p on true;
select pg_temp.as_member(f, format('select public.app_repost(%L::uuid)', p.id))
from generate_series(14, 20) f
join lateral (select s.id from social.posts s where s.author_id = pg_temp.u(2 + (f % 11)) order by s.created_at limit 1) p on true;
select pg_temp.as_member(f, format('select public.app_share_link(%L::uuid, %L)', p.id, 'copy_link'))
from generate_series(13, 16) f
join lateral (select s.id from social.posts s where s.author_id = pg_temp.u(2 + (f % 11)) order by s.created_at limit 1) p on true;
select pg_temp.as_member(f, format('select public.app_clique_add(%L::uuid)', pg_temp.u(2 + (f % 11))))
from generate_series(13, 22) f;
-- Members 13 and 14 finished first-time setup before the release.
select pg_temp.as_member(n, $q$select public.app_set_profile_details('fan', 'I am here for the people', null, '{}')$q$)
from generate_series(13, 14) n;

-- Waitlist rows (never on member Production; see the header).
insert into ops.waitlist (id, email, interests, source, age_confirmed, waitlist_consent_version, waitlist_consented_at)
select ('00000000-0000-4000-8000-0000000f' || lpad(n::text, 4, '0'))::uuid, 'wait-' || n || '@example.invalid', '{support_creators}', 'site', true, 'notice-2026-11', now()
from generate_series(1, 5) n;
commit;
