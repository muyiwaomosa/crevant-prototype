-- TEST ONLY (throwaway databases). SP-PRODUCT-004 (20270128700000): the 25-creator My Clique limit.
--   1. app_clique_limit answers 25 to members, and nobody else; social.clique_limit is not callable by members.
--   2. Following stays unlimited (30 follows).
--   3. A member fills the Clique to 25 through the app's own functions; a 26th add is refused (clique_full) and
--      changes nothing; the follow is kept.
--   4. At 25, a replacement swaps one creator for another: the count stays 25, the replaced creator is still followed,
--      and the history records 'replaced'.
--   5. Removing someone keeps the follow, and then an add works again.
--   6. A member who already had 28 before the limit keeps all 28 (nothing is removed or changed); an add is refused,
--      a replacement still works and keeps the count at 28, a removal works, and an update to an open row is never
--      refused by the limit.
--   7. Nothing else changes: follows, points, loyalty ledgers and switches are as before.
--
--   01 founder   02 fan (fills to 25)   03 fan (28 from before the limit)   10..39 creators
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99100' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 clique limit: %', what; end if;
end $$;
create function pg_temp.open_count(m text) returns bigint language sql as $$
  select count(*) from social.clique_members where fan_id = pg_temp.u(m) and removed_at is null
$$;
create function pg_temp.follows(m text, c text) returns boolean language sql as $$
  select exists (select 1 from social.follows where follower_id = pg_temp.u(m) and creator_id = pg_temp.u(c))
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp4c-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03'] || array(select g::text from generate_series(10, 39) g)) n;
reset role;
update public.profiles set username = 'pkgc_' || right(id::text, 2), display_name = 'Clique ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99100%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4c-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4c-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp4c-test') from unnest(array['02', '03'] || array(select g::text from generate_series(10, 39) g)) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03'] || array(select g::text from generate_series(10, 39) g)) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4c test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4c test: none required');

create temp table before_state as
  select (select count(*) from sim.points_ledger) points, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.loyalty_awards) awards,
         (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches) switches;

\o
do $$
declare
  r jsonb;
  i int;
begin
  -- 1. The limit, for members only.
  perform pg_temp.ok((pg_temp.q('02', 'select to_jsonb(public.app_clique_limit())'))::text = '25', 'members read 25');
  perform pg_temp.ok(has_function_privilege('authenticated', 'public.app_clique_limit()', 'execute')
                     and not has_function_privilege('anon', 'public.app_clique_limit()', 'execute')
                     and not has_function_privilege('authenticated', 'social.clique_limit()', 'execute')
                     and not has_function_privilege('anon', 'social.clique_limit()', 'execute'),
                     'app_clique_limit is for members only; social.clique_limit for nobody');

  -- 2. Following stays unlimited.
  for i in 10..39 loop
    r := pg_temp.q('02', format('select to_jsonb(1) from public.app_follow(%L)', pg_temp.u(i::text)));
    perform pg_temp.ok(not (r ? 'error'), format('follow %s: %s', i, r));
  end loop;
  perform pg_temp.ok((select count(*) from social.follows where follower_id = pg_temp.u('02')) = 30, 'thirty follows');

  -- 3. Fill to 25; a 26th is refused, changing nothing.
  for i in 10..34 loop
    r := pg_temp.q('02', format('select to_jsonb(1) from public.app_clique_add(%L)', pg_temp.u(i::text)));
    perform pg_temp.ok(not (r ? 'error'), format('add %s: %s', i, r));
  end loop;
  perform pg_temp.ok(pg_temp.open_count('02') = 25, 'twenty-five in the Clique');
  r := pg_temp.q('02', format('select to_jsonb(1) from public.app_clique_add(%L)', pg_temp.u('35')));
  perform pg_temp.ok(r ->> 'error' = 'clique_full', 'a 26th add is refused with clique_full: ' || r::text);
  perform pg_temp.ok(pg_temp.open_count('02') = 25 and pg_temp.follows('02', '35'), 'the refusal changed nothing, and the follow stays');

  -- 4. Replacement at 25.
  r := pg_temp.q('02', format('select to_jsonb(1) from public.app_clique_replace(%L, %L)', pg_temp.u('10'), pg_temp.u('35')));
  perform pg_temp.ok(not (r ? 'error'), 'replacing at 25 works: ' || r::text);
  perform pg_temp.ok(pg_temp.open_count('02') = 25, 'the count stays 25');
  perform pg_temp.ok(pg_temp.follows('02', '10'), 'the replaced creator is still followed');
  perform pg_temp.ok(exists (select 1 from social.clique_members where fan_id = pg_temp.u('02') and creator_id = pg_temp.u('10') and removal_reason = 'replaced'),
                     'the history records the replacement');
  perform pg_temp.ok(exists (select 1 from social.clique_members where fan_id = pg_temp.u('02') and creator_id = pg_temp.u('35') and removed_at is null),
                     'the new creator is in the Clique');

  -- 5. Removing keeps the follow; then an add works.
  r := pg_temp.q('02', format('select to_jsonb(1) from public.app_clique_remove(%L)', pg_temp.u('11')));
  perform pg_temp.ok(not (r ? 'error') and pg_temp.open_count('02') = 24 and pg_temp.follows('02', '11'), 'removing keeps the follow: ' || r::text);
  r := pg_temp.q('02', format('select to_jsonb(1) from public.app_clique_add(%L)', pg_temp.u('36')));
  perform pg_temp.ok(not (r ? 'error') and pg_temp.open_count('02') = 25, 'below 25, an add works: ' || r::text);
