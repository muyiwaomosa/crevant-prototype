-- TEST ONLY (throwaway databases). SP-PRODUCT-005D split journey and Champions periods (20270129400000). One
-- transaction, rolled back. Proves, each privacy rule on the very next read with stale totals present and no refresh
-- (docs/sp-product-005/LEADERBOARD-PRIVACY-ASSESSMENT.md S1 to S14, most private defaults):
--   * switches: app_champions_period needs community_champions and champions_periods, points by source and
--     achievements need split_journey (not_available otherwise); visitors can call none; bad periods refused;
--   * the privacy version: nobody is shown while no privacy version is required, or while only 1.4-interim is required and
--     accepted; with 1.5-interim required, a member who accepted only 1.4 is never listed (until they accept);
--   * week, month and all: positions over the visible members only (top 50), exact points, movement = previous minus
--     current position from the stored previous points, null on All-time; rising: places, at least 3, at most 3, only
--     with at least 10 visible members;
--   * opt-out removes a member from every view and shifts no one's movement (the previous ranking is over the same
--     members); opting back in gives null movement and no part in the previous ranking (S7);
--   * blocks both ways, in every view; founder, tester, sample, unattested (18+) and never-opted-in accounts never
--     shown, whatever their totals; a founder, tester or sample caller gets an empty board;
--   * My Clique: the caller and the creators in the caller's own Clique as it was when the week began; never a member
--     who shares a creator, never a creator added this week, never a sample creator; empty below 5 other visible members;
--   * the answer is exactly scope, show_in_champions, me, rows and rising, with no id, username or timestamp; no-store;
--     direct selects of the new table and the helpers refused; account deletion removes the previous totals;
--   * the refresh keeps the previous week's and month's points (points only) only while champions_periods is on, and
--     never for an excluded account;
--   * points by source: each key from the live engine's earning source or the legacy ledger, confirmed points only;
--   * achievements: levels and the provisional threshold from the confirmed running total, relationship levels without
--     a creator's name, firsts; the next level and the threshold ahead;
--   * the Conversations icon count: conversations_unread = the unread comments of the followed conversations, not
--     cleared by opening Notifications (the bell is), cleared by reading the conversation; absent with conversations off.
--
--   F 01 founder  02..13 ranked members  S 14 sample creator  T 15 tester  U 16 unattested  P 17 privacy 1.4 only
--   V 18 the viewer  N 19 never opted in  M 20 points member  21, 22, 23 others
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99900' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 split journey: %', what; end if;
end $$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.raw(m text, scope text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions_period(%L)', scope));
$$;
-- The rows a member sees: [[position, name, points, movement, rising], ...] (or the error).
create function pg_temp.board(m text, scope text default 'week') returns jsonb language plpgsql as $$
declare r jsonb := pg_temp.raw(m, scope);
begin
  if r ? 'error' then return r; end if;
  return coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::bigint, x -> 'movement', x -> 'rising')
                                    order by (x ->> 'position')::int)
                   from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb);
end $$;
create function pg_temp.names(m text, scope text default 'week') returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'display_name' order by (x ->> 'position')::int), '{}') from jsonb_array_elements(pg_temp.raw(m, scope) -> 'rows') x;
$$;
create function pg_temp.rising(m text, scope text default 'week') returns jsonb language sql as $$
  select coalesce((select jsonb_agg(jsonb_build_array(x ->> 'display_name', (x ->> 'gained')::int)) from jsonb_array_elements(pg_temp.raw(m, scope) -> 'rising') x), '[]'::jsonb);
$$;
create function pg_temp.show(m text, on_ boolean) returns void language plpgsql as $$
declare r jsonb := pg_temp.q(m, format('select public.app_champions_set_show(%L::boolean)', on_));
begin
  perform pg_temp.ok(not (r ? 'error'), 'member ' || m || ' sets show ' || on_ || ': ' || r::text);
end $$;
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'sp5d-test', now(), 'in_app');
$$;
-- A loyalty award for a viewer; returns its id.
create function pg_temp.award(m text, pending boolean default false) returns bigint language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), now(), case when pending then 'pending_review' else 'issued' end,
          case when pending then 'pending_review' end, 4, 0, 'loyalty-eb2',
          case when pending then 'suspicious' else 'legitimate_high_volume' end, case when pending then now() + interval '7 days' end)
  returning id;
$$;
create function pg_temp.led(m text, a bigint, p_component text, p_status text, p_points int, at timestamptz default now()) returns bigint language sql as $$
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, p_component, p_status, p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), at)
  returning id;
$$;
create function pg_temp.share(a bigint, viewer text, creator text, lvl int, lvl_name text, view_points int, attribution text,
                              original text, creator_points int, original_points int) returns void language sql as $$
  insert into sim.loyalty_live_shares (award_id, viewer_id, post_id, creator_id, level, level_name, view_points, creator_side, attribution,
                                       original_creator_id, creator_points, original_points, withheld_points, viewer_class, settings_version)
  values (a, pg_temp.u(viewer), gen_random_uuid(), pg_temp.u(creator), lvl, lvl_name, view_points, creator_points + original_points, attribution,
          case when original is not null then pg_temp.u(original) end, creator_points, original_points, 0, 'actual', 1);
