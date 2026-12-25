-- TEST ONLY (throwaway databases). The premium redesign, PR A: the design_v3 switch (20270131100000).
-- One transaction, rolled back. Proves:
--   1. design_v3 is created off, and a signed-in member reads it in app_features as false, next to every earlier switch;
--   2. turned on, app_features says true; off again, false;
--   3. nothing stored changes either way (the switch changes only how the app looks).
--
--   01 founder   02 member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d3a000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: design_v3: %', what; end if;
end $$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.comments), (select count(*) from social.follows),
                   (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                   (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'design_v3')) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'd3-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02']) n;
reset role;
update public.profiles set username = 'dthree_' || right(id::text, 2), display_name = 'Design Three ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d3a000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('d3-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'd3-test');
select ops.grant_member_access(pg_temp.u('02'), 'fan', 'd3-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'd3 test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'd3 test: none required');

do $$
declare
  f jsonb;
  before text := pg_temp.stored();
begin
  -- 1. Created off; the member reads it with every earlier switch.
  perform pg_temp.ok((select not enabled from ops.feature_switches where feature = 'design_v3'), 'the switch is created off');
  f := pg_temp.q('02', 'select public.app_features()');
  perform pg_temp.ok(f ? 'design_v3' and (f ->> 'design_v3')::boolean = false, format('off: app_features says false (%s)', f));
  perform pg_temp.ok(f ? 'visual_first' and f ? 'design_v2' and f ? 'sequenced_mentions' and f ? 'reactions' and f ? 'ads', 'off: every earlier switch is still named');
  -- 2. On, then off again.
  update ops.feature_switches set enabled = true where feature = 'design_v3';
  f := pg_temp.q('02', 'select public.app_features()');
  perform pg_temp.ok((f ->> 'design_v3')::boolean = true, 'on: app_features says true');
  update ops.feature_switches set enabled = false where feature = 'design_v3';
  f := pg_temp.q('02', 'select public.app_features()');
  perform pg_temp.ok((f ->> 'design_v3')::boolean = false, 'off again: app_features says false');
  -- 3. Nothing stored changed.
  perform pg_temp.ok(pg_temp.stored() = before, 'no post, comment, follow, ledger row or other switch changed');
  raise notice 'PASS: design_v3: created off, read by members through app_features next to every earlier switch, on and off again; nothing stored changes';
end $$;

rollback;