end $$;

-- 6. A member who had 28 before the limit (seeded as the database would hold them; the guard is set aside only for
-- this seed, as a superuser, inside this throwaway transaction).
\o /dev/null
insert into social.follows (follower_id, creator_id)
select pg_temp.u('03'), pg_temp.u(g::text) from generate_series(10, 39) g on conflict do nothing;
alter table social.clique_members disable trigger clique_members_guard;
insert into social.clique_members (fan_id, creator_id, added_at) select pg_temp.u('03'), pg_temp.u(g::text), now() - interval '30 days' from generate_series(10, 37) g;
alter table social.clique_members enable trigger clique_members_guard;
\o
do $$
declare
  r jsonb;
  ids bigint[];
begin
  perform pg_temp.ok(pg_temp.open_count('03') = 28, 'the member has 28 from before the limit');
  select array_agg(id order by id) into ids from social.clique_members where fan_id = pg_temp.u('03') and removed_at is null;
  r := pg_temp.q('03', format('select to_jsonb(1) from public.app_clique_add(%L)', pg_temp.u('38')));
  perform pg_temp.ok(r ->> 'error' = 'clique_full', 'over the limit, an add is refused: ' || r::text);
  perform pg_temp.ok((select array_agg(id order by id) from social.clique_members where fan_id = pg_temp.u('03') and removed_at is null) = ids,
                     'every one of the 28 memberships is kept, unchanged');
  r := pg_temp.q('03', format('select to_jsonb(1) from public.app_clique_replace(%L, %L)', pg_temp.u('10'), pg_temp.u('38')));
  perform pg_temp.ok(not (r ? 'error') and pg_temp.open_count('03') = 28 and pg_temp.follows('03', '10'),
                     'over the limit, a replacement still works and keeps the count and the follow: ' || r::text);
  r := pg_temp.q('03', format('select to_jsonb(1) from public.app_clique_remove(%L)', pg_temp.u('11')));
  perform pg_temp.ok(not (r ? 'error') and pg_temp.open_count('03') = 27 and pg_temp.follows('03', '11'), 'over the limit, removing works: ' || r::text);
  -- An update to an open row is never checked against the limit.
  update social.clique_members set added_at = added_at where fan_id = pg_temp.u('03') and creator_id = pg_temp.u('12') and removed_at is null;
  perform pg_temp.ok(pg_temp.open_count('03') = 27, 'an update to an open membership is not refused');
  r := pg_temp.q('03', format('select to_jsonb(1) from public.app_clique_add(%L)', pg_temp.u('11')));
  perform pg_temp.ok(r ->> 'error' = 'clique_full', 'still above 25, adding back is refused, and the earlier replacement in this transaction opened only one: ' || r::text);

  -- 7. Nothing else changes.
  perform pg_temp.ok((select (points, ledger, awards, switches) from before_state)
                     = ((select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.loyalty_awards),
                        (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches)),
                     'no point, ledger, award or switch changed');
  raise notice 'PASS: sp004 clique limit: 25 for new memberships, follows unlimited, replacement always allowed and keeps the follow, existing memberships above 25 kept, nothing else changes';
end $$;

rollback;