$$;
create function pg_temp.pts(m text, p_action text, p_points int, p_status text, p_economy boolean) returns bigint language sql as $$
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u(m), p_action, p_points, p_action = 'qualified_referral', p_status, 'gam2-v1', 'test:' || gen_random_uuid(), p_economy, now())
  returning id;
$$;
-- One transaction has one clock: what came before is set back by hand, so later things are newer.
create function pg_temp.age_all() returns void language sql as $$
  update social.posts set created_at = created_at - interval '1 hour';
  update social.comments set created_at = created_at - interval '1 hour';
  update social.conversation_reads set read_at = read_at - interval '1 hour';
  update social.conversation_prefs set updated_at = updated_at - interval '1 hour';
  update social.activity_seen set seen_at = seen_at - interval '1 hour';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'sp5d-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 23) n;
reset role;
update public.profiles set username = 'sj_' || right(id::text, 2), display_name = 'Champ ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d99900%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp5d-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:sp5d', null, null, null, null, 'sp5d test: none while granting');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp5d-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'sp5d-test') from generate_series(2, 23) n where n <> 15;
select ops.grant_member_access(pg_temp.u('15'), 'tester', 'sp5d-test');
-- Adults, all but U (the local test setup's automatic confirmation, 006, is removed for U).
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 23) n where n <> 16 on conflict do nothing;
delete from ops.age_attestations where user_id = pg_temp.u('16');
-- Everyone accepted the documents and privacy 1.4 (1.5 follows in section 2).
select pg_temp.accept(lpad(n::text, 2, '0'), d, '1.0-interim') from generate_series(1, 23) n, unnest(array['terms', 'standards', 'rewards']) d;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.4-interim') from generate_series(1, 23) n;
-- S, a sample creator.
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) values (pg_temp.u('14'), 'sample_creator', 'int.food', 'Sample', 'test');

-- The totals (as the refresh would write them; stale rows deliberately included). Week: 02 200 down to 13 90; previous
-- week the exact reverse, so movement is 11, 9, 7, 5, 3, 1, -1, ... and the excluded accounts top every period.
update sim.champions_settings set launched_on = (now() at time zone 'America/Toronto')::date - 200 where id;
insert into sim.champions_totals (period, period_start, member_id, points)
select p.period, case p.period when 'week' then sim.champions_week_of(now()) when 'month' then sim.champions_month_of(now())
                               else (now() at time zone 'America/Toronto')::date - 200 end,
       pg_temp.u(lpad(n::text, 2, '0')),
       case when n between 2 and 13 then 200 - (n - 2) * 10 when n = 1 then 994 else 1000 - n end
       + case p.period when 'month' then 1000 when 'all' then 5000 else 0 end
from generate_series(1, 19) n, (values ('week'), ('month'), ('all')) p(period)
where n not in (18);
insert into sim.champions_previous_totals (period, period_start, member_id, points)
select p.period, case p.period when 'week' then sim.champions_week_of(now()) - 7 else (sim.champions_month_of(now()) - interval '1 month')::date end,
       pg_temp.u(lpad(n::text, 2, '0')),
       case when n between 2 and 13 then 100 + (n - 2) * 10 else 2000 end
from generate_series(1, 19) n, (values ('week'), ('month')) p(period)
where n not in (18);
-- Everyone but V and N chose to appear, long ago (before the previous period began).
insert into social.champion_preferences (member_id, show_in_champions, updated_at)
select pg_temp.u(lpad(n::text, 2, '0')), true, now() - interval '70 days' from generate_series(1, 17) n;
-- V follows 02..06, 08 and S; V's Clique: 02..06 since last month, 08 only since today, and S. 07 keeps 02 in theirs.
insert into social.follows (follower_id, creator_id)
select pg_temp.u('18'), pg_temp.u(c) from unnest(array['02', '03', '04', '05', '06', '08', '14']) c;
insert into social.follows (follower_id, creator_id) values (pg_temp.u('07'), pg_temp.u('02'));
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u('18'), pg_temp.u(c), now() - interval '30 days' from unnest(array['02', '03', '04', '05', '06', '14']) c;
insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u('18'), pg_temp.u('08'), now());
insert into social.clique_members (fan_id, creator_id, added_at) values (pg_temp.u('07'), pg_temp.u('02'), now() - interval '30 days');

