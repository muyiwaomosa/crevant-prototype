-- TEST ONLY (throwaway databases). SP-PRODUCT-005H founder dashboard, at a glance (20270130300000). One transaction,
-- rolled back. Proves:
--   * access, exactly as app_founder_intelligence: app_founder_glance answers the founder only; a genuine member, a
--     tester, a test account and a visitor are refused, whatever the switch; not_available while
--     founder_intelligence is off; only 7, 28, 90 or 365 days; Cache-Control no-store; every helper closed to every
--     client role (the founder included);
--   * genuine members only: founder, tester and test accounts (20..25, testers, with their own posts, likes, Clique,
--     referral and simulated CP) are never counted in a genuine figure, here as in app_founder_intelligence (they stay in
--     its test group);
--   * each figure on seeded data, as the difference from the same overview just before seeding: sign-ups by route,
--     activation within 7 days, active members and retention, creators and supporters, simulated Connection Points with
--     the qualification bands, Cliques (joined, left, by age), referrals (joins, top referrer share, lockstep flags),
--     review alerts and holds, waitlist applications and invitations, and the engine's limits (floor 1,000, creator
--     alert floor 20, read from the configuration);
--   * the verdicts on known figures: every status of growing, healthy, economically sustainable and needs attention,
--     items act before watch and at most three, each naming its section;
--   * no member identity (no uuid, email, username or display name) in the answer, and nothing written by reading it.
--
--   F 01 founder  T 02 tester  genuine: C 03, 04 creators, 05..12 supporters, N 13..16 joined this period, P 17..19
--   joined in the previous period;  test accounts: 20..25 (testers; 20, 21 creators)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99990' || n)::uuid $$;
create function pg_temp.w(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99991' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if m is null then
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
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
  if cond is not true then raise exception 'FAIL: sp005 dashboard glance: %', what; end if;
end $$;
create function pg_temp.ov(m text, days int default 28) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_founder_glance(%s)', days));
$$;
create function pg_temp.n(r jsonb, path text[]) returns numeric language sql immutable as $$ select coalesce((r #>> path)::numeric, 0) $$;
create temp table baseline (r jsonb);
create temp table after_seed (r jsonb);
create function pg_temp.d(path text[]) returns numeric language sql as $$
  select pg_temp.n((select x.r from after_seed x), path) - pg_temp.n((select x.r from baseline x), path);
$$;
create function pg_temp.written() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                   (select count(*) from social.posts), (select count(*) from social.clique_members), (select count(*) from ops.waitlist_review),
                   (select count(*) from ops.invitations), (select count(*) from ops.registrations), (select count(*) from ops.feature_switch_events),
                   (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches));
$$;
create function pg_temp.award(m text, c text, outcome text, at timestamptz, reason text default null) returns bigint language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at, created_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), pg_temp.u(c), at, outcome,
          case outcome when 'pending_review' then 'pending_review' when 'not_awarded' then coalesce(reason, 'not_new_content') end,
          case when outcome = 'not_awarded' then 0 else 1 end, 0, 'loyalty-eb2',
          case when outcome = 'pending_review' then 'suspicious' else 'legitimate_high_volume' end,
          case when outcome = 'pending_review' then now() - interval '1 day' end, at)
  returning id;
$$;
create function pg_temp.led(m text, a bigint, p_component text, p_points numeric, p_status text default 'recognized', at timestamptz default now()) returns void language sql as $$
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, p_component, p_status, p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), at);
$$;
create function pg_temp.post(m text, at timestamptz) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at) values (pg_temp.u(m), 'glance test post', at) returning id;
$$;
create function pg_temp.app(n text, at timestamptz, decision text default 'pending') returns void language sql as $$
  insert into ops.waitlist_review (waitlist_id, email, joined_at, verified_at, consent_version, consented_at, decision, cohort, decided_at)
  values (pg_temp.w(n), 'glance-' || n || '@example.test', at, at, 'notice-2026-12', at, decision,
          case when decision = 'approved' then 'fan' end, case when decision <> 'pending' then at end);
$$;
-- The overview before anything of this test exists (read as the owner).
insert into baseline select sim.loyalty_founder_glance_report(28);

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'glance-' || lpad(n::text, 2, '0') || '@example.test',
       case when n = 16 then null else now() - interval '300 days' end, '{}',
       case when n between 13 and 16 then now() - interval '3 days' when n between 17 and 19 then now() - interval '40 days'
            else now() - interval '300 days' end
