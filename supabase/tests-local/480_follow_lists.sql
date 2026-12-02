-- TEST ONLY (throwaway databases). SP-UX-002 migration M4 (20261231700000),
-- UX-44: Followers / Following lists (public.app_member_follow_list) behind
-- the follow_lists_public switch (off) for other members' lists.
--
--   F  = 0001 founder (for the switch)
--   O  = 0010 the list's owner          V = 0011 a visitor (follows O)
--   Followers of O: P 0020 (plain), BO 0021 (O blocked them), OB 0022 (blocks O), S 0023 (suspended),
--                   H 0024 (profile hidden), BV 0025 (blocks V), Z 0026 ("Zara Quill", for search)
--   O follows P 0020 and W 0030.
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b48' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;
-- One list as one member sees it: "username:followed_by_me,..." in order, or the error.
create function pg_temp.list_as(viewer text, owner text, kind text, q text default null, before timestamptz default null, lim integer default 30)
returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_member(viewer);
  set local role authenticated;
  begin
    v := coalesce((select string_agg(l.username || ':' || l.followed_by_me, ',' order by l.followed_at desc, l.id desc)
                   from public.app_member_follow_list(pg_temp.u(owner), kind, q, before, lim) l), '');
  exception when others then
    v := 'ERROR ' || sqlerrm;
  end;
  reset role;
  return v;
end;
$$;

do $$
begin
  if (select enabled from ops.feature_switches where feature = 'follow_lists_public') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'follow_lists_public') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'follow_lists_public') then
    raise exception 'FAIL: follow lists: the follow_lists_public switch was not created off by the migration';
  end if;
  if pg_get_function_result('public.app_member_follow_list(uuid, text, text, timestamptz, integer)'::regprocedure)
       <> 'TABLE(id uuid, username text, display_name text, followed_at timestamp with time zone, followed_by_me boolean)' then
    raise exception 'FAIL: follow lists: unexpected columns (no Clique, support or score field allowed): %',
      pg_get_function_result('public.app_member_follow_list(uuid, text, text, timestamptz, integer)'::regprocedure);
  end if;
  if has_function_privilege('anon', 'public.app_member_follow_list(uuid, text, text, timestamptz, integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_member_follow_list(uuid, text, text, timestamptz, integer)', 'EXECUTE') then
    raise exception 'FAIL: follow lists: visitors can read the lists, or members can''t';
  end if;
  raise notice 'PASS: follow lists: follow_lists_public exists, off, set by the migration; the rows carry name, username, follow time and followed_by_me only (no Clique, support or score); members only';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'ufl-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0010', '0011', '0020', '0021', '0022', '0023', '0024', '0025', '0026', '0030']) n;
reset role;
update public.profiles p set username = 'ufl_' || n, display_name = 'Ufl ' || n
from unnest(array['0001', '0010', '0011', '0020', '0021', '0022', '0023', '0024', '0025', '0030']) n where p.id = pg_temp.u(n);
update public.profiles set username = 'ufl_quill', display_name = 'Zara Quill' where id = pg_temp.u('0026');
create temp table ufl_founder as select founder_user_id from ops.member_launch_settings where id;
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'ufl-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ufl-test')
from unnest(array['0010', '0011', '0020', '0021', '0022', '0023', '0024', '0025', '0026', '0030']) n;

insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u(n), pg_temp.u('0010'), now() - (o || ' hours')::interval
from unnest(array['0020', '0021', '0022', '0023', '0024', '0025', '0026', '0011'], array[8, 7, 6, 5, 4, 3, 2, 1]) t(n, o);
insert into social.follows (follower_id, creator_id, followed_at) values
  (pg_temp.u('0010'), pg_temp.u('0020'), now() - interval '2 days'),
  (pg_temp.u('0010'), pg_temp.u('0030'), now() - interval '1 day'),
  (pg_temp.u('0011'), pg_temp.u('0026'), now() - interval '1 day');
-- O is in V's Clique (never shown by the lists).
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('0011'), pg_temp.u('0010'));
insert into social.blocks (blocker_id, blocked_id) values
  (pg_temp.u('0010'), pg_temp.u('0021')), (pg_temp.u('0022'), pg_temp.u('0010')), (pg_temp.u('0025'), pg_temp.u('0011'));
insert into ops.enforcements (member_id, level, reason, starts_at, actor_id)
values (pg_temp.u('0023'), 'suspension', 'spam', now() - interval '1 day', pg_temp.u('0001'));
insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('0024'), now())
on conflict (user_id) do update set hidden_at = now();

-- Your own lists, always; nobody blocked either way, suspended or hidden.
do $$
declare
  fol text := pg_temp.list_as('0010', '0010', 'followers');
  ing text := pg_temp.list_as('0010', '0010', 'following');
begin
  if fol is distinct from 'ufl_0011:false,ufl_quill:false,ufl_0025:false,ufl_0020:true' then
    raise exception 'FAIL: follow lists: O''s own Followers read %', fol;
  end if;
  if ing is distinct from 'ufl_0030:true,ufl_0020:true' then
    raise exception 'FAIL: follow lists: O''s own Following read %', ing;
  end if;
  raise notice 'PASS: follow lists: your own Followers and Following, newest follow first, with followed_by_me; blocked either way, suspended and hidden members left out';