-- ===========================================================================
-- 1. Switches, visitors, arguments.
do $$
begin
  perform pg_temp.ok(not ops.feature_on('champions_periods') and not ops.feature_on('split_journey'), 'both switches start off');
  perform pg_temp.ok(pg_temp.raw('18') ->> 'error' = 'not_available', 'app_champions_period refused while everything is off');
  perform pg_temp.switch('community_champions', true);
  perform pg_temp.ok(pg_temp.raw('18') ->> 'error' = 'not_available', 'refused with community_champions on and champions_periods off');
  perform pg_temp.switch('community_champions', false);
  perform pg_temp.switch('champions_periods', true);
  perform pg_temp.ok(pg_temp.raw('18') ->> 'error' = 'not_available', 'refused with champions_periods on and community_champions off');
  perform pg_temp.switch('community_champions', true);
  perform pg_temp.ok(pg_temp.q('18', 'select public.app_my_points_by_source()') ->> 'error' = 'not_available'
                     and pg_temp.q('18', 'select public.app_my_achievements()') ->> 'error' = 'not_available', 'points by source and achievements refused while split_journey is off');
  perform pg_temp.ok(pg_temp.raw(null) ? 'error' and pg_temp.q(null, 'select public.app_my_points_by_source()') ? 'error'
                     and pg_temp.q(null, 'select public.app_my_achievements()') ? 'error', 'visitors can call none of them');
  perform pg_temp.ok(pg_temp.raw('18', 'year') ->> 'error' = 'invalid_request' and pg_temp.q('18', 'select public.app_champions_period(null)') ->> 'error' = 'invalid_request',
                     'an unknown period is refused');
  raise notice 'PASS: sp005 split journey: app_champions_period needs community_champions and champions_periods, points by source and achievements split_journey; visitors refused; bad periods refused';
end $$;

-- ===========================================================================
-- 2. The privacy version (Q5, S12): nobody shown until a version newer than 1.4 is required and accepted.
--    Since 20270129550000 (founder decision Dec 18, 2026) the version must also be exactly one the founder approved for
--    the leaderboard (tested in 995): 1.5-interim is approved here, so the cases below read as written. Every total in
--    this file is a multiple of 10, so the rounding of other members' points (also 20270129550000) changes none of them.
do $$
begin
  if to_regprocedure('ops.set_champions_privacy_versions(text, text[], text)') is not null then
    perform ops.set_champions_privacy_versions('founder:sp5d', array['1.5-interim'], 'sp5d test: the approved notice');
  end if;
end $$;
do $$
declare r jsonb;
begin
  r := pg_temp.raw('18');
  perform pg_temp.ok(r = jsonb_build_object('scope', 'week', 'show_in_champions', false, 'me', null, 'rows', '[]'::jsonb, 'rising', '[]'::jsonb),
                     'no privacy version required: an empty board: ' || r::text);
  perform ops.set_policy_requirements('founder:sp5d', '1.0-interim', '1.4-interim', '1.0-interim', '1.0-interim', 'sp5d test: 1.4');
  perform pg_temp.ok(pg_temp.board('18') = '[]'::jsonb and pg_temp.board('02') = '[]'::jsonb, 'privacy 1.4-interim required and accepted (it does not describe Champions): still empty');
  -- Everyone accepts privacy 1.5, but P (who keeps only 1.4); then 1.5 is required.
  perform pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.5-interim') from generate_series(1, 23) n where n <> 17;
  perform ops.set_policy_requirements('founder:sp5d', '1.0-interim', '1.5-interim', '1.0-interim', '1.0-interim', 'sp5d test: 1.5');
  perform pg_temp.ok(jsonb_array_length(pg_temp.board('18')) = 12, 'privacy 1.5-interim required and accepted: the board shows');
  raise notice 'PASS: sp005 split journey: the period views are empty while no privacy version, or only 1.4-interim, is required';
end $$;

-- ===========================================================================
-- 3. The weekly board: visible members only, exact points, movement, rising; excluded accounts never shown.
do $$
declare
  full_ jsonb := '[[1, "Champ 02", 200, 11, true], [2, "Champ 03", 190, 9, true], [3, "Champ 04", 180, 7, true], [4, "Champ 05", 170, 5, false],
                  [5, "Champ 06", 160, 3, false], [6, "Champ 07", 150, 1, false], [7, "Champ 08", 140, -1, false], [8, "Champ 09", 130, -3, false],
                  [9, "Champ 10", 120, -5, false], [10, "Champ 11", 110, -7, false], [11, "Champ 12", 100, -9, false], [12, "Champ 13", 90, -11, false]]';
  r jsonb;
