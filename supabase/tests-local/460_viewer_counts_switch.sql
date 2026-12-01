-- TEST ONLY (throwaway databases). SP-UX-001 migration M3 (20261231600000):
-- viewer counts on other members' posts are behind the post_viewer_counts
-- switch, created off; the author always gets their own; the founder turns it
-- on and off with app_founder_set_switch and a reason, recorded.
--
--   F = ...0b460001 founder   A = 0002 author   X = 0003 another member
--   V1..V6 = 0011..0016 viewers
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b46' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;

-- The switch is created off, and the list knows it.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'post_viewer_counts') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'post_viewer_counts') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'post_viewer_counts') then
    raise exception 'FAIL: viewer counts switch: not created off by the migration';
  end if;
  if pg_temp.err($q$insert into ops.feature_switches (feature, enabled) values ('post_viewer_count', false)$q$) !~ 'feature_switches_feature_check' then
    raise exception 'FAIL: viewer counts switch: the switch list accepts an unknown name';
  end if;
  raise notice 'PASS: viewer counts switch: post_viewer_counts exists, off, set by the migration, with no recorded change';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'vcs-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0011', '0012', '0013', '0014', '0015', '0016']) n;
reset role;
update public.profiles p set username = 'vcs_' || n, display_name = 'Vcs ' || n
from unnest(array['0001', '0002', '0003', '0011', '0012', '0013', '0014', '0015', '0016']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'vcs-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'vcs-test')
from unnest(array['0002', '0003', '0011', '0012', '0013', '0014', '0015', '0016']) n;

-- A's posts: b1 with 6 viewers, b2 with 4. X's post b3 with 5 viewers.
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('00b1'), pg_temp.u('0002'), 'Vcs six viewers', now() - interval '3 hours'),
  (pg_temp.u('00b2'), pg_temp.u('0002'), 'Vcs four viewers', now() - interval '3 hours'),
  (pg_temp.u('00b3'), pg_temp.u('0003'), 'Vcs X five viewers', now() - interval '3 hours');
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u('00b1'), 'visible' from unnest(array['0011', '0012', '0013', '0014', '0015', '0016']) v;
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u('00b2'), 'visible' from unnest(array['0011', '0012', '0013', '0014']) v;
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u('00b3'), 'visible' from unnest(array['0011', '0012', '0013', '0014', '0015']) v;

create function pg_temp.counts(p text[]) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(c.post_id, c.viewers), '{}')
  from public.app_post_viewer_counts(array(select pg_temp.u(x) from unnest(p) x)) c;
$$;
grant execute on function pg_temp.counts(text[]) to authenticated, anon;
create function pg_temp.counts_as(m text, p text[]) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_member(m);
  set local role authenticated;
  return pg_temp.counts(p);
end;
$$;

-- Switch off: the author gets their own; another member gets nothing for A's posts and only their own.
begin;
do $$
declare
  author jsonb := pg_temp.counts_as('0002', array['00b1', '00b2', '00b3']);
  other jsonb;
begin
  reset role;
  other := pg_temp.counts_as('0003', array['00b1', '00b2', '00b3']);
  reset role;
  if author <> jsonb_build_object(pg_temp.u('00b1'), 6) then
    raise exception 'FAIL: viewer counts switch off: the author sees % (expected only their own post at 6)', author;
  end if;
  if other <> jsonb_build_object(pg_temp.u('00b3'), 5) then
    raise exception 'FAIL: viewer counts switch off: another member sees % (expected only their own post at 5)', other;
  end if;
  raise notice 'PASS: viewer counts switch off: another member''s posts return nothing; each author still gets their own posts'' counts (6; nothing below 5)';
end $$;
commit;

-- The author's figure still agrees with their Post insights while the switch is off.
begin;
select pg_temp.as_member('0002');
set local role authenticated;
do $$
begin
  if (public.app_post_insights(pg_temp.u('00b1')) ->> 'unique_viewers')::int <> 6 or pg_temp.counts(array['00b1']) <> jsonb_build_object(pg_temp.u('00b1'), 6) then
    raise exception 'FAIL: viewer counts switch off: the author''s count differs from Post insights';
  end if;
  raise notice 'PASS: viewer counts switch off: the author''s eye agrees with Post insights';
end $$;
commit;

-- Visitors: nothing, whatever the switch.
do $$
begin
  if has_function_privilege('anon', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'ops.feature_on(text)', 'EXECUTE')
     or has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,UPDATE') then
    raise exception 'FAIL: viewer counts switch: visitors can read counts, or members can read or change switches';
  end if;
  raise notice 'PASS: viewer counts switch: visitors can''t read counts; members can''t read or change the switch';
end $$;

-- The founder control path, in a transaction that is rolled back (the switch history is append-only).
begin;
-- Only the founder, and only with a reason.
select pg_temp.as_member('0003');
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_founder_set_switch('post_viewer_counts', true, 'not the founder')$q$) !~ 'not_founder' then
    raise exception 'FAIL: viewer counts switch: a member who is not the founder turned it on';
  end if;
end $$;
reset role;
select pg_temp.as_member('0001');
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_founder_set_switch('post_viewer_counts', true, '')$q$) !~ 'reason_required' then
    raise exception 'FAIL: viewer counts switch: turned on without a reason';
  end if;
  perform public.app_founder_set_switch('post_viewer_counts', true, 'privacy notice v1.1 published and required');
  if not exists (select 1 from jsonb_array_elements(public.app_founder_switches() -> 'switches') s
                 where s ->> 'feature' = 'post_viewer_counts' and (s ->> 'enabled')::boolean) then
    raise exception 'FAIL: viewer counts switch: the founder''s switch list does not show it on';
  end if;
end $$;
reset role;
do $$
declare
  other jsonb;
begin
  if (select count(*) from ops.feature_switch_events where feature = 'post_viewer_counts' and enabled
      and reason = 'privacy notice v1.1 published and required' and changed_by = 'founder:' || pg_temp.u('0001')::text) <> 1 then
    raise exception 'FAIL: viewer counts switch: the change was not recorded with its reason';
  end if;
  other := pg_temp.counts_as('0003', array['00b1', '00b2', '00b3']);
  reset role;
  if other <> jsonb_build_object(pg_temp.u('00b1'), 6, pg_temp.u('00b3'), 5) then
    raise exception 'FAIL: viewer counts switch on: another member sees % (expected A''s post at 6 and their own at 5, nothing below 5)', other;
  end if;
end $$;
-- Off again: counts disappear at once.
select pg_temp.as_member('0001');
set local role authenticated;
select public.app_founder_set_switch('post_viewer_counts', false, 'viewer counts paused');
reset role;
do $$
declare
  other jsonb := pg_temp.counts_as('0003', array['00b1', '00b2', '00b3']);
begin
  reset role;
  if other <> jsonb_build_object(pg_temp.u('00b3'), 5) then
    raise exception 'FAIL: viewer counts switch off again: another member still sees %', other;
  end if;
  raise notice 'PASS: viewer counts switch: only the founder turns it on or off, with a recorded reason; while on another member sees counts at 5 or more (M2''s rules); off again, they disappear at once';
end $$;
rollback;

do $$
begin
  if (select enabled from ops.feature_switches where feature = 'post_viewer_counts') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature = 'post_viewer_counts') then
    raise exception 'FAIL: viewer counts switch: the test left the switch changed';
  end if;
end $$;
