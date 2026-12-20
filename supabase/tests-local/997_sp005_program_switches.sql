-- TEST ONLY (throwaway databases). SP-PRODUCT-005 (20270129200000): the program switches (live_points,
-- reaction_permanence, split_journey, champions_periods, guide_v2, founder_intelligence).
--   1. Created off, with no recorded change; members see them off in app_features, with every earlier switch.
--   2. Only the founder changes them, through app_founder_set_switch with a reason, and each change is recorded;
--      members cannot write the switch table; app_features follows each switch on its own.
--   3. They change nothing else: every other switch, post, reaction, award, balance and ledger is as before.
--
--   01 founder   02 member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99700' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 program switches: %', what; end if;
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp5s-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02']) n;
reset role;
update public.profiles set username = 'sp5s_' || right(id::text, 2), display_name = 'Switches ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99700%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp5s-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp5s-test');
select ops.grant_member_access(pg_temp.u('02'), 'fan', 'sp5s-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp5s test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp5s test: none required');

create temp table sw as
  select unnest(array['live_points', 'reaction_permanence', 'split_journey', 'champions_periods', 'guide_v2', 'founder_intelligence']) as feature;
grant select on sw to authenticated;
create temp table before_state as
  select (select count(*) from social.posts) posts, (select count(*) from social.reactions) reactions,
         (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow,
         (select coalesce(sum(points), 0) from sim.points_ledger) + (select coalesce(sum(points), 0) from sim.loyalty_ledger) balances,
         (select count(*) from sim.balance_closures) closures,
         (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in (select feature from sw)) others;

\o
do $$
declare
  r jsonb;
  w text;
  v text;
  earlier jsonb;
begin
  -- 1. Created off, unchanged, and members see them off with every earlier switch.
  perform pg_temp.ok((select count(*) from ops.feature_switches f join sw using (feature) where not f.enabled) = 6, 'the six switches are created off');
  perform pg_temp.ok(not exists (select 1 from ops.feature_switch_events e join sw using (feature)), 'no change is recorded by the migration');
  r := pg_temp.q('02', 'select public.app_features()');
  for w in select feature from sw loop
    perform pg_temp.ok(r ? w and (r ->> w)::boolean = false, format('members see %s off: %s', w, r));
  end loop;
  foreach w in array array['ads', 'video_autoplay', 'live_camera', 'mentions', 'reactions', 'activity_centre', 'pilot_split',
                           'reaction_identity', 'profile_reactions', 'activity_feed', 'community_champions', 'my_split_tabs',
                           'clique_loyalty', 'photos', 'rewards', 'legacy_content_retired', 'rewards_consolidated'] loop
    perform pg_temp.ok(r ? w, format('app_features still names %s', w));
  end loop;
  earlier := r - array(select feature from sw);

  -- 2. Only the founder changes them, with a reason; members cannot write the table.
  r := pg_temp.q('02', 'select to_jsonb(public.app_founder_set_switch(''live_points'', true, ''member try''))');
  perform pg_temp.ok(r ? 'error' and not (select enabled from ops.feature_switches where feature = 'live_points'), 'a member cannot change one: ' || r::text);
  r := pg_temp.q('02', 'with x as (update ops.feature_switches set enabled = true where feature = ''guide_v2'' returning 1) select to_jsonb(count(*)) from x');
  perform pg_temp.ok(r ? 'error' and not (select enabled from ops.feature_switches where feature = 'guide_v2'), 'a member cannot write the switch table: ' || r::text);
  r := pg_temp.q('01', 'select to_jsonb(public.app_founder_set_switch(''split_journey'', true, ''''))');
  perform pg_temp.ok(r ? 'error' and not (select enabled from ops.feature_switches where feature = 'split_journey'), 'a change needs a reason: ' || r::text);
  for w in select feature from sw loop
    r := pg_temp.q('01', format('select to_jsonb(public.app_founder_set_switch(%L, true, %L))', w, 'staging test: ' || w || ' on'));
    perform pg_temp.ok(not (r ? 'error') and (select enabled from ops.feature_switches where feature = w), format('the founder turns %s on: %s', w, r));
    perform pg_temp.ok(exists (select 1 from ops.feature_switch_events where feature = w and enabled and changed_by = 'founder:' || pg_temp.u('01')),
                       format('the change to %s is recorded', w));
    r := pg_temp.q('02', 'select public.app_features()');
    for v in select feature from sw loop
      perform pg_temp.ok((r ->> v)::boolean = (v = w), format('with only %s on, members see %s %s: %s', w, v, case when v = w then 'on' else 'off' end, r));
    end loop;
    perform pg_temp.ok(r - array(select feature from sw) = earlier, format('turning %s on changes no other switch in app_features', w));
    r := pg_temp.q('01', format('select to_jsonb(public.app_founder_set_switch(%L, false, %L))', w, 'staging test: ' || w || ' off'));
    perform pg_temp.ok(not (r ? 'error') and not (select enabled from ops.feature_switches where feature = w), format('and %s back off: %s', w, r));
  end loop;
  perform pg_temp.ok((select count(*) from ops.feature_switch_events e join sw using (feature)) = 12, 'every change is recorded (on and off for each)');

  -- 3. Nothing else changes.
  perform pg_temp.ok((select (posts, reactions, awards, ledger, points, shadow, balances, closures, others) from before_state)
                     = ((select count(*) from social.posts), (select count(*) from social.reactions),
                        (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
                        (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                        (select coalesce(sum(points), 0) from sim.points_ledger) + (select coalesce(sum(points), 0) from sim.loyalty_ledger),
                        (select count(*) from sim.balance_closures),
                        (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in (select feature from sw))),
                     'no other switch, post, reaction, award, balance or ledger changed');
  raise notice 'PASS: sp005 program switches: created off, founder only with a reason and recorded, app_features follows each on its own, nothing else changes';
end $$;

rollback;