begin
  perform pg_temp.ok(pg_temp.board('18') = full_, 'week: 02..13 only, exact points, movement from the previous week: ' || pg_temp.board('18')::text);
  perform pg_temp.ok(pg_temp.rising('18') = '[["Champ 02", 11], ["Champ 03", 9], ["Champ 04", 7]]'::jsonb,
                     'rising: places gained, at least 3, at most 3 (06 gained 3 but three rose more): ' || pg_temp.rising('18')::text);
  r := pg_temp.raw('18');
  perform pg_temp.ok(r -> 'me' = 'null'::jsonb and r ->> 'show_in_champions' = 'false', 'V has not chosen to appear: no own position');
  perform pg_temp.ok(not (pg_temp.names('18') && array['Champ 01', 'Champ 14', 'Champ 15', 'Champ 16', 'Champ 17', 'Champ 19']),
                     'founder, sample, tester, unattested, privacy-1.4-only and never-opted-in accounts never shown, though their totals are the highest');
  -- The founder, tester and sample callers get an empty board.
  foreach r in array array[pg_temp.raw('01'), pg_temp.raw('15'), pg_temp.raw('14'), pg_temp.raw('01', 'clique'), pg_temp.raw('01', 'all')] loop
    perform pg_temp.ok(r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb and r -> 'rising' = '[]'::jsonb, 'an excluded caller sees nothing: ' || r::text);
  end loop;
  -- Month: the same order with its own points; All-time: no movement and no rising (Q6).
  perform pg_temp.ok(pg_temp.board('18', 'month') -> 0 = '[1, "Champ 02", 1200, 11, true]'::jsonb and jsonb_array_length(pg_temp.board('18', 'month')) = 12,
                     'month: positions, points and movement from the previous month');
  perform pg_temp.ok((select bool_and(x -> 3 = 'null'::jsonb and x -> 4 = 'false'::jsonb) from jsonb_array_elements(pg_temp.board('18', 'all')) x)
                     and pg_temp.rising('18', 'all') = '[]'::jsonb and pg_temp.board('18', 'all') -> 0 -> 2 = '5200'::jsonb,
                     'all-time: no movement and no rising: ' || pg_temp.board('18', 'all')::text);
  -- 18+: U chose to appear and has the highest totals; attested, U would appear.
  begin
    insert into ops.age_attestations (user_id, wording_version, source) values (pg_temp.u('16'), 'adult-v1', 'test');
    perform pg_temp.ok((pg_temp.names('18'))[1] = 'Champ 16', 'once attested, U appears (so the attestation is what kept U out)');
    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then raise; end if;
  end;
  perform pg_temp.ok(not ('Champ 16' = any (pg_temp.names('18'))), 'without the attestation, U is out again');
  -- The privacy version: P appears once P accepts 1.5-interim.
  begin
    perform pg_temp.accept('17', 'privacy', '1.5-interim');
    perform pg_temp.ok((pg_temp.names('18'))[1] = 'Champ 17', 'once P accepts privacy 1.5, P appears');
    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then raise; end if;
  end;
  raise notice 'PASS: sp005 split journey: week and month boards over the visible members, exact points, movement from the stored previous points, rising by places (at least 3, at most 3, with at least 10 visible), all-time without movement; founder, sample, tester, unattested, privacy-1.4 and never-opted-in accounts never shown; an excluded caller gets an empty board';
end $$;

