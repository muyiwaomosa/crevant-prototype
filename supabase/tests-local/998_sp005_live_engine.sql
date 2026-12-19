-- TEST ONLY (throwaway databases). SP-PRODUCT-005I (20270129300000): the live Connection Points engine extension,
-- behind live_points. One transaction, rolled back at the end. Qualified views are written straight into
-- sim.reading_qualifications with a server time in the past (as 580 does); the engine's trigger awards them.
--
-- Proves:
--   A. switch off: loyalty-eb2-a exactly as before: 4 CP per qualified view, Boost +4 and Boost Plus +10 with the
--      first view of the week, nothing for the creator or a reaction author, no creator side recorded;
--   B. switch on: relationship progression 4, 6, 8, 10, 15 by active weeks (1, 2, 4, 8, 12), grace and gradual decay,
--      the pair's earlier awards (relationship history) counted, no Boost or Boost Plus, every row carrying its source
--      (view, creator_share, reaction_share); the creator earns creator_share of the viewer's points;
--   C. the reaction attribution table: original active 50/50; voluntarily deleted 0/100; account deleted 0/100;
--      removed by moderation the original's half withheld (recorded, paid to nobody) and the author's half paid;
--      restored 50/50 again for later awards while the earlier award never changes; the original creator viewing a
--      take on their own post never earns the original's half;
--   D. referral: exactly 10 CP once per joiner; no separate recognition; no milestone; the shadow ledger untouched;
--   E. zero CP: likes, saves, reposts, comments, opens, a brief (scroll past) reading session, and any direct legacy
--      issuance other than referrals; duplicates: a replay records nothing new, an exact duplicate of the content is
--      already counted;
--   F. fraud: an open review signal still holds the award and its creator side; a confirmed finding still earns
--      nothing; the view ring holds the award for the founder (never released on its due date by itself), the
--      founder's release confirms the creator side with it; the ring is not checked with the switch off;
--   G. founder and sample accounts: classed in the record and the report, no exemption (the founder earns by the same
--      rules; the sample guard writes no entry for a sample creator); configuration founder only, recorded; the
--      qualification threshold 2,500 provisional; reconciliation and the one balance hold; members cannot read the
--      new tables or call the new functions.
--
--   00000a99 + 0001 founder; 0002..0019 members (viewers, creators, originals, reaction authors, ring, referral); 0020 a
--   Splitpost-managed sample creator (no membership, as sample creators are)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000a99' || n)::uuid $$;
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated;
grant execute on function pg_temp.u(text) to authenticated;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: sp005 live engine: %', what; end if;
end $$;

create temp table le_t0 as
select sim.loyalty_period_start(c.period_anchor, 7, now()) - interval '40 weeks' as t0
from sim.loyalty_configs c where c.version = 'loyalty-eb2-a';
create function pg_temp.at(w numeric) returns timestamptz language sql stable as $$ select t0 + make_interval(secs => w * 7 * 86400) from le_t0 $$;
create function pg_temp.join_clique(fan text, creator text, w numeric) returns void language sql as $$
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(w) - interval '1 hour')
  on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u(fan), pg_temp.u(creator), pg_temp.at(w)) $$;
create function pg_temp.post(creator text, w numeric, body text default null) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at) values (pg_temp.u(creator), coalesce(body, 'Live ' || gen_random_uuid()::text), pg_temp.at(w)) returning id $$;
-- A reaction post by `author` on `original` at week w.
create function pg_temp.take(author text, original uuid, w numeric) returns uuid language plpgsql as $$
declare p uuid;
begin
  p := pg_temp.post(author, w);
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id, created_at)
  select p, pg_temp.u(author), o.id, o.author_id, pg_temp.at(w) from social.posts o where o.id = original;
  return p;
end $$;
-- A server-confirmed qualified view at week w (the engine's trigger awards it); the award row.
create function pg_temp.view(m text, post uuid, w numeric) returns sim.loyalty_awards language plpgsql as $$
declare a sim.loyalty_awards;
begin
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select pg_temp.u(m), s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v3', 4000, 4000, pg_temp.at(w)
  from social.posts s where s.id = post;
  select * into a from sim.loyalty_awards x where x.member_id = pg_temp.u(m) and x.post_id = post;
  return a;
end $$;
-- A post by creator at week w, viewed by m an hour later.
create function pg_temp.pv(m text, creator text, w numeric) returns sim.loyalty_awards language sql as $$
  select pg_temp.view(m, pg_temp.post(creator, w), w + 1.0 / 168) $$;
-- Points of an award's ledger rows by component (issuance rows only), and for whom.
create function pg_temp.rows(aw bigint) returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(l.component || ':' || right(l.member_id::text, 4), l.points), '{}'::jsonb)
  from sim.loyalty_ledger l where l.award_id = aw and l.reverses is null $$;