from generate_series(1, 25) n;
reset role;
update public.profiles set username = 'glance_user_' || right(id::text, 2), display_name = 'Glance Person ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d99990%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('glance-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:glance', null, null, null, null, 'glance test: none required');
select ops.set_policy_requirements('fan', null, null, null, null, 'glance test: none required');
select ops.set_policy_requirements('tester', null, null, null, null, 'glance test: none required');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'glance-test');
select ops.grant_member_access(pg_temp.u('02'), 'tester', 'glance-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'glance-test') from generate_series(3, 19) n where n <> 16;  -- 16 never confirmed its email
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'tester', 'glance-test') from generate_series(20, 25) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 25) n on conflict do nothing;

-- ===========================================================================
-- 1. Access, the switch and the period: exactly as app_founder_intelligence.
do $$
declare w text; r jsonb; f text;
begin
  perform pg_temp.ok(not ops.feature_on('founder_intelligence'), 'founder_intelligence starts off');
  perform pg_temp.ok(pg_temp.ov('01') ->> 'error' = 'not_available', 'the founder is refused while the switch is off: ' || pg_temp.ov('01')::text);
  foreach w in array array['02', '05', '20'] loop
    perform pg_temp.ok(pg_temp.ov(w) ->> 'error' = 'not_founder', format('account %s is refused while off: %s', w, pg_temp.ov(w)));
  end loop;
  perform pg_temp.ok(pg_temp.ov(null) ->> 'error' ~ 'permission denied', 'a visitor cannot call it: ' || pg_temp.ov(null)::text);
  update ops.feature_switches set enabled = true where feature = 'founder_intelligence';
  foreach w in array array['02', '05', '13', '20'] loop
    perform pg_temp.ok(pg_temp.ov(w) ->> 'error' = 'not_founder', format('account %s (tester, member, new member, test account) gets nothing: %s', w, pg_temp.ov(w)));
    perform pg_temp.ok(pg_temp.q(w, 'select public.app_founder_intelligence(28)') ->> 'error' = 'not_founder', format('account %s still gets no founder intelligence', w));
  end loop;
  perform pg_temp.ok(pg_temp.ov(null) ->> 'error' ~ 'permission denied', 'a visitor cannot call it with the switch on');
  foreach w in array array['0', '1', '30', '366', 'null'] loop
    perform pg_temp.ok(pg_temp.q('01', format('select public.app_founder_glance(%s)', w)) ->> 'error' = 'invalid_request', 'a period of ' || w || ' days is refused');
  end loop;
  perform pg_temp.ok(not (pg_temp.q('01', 'select public.app_founder_glance()') ? 'error'), 'the founder reads the default 28 days: ' || left(pg_temp.q('01', 'select public.app_founder_glance()')::text, 300));
  perform set_config('response.headers', '', true);
  r := pg_temp.ov('01', 7);
  perform pg_temp.ok(not (r ? 'error') and r ->> 'days' = '7', 'the founder reads 7 days: ' || left(r::text, 200));
  perform pg_temp.ok(current_setting('response.headers', true) = '[{"Cache-Control": "no-store"}]', 'the answer is marked no-store');
  perform pg_temp.ok(jsonb_array_length(pg_temp.ov('01', 7) #> '{genuine,acquisition,series}') = 8, '7 days: eight daily buckets, today included');
  perform pg_temp.ok(jsonb_typeof(pg_temp.ov('01', 90) -> 'genuine') = 'object' and jsonb_typeof(pg_temp.ov('01', 365) -> 'genuine') = 'object', '90 and 365 days');
  foreach f in array array['sim.loyalty_founder_glance_report(integer)', 'ops.founder_glance_population(integer, uuid[])', 'ops.founder_glance_waitlist(integer)',
                           'sim.loyalty_founder_limits(integer)', 'sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb)', 'sim.loyalty_founder_award_rows(uuid[], timestamptz)',
                           'sim.loyalty_founder_groups()'] loop
    perform pg_temp.ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                       and not has_function_privilege('service_role', f, 'execute'), f || ' is closed to every client role');
  end loop;
  perform pg_temp.ok(pg_temp.q('01', 'select sim.loyalty_founder_glance_report(28)') ->> 'error' ~ 'permission denied', 'even the founder cannot call the helper directly');
  -- One population only: genuine members.
  r := pg_temp.ov('01');
  perform pg_temp.ok(not (r ? 'review') and not (r ? 'review_data') and jsonb_typeof(r -> 'genuine') = 'object', 'genuine activity only: ' || left(r::text, 200));
end $$;

-- ===========================================================================
-- 2. Seeded activity. Genuine: creators 03, 04; supporters 05..12; new members 13..16 (16 unverified) this period,
--    17..19 in the previous one. Review: 20..25.
do $$
declare
  p3 uuid; p4 uuid; p20 uuid; a bigint; m text;
begin
  -- Posts: 03 and 04 publish this period, 03 also in the previous period; test creator 20 publishes this period.
  p3 := pg_temp.post('03', now() - interval '2 days');
  p4 := pg_temp.post('04', now() - interval '2 days');
  perform pg_temp.post('03', now() - interval '40 days');
  p20 := pg_temp.post('20', now() - interval '2 days');
  -- Supporters 05..10 like this period; 05..09 were active in the previous period too, 11 and 12 only then
  -- (retention: of 05..09, 11, 12 active before, 05..09 came back: 5 of 7).
  insert into social.likes (user_id, post_id, created_at) select pg_temp.u(lpad(n::text, 2, '0')), p3, now() - interval '1 day' from generate_series(5, 10) n;
  insert into social.likes (user_id, post_id, created_at) select pg_temp.u(lpad(n::text, 2, '0')), p4, now() - interval '1 day' from generate_series(5, 7) n;
  insert into social.follows (follower_id, creator_id, followed_at)
  select pg_temp.u(lpad(n::text, 2, '0')), pg_temp.u('03'), now() - interval '40 days' from generate_series(5, 12) n where n <> 10;
  -- A plain view is not an action (and a creator viewing their own post is not supporter activity either).
  insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('03'), p3, now() - interval '1 day', 'visible');
  -- New members: 13 and 14 activate within 7 days (a like, a follow); 15 (who only viewed a post) and 16 do not.
  -- Previous: 17 activates, 18 and 19 do not.
  insert into social.likes (user_id, post_id, created_at) values (pg_temp.u('13'), p3, now() - interval '2 days');
  insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('15'), p3, now() - interval '2 days', 'visible');
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('14'), pg_temp.u('04'), now() - interval '2 days');
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('17'), pg_temp.u('04'), now() - interval '39 days');
  -- Routes: 13, 14 by referral from 05 and 15 by referral from 06 (05 brings two of three: 67%); 16 by invitation.
  insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at, claimed_at)
  values (pg_temp.u('13'), 'referral', pg_temp.u('05'), 'fan', now() - interval '3 days', now() - interval '3 days'),
         (pg_temp.u('14'), 'referral', pg_temp.u('05'), 'fan', now() - interval '3 days', now() - interval '3 days'),
         (pg_temp.u('15'), 'referral', pg_temp.u('06'), 'fan', now() - interval '3 days', now() - interval '3 days'),
         (pg_temp.u('16'), 'invitation', null, 'fan', now() - interval '3 days', now() - interval '3 days');
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  values ('referral_lockstep', pg_temp.u('05'), pg_temp.u('06'), (now() at time zone 'America/Toronto')::date, '{}');
  -- Cliques: 05, 06, 07 join 03's Clique (05 long ago, 06 and 07 this period); 08 joined and left this period.
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('07'), pg_temp.u('04'), now() - interval '40 days') on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u('05'), pg_temp.u('03'), now() - interval '200 days'),
    (pg_temp.u('06'), pg_temp.u('03'), now() - interval '5 days'), (pg_temp.u('07'), pg_temp.u('03'), now() - interval '5 days'),
    (pg_temp.u('08'), pg_temp.u('03'), now() - interval '6 days');
  update social.clique_members set removed_at = now() - interval '2 days', removal_reason = 'removed'
  where fan_id = pg_temp.u('08') and creator_id = pg_temp.u('03');
  -- Simulated Connection Points: 05 earns 1.5 supporter CP on a qualified view of 03 (03 earns 1.5 creator CP), and
  -- an overdue hold; a test pair (21 viewing 20) earns 2 + 2 and is never genuine.
  a := pg_temp.award('05', '03', 'issued', now() - interval '1 day');
  perform pg_temp.led('05', a, 'supporter', 1.5);
  perform pg_temp.led('03', a, 'creator', 1.5);
  a := pg_temp.award('06', '03', 'pending_review', now() - interval '1 day');
  perform pg_temp.led('06', a, 'supporter', 1, 'pending_review');
  insert into sim.loyalty_cp_alerts (kind, day, account_id, creator_id, engagements, threshold, settings_version)
  values ('creator_received', (now() at time zone 'America/Toronto')::date, pg_temp.u('03'), pg_temp.u('03'), 21, 20, 1);
  a := pg_temp.award('21', '20', 'issued', now() - interval '1 day');
  perform pg_temp.led('21', a, 'supporter', 2);
  perform pg_temp.led('20', a, 'creator', 2);
  -- Test account activity: 21..25 like 20's post; 22 joins 20's Clique; 23 was referred by 21.
  insert into social.likes (user_id, post_id, created_at) select pg_temp.u(lpad(n::text, 2, '0')), p20, now() - interval '1 day' from generate_series(21, 25) n;
  insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('22'), pg_temp.u('20'), now() - interval '10 days');
  insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u('22'), pg_temp.u('20'), now() - interval '3 days');
  insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at, claimed_at)
  values (pg_temp.u('23'), 'referral', pg_temp.u('21'), 'fan', now() - interval '300 days', now() - interval '3 days');
  -- Waitlist (the founder's review queue): 01 (pending 20 days, its copy expiring in 3 days), 02 (this period,
  -- pending), 03 (previous period, approved).
  perform pg_temp.app('01', now() - interval '20 days');
  perform pg_temp.app('02', now() - interval '2 days');
  perform pg_temp.app('03', now() - interval '40 days', 'approved');
  update ops.waitlist_review set expires_at = now() + interval '3 days' where waitlist_id = pg_temp.w('01');
  -- Invitations: one sent 10 days ago and unanswered, one accepted.
  insert into ops.invitations (email, source, campaign, expires_at, created_at) values
    ('glance-inv-a@example.test', 'founder_outreach', 'glance', now() + interval '20 days', now() - interval '10 days');
  insert into ops.invitations (email, source, campaign, expires_at, created_at, accepted_user_id, accepted_at) values
    ('glance-inv-b@example.test', 'founder_outreach', 'glance', now() + interval '20 days', now() - interval '5 days', pg_temp.u('16'), now() - interval '3 days');