-- ===========================================================================
-- 4. Opt-out and rejoining (S7), the caller's own place, blocks both ways.
do $$
declare r jsonb;
begin
  perform pg_temp.show('05', false);
  perform pg_temp.ok(pg_temp.board('18') = '[[1, "Champ 02", 200, 10, true], [2, "Champ 03", 190, 8, true], [3, "Champ 04", 180, 6, true], [4, "Champ 06", 160, 4, false],
                                            [5, "Champ 07", 150, 2, false], [6, "Champ 08", 140, 0, false], [7, "Champ 09", 130, -2, false], [8, "Champ 10", 120, -4, false],
                                            [9, "Champ 11", 110, -6, false], [10, "Champ 12", 100, -8, false], [11, "Champ 13", 90, -10, false]]'::jsonb,
                     'opt-out: 05 is gone at once, ranks close up, and movement is over the same members (no ghost of 05): ' || pg_temp.board('18')::text);
  perform pg_temp.ok(not ('Champ 05' = any (pg_temp.names('18', 'month') || pg_temp.names('18', 'all') || pg_temp.names('02')))
                     and pg_temp.raw('05') -> 'me' = 'null'::jsonb, 'in every view and for every caller, 05 included');
  perform pg_temp.show('05', true);
  perform pg_temp.ok(pg_temp.board('18') = '[[1, "Champ 02", 200, 10, true], [2, "Champ 03", 190, 8, true], [3, "Champ 04", 180, 6, true], [4, "Champ 05", 170, null, false],
                                            [5, "Champ 06", 160, 3, false], [6, "Champ 07", 150, 1, false], [7, "Champ 08", 140, -1, false], [8, "Champ 09", 130, -3, false],
                                            [9, "Champ 10", 120, -5, false], [10, "Champ 11", 110, -7, false], [11, "Champ 12", 100, -9, false], [12, "Champ 13", 90, -11, false]]'::jsonb,
                     'rejoined: 05 is back with no movement and takes no part in the previous ranking (S7): ' || pg_temp.board('18')::text);
  update social.champion_preferences set updated_at = now() - interval '70 days' where member_id = pg_temp.u('05');

  -- V chooses to appear (no previous total: no movement).
  perform pg_temp.show('18', true);
  insert into sim.champions_totals (period, period_start, member_id, points) values ('week', sim.champions_week_of(now()), pg_temp.u('18'), 50);
  r := pg_temp.raw('18');
  perform pg_temp.ok(r -> 'me' = '{"position": 13, "points": 50, "movement": null}'::jsonb and r ->> 'show_in_champions' = 'true', 'V''s own place: ' || r::text);
  perform pg_temp.ok(pg_temp.board('02') -> 12 = '[13, "Champ 18", 50, null, false]'::jsonb, 'others see V');

  -- Blocks: V blocks 02, 03 blocks V. Neither side sees the other, in every view; positions close up.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('18'), pg_temp.u('02')), (pg_temp.u('03'), pg_temp.u('18'));
  perform pg_temp.ok(pg_temp.names('18') = array['Champ 04', 'Champ 05', 'Champ 06', 'Champ 07', 'Champ 08', 'Champ 09', 'Champ 10', 'Champ 11', 'Champ 12', 'Champ 13', 'Champ 18'],
                     'V sees neither the member V blocked nor the one who blocked V: ' || array_to_string(pg_temp.names('18'), ', '));
  perform pg_temp.ok(pg_temp.raw('18') -> 'me' ->> 'position' = '11', 'V''s own place closes up too');
  perform pg_temp.ok(pg_temp.rising('18')::text !~ 'Champ 0[23]',
                     'no blocked member in rising');
  perform pg_temp.ok(not ('Champ 18' = any (pg_temp.names('02'))) and not ('Champ 18' = any (pg_temp.names('03'))), 'neither of them sees V');
  perform pg_temp.ok(not (pg_temp.names('18', 'month') && array['Champ 02', 'Champ 03']) and not (pg_temp.names('18', 'all') && array['Champ 02', 'Champ 03'])
                     and not (pg_temp.names('18', 'clique') && array['Champ 02', 'Champ 03']), 'in every view');
  delete from social.blocks where blocker_id in (pg_temp.u('18'), pg_temp.u('03'));
  perform pg_temp.ok((pg_temp.names('18'))[1:2] = array['Champ 02', 'Champ 03'], 'unblocked: back on the next read');
  raise notice 'PASS: sp005 split journey: opting out removes a member from every view at once without shifting anyone''s movement; rejoining gives no movement; the caller''s own place only while shown; blocks hide both ways in every view and close the ranks';
end $$;

-- ===========================================================================
-- 5. My Clique (Q1 option A, Q2, S9).
do $$
declare r jsonb;
begin
  perform pg_temp.ok(pg_temp.board('18', 'clique') = '[[1, "Champ 02", 200, 4, false], [2, "Champ 03", 190, 2, false], [3, "Champ 04", 180, 0, false],
                                                     [4, "Champ 05", 170, -2, false], [5, "Champ 06", 160, -4, false], [6, "Champ 18", 50, null, false]]'::jsonb,
                     'V and the creators in V''s own Clique at the start of the week; no rising below 10 members: ' || pg_temp.board('18', 'clique')::text);
  perform pg_temp.ok(not (pg_temp.names('18', 'clique') && array['Champ 07', 'Champ 08', 'Champ 14']),
                     'never 07 (who shares 02 with V), 08 (added this week) or S (a sample creator)');
  perform pg_temp.ok(pg_temp.raw('18', 'clique') ->> 'scope' = 'clique' and pg_temp.rising('18', 'clique') = '[]'::jsonb, 'scope clique, no rising');
  -- Fewer than 5 others: nothing.
  r := pg_temp.raw('07', 'clique');
  perform pg_temp.ok(r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb, '07 keeps one creator: below the minimum, empty: ' || r::text);
  perform pg_temp.ok(pg_temp.board('02', 'clique') = '[]'::jsonb, 'a creator''s own My Clique never lists their fans (02 has no Clique)');
  perform pg_temp.show('06', false);
  r := pg_temp.raw('18', 'clique');
  perform pg_temp.ok(r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb and r -> 'rising' = '[]'::jsonb, 'one opts out: 4 others, so empty: ' || r::text);
  perform pg_temp.show('06', true);
  update social.champion_preferences set updated_at = now() - interval '70 days' where member_id = pg_temp.u('06');
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('04'), pg_temp.u('18'));
  perform pg_temp.ok(pg_temp.board('18', 'clique') = '[]'::jsonb, 'blocked by one of them: 4 others, so empty');
  delete from social.blocks where blocker_id = pg_temp.u('04');
  perform pg_temp.ok(jsonb_array_length(pg_temp.board('18', 'clique')) = 6, 'all back');
  raise notice 'PASS: sp005 split journey: My Clique is the caller and the creators in the caller''s own Clique as it was when the week began, never other fans, creators added this week or sample creators; empty below 5 other visible members';
end $$;