create function pg_temp.sw(on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = 'live_points' $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(g::text, 4, '0')), 'le-' || g || '@example.test', now() - interval '400 days', '{}', now() - interval '400 days'
from generate_series(1, 20) g;
reset role;
update public.profiles p set username = 'le_' || right(p.id::text, 4), display_name = 'Live ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-00000a99%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.set_external_access('le-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'le-test');
select ops.grant_member_access(pg_temp.u(lpad(g::text, 4, '0')), 'fan', 'le-test') from generate_series(2, 19) g;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(g::text, 4, '0')), 'adult-v1', 'test' from generate_series(1, 20) g on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'le test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'le test: none required');
update sim.reward_settings set paused = false where id;
-- The live engine as on Staging: clique_loyalty on (the handover is recorded), loyalty-eb2-a in force, reading-v3.
update ops.feature_switches set enabled = true where feature = 'clique_loyalty';
select ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'le test: the approved EB2 copy in force');
-- 20270130000000 makes the revised engine the default under live_points; this test proves 20270129300000's weekly engine,
-- kept selectable as engine = 'weekly_superseded' (the revised engine is proved by 9996_sp005_revised_engine.sql).
select ops.set_loyalty_cp_settings('founder', 'le test: the superseded weekly engine', '{"engine": "weekly_superseded"}')
where to_regprocedure('ops.set_loyalty_cp_settings(text, text, jsonb)') is not null;
create temp table le_before as select (select count(*) from sim.shadow_ledger) as shadow;

\o
-- ---------------------------------------------------------------------------
-- The migration: the switch off, the configuration's defaults, nothing recorded, nothing member reachable.
do $$
declare s sim.loyalty_live_settings := sim.loyalty_live_settings_current(); r jsonb;
begin
  perform pg_temp.ok(not ops.feature_on('live_points'), 'live_points is created off');
  perform pg_temp.ok(s.level_points = array[4, 6, 8, 10, 15] and s.level_start_weeks = array[1, 2, 4, 8, 12]
                     and s.level_names = array['New', 'Growing', 'Regular', 'Loyal', 'Champion'] and s.grace_weeks = 2
                     and s.creator_share = 1.000 and s.qualification_threshold = 2500 and s.threshold_provisional and s.version = 1,
                     'the defaults: ' || to_jsonb(s)::text);
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_live_shares) and not exists (select 1 from sim.loyalty_live_setting_events),
                     'nothing is recorded by the migration');
  foreach r in array array[
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_live_settings'),
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_live_shares'),
      pg_temp.call('0002', 'select to_jsonb(count(*)) from sim.loyalty_live_setting_events'),
      pg_temp.call('0002', 'select ops.set_loyalty_live_settings(''founder'', ''member try'', ''{"creator_share": 0.1}'')'),
      pg_temp.call('0001', 'select ops.set_loyalty_live_settings(''founder'', ''founder app try'', ''{"creator_share": 0.1}'')'),
      pg_temp.call('0002', 'select sim.loyalty_live_sources(pg_temp.u(''0002''))'),
      pg_temp.call('0002', 'select sim.loyalty_live_report(28)')] loop
    perform pg_temp.ok(r ? 'error', 'a member reached a live engine table or function: ' || r::text);
  end loop;
  perform pg_temp.ok((select creator_share from sim.loyalty_live_settings) = 1.000, 'no member changed the creator share');
  raise notice 'PASS: sp005 live engine: live_points off; defaults 4/6/8/10/15 at 1/2/4/8/12 weeks, grace 2, creator share 1.000, threshold 2,500 provisional; nothing recorded; members (the founder''s app session included) reach no new table or function';
end $$;