end $$;

-- Switch off: another member's lists are refused; the visitor's own still work.
do $$
begin
  if pg_temp.list_as('0011', '0010', 'followers') !~ 'not_found' or pg_temp.list_as('0011', '0010', 'following') !~ 'not_found' then
    raise exception 'FAIL: follow lists: with the switch off, a visitor read O''s lists';
  end if;
  if pg_temp.list_as('0011', '0011', 'following') is distinct from 'ufl_0010:true,ufl_quill:true' then
    raise exception 'FAIL: follow lists: V''s own Following read %', pg_temp.list_as('0011', '0011', 'following');
  end if;
  if pg_temp.list_as('0010', '0010', 'friends') !~ 'invalid_kind' then
    raise exception 'FAIL: follow lists: an unknown kind was accepted';
  end if;
  raise notice 'PASS: follow lists: switch off: another member''s lists are not_found, your own lists work; unknown kinds are refused';
end $$;

-- Search (case-insensitive, username or display name) and paging on the follow time, at most 50 a page.
do $$
declare
  second timestamptz := (select followed_at from social.follows where follower_id = pg_temp.u('0026') and creator_id = pg_temp.u('0010'));
begin
  if pg_temp.list_as('0010', '0010', 'followers', 'zARA') is distinct from 'ufl_quill:false'
     or pg_temp.list_as('0010', '0010', 'followers', 'QUILL') is distinct from 'ufl_quill:false'
     or pg_temp.list_as('0010', '0010', 'followers', '%') is distinct from '' then
    raise exception 'FAIL: follow lists: search reads % / %', pg_temp.list_as('0010', '0010', 'followers', 'zARA'), pg_temp.list_as('0010', '0010', 'followers', '%');
  end if;
  if pg_temp.list_as('0010', '0010', 'followers', null, null, 1) is distinct from 'ufl_0011:false'
     or pg_temp.list_as('0010', '0010', 'followers', null, second, 2) is distinct from 'ufl_0025:false,ufl_0020:true'
     or pg_temp.list_as('0010', '0010', 'followers', null, null, 500) !~ '^ufl_0011' then
    raise exception 'FAIL: follow lists: paging reads %', pg_temp.list_as('0010', '0010', 'followers', null, second, 2);
  end if;
  raise notice 'PASS: follow lists: case-insensitive search on username and display name (wildcards are plain text); paged on the follow time; a large limit is capped';
end $$;

-- Switch on (rolled back: the switch history is append-only).
begin;
select pg_temp.as_member('0001');
set local role authenticated;
select public.app_founder_set_switch('follow_lists_public', true, 'privacy notice names the lists');
reset role;
do $$
begin
  -- V sees O's followers as V may: not BV (blocks V), and never those blocked either way with O, suspended or hidden.
  if pg_temp.list_as('0011', '0010', 'followers') is distinct from 'ufl_0011:false,ufl_quill:true,ufl_0020:false' then
    raise exception 'FAIL: follow lists: switch on, V reads O''s Followers as %', pg_temp.list_as('0011', '0010', 'followers');
  end if;
  if pg_temp.list_as('0011', '0010', 'following') is distinct from 'ufl_0030:false,ufl_0020:false' then
    raise exception 'FAIL: follow lists: switch on, V reads O''s Following as %', pg_temp.list_as('0011', '0010', 'following');
  end if;
  -- A member O blocked, or who blocks O, gets nothing.
  if pg_temp.list_as('0021', '0010', 'followers') is distinct from '' or pg_temp.list_as('0022', '0010', 'following') is distinct from '' then
    raise exception 'FAIL: follow lists: a member blocked either way with O read O''s lists';
  end if;
  -- A suspended or hidden owner's lists are empty to others.
  if pg_temp.list_as('0011', '0023', 'following') is distinct from '' or pg_temp.list_as('0011', '0024', 'following') is distinct from '' then
    raise exception 'FAIL: follow lists: a suspended or hidden member''s list was shown';
  end if;
  raise notice 'PASS: follow lists: switch on: a visitor sees another member''s lists without anyone blocked either way with them or the owner, suspended or hidden; members blocked either way with the owner, and suspended or hidden owners, give nothing';
end $$;
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0011'), pg_temp.u('0010'));
do $$
begin
  if pg_temp.list_as('0011', '0010', 'followers') is distinct from '' then
    raise exception 'FAIL: follow lists: V, who blocks O, still reads O''s Followers';
  end if;
  raise notice 'PASS: follow lists: once V blocks O, V reads nothing of O''s lists';
end $$;
rollback;
update ops.member_launch_settings set founder_user_id = (select founder_user_id from ufl_founder) where id;
drop table ufl_founder;

do $$
begin
  if (select enabled from ops.feature_switches where feature = 'follow_lists_public') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature = 'follow_lists_public') then
    raise exception 'FAIL: follow lists: the test left the switch changed';
  end if;
  if position('ops.feature_on(''follow_lists_public'')' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
    raise exception 'FAIL: follow lists: app_features does not report the switch';
  end if;
  raise notice 'PASS: follow lists: the switch is back off with no recorded change; app_features reports it';
end $$;