-- ===========================================================================
-- 6. The answer's shape, no-store, closed tables and helpers, account deletion.
do $$
declare r jsonb;
begin
  foreach r in array array[pg_temp.raw('18'), pg_temp.raw('18', 'month'), pg_temp.raw('18', 'all'), pg_temp.raw('18', 'clique')] loop
    perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r) k) = array['me', 'rising', 'rows', 'scope', 'show_in_champions'], 'top level keys: ' || r::text);
    perform pg_temp.ok((select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['display_name', 'movement', 'points', 'position', 'rising'])
                        from jsonb_array_elements(r -> 'rows') x), 'row keys');
    perform pg_temp.ok(coalesce((select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['display_name', 'gained'])
                                 from jsonb_array_elements(r -> 'rising') x), true), 'rising keys');
    perform pg_temp.ok(r -> 'me' = 'null'::jsonb
                       or (select array_agg(k order by k) from jsonb_object_keys(r -> 'me') k) = array['movement', 'points', 'position'], 'me keys');
    perform pg_temp.ok(r::text !~ '0000d999|sj_|username|member_id|avatar|computed_at|updated_at|[0-9]{4}-[0-9]{2}-[0-9]{2}', 'no id, username, avatar or timestamp: ' || r::text);
  end loop;
  perform pg_temp.ok(pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_previous_totals') ->> 'error' ~ 'permission denied'
                     and pg_temp.q(null, 'select to_jsonb(count(*)) from sim.champions_previous_totals') ->> 'error' ~ 'permission denied',
                     'members and visitors cannot read the previous totals');
  perform pg_temp.ok(pg_temp.q('18', format('select sim.champions_period_board(%L, ''week'')', pg_temp.u('18'))) ? 'error'
                     and pg_temp.q('18', format('select sim.split_journey_sources(%L)', pg_temp.u('02'))) ? 'error'
                     and pg_temp.q('18', format('select sim.split_journey_achievements(%L)', pg_temp.u('02'))) ? 'error'
                     and pg_temp.q('18', format('select to_jsonb(sim.champions_privacy_accepted(%L, 10005))', pg_temp.u('02'))) ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(sim.champions_refresh())') ? 'error', 'members cannot run the helpers or the refresh');
  raise notice 'PASS: sp005 split journey: exactly scope, show_in_champions, me, rows and rising, no id, username, avatar or timestamp; the previous totals and the helpers closed to members and visitors';
end $$;

select set_config('response.headers', '', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('18'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_champions_period('week');
reset role;
do $$
declare req bigint; r jsonb;
begin
  perform pg_temp.ok(current_setting('response.headers', true)::jsonb = '[{"Cache-Control": "no-store"}]'::jsonb,
                     'Cache-Control: no-store: ' || coalesce(current_setting('response.headers', true), 'null'));
  -- Account deletion through the real path removes the previous totals.
  insert into ops.member_requests (member_id, kind) values (pg_temp.u('13'), 'deletion') returning id into req;
  r := pg_temp.q('01', format('select public.app_founder_delete_member(%s, %L)', req, 'sj_13'));
  perform pg_temp.ok(not (r ? 'error'), 'the founder deleted 13: ' || r::text);
  perform pg_temp.ok(not exists (select 1 from sim.champions_previous_totals where member_id = pg_temp.u('13'))
                     and not exists (select 1 from sim.champions_totals where member_id = pg_temp.u('13')), 'the previous totals went with the account');
  perform pg_temp.ok(not ('Champ 13' = any (pg_temp.names('18'))), 'and 13 is never returned');
  -- Off again: refused.
  perform pg_temp.switch('champions_periods', false);
  perform pg_temp.ok(pg_temp.raw('18') ->> 'error' = 'not_available' and not (pg_temp.q('18', 'select public.app_champions(''week'')') ? 'error'),
                     'champions_periods off: refused, the board as today still answers');
  perform pg_temp.switch('champions_periods', true);
  raise notice 'PASS: sp005 split journey: no-store; account deletion removes the previous totals; switching champions_periods off refuses on the next call';
end $$;

-- ===========================================================================
-- 7. Points by source and achievements (split_journey).
do $$
declare a bigint; e bigint; r jsonb;
begin
  perform pg_temp.switch('split_journey', true);
  -- M as a viewer: a Clique view before the live engine (4), a live view at level 4 (10: 4 Clique view + 6
  -- progression), a weekly Boost (4); pending (100) and reversed (30) never count.
  a := pg_temp.award('20'); perform pg_temp.led('20', a, 'base', 'recognized', 4);
  a := pg_temp.award('20'); perform pg_temp.led('20', a, 'base', 'recognized', 10); perform pg_temp.led('21', a, 'creator_share', 'recognized', 10);
  perform pg_temp.share(a, '20', '21', 4, 'Loyal', 10, 'post', null, 10, 0);
  a := pg_temp.award('20'); perform pg_temp.led('20', a, 'bonus', 'recognized', 4);
  a := pg_temp.award('20', true); perform pg_temp.led('20', a, 'base', 'pending_review', 100);
  a := pg_temp.award('20'); e := pg_temp.led('20', a, 'base', 'recognized', 30);
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, reverses, reason, actor)
  values (pg_temp.u('20'), a, 'base', 'reversal', -30, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), e, 'test reversal', 'engine');
  -- M as a creator: a view of M's post (8); M's reaction to 23's original (M's share 5); 21's reaction to M's original
  -- (M's share as the original creator 7).
  a := pg_temp.award('21'); perform pg_temp.led('20', a, 'creator_share', 'recognized', 8); perform pg_temp.share(a, '21', '20', 1, 'New', 8, 'post', null, 8, 0);
  a := pg_temp.award('22'); perform pg_temp.led('20', a, 'reaction_share', 'recognized', 5); perform pg_temp.share(a, '22', '20', 1, 'New', 10, 'reaction_active', '23', 5, 5);
  a := pg_temp.award('22'); perform pg_temp.led('20', a, 'creator_share', 'recognized', 7); perform pg_temp.share(a, '22', '21', 1, 'New', 11, 'reaction_active', '20', 4, 7);
  -- The legacy ledger: referrals (current rules) 20, feedback recognition 50, earlier rules 3 + 7 (an earlier-rule
  -- referral); a pending referral never counts.
  perform pg_temp.pts('20', 'qualified_referral', 10, 'recognized', true);
  perform pg_temp.pts('20', 'own_audience_referral', 10, 'recognized', true);
  perform pg_temp.pts('20', 'feedback_recognition', 50, 'recognized', false);
  perform pg_temp.pts('20', 'meaningful_comment', 3, 'recognized', false);
  perform pg_temp.pts('20', 'qualified_referral', 7, 'recognized', false);
  perform pg_temp.pts('20', 'qualified_referral', 10, 'pending_review', true);

  r := pg_temp.q('20', 'select public.app_my_points_by_source()');
  perform pg_temp.ok(r = '{"sources": [
      {"key": "clique_views", "label": "Qualified views of your Clique", "side": "audience", "points": 8},
      {"key": "progression", "label": "Relationship progression", "side": "audience", "points": 6},
      {"key": "boost", "label": "Weekly Boost", "side": "audience", "points": 4},
      {"key": "creator_views", "label": "Views of your posts", "side": "creator", "points": 8},
      {"key": "reaction_attribution", "label": "Reactions (50/50 Split)", "side": "creator", "points": 12},
      {"key": "qualified_referral", "label": "Referrals", "side": "other", "points": 20},
      {"key": "feedback_recognition", "label": "Feedback recognition", "side": "other", "points": 50},
      {"key": "legacy", "label": "Earlier rules", "side": "other", "points": 10}]}'::jsonb,
    'M''s confirmed points by source: ' || r::text);
  perform pg_temp.ok(pg_temp.q('21', 'select public.app_my_points_by_source()') = '{"sources": [{"key": "creator_views", "label": "Views of your posts", "side": "creator", "points": 10}]}'::jsonb,
                     'each member reads only their own: ' || pg_temp.q('21', 'select public.app_my_points_by_source()')::text);
  perform pg_temp.ok(pg_temp.q('19', 'select public.app_my_points_by_source()') = '{"sources": []}'::jsonb, 'none: an empty list');

  -- Achievements: 118 confirmed: Connector (100) reached; Contributor (500) and the provisional 2,500 ahead (Influencer,
  -- at the same 2,500, is not repeated).
  r := pg_temp.q('20', 'select public.app_my_achievements()');
  perform pg_temp.ok((select array_agg(x ->> 'key' order by x ->> 'key') from jsonb_array_elements(r) x where x ->> 'achieved_at' is not null)
                     = array['first_creator_points', 'first_reaction_points', 'first_referral', 'level_2', 'relationship_4'], 'achieved: ' || r::text);
  perform pg_temp.ok((select array_agg(x ->> 'key' order by ord) from jsonb_array_elements(r) with ordinality t(x, ord) where x ->> 'achieved_at' is null)
                     = array['level_3', 'qualification'], 'ahead, nearest first, after everything achieved: ' || r::text);
  perform pg_temp.ok((select bool_and(x ->> 'achieved_at' is not null) from jsonb_array_elements(r) with ordinality t(x, ord) where ord <= 5), 'achieved first');
  perform pg_temp.ok(r @> '[{"key": "level_2", "title": "Reached Connector", "kind": "level", "points": 100},
                           {"key": "qualification", "title": "Reached 2,500 CP (provisional threshold)", "kind": "qualification", "achieved_at": null, "points": 2500},
                           {"key": "relationship_4", "title": "Reached Loyal with a creator", "kind": "relationship", "points": null},
                           {"key": "first_reaction_points", "kind": "creator"}, {"key": "first_referral", "kind": "referral"}]'::jsonb, 'titles, kinds and points');
  perform pg_temp.ok(r::text !~ '0000d999|sj_|Champ', 'no creator is named');
  perform pg_temp.ok(pg_temp.q('19', 'select public.app_my_achievements()') @> '[{"key": "level_2", "achieved_at": null}]'::jsonb, 'nothing yet: the first level ahead');
  raise notice 'PASS: sp005 split journey: points by source from the live engine''s earning source and the legacy ledger, confirmed only, the member''s own; achievements from the confirmed running total, relationship levels without names, firsts, then what is ahead';