-- ---------------------------------------------------------------------------
-- A. Switch off: loyalty-eb2-a exactly as before.
\o /dev/null
select pg_temp.join_clique('0002', '0003', -0.1);
\o
do $$
declare a sim.loyalty_awards; b sim.loyalty_awards; w integer; res text := '';
begin
  -- Week 0: two posts, both enjoyed: base 4 each, no bonus (building); the week is credited.
  a := pg_temp.pv('0002', '0003', 0.1);
  b := pg_temp.pv('0002', '0003', 0.3);
  perform pg_temp.ok((a.base_points, a.bonus_points, b.base_points, b.bonus_points) = (4, 0, 4, 0), format('week 0: %s %s', to_jsonb(a), to_jsonb(b)));
  -- Weeks 1 to 4: the first view of each week carries the weekly Boost (+4), Boost Plus (+10) from four credited weeks.
  for w in 1..4 loop
    a := pg_temp.pv('0002', '0003', w + 0.1);
    b := pg_temp.pv('0002', '0003', w + 0.3);
    res := res || format('%s:%s+%s/%s+%s ', w, a.base_points, a.bonus_points, b.base_points, b.bonus_points);
  end loop;
  perform pg_temp.ok(res = '1:4+4/4+0 2:4+4/4+0 3:4+4/4+0 4:4+10/4+0 ', 'EB2 Boost and Boost Plus: ' || res);
  -- The creator earns nothing and nothing of the creator side is recorded; every row is the viewer's own (view).
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_ledger where member_id = pg_temp.u('0003')), 'switch off: the creator earned');
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_live_shares), 'switch off: a creator side was recorded');
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_ledger l join sim.loyalty_awards x on x.id = l.award_id
                                 where x.member_id = pg_temp.u('0002') and (l.earning_source <> 'view' or l.component not in ('base', 'bonus'))),
                     'switch off: a row other than the viewer''s own view');
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_awards where member_id = pg_temp.u('0002') and detail ? 'live_points'),
                     'switch off: an award carries live_points detail');
  raise notice 'PASS: sp005 live engine: A switch off: loyalty-eb2-a exactly as before (4 per view, Boost +4 and Boost Plus +10 with the first view of the week), the creator earns nothing, no creator side, every row the viewer''s own view';
end $$;

-- ---------------------------------------------------------------------------
-- B. Switch on: progression, relationship history, no Boost, the creator side, sources.
\o /dev/null
select pg_temp.join_clique('0004', '0005', -0.1);
select pg_temp.join_clique('0006', '0007', -0.1);
\o
do $$
declare a sim.loyalty_awards; w integer; res text := ''; bal_before bigint; bal_after bigint; v_rows jsonb;
begin
  -- 0004 and 0005: four weeks of history before the switch (EB2: 4 base, Boosts).
  for w in 0..3 loop
    perform pg_temp.pv('0004', '0005', w + 0.1);
    perform pg_temp.pv('0004', '0005', w + 0.3);
  end loop;
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_ledger where member_id = pg_temp.u('0005')), 'history: the creator earned before the switch');
  perform pg_temp.sw(true);
  -- Week 4 is the pair's fifth active week: Regular, 8 per view (history recognised), no bonus; the creator earns 8.
  bal_before := (pg_temp.call('0005', 'select public.app_points_balance()') ->> 'balance')::bigint;
  a := pg_temp.pv('0004', '0005', 4.1);
  v_rows := pg_temp.rows(a.id);
  perform pg_temp.ok(a.base_points = 8 and a.bonus_points = 0 and a.outcome = 'issued' and a.detail #>> '{live_points,level_name}' = 'Regular'
                     and v_rows = jsonb_build_object('base:0004', 8, 'creator_share:0005', 8),
                     format('relationship history: %s %s', to_jsonb(a), v_rows));
  bal_after := (pg_temp.call('0005', 'select public.app_points_balance()') ->> 'balance')::bigint;
  perform pg_temp.ok(bal_after = bal_before + 8, format('the creator''s one balance counts the creator share: %s then %s', bal_before, bal_after));
  perform pg_temp.ok((select array_agg(l.earning_source order by l.id) from sim.loyalty_ledger l where l.award_id = a.id) = array['view', 'creator_share'],
                     'each row carries its source');
  -- 0006 and 0007: a new relationship under the switch, one week at a time (two views a week).
  for w in 0..11 loop
    a := pg_temp.pv('0006', '0007', w + 0.1);
    res := res || a.base_points || ',';
    a := pg_temp.pv('0006', '0007', w + 0.3);
    res := res || a.base_points || '+' || a.bonus_points || ' ';
  end loop;
  perform pg_temp.ok(res = '4,4+0 6,6+0 6,6+0 8,8+0 8,8+0 8,8+0 8,8+0 10,10+0 10,10+0 10,10+0 10,10+0 15,15+0 ', 'progression: ' || res);
  -- Within grace (two missed weeks) the level holds; beyond it (four missed) it drops two levels, never a reset.
  a := pg_temp.pv('0006', '0007', 14.1);
  perform pg_temp.ok(a.base_points = 15, 'two missed weeks within grace keep Champion: ' || a.base_points);
  a := pg_temp.pv('0006', '0007', 19.1);
  perform pg_temp.ok(a.base_points = 8 and a.detail #>> '{live_points,level_name}' = 'Regular', 'four missed weeks drop two levels: ' || to_jsonb(a)::text);
  -- No Boost or Boost Plus while the switch is on, and every creator side equals the viewer's points (creator_share 1).
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_awards x join sim.loyalty_live_shares s on s.award_id = x.id where x.bonus_points > 0),
                     'a bonus was awarded with the switch on');
  perform pg_temp.ok(not exists (select 1 from sim.loyalty_live_shares s where s.creator_side <> s.view_points or s.creator_points <> s.view_points),
                     'a creator side is not the viewer''s points');
  perform pg_temp.ok((select sum(points) from sim.loyalty_ledger where member_id = pg_temp.u('0007'))
                     = (select sum(base_points) from sim.loyalty_awards where member_id = pg_temp.u('0006')), 'the creator''s points are the viewer''s');
  raise notice 'PASS: sp005 live engine: B switch on: 4/6/8/10/15 by active weeks with grace and gradual decay; earlier Clique awards count as relationship history (fifth week: Regular, 8); no Boost or Boost Plus; the creator earns the viewer''s points (creator_share 1.000) in the one balance; rows carry view and creator_share';
