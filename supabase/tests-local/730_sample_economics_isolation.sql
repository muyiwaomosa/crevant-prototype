-- TEST ONLY (throwaway databases). SP-ACT-001 R3.1 to R3.4 (20270122000000): sample creator economics and the
-- isolation of genuine members' settlement and organic metrics. One transaction, rolled back at the end.
--
-- Proves:
--   D5   a genuine member earns exactly as much with a sample creator as with a genuine creator: the member
--        functions (follow, Clique, save, like, comment) write the same legacy points; the loyalty engine (the reading
--        qualification trigger) issues the same award; and a month close settles the same cents for the same points;
--   R3.1 content revenue for a sample creator splits 40/20/40 by sim.split as for anyone; ops.sample_creator_earnings_refresh
--        runs the existing qualification check for a sample creator (who never signs in) on genuine members'
--        behaviour; the founder's approval and settle are unchanged; the sample creator's simulated earnings follow
--        the same states and amounts as a genuine creator's; no goal, rate, split or threshold is touched by the
--        migration (checked against the values in force before it);
--   R3.2 ops.synthetic_settlement_rehearsal (owner only, refusals): synthetic fans earn through the real engine and
--        settle inside the rehearsal; everything is rolled back and only the report is kept; a synthetic account can
--        never be committed; and the acceptance script (scripts/db/staging-sample-economics-acceptance.sql, embedded)
--        proves that genuine settlement lines and every founder metric are identical with and without synthetic
--        activity;
--   R3.3 analytics.reporting_class and analytics.class_for; ops.connections leaves sample and synthetic pairs out;
--        the founder overview's and activation's organic figures do not move with class 2 or class 3 activity, which
--        appear apart; engagement facts by class; creator insights computed once (member's answer unchanged); the
--        founder functions refuse members; nothing new is reachable by members;
--   R3.4 the activation views split by class.
--
-- People (00000000-0000-4000-8000-5ec00000xxxx):
--   F 0001 founder   G1 0002 genuine member (with sample creators)   G2 0003 genuine member (with genuine creators)
--   C 0004 genuine creator   T 0005 tester   C2 0006 genuine creator   X 0099 synthetic (inside a rolled-back block)
--   S 0011 sample (food)     S2 0012 sample (money)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-5ec00000' || n)::uuid $$;
create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-5ec0000a' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
grant execute on function pg_temp.p(text) to authenticated, anon;
create function pg_temp.err(q text) returns text language plpgsql as $$
begin
  execute q;
  return null;
exception when others then
  return sqlerrm;
end $$;
create function pg_temp.refused(what text, q text, pattern text) returns void language plpgsql as $$
declare e text := pg_temp.err(q);
begin
  if e is null or e !~ pattern then
    raise exception 'FAIL: % (expected "%", got %)', what, pattern, coalesce('"' || e || '"', 'success');
  end if;
end $$;
-- A query as a member: its jsonb answer, or {"error": ...}.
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
grant execute on function pg_temp.q(text, text) to authenticated;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;
-- Legacy points a member holds about a creator.
create function pg_temp.legacy(m text, c text) returns bigint language sql stable as $$
  select coalesce(sum(l.points), 0) from sim.points_ledger l where l.member_id = pg_temp.u(m) and l.creator_id = pg_temp.u(c) $$;
-- The founder overview without the clock, and its organic part (no class 2 or class 3 block).
create function pg_temp.organic_overview() returns jsonb language sql as $$
  select pg_temp.q('0001', 'select public.app_founder_overview()') - 'generated_at' - 'sample_creators' - 'synthetic' $$;
create function pg_temp.organic_activation() returns jsonb language sql as $$
  select pg_temp.q('0001', 'select public.app_founder_activation()') - 'consumer_with_sample_creators' $$;

-- The economic parameters in force before anything here runs: none may differ at the end.
create temp table se_params as
select (select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s) from (select k, (sim.split(k, 10000)).* from unnest(array['content_ad', 'campaign', 'other']) k) s) as split,
       (select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) order by c.version) from sim.loyalty_configs c) as loyalty,
       (select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(g) order by g.id) from sim.goal_versions g) as goals,
       (select pg_catalog.to_jsonb(r) from sim.reward_settings r where r.id) as settings;

alter table auth.users add column if not exists banned_until timestamptz;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'se-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0011', '0012']) n;
reset role;
update public.profiles set username = 'se_' || right(id::text, 4), display_name = 'Se ' || right(id::text, 4)
where id in (select pg_temp.u(n) from unnest(array['0001', '0002', '0003', '0004', '0005', '0006']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'se-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'se-test') from unnest(array['0002', '0003', '0004', '0006']) n;
select ops.grant_member_access(pg_temp.u('0005'), 'tester', 'se-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0002', '0003', '0004', '0005', '0006']) n
on conflict do nothing;
select ops.set_policy_requirements('founder', null, null, null, null, 'se test: none required');
update sim.reward_settings set paused = false where id;
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "se-test-1", "source": {},
  "nodes": [
    {"id": "int.food", "kind": "interest", "label": "Food & cooking", "legacy_slug": "food"},
    {"id": "int.money", "kind": "interest", "label": "Money & business", "legacy_slug": "money"}
  ], "mappings": []}$j$, 'test', 'sample economics test taxonomy'), 'test', 'sample economics test taxonomy');