end $$;

-- ===========================================================================
-- 8. The Conversations icon count.
update ops.feature_switches set enabled = true where feature in ('activity_centre', 'conversations');
do $$
declare p uuid; r jsonb;
begin
  p := (pg_temp.q('23', $q$select to_jsonb(public.app_create_post('A recipe to talk about', gen_random_uuid()))$q$) #>> '{}')::uuid;
  perform pg_temp.ok(p is not null, '23 posts');
  perform pg_temp.q('20', format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), null))', p, 'M joins in'));
  perform pg_temp.age_all();
  perform pg_temp.q('22', format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), null))', p, 'One'));
  perform pg_temp.q('22', format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), null))', p, 'Two'));
  r := pg_temp.q('20', 'select public.app_activity_summary()');
  perform pg_temp.ok((r ->> 'conversations_unread')::int = 2
                     and (r ->> 'conversations_unread')::int = (select sum((c ->> 'unread')::int) from jsonb_array_elements(pg_temp.q('20', 'select public.app_my_conversations(50)')) c)
                     and (r ->> 'unread_replies')::int = 2, 'two unread in the followed conversation: ' || r::text);
  perform pg_temp.q('20', 'select to_jsonb(public.app_mark_activity_seen())');
  r := pg_temp.q('20', 'select public.app_activity_summary()');
  perform pg_temp.ok((r ->> 'unread_replies')::int = 0 and (r ->> 'conversations_unread')::int = 2, 'opening Notifications clears the bell, not the Conversations count: ' || r::text);
  perform pg_temp.q('20', format('select to_jsonb(public.app_mark_conversation_read(%L::uuid))', p));
  r := pg_temp.q('20', 'select public.app_activity_summary()');
  perform pg_temp.ok((r ->> 'conversations_unread')::int = 0, 'reading the conversation clears it: ' || r::text);
  perform pg_temp.switch('conversations', false);
  r := pg_temp.q('20', 'select public.app_activity_summary()');
  perform pg_temp.ok(not (r ? 'conversations_unread') and (r ->> 'unread_replies')::int = 0, 'conversations off: no Conversations count: ' || r::text);
  raise notice 'PASS: sp005 split journey: conversations_unread counts the unread comments of followed conversations, survives opening Notifications, clears on reading, and is absent with conversations off';