end $$;

-- ---------------------------------------------------------------------------
-- C. Reaction attribution (future awards only).
-- 0008 viewer and 0009 second viewer (Clique: 0010, the reaction author); 0011 the original creator; 0012 an
-- original creator whose account is deleted.
\o /dev/null
select pg_temp.join_clique('0008', '0010', -0.1);
select pg_temp.join_clique('0009', '0010', -0.1);
select pg_temp.join_clique('0011', '0010', -0.1);
\o
create temp table le_takes (k text primary key, original uuid, take uuid);
insert into le_takes select 'o' || g, pg_temp.post('0011', 20 + g * 0.01), null from generate_series(1, 6) g;
insert into le_takes values ('gone', pg_temp.post('0012', 20.05), null);
update le_takes set take = pg_temp.take('0010', original, 20.2) where k <> 'o6';
update le_takes set take = pg_temp.take('0010', original, 20.3) where k = 'o6';
do $$
declare a sim.loyalty_awards; s sim.loyalty_live_shares; first_s sim.loyalty_live_shares; first_rows jsonb;
begin
  -- Original active: 4 to the viewer; 2 to the reaction author (reaction_share) and 2 to the original creator.
  a := pg_temp.view('0008', (select take from le_takes where k = 'o1'), 20.4);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(a.base_points = 4 and s.attribution = 'reaction_active' and (s.creator_points, s.original_points, s.withheld_points) = (2, 2, 0)
                     and pg_temp.rows(a.id) = jsonb_build_object('base:0008', 4, 'reaction_share:0010', 2, 'creator_share:0011', 2),
                     format('original active, 50/50: %s %s', to_jsonb(s), pg_temp.rows(a.id)));
  -- Original voluntarily deleted: 0 / 100.
  update social.posts set deleted_at = pg_temp.at(20.35) where id = (select original from le_takes where k = 'o2');
  a := pg_temp.view('0008', (select take from le_takes where k = 'o2'), 20.4);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(s.attribution = 'original_deleted' and (s.creator_points, s.original_points, s.withheld_points) = (4, 0, 0)
                     and pg_temp.rows(a.id) = jsonb_build_object('base:0008', 4, 'reaction_share:0010', 4),
                     format('original deleted, 0/100: %s %s', to_jsonb(s), pg_temp.rows(a.id)));
  -- Removed by moderation: the original's 2 withheld (recorded, paid to nobody), the reaction author's 2 paid.
  update social.posts set hidden_at = pg_temp.at(20.35), deleted_at = pg_temp.at(20.35) where id = (select original from le_takes where k = 'o3');
  a := pg_temp.view('0008', (select take from le_takes where k = 'o3'), 20.4);
  select * into first_s from sim.loyalty_live_shares where award_id = a.id;
  first_rows := pg_temp.rows(a.id);
  perform pg_temp.ok(first_s.attribution = 'original_removed_by_moderation' and first_s.withheld_reason = 'original_removed_by_moderation'
                     and (first_s.creator_points, first_s.original_points, first_s.withheld_points) = (2, 0, 2)
                     and first_rows = jsonb_build_object('base:0008', 4, 'reaction_share:0010', 2),
                     format('removed by moderation, 50 withheld: %s %s', to_jsonb(first_s), first_rows));
  -- The moderation removal reversed: later awards are 50/50 again; the earlier award never changes.
  update social.posts set hidden_at = null, deleted_at = null where id = (select original from le_takes where k = 'o3');
  a := pg_temp.view('0009', (select take from le_takes where k = 'o3'), 20.5);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(s.attribution = 'reaction_active' and (s.creator_points, s.original_points, s.withheld_points) = (2, 2, 0),
                     format('restored, 50/50 again: %s', to_jsonb(s)));
  perform pg_temp.ok((select to_jsonb(x) from sim.loyalty_live_shares x where x.award_id = first_s.award_id) = to_jsonb(first_s)
                     and pg_temp.rows(first_s.award_id) = first_rows, 'the earlier award changed after the restore');
  -- The original creator's account deleted: the take is then the author's own post: 0 / 100.
  delete from auth.users where id = pg_temp.u('0012');
  a := pg_temp.view('0008', (select take from le_takes where k = 'gone'), 20.4);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(a.outcome = 'issued' and (s.creator_points, s.original_points, s.withheld_points) = (4, 0, 0) and s.original_creator_id is null
                     and pg_temp.rows(a.id) ->> 'base:0008' = '4' and (pg_temp.rows(a.id) - 'base:0008') in (jsonb_build_object('creator_share:0010', 4), jsonb_build_object('reaction_share:0010', 4)),
                     format('original account deleted, 0/100: %s %s', to_jsonb(s), pg_temp.rows(a.id)));
  -- The original creator viewing a take on their own post: never the original's half (withheld), the author's half paid.
  a := pg_temp.view('0011', (select take from le_takes where k = 'o6'), 20.4);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(s.attribution = 'viewer_is_original_creator' and (s.creator_points, s.original_points, s.withheld_points) = (2, 0, 2)
                     and pg_temp.rows(a.id) = jsonb_build_object('base:0011', 4, 'reaction_share:0010', 2),
                     format('the original creator viewing a take on their post: %s %s', to_jsonb(s), pg_temp.rows(a.id)));
  -- A 15 CP view splits 7 to the original creator and 8 to the author (the original gets the floor of the half).
  perform pg_temp.ok(sim.loyalty_live_attribution(sim.loyalty_live_settings_current(), pg_temp.u('0009'), pg_temp.u('0010'),
                                                  (select take from le_takes where k = 'o4'), 15)
                     @> '{"attribution": "reaction_active", "creator_side": 15, "original_points": 7, "creator_points": 8, "withheld_points": 0}',
                     'an odd creator side');
  raise notice 'PASS: sp005 live engine: C reactions: original active 50/50; voluntarily deleted 0/100; account deleted 0/100; removed by moderation the original''s 50 withheld (recorded, paid to nobody) and the author''s 50 paid; restored 50/50 for later awards with the earlier award unchanged; the original creator never earns the original''s half from their own view; an odd side gives the author the extra point';
