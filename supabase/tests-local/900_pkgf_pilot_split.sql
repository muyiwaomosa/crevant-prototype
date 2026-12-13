-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package F (20270127400000): the member's pilot view.
--   1. Off by default: app_my_pilot_split answers not_available; anon cannot call it; members still reach no shadow
--      table or helper.
--   2. A reader: lifetime, available, pending and simulated redeemed points; progress to 2,500; the qualification
--      checklist with its thresholds; relationship levels (never with a creator the member blocked); no money value.
--   3. A creator: points per post (creator and reaction shares, own live posts only) and readers by level (counts only).
--   4. Milestones are recognition only: worked out from lifetime points, never recorded; reading changes nothing in the
--      live or the shadow economy.
--
--   F 01 founder   A 02 creator   V 03 reader   K 04 makes a reaction to A's post   Z 05 a creator V blocks
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a90000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: pkgf: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- A live loyalty award: member m read post p by creator c, in week wk after the shadow week anchor.
create function pg_temp.award(m text, c text, p text, wk integer) returns void language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points,
                                  config_version, integrity_class)
  select pg_temp.u(m), pg_temp.u(p), pg_temp.u(p), pg_temp.u(c),
         (select week_anchor from sim.shadow_configs where status = 'active') + make_interval(days => wk * 7 + 1),
         'issued', 4, (select version from sim.loyalty_configs order by created_at limit 1), 'legitimate_high_volume';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'pkgf-' || n || '@example.test', now() - interval '120 days', '{}', now() - interval '120 days'
from unnest(array['01', '02', '03', '04', '05']) n;
reset role;
update public.profiles set username = 'pkgf_' || right(id::text, 2), display_name = 'Package F ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a90000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('pkgf-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'pkgf-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pkgf-test') from unnest(array['02', '03', '04', '05']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'pkgf test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'pkgf test: none required');

-- A's posts b1 to b4 (b4 is later deleted), K's reaction c1 to b1, Z's post d1.
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('b1'), pg_temp.u('02'), 'A first post', now() - interval '40 days'),
  (pg_temp.u('b2'), pg_temp.u('02'), 'A second post', now() - interval '30 days'),
  (pg_temp.u('b3'), pg_temp.u('02'), 'A third post', now() - interval '20 days'),
  (pg_temp.u('b4'), pg_temp.u('02'), 'A post later deleted', now() - interval '15 days'),
  (pg_temp.u('c1'), pg_temp.u('04'), 'K reacts to A', now() - interval '10 days'),
  (pg_temp.u('d1'), pg_temp.u('05'), 'Z writes', now() - interval '10 days');
insert into sim.shadow_reaction_links (reaction_post_id, original_post_id, original_creator_id)
values (pg_temp.u('c1'), pg_temp.u('b1'), pg_temp.u('02'));

-- V reads A in weeks 0, 1 and 3 (three active weeks: Growing), K's reaction in week 3, Z in week 3. One more read of
-- A's is held for review, undecided: that is pending.
select pg_temp.award('03', '02', 'b1', 0), pg_temp.award('03', '02', 'b2', 1), pg_temp.award('03', '02', 'b3', 3),
       pg_temp.award('03', '04', 'c1', 3), pg_temp.award('03', '05', 'd1', 3);
insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points, config_version, integrity_class, review_due_at)
select pg_temp.u('03'), pg_temp.u('b4'), pg_temp.u('b4'), pg_temp.u('02'), now(), 'pending_review', 'pending_review', 4,
       (select version from sim.loyalty_configs order by created_at limit 1), 'suspicious', now() + interval '7 days';