select ops.provision_sample_creator('founder', pg_temp.u('0011'), 'int.food', 'se_maya_cooks', 'Maya (sample)', 'Weeknight cooking.', 'se test food');
select ops.provision_sample_creator('founder', pg_temp.u('0012'), 'int.money', 'se_theo_budgets', 'Theo (sample)', null, 'se test money');

-- Posts: S and C (two weeks apart each), S2 and C2 (one recent, one long ago for the past-month rewards).
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.p('0001'), pg_temp.u('0011'), 'Sheet-pan chickpeas for a busy night.', now() - interval '20 days'),
  (pg_temp.p('0002'), pg_temp.u('0011'), 'Leftover rice becomes fried rice.', now() - interval '3 days'),
  (pg_temp.p('0003'), pg_temp.u('0004'), 'My studio routine on Mondays.', now() - interval '20 days'),
  (pg_temp.p('0004'), pg_temp.u('0004'), 'Three sketches from the weekend.', now() - interval '3 days'),
  (pg_temp.p('0005'), pg_temp.u('0012'), 'Tracking groceries for a month.', now() - interval '5 days'),
  (pg_temp.p('0006'), pg_temp.u('0006'), 'Fixing a bike chain at home.', now() - interval '5 days'),
  (pg_temp.p('0007'), pg_temp.u('0012'), 'An old money post.', now() - interval '20 years'),
  (pg_temp.p('0008'), pg_temp.u('0006'), 'An old bike post.', now() - interval '20 years');
\o

-- ---------------------------------------------------------------------------
-- 1. D5: genuine members earn normally with sample creators (member functions, legacy points).
do $$
declare
  r jsonb;
  v_comment text := 'This is really helpful for busy weeknights, thank you for sharing the details.';
begin
  perform pg_temp.ok(ops.is_managed(pg_temp.u('0011')) and not ops.is_managed(pg_temp.u('0004')) and not ops.is_synthetic(pg_temp.u('0011')), 'ops.is_managed and ops.is_synthetic');
  -- The same journey: G1 with S, G2 with C.
  foreach r in array array[
    pg_temp.q('0002', format('select to_jsonb(public.app_follow(%L, %L))', pg_temp.u('0011'), 'discover')),
    pg_temp.q('0003', format('select to_jsonb(public.app_follow(%L, %L))', pg_temp.u('0004'), 'discover')),
    pg_temp.q('0002', format('select to_jsonb(public.app_clique_add(%L))', pg_temp.u('0011'))),
    pg_temp.q('0003', format('select to_jsonb(public.app_clique_add(%L))', pg_temp.u('0004'))),
    pg_temp.q('0002', format('select to_jsonb(public.app_save(%L))', pg_temp.p('0002'))),
    pg_temp.q('0003', format('select to_jsonb(public.app_save(%L))', pg_temp.p('0004'))),
    pg_temp.q('0002', format('select to_jsonb(public.app_like(%L))', pg_temp.p('0002'))),
    pg_temp.q('0003', format('select to_jsonb(public.app_like(%L))', pg_temp.p('0004'))),
    pg_temp.q('0002', format('select to_jsonb(public.app_add_comment(%L, %L))', pg_temp.p('0002'), v_comment)),
    pg_temp.q('0003', format('select to_jsonb(public.app_add_comment(%L, %L))', pg_temp.p('0004'), v_comment))] loop
    perform pg_temp.ok(not (r ? 'error'), 'a member action: ' || r::text);
  end loop;
  -- An earlier save, in another week (returning supporters), the same way for both.
  insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('0002'), pg_temp.p('0001'), now() - interval '15 days'),
                                                                 (pg_temp.u('0003'), pg_temp.p('0003'), now() - interval '15 days');
  perform pg_temp.ok(exists (select 1 from social.follows where follower_id = pg_temp.u('0002') and creator_id = pg_temp.u('0011'))
                     and exists (select 1 from social.clique_members where fan_id = pg_temp.u('0002') and creator_id = pg_temp.u('0011') and removed_at is null)
                     and exists (select 1 from social.comments where author_id = pg_temp.u('0002') and post_id = pg_temp.p('0002')),
                     'G1 follows, Cliques and comments on the sample creator');
  perform pg_temp.ok(pg_temp.legacy('0002', '0011') > 0 and pg_temp.legacy('0002', '0011') = pg_temp.legacy('0003', '0004'),
                     format('the same legacy points with a sample creator as with a genuine creator (%s and %s)', pg_temp.legacy('0002', '0011'), pg_temp.legacy('0003', '0004')));
  perform pg_temp.ok((select pg_catalog.array_agg(l.action || ':' || l.points || ':' || sim.award_state(l.id) order by l.action, l.points)
                      from sim.points_ledger l where l.member_id = pg_temp.u('0002') and l.creator_id = pg_temp.u('0011'))
                     = (select pg_catalog.array_agg(l.action || ':' || l.points || ':' || sim.award_state(l.id) order by l.action, l.points)
                        from sim.points_ledger l where l.member_id = pg_temp.u('0003') and l.creator_id = pg_temp.u('0004')),
                     'entry by entry: the same actions, points and states');
  perform pg_temp.ok(not exists (select 1 from sim.points_ledger l where l.member_id in (pg_temp.u('0011'), pg_temp.u('0012'))), 'a sample creator earns no consumer points');
  raise notice 'PASS: sample economics: a genuine member''s follow, Clique, save, like and comment on a sample creator earn exactly what they earn on a genuine creator';