end $$;

-- ---------------------------------------------------------------------------
-- D. Referral: exactly 10 CP once per joiner, no recognition, no milestone.
\o /dev/null
insert into ops.registrations (user_id, kind, referrer_id, creator_id, cohort, account_created_at)
values (pg_temp.u('0014'), 'referral', pg_temp.u('0013'), pg_temp.u('0003'), 'fan', now());
insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u('0014'), pg_temp.u('0003'), 'followed');
insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.u('0014'), pg_temp.u('0013'), 'followed');
\o
do $$
declare r sim.points_ledger;
begin
  select * into r from sim.points_ledger where source_key = 'referral:' || pg_temp.u('0014');
  perform pg_temp.ok(r.action = 'qualified_referral' and r.points = 10 and r.member_id = pg_temp.u('0013'), 'the referral: ' || to_jsonb(r)::text);
  perform pg_temp.ok((select count(*) from sim.points_ledger where member_id = pg_temp.u('0013') and reverses is null) = 1,
                     'a second follow or anything else awarded the referrer more');
  -- A referral is written at exactly 10 whatever the rule offers, and a separate recognition is never written.
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  select pg_temp.u('0013'), 'own_audience_referral', 20, false, 'recognized', r.rule_version, 'referral:' || pg_temp.u('0015'), null, null, false, true;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  select pg_temp.u('0013'), 'qualified_referral_recognition', 10, true, 'recognized', r.rule_version, 'referral-recognition:' || r.id, null, null, false, true;
  perform pg_temp.ok((select points from sim.points_ledger where source_key = 'referral:' || pg_temp.u('0015')) = 10, 'a referral was not written at 10');
  perform pg_temp.ok(not exists (select 1 from sim.points_ledger where source_key = 'referral-recognition:' || r.id), 'a referral recognition was written');
  -- No milestone anywhere in the live engine, and the shadow simulation's record is untouched.
  perform pg_temp.ok(not exists (select 1 from sim.points_ledger where member_id = pg_temp.u('0013') and (source_key ~* 'milestone' or points in (20, 30, 50, 100, 200, 300, 500))),
                     'a milestone was awarded live');
  perform pg_temp.ok((select count(*) from sim.shadow_ledger) = (select shadow from le_before), 'the shadow ledger changed');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname in ('sim', 'public', 'ops') and (p.proname like 'loyalty\_%' or p.proname in ('award', 'award_core', 'referral_award', 'capture'))
                                   and p.prosrc ~* 'milestone'), 'a live award function knows a milestone');
  perform pg_temp.ok((sim.loyalty_live_sources(pg_temp.u('0013')) #>> '{confirmed,referral}')::int = 10, 'the referral is the source referral: ' || sim.loyalty_live_sources(pg_temp.u('0013'))::text);
  raise notice 'PASS: sp005 live engine: D referral: exactly 10 CP once per joiner (a second follow adds nothing, any rule value is written as 10), no separate recognition, no milestone, the shadow ledger untouched';
end $$;

-- ---------------------------------------------------------------------------
-- E. Zero CP for non-earning actions, and duplicates.
\o /dev/null
select pg_temp.join_clique('0016', '0010', -0.1);
\o
do $$
declare p uuid := pg_temp.post('0010', 30.1, 'The same words, posted twice'); p2 uuid; n_l bigint; n_p bigint; a sim.loyalty_awards; r jsonb;
begin
  n_l := (select count(*) from sim.loyalty_ledger); n_p := (select count(*) from sim.points_ledger);
  insert into social.likes (user_id, post_id, created_at) values (pg_temp.u('0016'), p, pg_temp.at(30.2));
  insert into social.saves (member_id, post_id) values (pg_temp.u('0016'), p);
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0016'), p);
  insert into social.comments (post_id, author_id, body) values (p, pg_temp.u('0016'), 'A thoughtful comment about this post, with several words in it.');
  insert into social.post_opens (viewer_id, post_id) values (pg_temp.u('0016'), p);
  -- Scrolling past: a reading session that never qualified (0.8 s on screen).
  insert into sim.reading_sessions (member_id, post_id, client_request_id, format, rule_version, required_ms, started_at, last_report_at,
                                    reports, visible_ms, covered, outcome, finished_at)
  values (pg_temp.u('0016'), p, gen_random_uuid(), 'text', 'reading-v3', 4000, pg_temp.at(30.2), pg_temp.at(30.2) + interval '1 second',
          1, 800, '[[0, 800]]', 'not_qualified', pg_temp.at(30.2) + interval '1 second');
  r := pg_temp.call('0016', format('select public.app_loyalty_award(%L)', p));
  perform pg_temp.ok(r ->> 'reason' = 'not_qualified' and not (r ->> 'recorded')::boolean, 'an unqualified view was answered: ' || r::text);
  -- A direct legacy issuance of anything but a referral or feedback recognition is not written while the switch is on.
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  select pg_temp.u('0016'), x, 1, false, 'recognized', (select rule_version from sim.reward_settings where id), 'le-' || x || ':' || p, pg_temp.u('0010'), p, false, true
  from unnest(array['like', 'save', 'repost', 'meaningful_comment', 'external_share', 'post_open', 'video_completion', 'original_post', 'follow', 'clique']) x;
  perform pg_temp.ok((select count(*) from sim.loyalty_ledger) = n_l and (select count(*) from sim.points_ledger) = n_p
                     and not exists (select 1 from sim.loyalty_awards where member_id = pg_temp.u('0016')),
                     'a like, save, repost, comment, open, scroll past or legacy action earned');
  -- Duplicates: the qualified view earns once; a replay records nothing; an exact duplicate of the content is already counted.
  a := pg_temp.view('0016', p, 30.3);
  n_l := (select count(*) from sim.loyalty_ledger);
  r := pg_temp.call('0016', format('select public.app_loyalty_award(%L)', p));
  perform pg_temp.ok(a.outcome = 'issued' and (r ->> 'replayed')::boolean and (select count(*) from sim.loyalty_ledger) = n_l, 'a replay: ' || r::text);
  p2 := pg_temp.post('0010', 30.4, 'The same words, posted twice');
  a := pg_temp.view('0016', p2, 30.5);
  r := pg_temp.call('0016', format('select public.app_loyalty_award(%L)', p2));
  perform pg_temp.ok(a.id is null and r ->> 'reason' = 'already_counted' and (select count(*) from sim.loyalty_ledger) = n_l,
                     'an exact duplicate earned: ' || r::text);
  -- Own post: never.
  r := pg_temp.call('0010', format('select public.app_loyalty_award(%L)', p));
  perform pg_temp.ok(r ->> 'reason' in ('own_post', 'not_qualified') and (select count(*) from sim.loyalty_ledger) = n_l, 'an own post: ' || r::text);
  raise notice 'PASS: sp005 live engine: E with the switch on likes, saves, reposts, comments, opens, scrolling past and any legacy action earn 0 CP; a qualified view earns once (a replay records nothing, an exact duplicate is already counted, an own post never)';
end $$;

-- ---------------------------------------------------------------------------
-- F. Fraud: existing holds and findings still apply; the view ring.
\o /dev/null
select pg_temp.join_clique('0017', '0018', -0.1);
select pg_temp.join_clique('0018', '0017', -0.1);
select pg_temp.join_clique('0019', '0010', -0.1);
\o
do $$
declare a sim.loyalty_awards; sig bigint; i integer; r jsonb; v_rows jsonb;
begin
  -- An open review signal on the viewer: the award and its creator side are held together.
  sig := sim.loyalty_raise_signal('automation', pg_temp.u('0019'), null, null, '{}'::jsonb, 'le_test');
  a := pg_temp.pv('0019', '0010', 31.1);
  perform pg_temp.ok(a.outcome = 'pending_review' and (select bool_and(status = 'pending_review') from sim.loyalty_ledger where award_id = a.id)
                     and pg_temp.rows(a.id) ? 'creator_share:0010', 'an open signal: ' || pg_temp.rows(a.id)::text);
  -- Confirmed: nothing at all, no creator side.
  insert into sim.loyalty_signal_resolutions (signal_id, outcome, reason, resolved_by) values (sig, 'confirmed', 'le test finding', 'le-test');
  a := pg_temp.pv('0019', '0010', 31.2);
  perform pg_temp.ok(a.outcome = 'not_awarded' and a.reason = 'integrity_confirmed' and pg_temp.rows(a.id) = '{}'::jsonb
                     and not exists (select 1 from sim.loyalty_live_shares where award_id = a.id), 'a confirmed finding earned');
  -- The ring: 0018 views 0017 three times, then 0017 views 0018: the sixth view in 14 days, all to one creator who
  -- views back, is held for the founder.
  for i in 1..3 loop
    a := pg_temp.pv('0018', '0017', 32 + i * 0.1);
    perform pg_temp.ok(a.outcome = 'issued', 'a view before any ring was held');
  end loop;
  for i in 1..5 loop
    a := pg_temp.pv('0017', '0018', 32.4 + i * 0.05);
    perform pg_temp.ok(a.outcome = 'issued', format('view %s of 0017 was held before the ring threshold: %s', i, a.hold_reasons));
  end loop;
  a := pg_temp.pv('0017', '0018', 32.8);
  v_rows := pg_temp.rows(a.id);
  perform pg_temp.ok(a.outcome = 'pending_review' and 'view_ring' = any (a.hold_reasons) and a.integrity_class = 'suspicious'
                     and a.integrity #>> '{ring,kind}' = 'reciprocal' and (a.integrity #>> '{ring,views}')::int = 6
                     and (select ring is not null from sim.loyalty_live_shares where award_id = a.id)
                     and (select bool_and(status = 'pending_review') from sim.loyalty_ledger where award_id = a.id) and v_rows ? 'creator_share:0018',
                     format('the ring was not held: %s %s', to_jsonb(a), v_rows));
  -- Never released by its due date: only the founder decides.
  alter table sim.loyalty_awards disable trigger loyalty_awards_append_only;
  update sim.loyalty_awards set review_due_at = now() - interval '1 second' where id = a.id;
  alter table sim.loyalty_awards enable trigger loyalty_awards_append_only;
  perform sim.loyalty_expire_holds(null);
  perform pg_temp.ok(sim.loyalty_award_state(a.id) = 'pending_review', 'a ring hold was released by its due date');
  r := pg_temp.call('0001', format('select public.app_founder_loyalty_resolve_hold(%s, ''release'', ''le test: reviewed, a real friendship'')', a.id));
  perform pg_temp.ok(not (r ? 'error') and sim.loyalty_award_state(a.id) = 'issued'
                     and (select count(*) from sim.loyalty_ledger where award_id = a.id and status = 'approved') = 2,
                     'the founder''s release did not confirm the award and its creator side: ' || r::text);
  -- With the switch off the ring is not checked (exactly as before): the next view is issued.
  perform pg_temp.sw(false);
  a := pg_temp.pv('0017', '0018', 32.9);
  perform pg_temp.ok(a.outcome = 'issued' and not ('view_ring' = any (a.hold_reasons)) and a.base_points = 4, 'switch off: the ring was checked');
  perform pg_temp.sw(true);
  raise notice 'PASS: sp005 live engine: F an open review signal holds the award and its creator side; a confirmed finding earns nothing; a view ring (reciprocal, 6 views in 14 days) holds for the founder, is never released by its due date, and the founder''s release confirms both sides; off, no ring check';
end $$;

-- ---------------------------------------------------------------------------
-- G. Founder and sample accounts classed, no exemption; configuration founder only; reconciliation; switch back off.
\o /dev/null
select pg_temp.join_clique('0001', '0010', -0.1);
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) values (pg_temp.u('0020'), 'sample_creator', 'int.food', 'Sample', 'le-test');
select pg_temp.join_clique('0002', '0020', 33);
\o
do $$
declare a sim.loyalty_awards; s sim.loyalty_live_shares; r jsonb; ev bigint;
begin
  -- The founder earns by the same rules and is classed founder.
  a := pg_temp.pv('0001', '0010', 33.1);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(a.outcome = 'issued' and a.base_points = 4 and s.viewer_class = 'founder' and s.creator_class = 'actual',
                     'the founder: ' || to_jsonb(s)::text);
  -- A sample creator: the viewer earns as always; the sample guard writes no entry for the sample account; classed simulated.
  a := pg_temp.pv('0002', '0020', 33.2);
  select * into s from sim.loyalty_live_shares where award_id = a.id;
  perform pg_temp.ok(a.outcome = 'issued' and s.creator_class = 'simulated' and pg_temp.rows(a.id) = jsonb_build_object('base:0002', 4)
                     and not exists (select 1 from sim.loyalty_ledger where member_id = pg_temp.u('0020')), 'a sample creator: ' || to_jsonb(s)::text);
  r := sim.loyalty_live_report(3660);
  perform pg_temp.ok(r #> '{by_viewer_class,founder}' is not null and r #> '{by_creator_class,simulated}' is not null and r #> '{by_viewer_class,actual}' is not null,
                     'the report does not separate founder and sample accounts: ' || r::text);
  -- Configuration: the founder's actor only, recorded, a new version; a delegate or anyone else is refused.
  begin
    perform ops.set_loyalty_live_settings('someone', 'not the founder', '{"creator_share": 0.5}');
    raise exception 'FAIL: sp005 live engine: an unknown actor changed the configuration';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'not_authorized', 'refusal: ' || sqlerrm);
  end;
  perform ops.set_loyalty_delegate('founder', 'le.delegate', 'all', 1, 'le test delegate');
  begin
    perform ops.set_loyalty_live_settings('le.delegate', 'a delegate', '{"creator_share": 0.5}');
    raise exception 'FAIL: sp005 live engine: a delegate changed the configuration';
  exception when others then
    perform pg_temp.ok(sqlerrm = 'not_authorized', 'delegate refusal: ' || sqlerrm);
  end;
  r := ops.set_loyalty_live_settings('founder', 'le test: half the viewer''s points to the creator', '{"creator_share": 0.5}');
  perform pg_temp.ok((r ->> 'version')::int = 2 and (select count(*) from sim.loyalty_live_setting_events) = 1, 'the founder''s change: ' || r::text);
  a := pg_temp.pv('0001', '0010', 33.3);
  perform pg_temp.ok(pg_temp.rows(a.id) = jsonb_build_object('base:0001', 4, 'creator_share:0010', 2), 'creator share 0.5: ' || pg_temp.rows(a.id)::text);
  perform ops.set_loyalty_live_settings('founder', 'le test: back to the default', '{"creator_share": 1.0}');
  -- The one balance and the reconciliation hold with the creator side.
  r := sim.loyalty_reconcile();
  perform pg_temp.ok((r ->> 'ok')::boolean, 'the reconciliation: ' || (r -> 'failures')::text);
  perform pg_temp.ok((select (pg_temp.call('0010', 'select public.app_points_balance()') ->> 'redeemable')::boolean) = false, 'a balance is redeemable');
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(pg_temp.call('0010', 'select public.app_points_activity()')) e
                             where e ->> 'explanation_key' in ('creator_share_points', 'reaction_share_points')), 'Points activity does not explain the creator side');
  -- Switch back off: exactly as before again: EB2's base 4 and, for a pair with many consistent weeks, Boost Plus +10
  -- with the first view of the week (the qualified views of the live period count as EB2 consistency, as any do);
  -- nothing for the creator, no creator side recorded.
  perform pg_temp.sw(false);
  ev := (select count(*) from sim.loyalty_live_shares);
  a := pg_temp.pv('0006', '0007', 34.1);
  perform pg_temp.ok(a.base_points = 4 and a.bonus_points = 10 and a.boost_status = 'boosted'
                     and pg_temp.rows(a.id) = jsonb_build_object('base:0006', 4, 'bonus:0006', 10) and (select count(*) from sim.loyalty_live_shares) = ev
                     and not (a.detail ? 'live_points'),
                     'switch back off: ' || to_jsonb(a)::text || pg_temp.rows(a.id)::text);
  raise notice 'PASS: sp005 live engine: G the founder earns by the same rules and is classed founder; a sample creator earns nothing (sample guard) and is classed simulated; the report separates them; the configuration is the founder''s actor only (not a delegate), versioned and recorded; reconciliation holds; never redeemable; Points activity explains the creator side; off again, exactly as before';
end $$;

rollback;