\o
do $$
declare r jsonb;
begin
  -- 1. Off by default.
  perform pg_temp.ok(not ops.feature_on('pilot_split'), 'pilot_split starts off');
  perform pg_temp.ok((pg_temp.q('03', 'select public.app_features()') ->> 'pilot_split')::boolean = false, 'app_features says it is off');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select public.app_my_pilot_split()')) = 'not_available', 'not_available while off');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_my_pilot_split()', 'execute'), 'anon cannot call it');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from sim.shadow_ledger')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select sim.shadow_balance(auth.uid())')) is not null
                     and pg_temp.err(pg_temp.q('03', 'select sim.shadow_eligibility(auth.uid())')) is not null
                     and not has_function_privilege('authenticated', 'sim.shadow_pending(uuid, sim.shadow_configs)', 'execute'),
                     'members still reach no shadow table or helper');
  raise notice 'PASS: pkgf: off by default (not_available; anon closed; shadow tables and helpers still closed to members)';

  -- The founder runs the shadow engine (Package B) over the live awards.
  update ops.feature_switches set enabled = true where feature = 'shadow_engine';
  r := pg_temp.q('01', 'select public.app_founder_shadow_run()');
  perform pg_temp.ok(pg_temp.err(r) is null, 'the shadow run: ' || r::text);
end $$;
\o /dev/null

-- V blocks Z; a direct test entry gives V 1,000 more lifetime points; the founder's simulated redemption of 300 is
-- written straight into the shadow ledger (as app_founder_shadow_redeem would, without its qualification step).
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('03'), pg_temp.u('05'));
insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version)
select pg_temp.u('03'), 'referral', 1000, 'shadow:referral:pkgf-test', version from sim.shadow_configs where status = 'active';
insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, detail)
select pg_temp.u('03'), 'redemption', -300, 'shadow:redemption:pkgf-test', version, '{"reason": "pkgf test"}' from sim.shadow_configs where status = 'active';
delete from social.posts where id = pg_temp.u('b4');
-- The pending award's post is gone but the award stays held: it is still pending.

\o
do $$
declare
  r jsonb; a jsonb; rel jsonb; lifetime numeric; before_live jsonb; level_pts numeric[];