end $$;

-- ===========================================================================
-- 9. The refresh keeps the previous week's and month's points while champions_periods is on, never for an excluded
--    account, and none while it is off.
do $$
declare r jsonb; prev_month timestamptz := ((sim.champions_month_of(now()) - 10)::timestamp at time zone 'America/Toronto');
begin
  delete from sim.champions_totals;
  delete from sim.champions_previous_totals;
  perform pg_temp.led('21', pg_temp.award('21'), 'base', 'recognized', 40, now());
  perform pg_temp.led('21', pg_temp.award('21'), 'base', 'recognized', 30, now() - interval '7 days');
  perform pg_temp.led('21', pg_temp.award('21'), 'base', 'recognized', 25, prev_month);
  perform pg_temp.led('01', pg_temp.award('01'), 'base', 'recognized', 90, now() - interval '7 days');
  r := sim.champions_refresh();
  perform pg_temp.ok((r ->> 'refreshed')::boolean, 'refreshed: ' || r::text);
  perform pg_temp.ok((select points from sim.champions_previous_totals where period = 'week' and member_id = pg_temp.u('21') and period_start = sim.champions_week_of(now()) - 7)
                     = 30 + case when sim.champions_week_of(prev_month) = sim.champions_week_of(now()) - 7 then 25 else 0 end,
                     'the previous week''s points');
  perform pg_temp.ok((select points from sim.champions_previous_totals where period = 'month' and member_id = pg_temp.u('21'))
                     = 25 + case when sim.champions_month_of(now() - interval '7 days') <> sim.champions_month_of(now()) then 30 else 0 end,
                     'the previous month''s points');
  perform pg_temp.ok(not exists (select 1 from sim.champions_previous_totals where member_id = pg_temp.u('01')), 'never for the founder');
  perform pg_temp.ok((select array_agg(distinct period order by period) from sim.champions_previous_totals) <@ array['month', 'week'], 'week and month only');
  perform pg_temp.switch('champions_periods', false);
  perform sim.champions_refresh();
  perform pg_temp.ok(not exists (select 1 from sim.champions_previous_totals), 'champions_periods off: no previous points kept');
  raise notice 'PASS: sp005 split journey: the refresh keeps the previous week''s and month''s points (points only) only while champions_periods is on, never for an excluded account';
end $$;

rollback;
