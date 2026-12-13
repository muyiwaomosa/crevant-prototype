-- TEST ONLY (throwaway databases). SP-PRODUCT-004 v1.1 (20270127700000): the member's own original posts in their
-- Home feed, behind home_own_posts.
--
--   F = ...0b930001 founder        D = 0010 the member reading Home
--   A = 0011 followed by D         C = 0012 followed by D, in D's Clique
--   X = 0013 not followed by D
--
-- Off: Home is exactly as before (never D's own posts). On: the default list holds D's own posts at their publishing
-- time, interleaved with followed posts, each once across pages; never D's deleted or moderator-hidden posts, never
-- D's reposts, never in Following or My Clique; Home's measurement never records or counts them; nothing earns.
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b93' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;

-- The switch is created off by the migration, with no recorded change, and app_features names it.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'home_own_posts') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'home_own_posts') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'home_own_posts') then
    raise exception 'FAIL: home own posts: the home_own_posts switch was not created off by the migration';
  end if;
  if position('''home_own_posts'', ops.feature_on(''home_own_posts'')' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    raise exception 'FAIL: home own posts: app_features does not name home_own_posts (off)';
  end if;
  raise notice 'PASS: home own posts: home_own_posts exists, off, set by the migration, named by app_features';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'hop-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0010', '0011', '0012', '0013']) n;
reset role;
update public.profiles p set username = 'hop_' || n, display_name = 'Hop ' || n
from unnest(array['0001', '0010', '0011', '0012', '0013']) n where p.id = pg_temp.u(n);
create temp table hop_founder as select founder_user_id from ops.member_launch_settings where id;
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'hop-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'hop-test') from unnest(array['0010', '0011', '0012', '0013']) n;

insert into social.follows (follower_id, creator_id) values (pg_temp.u('0010'), pg_temp.u('0011')), (pg_temp.u('0010'), pg_temp.u('0012'));
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('0010'), pg_temp.u('0012'));

-- Newest first: own 5h, A 4h, own 3h, C 2h, own 1h; plus own deleted, own hidden, and X's post that D reposted.
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('0a01'), pg_temp.u('0010'), 'Hop own five hours', now() - interval '5 hours'),
  (pg_temp.u('0a02'), pg_temp.u('0011'), 'Hop A four hours', now() - interval '4 hours'),
  (pg_temp.u('0a03'), pg_temp.u('0010'), 'Hop own three hours', now() - interval '3 hours'),
  (pg_temp.u('0a04'), pg_temp.u('0012'), 'Hop C two hours', now() - interval '2 hours'),
  (pg_temp.u('0a05'), pg_temp.u('0010'), 'Hop own one hour', now() - interval '1 hour'),
  (pg_temp.u('0a06'), pg_temp.u('0010'), 'Hop own deleted', now() - interval '90 minutes'),
  (pg_temp.u('0a07'), pg_temp.u('0010'), 'Hop own hidden by a moderator', now() - interval '80 minutes'),
  (pg_temp.u('0a08'), pg_temp.u('0013'), 'Hop X, reposted by D', now() - interval '30 minutes'),
  (pg_temp.u('0a09'), pg_temp.u('0010'), 'Hop own, more than a month old', now() - interval '40 days');
update social.posts set deleted_at = now() where id = pg_temp.u('0a06');
update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.u('0a07');
insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0010'), pg_temp.u('0a08'));
insert into social.repost_firsts (reposter_id, post_id, first_at) values (pg_temp.u('0010'), pg_temp.u('0a08'), now() - interval '20 minutes')
on conflict do nothing;

create temp table hop_rows (k text, ids uuid[]);
grant all on hop_rows to authenticated;

-- Off.
begin;
select pg_temp.as_member('0010');
set local role authenticated;
insert into hop_rows select 'off_all', array(select id from public.app_home_feed_page('all', null, null, 50));
commit;
do $$
begin
  if (select ids from hop_rows where k = 'off_all') is distinct from array[pg_temp.u('0a04'), pg_temp.u('0a02')] then
    raise exception 'FAIL: home own posts: switch off, Home changed: %', (select ids from hop_rows where k = 'off_all');
  end if;
  raise notice 'PASS: home own posts: off, Home is exactly as before (only followed posts, never the member''s own)';
end $$;

-- On.
update ops.feature_switches set enabled = true where feature = 'home_own_posts';
begin;
select pg_temp.as_member('0010');
set local role authenticated;
insert into hop_rows select 'on_all', array(select id from public.app_home_feed_page('all', null, null, 50));
insert into hop_rows select 'on_mine', array(select id from public.app_home_feed_page('all', null, null, 50) where is_mine);
insert into hop_rows select 'on_following', array(select id from public.app_home_feed_page('following', null, null, 50));
insert into hop_rows select 'on_clique', array(select id from public.app_home_feed_page('clique', null, null, 50));
commit;
do $$
begin
  if (select ids from hop_rows where k = 'on_all') is distinct from
     array[pg_temp.u('0a05'), pg_temp.u('0a04'), pg_temp.u('0a03'), pg_temp.u('0a02'), pg_temp.u('0a01'), pg_temp.u('0a09')] then
    raise exception 'FAIL: home own posts: on, the default list is not every own and followed post newest first: %', (select ids from hop_rows where k = 'on_all');
  end if;
  raise notice 'PASS: home own posts: on, own posts sit among followed posts by publishing time, whatever their age';
  if (select ids from hop_rows where k = 'on_mine') is distinct from array[pg_temp.u('0a05'), pg_temp.u('0a03'), pg_temp.u('0a01'), pg_temp.u('0a09')] then
    raise exception 'FAIL: home own posts: own rows are not marked is_mine';
  end if;
  raise notice 'PASS: home own posts: own rows are marked as the member''s (is_mine)';
  if pg_temp.u('0a06') = any ((select ids from hop_rows where k = 'on_all')::uuid[]) or pg_temp.u('0a07') = any ((select ids from hop_rows where k = 'on_all')::uuid[]) then
    raise exception 'FAIL: home own posts: a deleted or moderator-hidden own post is shown';
  end if;
  raise notice 'PASS: home own posts: deleted and moderator-hidden own posts are left out';
  if pg_temp.u('0a08') = any ((select ids from hop_rows where k = 'on_all')::uuid[]) then
    raise exception 'FAIL: home own posts: the member''s own repost introduced a post';
  end if;
  raise notice 'PASS: home own posts: the member''s reposts are still never a source';
  if (select ids from hop_rows where k = 'on_following') is distinct from array[pg_temp.u('0a04'), pg_temp.u('0a02')]
     or (select ids from hop_rows where k = 'on_clique') is distinct from array[pg_temp.u('0a04')] then
    raise exception 'FAIL: home own posts: Following or My Clique changed';
  end if;
  raise notice 'PASS: home own posts: Following and My Clique are unchanged';
end $$;

-- Paging two at a time walks the same list, each post once.
do $$
declare
  v_at timestamptz;
  v_id uuid;
  v_all uuid[] := '{}';
  v_page uuid[];
  r record;
begin
  perform pg_temp.as_member('0010');
  loop
    v_page := '{}';
    for r in select f.id, f.activity_at from public.app_home_feed_page('all', v_at, v_id, 2) f loop
      v_page := v_page || r.id;
      v_at := r.activity_at;
      v_id := r.id;
    end loop;
    exit when pg_catalog.cardinality(v_page) = 0;
    v_all := v_all || v_page;
  end loop;
  if v_all is distinct from (select ids from hop_rows where k = 'on_all') then
    raise exception 'FAIL: home own posts: paging gives a different list: %', v_all;
  end if;
  raise notice 'PASS: home own posts: paging two at a time gives the same list, each post once';
end $$;

-- Home's measurement never records or counts the member's own posts, and nothing earns.
update ops.ux13_settings set measure_home = true where id;
create temp table hop_points as
select (select count(*) from sim.points_ledger) + (select count(*) from sim.loyalty_ledger) + (select count(*) from sim.shadow_ledger) as ledger,
       (select count(*) from social.post_views) as views;
begin;
select pg_temp.as_member('0010');
set local role authenticated;
insert into hop_rows select 'page', array(select id from public.app_home_page('all', null, null, 50));
commit;
do $$
begin
  if not (pg_temp.u('0a01') = any ((select ids from hop_rows where k = 'page')::uuid[])) then
    raise exception 'FAIL: home own posts: app_home_page does not return the member''s own posts';
  end if;
  if exists (select 1 from analytics.home_served s where s.member_id = pg_temp.u('0010')
                and s.post_id in (pg_temp.u('0a01'), pg_temp.u('0a03'), pg_temp.u('0a05'), pg_temp.u('0a09'))) then
    raise exception 'FAIL: home own posts: Home recorded the member''s own post as served';
  end if;
  if not exists (select 1 from analytics.home_served s where s.member_id = pg_temp.u('0010') and s.post_id = pg_temp.u('0a02')) then
    raise exception 'FAIL: home own posts: Home stopped recording followed posts';
  end if;
  raise notice 'PASS: home own posts: app_home_page returns them, records followed posts only';
  if (select count(*) from sim.points_ledger) + (select count(*) from sim.loyalty_ledger) + (select count(*) from sim.shadow_ledger) <> (select ledger from hop_points)
     or (select count(*) from social.post_views) <> (select views from hop_points) then
    raise exception 'FAIL: home own posts: loading Home wrote points or views';
  end if;
  raise notice 'PASS: home own posts: loading Home with own posts writes no points and no views';
end $$;

-- Viewing your own post never counts (it never could, and still does not).
begin;
select pg_temp.as_member('0010');
set local role authenticated;
select public.app_mark_viewed(array[pg_temp.u('0a01'), pg_temp.u('0a03')], 'visible');
commit;
do $$
begin
  if exists (select 1 from social.post_views v where v.viewer_id = pg_temp.u('0010') and v.post_id in (pg_temp.u('0a01'), pg_temp.u('0a03'))) then
    raise exception 'FAIL: home own posts: a view of the member''s own post was recorded';
  end if;
  raise notice 'PASS: home own posts: viewing your own post records nothing';
end $$;

-- Leave the database as found.
update ops.ux13_settings set measure_home = false where id;
update ops.feature_switches set enabled = false where feature = 'home_own_posts';
update ops.member_launch_settings set founder_user_id = (select founder_user_id from hop_founder) where id;