begin
  update ops.feature_switches set enabled = true where feature = 'pilot_split';
  before_live := jsonb_build_array((select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
                                   (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                                   (select count(*) from sim.shadow_pairs), (select count(*) from sim.shadow_qualifications));
  level_pts := (select level_points from sim.shadow_configs where status = 'active');

  -- 2. The reader.
  r := pg_temp.q('03', 'select public.app_my_pilot_split()');
  perform pg_temp.ok(pg_temp.err(r) is null, 'V reads the pilot view: ' || r::text);
  lifetime := (select coalesce(sum(points), 0) from sim.shadow_ledger where member_id = pg_temp.u('03') and kind <> 'redemption');
  perform pg_temp.ok((r #>> '{points,lifetime}')::numeric = lifetime and lifetime > 1000, 'lifetime is the shadow ledger''s: ' || (r -> 'points')::text);
  perform pg_temp.ok((r #>> '{points,available}')::numeric = lifetime - 300, 'available is lifetime less the simulated redemption');
  perform pg_temp.ok((r #>> '{points,simulated_redeemed}')::numeric = 300, 'simulated redeemed points');
  -- The pending read is valued at V's level with A today (Growing).
  perform pg_temp.ok((r #>> '{points,pending}')::numeric = level_pts[2], 'pending is the held read at today''s level: ' || (r -> 'points')::text);
  perform pg_temp.ok((r #>> '{progress,target}')::integer = 2500
                     and (r #>> '{progress,remaining}')::numeric = 2500 - (lifetime - 300), 'progress toward 2,500: ' || (r -> 'progress')::text);
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r #> '{qualification,checks}') k)
                       = array['account_age', 'active_days', 'good_standing', 'points', 'policies', 'verified']
                     and (r #>> '{qualification,checks,points}')::boolean = false
                     and (r #>> '{qualification,checks,verified}')::boolean = true
                     and (r #>> '{qualification,eligible}')::boolean = false
                     and (r #>> '{qualification,min_points}')::integer = 2500
                     and (r #>> '{qualification,required_active_days}')::integer = 8
                     and (r #>> '{qualification,window_days}')::integer = 30
                     and (r #>> '{qualification,account_age_days}')::integer = 30, 'the checklist and its thresholds: ' || (r -> 'qualification')::text);
  rel := (select e from jsonb_array_elements(r -> 'relationships') e where e #>> '{creator,username}' = 'pkgf_02');
  perform pg_temp.ok(rel ->> 'level_name' = 'Growing' and (rel ->> 'weeks')::integer = 3 and (rel ->> 'weeks_to_next')::integer = 1
                     and rel ->> 'next_level_name' = 'Regular' and (rel ->> 'points_per_read')::numeric = level_pts[2]
                     and (rel ->> 'next_points_per_read')::numeric = level_pts[3], 'V with A: Growing, a week from Regular: ' || coalesce(rel::text, 'missing'));
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(r -> 'relationships') e where e #>> '{creator,username}' = 'pkgf_04'), 'V with K is listed');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(r -> 'relationships') e where e #>> '{creator,username}' = 'pkgf_05'), 'never a creator V blocked');
  perform pg_temp.ok(jsonb_array_length(r -> 'levels') = 5 and r #>> '{levels,4,name}' = 'Champion', 'the five levels');
  perform pg_temp.ok(r::text !~* '(cent|dollar|money|currency|CA\$|usd|cad)' and not (r ? 'cents_per_1000'), 'no money value anywhere: ' || r::text);
  raise notice 'PASS: pkgf: the reader sees lifetime, available, pending and simulated redeemed points, progress, the checklist and levels; no money; no blocked creator';

  -- 3. The creator.
  a := pg_temp.q('02', 'select public.app_my_pilot_split()');
  perform pg_temp.ok(pg_temp.err(a) is null, 'A reads the pilot view: ' || a::text);
  perform pg_temp.ok((select array_agg(e ->> 'excerpt' order by e ->> 'excerpt') from jsonb_array_elements(a -> 'posts') e)
                       = array['A first post', 'A second post', 'A third post'], 'A''s own live posts only: ' || (a -> 'posts')::text);
  perform pg_temp.ok((select (e ->> 'reaction_points')::numeric > 0 and (e ->> 'reads')::integer = 1 from jsonb_array_elements(a -> 'posts') e where e ->> 'excerpt' = 'A first post'),
                     'the first post has its read and its share of K''s reaction');
  perform pg_temp.ok((select sum((e ->> 'points')::numeric) from jsonb_array_elements(a -> 'posts') e)
                       = (select sum(points) from sim.shadow_ledger where member_id = pg_temp.u('02') and kind in ('creator', 'reaction_original')), 'per post adds up to A''s creator points');
  perform pg_temp.ok(a -> 'readers_by_level' = jsonb_build_array(jsonb_build_object('level', 2, 'name', 'Growing', 'readers', 1)), 'one reader at Growing, counted, never named: ' || (a -> 'readers_by_level')::text);
  perform pg_temp.ok((a #>> '{points,pending}')::numeric > 0, 'A''s share of the held read is pending too');
  raise notice 'PASS: pkgf: the creator sees points per own live post (creator and reaction shares) and readers by level (counts only)';

  -- 4. Milestones: recognition only.
  perform pg_temp.ok((select array_agg((e ->> 'points')::integer order by (e ->> 'points')::integer) from jsonb_array_elements(r -> 'milestones') e)
                       = array[100, 250, 500, 1000, 1500, 2000, 2500]
                     and r #>> '{milestones,0,name}' = 'Getting Started' and r #>> '{milestones,6,name}' = 'Unlock Your Split', 'the seven milestones');
  perform pg_temp.ok((select bool_and((e ->> 'reached')::boolean = (lifetime >= (e ->> 'points')::numeric)) from jsonb_array_elements(r -> 'milestones') e)
                     and (r #>> '{milestones,3,reached}')::boolean and not (r #>> '{milestones,6,reached}')::boolean, 'reached on lifetime points');
  perform pg_temp.ok(jsonb_build_array((select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger),
                                       (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                                       (select count(*) from sim.shadow_pairs), (select count(*) from sim.shadow_qualifications)) = before_live,
                     'reading the pilot view wrote nothing, live or shadow');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where p.proname = 'app_my_pilot_split' and p.provolatile <> 's'), 'the function is declared stable (it cannot write)');
  raise notice 'PASS: pkgf: milestones are recognition only (worked out on lifetime points, never recorded); nothing live or shadow changed';
end $$;
\o /dev/null

rollback;