end $$;

-- ===========================================================================
-- 3. The figures: genuine members only; the test accounts' activity is never counted.
insert into after_seed select sim.loyalty_founder_glance_report(28);

do $$
declare r jsonb := (select x.r from after_seed x); fi jsonb := sim.loyalty_founder_intelligence(28);
begin
  perform pg_temp.ok(pg_temp.n(r, '{genuine,accounts}') = pg_temp.n(fi, '{groups,genuine,accounts}'),
                     'the glance counts exactly app_founder_intelligence''s genuine group');
  perform pg_temp.ok(pg_temp.n(fi, '{groups,test,accounts}') >= 7, 'the tester and the six test accounts stay in the test group: ' || (fi -> 'groups')::text);
  perform pg_temp.ok(pg_temp.d('{genuine,accounts}') = 17, 'seventeen genuine accounts added (03..19): ' || pg_temp.d('{genuine,accounts}'));

  -- Genuine figures (differences from the baseline).
  perform pg_temp.ok(pg_temp.d('{genuine,acquisition,signups_period}') = 4, 'four genuine sign-ups this period: ' || pg_temp.d('{genuine,acquisition,signups_period}'));
  perform pg_temp.ok(pg_temp.d('{genuine,acquisition,signups_previous}') = 3, 'three in the previous period');
  perform pg_temp.ok(pg_temp.d('{genuine,acquisition,verified_period}') = 3, 'three of them verified');
  perform pg_temp.ok(pg_temp.d('{genuine,acquisition,by_route,referral}') = 3 and pg_temp.d('{genuine,acquisition,by_route,invitation}') = 1,
                     'three by referral, one by invitation');
  perform pg_temp.ok(pg_temp.d('{genuine,activation,new_period}') = 4 and pg_temp.d('{genuine,activation,activated_period}') = 2,
                     'two of four new members activated within 7 days (a plain view does not activate)');
  perform pg_temp.ok(pg_temp.d('{genuine,activation,new_previous}') = 3 and pg_temp.d('{genuine,activation,activated_previous}') = 1,
                     'one of three in the previous period');
  perform pg_temp.ok(pg_temp.d('{genuine,activity,active_previous}') = 9, 'nine genuine members active in the previous period (03, 05..09, 11, 12, 17): ' || pg_temp.d('{genuine,activity,active_previous}'));
  perform pg_temp.ok(pg_temp.d('{genuine,activity,retained}') = 6, 'six of them came back (03, 05..09): ' || pg_temp.d('{genuine,activity,retained}'));
  perform pg_temp.ok(pg_temp.d('{genuine,engagement,creators_period}') = 2 and pg_temp.d('{genuine,engagement,creators_previous}') = 1,
                     'two creators this period, one before');
  perform pg_temp.ok(pg_temp.d('{genuine,engagement,supporters_period}') = 8,
                     'eight supporters this period (05..10, 13, 14); plain views (03''s own, 15''s) not counted: ' || pg_temp.d('{genuine,engagement,supporters_period}'));
  perform pg_temp.ok(pg_temp.d('{genuine,engagement,qualified_engagements_period}') = 1, 'one genuine qualified engagement');
  perform pg_temp.ok(pg_temp.d('{genuine,points,issued_period}') = 3 and pg_temp.d('{genuine,points,by_side,supporter}') = 1.5
                     and pg_temp.d('{genuine,points,by_side,creator}') = 1.5, 'three simulated CP, 1.5 a side, fractional kept');
  perform pg_temp.ok(r #>> '{genuine,points,simulated}' = 'true', 'Connection Points are labelled simulated');
  perform pg_temp.ok(pg_temp.d('{genuine,cliques,joined_period}') = 3 and pg_temp.d('{genuine,cliques,left_period}') = 1
                     and pg_temp.d('{genuine,cliques,memberships_now}') = 3, 'three joined, one left, three memberships now');
  perform pg_temp.ok(pg_temp.d('{genuine,cliques,engaged_period}') = 2, 'two memberships with a qualified view this period (05 issued, 06 held)');
  perform pg_temp.ok((select (x ->> 'memberships')::int from jsonb_array_elements(r #> '{genuine,cliques,by_age}') x where x ->> 'from_days' = '180')
                     - (select (x ->> 'memberships')::int from jsonb_array_elements((select b.r from baseline b) #> '{genuine,cliques,by_age}') x where x ->> 'from_days' = '180') = 1,
                     'one membership between 180 and 364 days old');
  perform pg_temp.ok(pg_temp.d('{genuine,referrals,joined_period}') = 3 and pg_temp.d('{genuine,referrals,activated_period}') = 2
                     and pg_temp.d('{genuine,referrals,lockstep_flags_period}') = 1, 'three referral joins, two activated, one lockstep flag');
  perform pg_temp.ok(pg_temp.d('{genuine,signals,overdue_holds}') = 1 and pg_temp.d('{genuine,signals,alerts_period}') = 1,
                     'one overdue hold, one creator alert');
  perform pg_temp.ok(pg_temp.d('{genuine,waitlist,applications,total}') = 3 and pg_temp.d('{genuine,waitlist,applications,period}') = 2
                     and pg_temp.d('{genuine,waitlist,applications,previous}') = 1 and pg_temp.d('{genuine,waitlist,applications,waiting}') = 1,
                     'three genuine applications: two this period, one before, one waiting over 14 days');
  perform pg_temp.ok(pg_temp.d('{genuine,waitlist,applications,expiring_soon}') = 1 and pg_temp.d('{genuine,waitlist,applications,by_decision,pending}') = 2
                     and pg_temp.d('{genuine,waitlist,applications,by_decision,approved}') = 1,
                     'two pending (one expiring within 7 days), one approved');
  perform pg_temp.ok(pg_temp.d('{genuine,waitlist,invitations,sent_period}') = 2 and pg_temp.d('{genuine,waitlist,invitations,accepted_period}') = 1
                     and pg_temp.d('{genuine,waitlist,invitations,waiting}') = 1, 'two genuine invitations, one accepted, one waiting over 7 days');

  -- The engine's limits, from its configuration.
  perform pg_temp.ok(r #>> '{limits,platform_floor}' = (select ceiling_platform_floor::text from sim.loyalty_cp_settings where id)
                     and r #>> '{limits,creator_alert_floor}' = (select review_creator_floor::text from sim.loyalty_cp_settings where id)
                     and r #>> '{limits,scope}' = 'all_accounts', 'the limits come from the revised engine''s configuration: ' || (r -> 'limits')::text);

  -- No identity in the answer.
  perform pg_temp.ok(r::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-' and r::text !~ '@example\.test' and r::text !~ 'glance_user_|Glance Person',
                     'the answer names nobody');
end $$;

-- Reading writes nothing.
create temp table before_read as select pg_temp.written() as w;
do $$
begin
  perform pg_temp.ov('01');
  perform pg_temp.ov('01', 365);
  perform pg_temp.ok(pg_temp.written() = (select w from before_read), 'reading the overview writes nothing');
end $$;

-- ===========================================================================
-- 4. The verdicts on known figures (the pure calculation).
create function pg_temp.g(p jsonb, l jsonb default '{"peak_share": 0.1, "platform_floor": 1000, "creator_alert_floor": 20}', w jsonb default '{}')
returns jsonb language sql as $$ select sim.loyalty_founder_verdicts(p, l, w) $$;
do $$
declare v jsonb; healthy jsonb := '{"activity": {"active_previous": 10, "retained": 5}}';
begin
  -- Growing.
  v := pg_temp.g('{"acquisition": {"signups_period": 12, "signups_previous": 10}}');
  perform pg_temp.ok(v #>> '{growing,status}' = 'on_track' and v #>> '{growing,value}' = '12' and v #>> '{growing,previous}' = '10'
                     and v #>> '{growing,section}' = 'acquisition', 'growing: up is on track: ' || (v -> 'growing')::text);
  v := pg_temp.g('{"acquisition": {"signups_period": 9, "signups_previous": 10}}');
  perform pg_temp.ok(v #>> '{growing,status}' = 'watch', 'growing: down 10% is watch');
  v := pg_temp.g('{"acquisition": {"signups_period": 8, "signups_previous": 10}}');
  perform pg_temp.ok(v #>> '{growing,status}' = 'act' and v #> '{attention,items}' @> '[{"key": "signups_drop", "status": "act", "section": "acquisition"}]',
                     'growing: down 20% is act, and needs attention: ' || v::text);
  v := pg_temp.g('{}');
  perform pg_temp.ok(v #>> '{growing,status}' = 'watch' and v #>> '{healthy,status}' = 'watch' and v #>> '{sustainable,status}' = 'on_track'
                     and v #>> '{attention,status}' = 'on_track' and v #>> '{attention,total}' = '0', 'nothing at all: watch, watch, on track, nothing to attend to');
  -- Healthy.
  v := pg_temp.g('{"activity": {"active_previous": 10, "retained": 4}}');
  perform pg_temp.ok(v #>> '{healthy,status}' = 'on_track' and v #>> '{healthy,value}' = '0.4000', 'healthy: 40% retention is on track: ' || (v -> 'healthy')::text);
  v := pg_temp.g(healthy);
  perform pg_temp.ok(v #>> '{healthy,status}' = 'on_track', 'healthy: 50% retention is on track');
  v := pg_temp.g('{"activity": {"active_previous": 10, "retained": 3}}');
  perform pg_temp.ok(v #>> '{healthy,status}' = 'watch', 'healthy: 30% retention is watch');
  v := pg_temp.g('{"activity": {"active_previous": 10, "retained": 2}}');
  perform pg_temp.ok(v #>> '{healthy,status}' = 'act' and v #> '{attention,items}' @> '[{"key": "retention_low", "section": "active"}]', 'healthy: 20% is act');
  v := pg_temp.g('{"activity": {"active_previous": 4, "retained": 0}}');
  perform pg_temp.ok(v #>> '{healthy,status}' = 'watch' and v #>> '{healthy,reason}' ~ 'Too few', 'healthy: fewer than five is too few to judge');
  v := pg_temp.g(healthy || '{"activation": {"new_period": 10, "activated_period": 2, "new_previous": 10, "activated_previous": 6}}');
  perform pg_temp.ok(v #>> '{healthy,status}' = 'act' and v #> '{attention,items}' @> '[{"key": "activation_drop", "section": "acquisition"}]',
                     'healthy: 20% activation is act, and the drop from 60% needs attention: ' || v::text);
  v := pg_temp.g(healthy || '{"activation": {"new_period": 10, "activated_period": 4}}');
  perform pg_temp.ok(v #>> '{healthy,status}' = 'watch', 'healthy: 40% activation is watch');
  -- Economically sustainable.
  v := pg_temp.g('{"points": {"issued_period": 1.5, "issued_previous": 1}}', '{"peak_share": 1.0}');
  perform pg_temp.ok(v #>> '{sustainable,status}' = 'act' and v #>> '{sustainable,value}' = '1.5'
                     and v #> '{attention,items}' @> '[{"key": "exposure_ceiling", "status": "act", "section": "points"}]', 'sustainable: at the ceiling is act');
  v := pg_temp.g('{"signals": {"ceiling_refusals_period": 1}}');
  perform pg_temp.ok(v #>> '{sustainable,status}' = 'act', 'sustainable: a ceiling refusal is act');
  v := pg_temp.g('{}', '{"peak_share": 0.8}');
  perform pg_temp.ok(v #>> '{sustainable,status}' = 'watch' and v #> '{attention,items}' @> '[{"key": "exposure_near_ceiling", "status": "watch"}]', 'sustainable: 80% is watch');
  v := pg_temp.g('{"signals": {"alerts_by_kind": {"creator_received": 2}}}');
  perform pg_temp.ok(v #>> '{sustainable,status}' = 'watch' and v #> '{attention,items}' @> '[{"key": "creator_alerts"}]', 'sustainable: creator alerts are watch');
  v := pg_temp.g('{"points": {"top10_share": 0.6}}');
  perform pg_temp.ok(v #>> '{sustainable,status}' = 'watch', 'sustainable: top 10% holding 60% is watch');
  v := pg_temp.g('{"points": {"top10_share": 0.59}}', '{"peak_share": 0.79}');
  perform pg_temp.ok(v #>> '{sustainable,status}' = 'on_track', 'sustainable: below every threshold is on track');
  -- Needs attention: act before watch, at most three, each with its section.
  v := pg_temp.g('{"referrals": {"joined_period": 6, "top_referrer_share": 0.5}, "signals": {"open_holds": 2, "cluster_flags_open": 1, "overdue_holds": 0},
                   "acquisition": {"signups_period": 1, "signups_previous": 10}}',
                 '{"peak_share": 0.1}', '{"applications": {"waiting": 3, "waiting_days": 14}, "invitations": {"delivery_failed_period": 1}}');
  perform pg_temp.ok(v #>> '{attention,status}' = 'act' and v #>> '{attention,total}' = '6' and jsonb_array_length(v #> '{attention,items}') = 3,
                     'six items found, three shown: ' || (v -> 'attention')::text);
  perform pg_temp.ok(v #>> '{attention,items,0,key}' = 'signups_drop' and v #>> '{attention,items,1,key}' = 'cluster_flags'
                     and v #>> '{attention,items,2,key}' = 'referral_concentrated', 'act items first, then watch in order found');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(v #> '{attention,items}') x
                                 where x ->> 'section' not in ('acquisition', 'active', 'engagement', 'points', 'cliques', 'signals', 'waitlist')
                                    or coalesce(x ->> 'text', '') = ''), 'every item names its section and says what it is');
  v := pg_temp.g('{"referrals": {"lockstep_flags_period": 1, "escalations_period": 1}, "signals": {"flags_period": 1, "flags_previous": 3}}');
  perform pg_temp.ok(v #> '{attention,items}' @> '[{"key": "referral_suspicious", "status": "act", "section": "signals"}]'
                     and v #>> '{attention,value}' = '2' and v #>> '{attention,previous}' = '3', 'suspicious referrals are act; signals counted with the previous period');
  perform pg_temp.ok(v #>> '{thresholds,retention_act}' = '0.25' and v #>> '{thresholds,platform_floor}' = '1000' and v #>> '{thresholds,creator_alert_floor}' = '20',
                     'the thresholds are returned: ' || (v -> 'thresholds')::text);
end $$;

rollback;
\o
\echo 'PASS: SP-PRODUCT-005H dashboard glance: founder only exactly as app_founder_intelligence (members, testers, test accounts and visitors get nothing); genuine members only, test accounts' activity never counted, as in app_founder_intelligence; acquisition, activation, retention, creators and supporters, simulated CP, Cliques, referrals, signals, waitlist and invitations on seeded data; the engine limits from its configuration; every verdict status; no identity; nothing written'
