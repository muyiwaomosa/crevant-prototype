-- TEST ONLY (throwaway databases). SP-PRODUCT-004 (20270128600000): muted video autoplay's switch.
--   1. Created off, with no recorded change; members see it off.
--   2. Only the founder changes it, with a reason, and the change is recorded; members then see it on.
--   3. It changes nothing else: every other switch, post, upload, video session, award and ledger is as before.
--
--   01 founder   02 member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 video autoplay: %', what; end if;
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp4v-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02']) n;
reset role;
update public.profiles set username = 'pkgv_' || right(id::text, 2), display_name = 'Autoplay ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4v-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4v-test');
select ops.grant_member_access(pg_temp.u('02'), 'fan', 'sp4v-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4v test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4v test: none required');

create temp table before_state as
  select (select count(*) from social.posts) posts, (select count(*) from social.media_uploads) uploads, (select count(*) from sim.video_sessions) sessions,
         (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow,
         (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'video_autoplay') others;

\o
do $$
declare r jsonb;
begin
  -- 1. Created off, unchanged, and members see it off.
  perform pg_temp.ok(not (select enabled from ops.feature_switches where feature = 'video_autoplay'), 'the switch is created off');
  perform pg_temp.ok(not exists (select 1 from ops.feature_switch_events where feature = 'video_autoplay'), 'no change is recorded by the migration');
  perform pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'video_autoplay')::boolean = false, 'members see it off');

  -- 2. Only the founder changes it, with a reason.
  r := pg_temp.q('02', 'select to_jsonb(public.app_founder_set_switch(''video_autoplay'', true, ''member try''))');
  perform pg_temp.ok(r ? 'error' and not (select enabled from ops.feature_switches where feature = 'video_autoplay'), 'a member cannot change it: ' || r::text);
  r := pg_temp.q('01', 'select to_jsonb(public.app_founder_set_switch(''video_autoplay'', true, ''''))');
  perform pg_temp.ok(r ? 'error' and not (select enabled from ops.feature_switches where feature = 'video_autoplay'), 'a change needs a reason: ' || r::text);
  r := pg_temp.q('01', 'select to_jsonb(public.app_founder_set_switch(''video_autoplay'', true, ''staging test: autoplay on''))');
  perform pg_temp.ok(not (r ? 'error') and (select enabled from ops.feature_switches where feature = 'video_autoplay'), 'the founder turns it on: ' || r::text);
  perform pg_temp.ok(exists (select 1 from ops.feature_switch_events where feature = 'video_autoplay' and enabled), 'the change is recorded');
  perform pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'video_autoplay')::boolean = true, 'members then see it on');
  r := pg_temp.q('01', 'select to_jsonb(public.app_founder_set_switch(''video_autoplay'', false, ''staging test: autoplay off''))');
  perform pg_temp.ok(not (r ? 'error') and not (select enabled from ops.feature_switches where feature = 'video_autoplay'), 'and back off: ' || r::text);

  -- 3. Nothing else changes.
  perform pg_temp.ok((select (posts, uploads, sessions, awards, ledger, points, shadow, others) from before_state)
                     = ((select count(*) from social.posts), (select count(*) from social.media_uploads), (select count(*) from sim.video_sessions),
                        (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
                        (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                        (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'video_autoplay')),
                     'no other switch, post, upload, award or ledger changed');
  raise notice 'PASS: sp004 video autoplay: created off, founder only with a reason and recorded, members follow it, nothing else changes';
end $$;

rollback;