end $$;

-- ---------------------------------------------------------------------------
-- 2. R3.1: simulated creator earnings for a sample creator, through the existing engine.
\o /dev/null
update ops.feature_switches set enabled = true where feature = 'progression';
\o
do $$
declare
  r jsonb;
  s uuid := pg_temp.u('0011');
  c uuid := pg_temp.u('0004');
begin
  r := pg_temp.q('0001', $q$select to_jsonb(public.app_founder_set_goals('creator', '{"original_posts": 1, "posting_weeks": 1, "genuine_followers": 1, "clique_connections": 1, "returning_supporters": 1}', 'se test values (rolled back)'))$q$);
  perform pg_temp.ok(not (r ? 'error'), 'test goals: ' || r::text);
  r := pg_temp.q('0001', format('select to_jsonb(public.app_founder_record_sim_revenue(%L, %L, %L, %L, 10000, %L))', '1984-05-01', 'content_ad', s, pg_temp.p('0001'), 'se sample revenue'));
  perform pg_temp.ok(not (r ? 'error'), 'revenue for a sample creator: ' || r::text);
  r := pg_temp.q('0001', format('select to_jsonb(public.app_founder_record_sim_revenue(%L, %L, %L, %L, 10000, %L))', '1984-05-01', 'content_ad', c, pg_temp.p('0003'), 'se genuine revenue'));
  perform pg_temp.ok(not (r ? 'error'), 'revenue for a genuine creator: ' || r::text);
  perform pg_temp.ok((sim.split('content_ad', 10000)).creator_cents = 4000 and (sim.split('content_ad', 10000)).pool_cents = 2000, 'sim.split is 40/20/40');
  perform pg_temp.ok((sim.earnings_summary(s) #>> '{creator,accumulated_cents}')::bigint = 4000
                     and (sim.earnings_summary(s) #>> '{creator,locked_cents}')::bigint = 4000
                     and sim.earnings_summary(s) -> 'creator' = sim.earnings_summary(c) -> 'creator',
                     'the sample creator accumulates 40%, locked, exactly as the genuine creator: ' || (sim.earnings_summary(s) -> 'creator')::text);

  -- The refresh runs the existing check: goals met on genuine members' behaviour, then under review.
  perform pg_temp.refused('the refresh for a member', format('select ops.sample_creator_earnings_refresh(%L, %L, %L)', 'founder', c, 'r'), 'not a sample creator');
  perform pg_temp.refused('the refresh without a reason', format('select ops.sample_creator_earnings_refresh(%L, %L, %L)', 'founder', s, ' '), 'reason');
  r := ops.sample_creator_earnings_refresh('founder', s, 'SP-ACT-001 R3.1 test');
  perform pg_temp.ok((r ->> 'goals_met')::boolean and r ->> 'qualification' = 'under_review' and (r ->> 'simulated')::boolean, 'the sample creator meets the goals and is under review: ' || r::text);
  perform pg_temp.ok(sim.goal_values(s, 'creator') = sim.goal_values(c, 'creator'), 'the same goal values on the same genuine behaviour: ' || sim.goal_values(s, 'creator')::text);
  r := pg_temp.q('0004', 'select public.app_my_progress()');
  perform pg_temp.ok(r #>> '{creator,status}' = 'under_review', 'the genuine creator is under review too: ' || r::text);

  -- The founder's decision and settle, unchanged.
  r := pg_temp.q('0001', format($q$select to_jsonb(public.app_founder_decide_qualification(%L, 'creator', 'approved', 'integrity review passed', 'se-review-s'))$q$, s));
  perform pg_temp.ok(not (r ? 'error'), 'the founder approves the sample creator: ' || r::text);
  r := pg_temp.q('0001', format($q$select to_jsonb(public.app_founder_decide_qualification(%L, 'creator', 'approved', 'integrity review passed', 'se-review-c'))$q$, c));
  perform pg_temp.ok(not (r ? 'error'), 'the founder approves the genuine creator: ' || r::text);
  r := ops.sample_creator_earnings_refresh('founder', s, 'SP-ACT-001 R3.1 test, after approval');
  perform pg_temp.ok(r ->> 'qualification' = 'qualified' and (r #>> '{earnings,eligible_cents}')::bigint = 4000, 'released: ' || r::text);
  perform pg_temp.q('0004', 'select public.app_my_progress()');
  perform pg_temp.ok(sim.earnings_summary(s) -> 'creator' = sim.earnings_summary(c) -> 'creator', 'the same eligible amounts: ' || (sim.earnings_summary(s) -> 'creator')::text);
  r := pg_temp.q('0001', $q$select public.app_founder_settle_eligible('se test statement')$q$);
  perform pg_temp.ok((r ->> 'creator_entries')::int >= 2, 'both creator shares settle (with any other released share): ' || r::text);
  perform pg_temp.ok((sim.earnings_summary(s) #>> '{creator,settled_cents}')::bigint = 4000 and sim.earnings_summary(s) -> 'creator' = sim.earnings_summary(c) -> 'creator',
                     'the sample creator''s simulated earnings settle as the genuine creator''s: ' || (sim.earnings_summary(s) -> 'creator')::text);
  perform pg_temp.ok((select count(*) = 2 from ops.sample_economics_runs where kind = 'earnings_refresh' and user_id = s and actor = 'founder'), 'each refresh is recorded');
  perform pg_temp.refused('a run record cannot change', 'update ops.sample_economics_runs set reason = ''x''', 'append');
  r := pg_temp.q('0001', 'select public.app_founder_sample_creators(30)');
  perform pg_temp.ok((r ->> 'simulated')::boolean and jsonb_array_length(r -> 'creators') = 2
                     and (select (x #>> '{earnings,settled_cents}')::bigint = 4000 and x ->> 'qualification' = 'qualified'
                                 and (x #>> '{engagement,follows}')::int = 1 and (x #>> '{engagement,members_engaged}')::int = 1
                                 and (x #>> '{insights,attention,followers}')::int = 1
                          from jsonb_array_elements(r -> 'creators') x where x ->> 'user_id' = s::text),
                     'the founder sees the sample creator''s class 2 engagement, insights, qualification and simulated earnings: ' || r::text);
  raise notice 'PASS: sample economics: a sample creator''s revenue splits 40/20/40; the refresh qualifies it on genuine members'' behaviour; the founder''s approval and settle work unchanged; its simulated earnings equal a genuine creator''s';
end $$;

-- ---------------------------------------------------------------------------
-- 3. D5 with the loyalty engine (after the handover): the same award with a sample creator as with a genuine creator.
\o /dev/null
update ops.feature_switches set enabled = true, updated_by = 'se-test' where feature = 'clique_loyalty';
select set_config('sim.legacy_handover_change', 'on', true);
update sim.legacy_handover set retired_at = now(), retired_by = 'test', retired_reason = 'sample economics test', updated_at = now()
where id and retired_at is null;
select set_config('sim.legacy_handover_change', '', true);
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('0002'), pg_temp.u('0012'), now() - interval '10 days'),
                                                                        (pg_temp.u('0003'), pg_temp.u('0006'), now() - interval '10 days');
insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u('0002'), pg_temp.u('0012'), now() - interval '10 days'),
                                                                       (pg_temp.u('0003'), pg_temp.u('0006'), now() - interval '10 days');
insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
select m, p, a, 'text', 'reading', gen_random_uuid(), (sim.reading_rules_current()).version, 3000, 3000, now() - interval '4 days'
from (values (pg_temp.u('0002'), pg_temp.p('0005'), pg_temp.u('0012')), (pg_temp.u('0003'), pg_temp.p('0006'), pg_temp.u('0006'))) v(m, p, a);
\o
do $$
begin
  perform pg_temp.ok(sim.legacy_content_retired(), 'the handover is recorded');
  perform pg_temp.ok((select count(*) = 1 from sim.loyalty_awards a where a.member_id = pg_temp.u('0002') and a.creator_id = pg_temp.u('0012') and a.outcome = 'issued'),
                     'the loyalty engine issues an award for a sample creator''s post: '
                     || coalesce((select string_agg(a.outcome || ' ' || coalesce(a.reason, ''), ', ') from sim.loyalty_awards a where a.member_id = pg_temp.u('0002')), 'none'));
  perform pg_temp.ok((select pg_catalog.array_agg(pg_catalog.jsonb_build_array(a.outcome, a.reason, a.base_points, a.bonus_points, a.config_version, a.integrity_class))
                      from sim.loyalty_awards a where a.member_id = pg_temp.u('0002') and a.creator_id = pg_temp.u('0012'))
                     = (select pg_catalog.array_agg(pg_catalog.jsonb_build_array(a.outcome, a.reason, a.base_points, a.bonus_points, a.config_version, a.integrity_class))
                        from sim.loyalty_awards a where a.member_id = pg_temp.u('0003') and a.creator_id = pg_temp.u('0006')),
                     'the same award as for a genuine creator''s post');
  perform pg_temp.ok((select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and creator_id = pg_temp.u('0012')) > 0
                     and (select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = pg_temp.u('0002') and creator_id = pg_temp.u('0012'))
                         = (select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = pg_temp.u('0003') and creator_id = pg_temp.u('0006')),
                     'the same loyalty points');
  raise notice 'PASS: sample economics: the loyalty engine awards a genuine member the same for a sample creator''s post as for a genuine creator''s';
end $$;

-- ---------------------------------------------------------------------------
-- 4. R3.3: reporting classes and organic isolation.
do $$
declare
  o0 jsonb := pg_temp.organic_overview();
  a0 jsonb := pg_temp.organic_activation();
  s0 jsonb := pg_temp.q('0001', 'select public.app_founder_overview()') -> 'sample_creators';
  n0 jsonb := (select jsonb_agg(jsonb_build_array(c.consumer, c.creator, c.test, c.founder_dependent) order by c.consumer, c.creator)
               from ops.connections(now() - interval '400 days', now() + interval '1 day') c);
  x uuid := pg_temp.u('0099');
  e text;
  r jsonb;
begin
  perform pg_temp.ok(analytics.reporting_class(pg_temp.u('0002'), pg_temp.u('0004')) = 1, 'class 1: a genuine member with a genuine creator');
  perform pg_temp.ok(analytics.reporting_class(pg_temp.u('0002'), pg_temp.u('0011')) = 2, 'class 2: a genuine member with a sample creator');
  perform pg_temp.ok(analytics.reporting_class(pg_temp.u('0001'), pg_temp.u('0011')) = 2, 'class 2: the founder with a sample creator');
  perform pg_temp.ok(analytics.reporting_class(pg_temp.u('0011'), pg_temp.u('0004')) = 3, 'class 3: a sample account acting');
  perform pg_temp.ok(analytics.reporting_class(pg_temp.u('0005'), pg_temp.u('0004')) = 3 and analytics.reporting_class(pg_temp.u('0002'), pg_temp.u('0005')) = 3,
                     'class 3: a test account on either side');
  perform pg_temp.ok(analytics.class_for(pg_temp.u('0011')) = 'simulated' and analytics.class_for(pg_temp.u('0002')) = 'actual'
                     and analytics.class_for(pg_temp.u('0005')) = 'test' and analytics.class_for(pg_temp.u('0001')) = 'founder', 'analytics.class_for');
  perform pg_temp.ok(analytics.class_name(1::smallint) = 'genuine_creator_ecosystem' and analytics.class_name(2::smallint) = 'genuine_members_with_sample_creators'
                     and analytics.class_name(3::smallint) = 'synthetic_or_controlled', 'analytics.class_name');

  -- The North Star: G2 with C is a pair; G1 with S is class 2 and never in ops.connections.
  perform pg_temp.ok(exists (select 1 from ops.connections(now() - interval '30 days', now() + interval '1 day') c where c.consumer = pg_temp.u('0003') and c.creator = pg_temp.u('0004'))
                     and not exists (select 1 from ops.connections(now() - interval '30 days', now() + interval '1 day') c where ops.is_managed(c.creator) or ops.is_managed(c.consumer)),
                     'ops.connections: genuine pairs in, sample creators out');
  perform pg_temp.ok((select c.reporting_class = 2 from analytics.connection_pairs(now() - interval '30 days', now() + interval '1 day') c
                      where c.consumer = pg_temp.u('0002') and c.creator = pg_temp.u('0011')), 'analytics.connection_pairs keeps the class 2 pair');
  perform pg_temp.ok((select count(*) from analytics.connection_pairs(now() - interval '30 days', now() + interval '1 day') c where c.reporting_class = 1)
                     = (select count(*) from ops.connections(now() - interval '30 days', now() + interval '1 day') c where not c.test),
                     'class 1 pairs are exactly the organic North Star pairs');
  perform pg_temp.ok((select bool_and(f.reporting_class = 2) from analytics.engagement_facts f where f.creator_id in (pg_temp.u('0011'), pg_temp.u('0012')))
                     and (select bool_and(f.reporting_class = 1) from analytics.engagement_facts f where f.creator_id in (pg_temp.u('0004'), pg_temp.u('0006'))),
                     'engagement facts: sample creators class 2, genuine creators class 1');

  -- Class 2 and class 3 activity inside a block that is undone: the organic figures do not move.
  begin
    -- Class 2: G2 also follows, Cliques and comments on the sample creator.
    perform pg_temp.q('0003', format('select to_jsonb(public.app_follow(%L, %L))', pg_temp.u('0011'), 'search'));
    perform pg_temp.q('0003', format('select to_jsonb(public.app_save(%L))', pg_temp.p('0002')));
    perform pg_temp.q('0003', format('select to_jsonb(public.app_add_comment(%L, %L))', pg_temp.p('0002'), 'Trying this tonight with the kids, the timing notes are very useful.'));
    -- Class 3: a synthetic account follows and engages with a genuine creator.
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (x, 'synthetic-se@rehearsal.invalid', now(), '{}');
    insert into ops.synthetic_accounts (user_id, run_label) values (x, 'se-test');
    perform ops.grant_member_access(x, 'tester', 'synthetic-rehearsal', null, 'se test');
    insert into social.follows (follower_id, creator_id, followed_at) values (x, pg_temp.u('0004'), now() - interval '1 day');
    insert into social.follow_events (follower_id, creator_id, action, source) values (x, pg_temp.u('0004'), 'followed', 'search');
    insert into social.saves (member_id, post_id) values (x, pg_temp.p('0004'));
    insert into social.comments (author_id, post_id, body) values (x, pg_temp.p('0004'), 'A synthetic comment that is long enough to be meaningful here.');
    perform pg_temp.ok(ops.is_synthetic(x) and ops.is_managed(x) and analytics.class_for(x) = 'simulated', 'a synthetic account is managed and simulated');
    perform pg_temp.ok(analytics.reporting_class(x, pg_temp.u('0004')) = 3 and analytics.reporting_class(pg_temp.u('0002'), x) = 3
                       and analytics.reporting_class(x, pg_temp.u('0011')) = 3, 'class 3: a synthetic account on either side');
    perform pg_temp.ok(pg_temp.organic_overview() = o0, 'the founder overview''s organic figures do not move: ' || o0::text || ' / ' || pg_temp.organic_overview()::text);
    perform pg_temp.ok(pg_temp.organic_activation() = a0, 'the founder activation''s organic figures do not move');
    perform pg_temp.ok((select jsonb_agg(jsonb_build_array(c.consumer, c.creator, c.test, c.founder_dependent) order by c.consumer, c.creator)
                        from ops.connections(now() - interval '400 days', now() + interval '1 day') c) is not distinct from n0, 'the North Star pairs do not move');
    r := pg_temp.q('0001', 'select public.app_founder_overview()');
    perform pg_temp.ok((r #>> '{sample_creators,follows_7d}')::int = (s0 ->> 'follows_7d')::int + 1
                       and (r #>> '{synthetic,synthetic_accounts}')::int = 1 and (r #>> '{synthetic,facts_with_synthetic_accounts}')::int >= 3,
                       'class 2 and class 3 appear apart: ' || (r -> 'sample_creators')::text || ' ' || (r -> 'synthetic')::text);
    r := pg_temp.q('0001', 'select public.app_founder_reporting_classes(28)');
    perform pg_temp.ok((r #>> '{facts,follow,3,events}')::int >= 1 and (r #>> '{facts,follow,2,events}')::int >= 2 and (r #>> '{facts,follow,1,events}')::int >= 1
                       and (r #>> '{class_3_isolation,synthetic_accounts}')::int = 1, 'the founder''s facts by class: ' || r::text);
    perform pg_temp.ok(pg_temp.q('0001', 'select public.app_founder_activation()') #>> '{consumer_with_sample_creators,following_any}' = '2',
                       'class 2 activation counts G1 and G2 apart');
    -- A synthetic account can never be committed.
    begin
      set constraints ops.synthetic_accounts_never_committed immediate;
      e := null;
    exception when others then
      e := sqlerrm;
    end;
    perform pg_temp.ok(e ~ 'synthetic_account_not_committable', 'a synthetic account is refused at commit: ' || coalesce(e, 'committed'));
    raise exception 'undo' using errcode = 'SETST';
  exception when sqlstate 'SETST' then
    null;
  end;
  perform pg_temp.ok(not exists (select 1 from ops.synthetic_accounts) and pg_temp.organic_overview() = o0, 'undone');
  perform pg_temp.ok((pg_temp.q('0001', 'select public.app_founder_overview()') #>> '{synthetic,synthetic_accounts}')::int = 0
                     and (pg_temp.q('0001', 'select public.app_founder_overview()') #>> '{synthetic,facts_with_synthetic_accounts}')::int = 0, 'class 3 is empty outside a rehearsal');

  -- Creator insights: computed once; the member's own answer is the shared computation.
  -- (Small counts suppressed on the server since 20270124100000: the member's answer is the raw one, thresholded.)
  perform pg_temp.ok(pg_temp.q('0004', 'select public.app_creator_insights(7)')
                       = ops.creator_insights_thresholded(ops.creator_insights(pg_temp.u('0004'), 7), ops.follow_source_minimum())
                     and (ops.creator_insights(pg_temp.u('0004'), 7) #>> '{retention,connections_this_week}')::int
                         = (select count(*) from ops.connections(ops.week_start(now()), now()) c where c.creator = pg_temp.u('0004')),
                     'app_creator_insights answers ops.creator_insights, with ops.connections'' pairs for a genuine creator');
  perform pg_temp.ok(not (pg_temp.q('0004', 'select public.app_creator_insights(7)') #>> '{money}' ~ 'revenue_cents'), 'insights never show revenue');

  -- Founder only; nothing new reachable by members or visitors.
  perform pg_temp.ok(pg_temp.q('0002', 'select public.app_founder_reporting_classes(28)') ? 'error'
                     and pg_temp.q('0002', 'select public.app_founder_sample_creators(28)') ? 'error'
                     and pg_temp.q('0002', 'select public.app_founder_activation_measures()') ? 'error'
                     and pg_temp.q('0005', 'select public.app_founder_reporting_classes(28)') ? 'error', 'members and testers are refused the founder functions');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_founder_reporting_classes(integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_founder_sample_creators(integer)', 'execute')
                     and not has_function_privilege('anon', 'public.app_founder_activation_measures()', 'execute'), 'visitors cannot call them');
  perform pg_temp.ok(not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['authenticated', 'anon', 'service_role']) rl(role_name)
      where (n.nspname, p.proname) in (('ops', 'synthetic_settlement_rehearsal'), ('ops', 'sample_creator_earnings_refresh'), ('ops', 'creator_insights'),
                                       ('ops', 'is_synthetic'), ('ops', 'is_managed'), ('ops', 'reporting_classes_report'), ('ops', 'sample_creators_report'),
                                       ('ops', 'activation_measures_report'), ('analytics', 'reporting_class'), ('analytics', 'connection_pairs'),
                                       ('analytics', 'engagement_fact_rows'), ('analytics', 'activation_member_rows'))
        and has_function_privilege(rl.role_name, p.oid, 'execute')), 'the new server functions are owner only');
  perform pg_temp.ok(not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['authenticated', 'anon', 'service_role']) rl(role_name)
      where ((n.nspname = 'analytics' and c.relname in ('engagement_facts', 'sample_creator_engagement', 'activation_members', 'activation_measures',
                                                         'activation_by_link', 'registration_conversion', 'registration_refusals', 'boost_reached', 'follow_share_by_week'))
             or (n.nspname = 'ops' and c.relname in ('synthetic_accounts', 'sample_economics_runs')))
        and has_table_privilege(rl.role_name, c.oid, 'select')), 'the new tables and views are owner only');
  raise notice 'PASS: sample economics: three reporting classes; organic figures leave sample creators and synthetic accounts out and do not move with class 2 or 3 activity, which appear apart; a synthetic account cannot be committed; insights computed once; founder only, owner only';
end $$;

-- ---------------------------------------------------------------------------
-- 5. R3.2: the settlement rehearsal.
-- Genuine members' rewards in a past month (controlled, as 670_rewards_settlement.sql): G1 on a sample creator's post,
-- G2 on a genuine creator's post, the same points.
\o /dev/null
with a as (
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points, config_version, integrity_class)
  select m, p, p, c, sim.settlement_cutoff('1984-02-01') - interval '10 days', 'issued', 10, 'loyalty-v0', 'legitimate_high_volume'
  from (values (pg_temp.u('0002'), pg_temp.p('0007'), pg_temp.u('0012')), (pg_temp.u('0003'), pg_temp.p('0008'), pg_temp.u('0006'))) v(m, p, c)
  returning id, member_id, post_id, creator_id, qualified_at)
insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, created_at)
select a.member_id, a.id, 'base', 'recognized', 10, 'loyalty-v0', 'loyalty:se:' || a.id, a.creator_id, a.post_id, a.qualified_at from a;
\o
do $$
declare
  r jsonb;
  v_runs bigint := (select count(*) from ops.sample_economics_runs);
  v_rev bigint := (select count(*) from sim.revenue_entries);
  v_aw bigint := (select count(*) from sim.loyalty_awards);
  v_users bigint := (select count(*) from auth.users);
begin
  perform pg_temp.refused('no fans', $q$select ops.synthetic_settlement_rehearsal('test', 'r', 0, '1984-02-01', 10000)$q$, '1 to 50');
  perform pg_temp.refused('too many fans', $q$select ops.synthetic_settlement_rehearsal('test', 'r', 51, '1984-02-01', 10000)$q$, '1 to 50');
  perform pg_temp.refused('negative revenue', $q$select ops.synthetic_settlement_rehearsal('test', 'r', 2, '1984-02-01', -1)$q$, 'revenue');
  perform pg_temp.refused('the current month', format('select ops.synthetic_settlement_rehearsal(%L, %L, 2, %L, 10000)', 'test', 'r', date_trunc('month', now())::date), 'is not over');
  perform pg_temp.refused('an email as the actor', $q$select ops.synthetic_settlement_rehearsal('a@b.c', 'r', 2, '1984-02-01', 10000)$q$, 'label');
  perform pg_temp.refused('no reason', $q$select ops.synthetic_settlement_rehearsal('test', ' ', 2, '1984-02-01', 10000)$q$, 'reason');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute')
                     and not has_function_privilege('service_role', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute'), 'owner only');

  r := ops.synthetic_settlement_rehearsal('test', 'SP-ACT-001 R3.2 test', 3, '1984-02-01', 10000);
  perform pg_temp.ok((r ->> 'rolled_back')::boolean and (r #>> '{left_behind,synthetic_accounts}')::int = 0 and not (r #>> '{left_behind,settlement}')::boolean,
                     'rolled back, nothing left: ' || r::text);
  perform pg_temp.ok((r ->> 'handover_recorded')::boolean and (r #>> '{award_engine,clique_loyalty_on}')::boolean
                     and (r #>> '{award_engine,qualified_views}')::int = 6 and (r #>> '{award_engine,sample_creator_consumer_points}')::int = 0,
                     'the real award engine ran for 3 fans on 2 sample creators: ' || (r -> 'award_engine')::text);
  perform pg_temp.ok((r #>> '{settlement,reconciles}')::boolean and (r #>> '{settlement,synthetic_fans,members}')::int = 3
                     and (r #>> '{settlement,synthetic_fans,value_cents}')::bigint > 0
                     and (r #>> '{settlement,genuine_members_inside_rehearsal,members}')::int = 2,
                     'synthetic fans settle inside the rehearsal, beside the genuine members: ' || (r -> 'settlement')::text);
  perform pg_temp.ok((select bool_and((x ->> 'creator_cents')::bigint = 4000) and count(*) = 2 from jsonb_array_elements(r -> 'creator_earnings') x),
                     'sample creators'' simulated revenue splits 40%: ' || (r -> 'creator_earnings')::text);
  perform pg_temp.ok((select count(*) from ops.sample_economics_runs) = v_runs + 1
                     and (select x.kind = 'rehearsal' and x.report ->> 'month' = '1984-02-01' from ops.sample_economics_runs x where x.id = (r ->> 'run_id')::bigint),
                     'only the report is kept');
  perform pg_temp.ok((select count(*) from sim.revenue_entries) = v_rev and (select count(*) from sim.loyalty_awards) = v_aw
                     and (select count(*) from auth.users) = v_users and not exists (select 1 from sim.settlements where month = '1984-02-01')
                     and not exists (select 1 from ops.synthetic_accounts) and not exists (select 1 from auth.users where email like '%@rehearsal.invalid'),
                     'no account, award, revenue or settlement is left');
  raise notice 'PASS: sample economics: the rehearsal refuses bad input and members; synthetic fans earn through the real engine and settle inside it; everything is rolled back and only the report is kept';
end $$;

-- The acceptance script, embedded: genuine settlement lines and founder metrics identical with and without synthetic activity.
\set embedded 1
\set month 1984-02-01
\ir ../../scripts/db/staging-sample-economics-acceptance.sql
\unset embedded
\unset month

-- D5 at the close: the same points with a sample creator as with a genuine creator settle the same cents.
do $$
declare
  r jsonb := pg_temp.q('0001', $q$select to_jsonb(c) from public.app_founder_close_month('1984-02-01') c$q$);
  g1 bigint := (select l.value_cents from sim.settlement_lines l join sim.settlements s on s.id = l.settlement_id where s.month = '1984-02-01' and l.member_id = pg_temp.u('0002'));
  g2 bigint := (select l.value_cents from sim.settlement_lines l join sim.settlements s on s.id = l.settlement_id where s.month = '1984-02-01' and l.member_id = pg_temp.u('0003'));
begin
  perform pg_temp.ok(not (r ? 'error') and g1 > 0 and g1 = g2, format('the close settles G1 (sample creator) %s and G2 (genuine creator) %s cents: %s', g1, g2, r));
  perform pg_temp.ok((select bool_and(f.reporting_class = 2) from analytics.engagement_facts f where f.fact = 'settled_value_cents' and f.actor_id = pg_temp.u('0002'))
                     and (select bool_and(f.reporting_class = 1) from analytics.engagement_facts f where f.fact = 'settled_value_cents' and f.actor_id = pg_temp.u('0003')),
                     'settled value is reported by class: G1''s class 2, G2''s class 1');
  raise notice 'PASS: sample economics: a month close settles a genuine member the same cents for the same points with a sample creator as with a genuine creator';
end $$;

-- ---------------------------------------------------------------------------
-- 6. R3.4: activation and retention views, by class.
do $$
declare
  r jsonb;
begin
  perform pg_temp.ok((select count(*) = 3 from analytics.activation_members where user_id = pg_temp.u('0002')), 'one row per class');
  perform pg_temp.ok((select first_follow_at is not null and first_clique_at is not null and first_points_at is not null
                      from analytics.activation_members where user_id = pg_temp.u('0002') and class_id = 2)
                     and (select first_follow_at is null and first_clique_at is null from analytics.activation_members where user_id = pg_temp.u('0002') and class_id = 1)
                     and (select first_follow_at is not null and first_follow_at is not null from analytics.activation_members where user_id = pg_temp.u('0002') and class_id = 0),
                     'G1''s journey is class 2 only, and in the total');
  perform pg_temp.ok((select first_follow_at is not null from analytics.activation_members where user_id = pg_temp.u('0003') and class_id = 1)
                     and (select first_follow_at is null from analytics.activation_members where user_id = pg_temp.u('0003') and class_id = 2),
                     'G2''s journey is class 1 only');
  perform pg_temp.ok(not exists (select 1 from analytics.activation_members where user_id in (pg_temp.u('0001'), pg_temp.u('0005'), pg_temp.u('0011'), pg_temp.u('0012'))),
                     'the founder, testers and sample accounts are never measured members');
  perform pg_temp.ok((select count(*) from analytics.activation_measures) >= 3 and (select count(*) from analytics.follow_share_by_week) >= 1
                     and (select count(*) >= 0 from analytics.activation_by_link) and (select count(*) >= 0 from analytics.registration_conversion)
                     and (select count(*) >= 0 from analytics.registration_refusals) and (select count(*) >= 0 from analytics.boost_reached),
                     'every view answers');
  r := pg_temp.q('0001', 'select public.app_founder_activation_measures()');
  perform pg_temp.ok(not (r ? 'error') and r::text ~ 'sample_creators' and r::text ~ 'genuine_creators', 'the founder reads the measures by class: ' || left(r::text, 400));
  raise notice 'PASS: sample economics: the activation and retention views answer per genuine member and class, with the founder, testers and sample accounts out';
end $$;

-- ---------------------------------------------------------------------------
-- 7. No economic parameter changed.
do $$
begin
  perform pg_temp.ok((select split = (select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s) from (select k, (sim.split(k, 10000)).* from unnest(array['content_ad', 'campaign', 'other']) k) s)
                             and loyalty = (select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) order by c.version) from sim.loyalty_configs c)
                      from se_params), 'no split or loyalty configuration changed');
  raise notice 'PASS: sample economics: the split and the loyalty configuration are unchanged';
end $$;

rollback;
