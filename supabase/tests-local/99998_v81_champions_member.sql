-- TEST ONLY (throwaway databases). Splitpost v8.1: Community Champions for member Production, prepared, not activated
-- (20270131700000). One transaction, rolled back. It runs on the full chain (scripts/db/test.sh, as Staging has it) and
-- on member Production's set (every unheld migration, none of the held ones, then 20270131700000), where it is the
-- runtime proof that the forward migration alone gives the Weekly, Monthly and All-time board every Champions decision:
--   * with community_champions off (as on member Production): app_champions, app_champions_opt_in and both
--     app_champions_set_show refuse with not_available, and the refresh does nothing;
--   * on (inside this transaction only): the board is empty for everyone until the founder approves a privacy notice
--     version; then only members who accepted exactly that version are shown or may read it; other members' points are
--     rounded to the nearest 10 (half up), the caller's own exact, positions from the exact points;
--   * referral points count on no board (founder decision Dec 18): they are in sim.champions_counted_entries_all and not
--     in sim.champions_counted_entries, the totals or the board;
--   * founder (and tester) accounts never appear and see an empty board; a member who has not confirmed they are 18 or
--     older never appears and such a caller sees an empty board; blocks both ways and opting out apply on the very next
--     read; visitors cannot call it;
--   * member_id and interest only for members who opted in under the 2026-12-25 wording; the opt-in records it; the
--     earlier call records none; another wording is refused;
--   * members and visitors cannot read any Champions table; the refresh writes only Champions totals: no point, ledger,
--     award or acceptance row changes.
--
--   F 01 founder  T 02 tester  03..09 ranked members  P 10 privacy 1.5 only  V 11 the viewer (never opted in)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e81c00' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: v8.1 champions member: %', what; end if;
end $$;
create function pg_temp.raw(m text, period text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions(%L)', period));
$$;
-- The rows a member sees: [[position, name, points], ...] (or the error).
create function pg_temp.board(m text, period text default 'week') returns jsonb language sql as $$
  select case when r ? 'error' then r else
    coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::bigint) order by (x ->> 'position')::int)
              from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb) end
  from (select pg_temp.raw(m, period) as r) s;
$$;
create function pg_temp.empty(m text) returns boolean language sql as $$
  select bool_and(r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb and not (r ? 'error'))
  from (select pg_temp.raw(m, p) as r from unnest(array['week', 'month', 'all']) p) x;
$$;
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'v81ch-test', now(), 'in_app');
$$;
-- One recognized loyalty entry (an award and its ledger row): Clique points, confirmed now.
create function pg_temp.loy(m text, p_points int) returns void language plpgsql as $$
declare a bigint;
begin
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), now(), 'issued', null, p_points, 0, 'loyalty-eb2', 'legitimate_high_volume', null)
  returning id into a;
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, 'base', 'recognized', p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), now());
end $$;
-- One approved current-rule referral entry (economy row).
create function pg_temp.referral(m text, p_points int) returns void language sql as $$
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u(m), 'qualified_referral', p_points, true, 'recognized', 'gam2-v1', 'test:' || gen_random_uuid(), true, now());
$$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.loyalty_awards),
                   (select count(*) from ops.policy_acceptances), (select count(*) from ops.champions_privacy_versions),
                   (select count(*) from social.champion_preferences))
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'v81ch-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 11) n;
reset role;
update public.profiles set username = 'v81ch_' || right(id::text, 2), display_name = 'Member ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e81c00%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_policy_requirements('founder:v81ch', null, null, null, null, 'v81ch test: none while granting');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'v81ch-test');
select ops.grant_member_access(pg_temp.u('02'), 'tester', 'v81ch-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'v81ch-test') from generate_series(3, 11) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 11) n on conflict do nothing;
select pg_temp.accept(lpad(n::text, 2, '0'), d, '1.0-interim') from generate_series(1, 11) n, unnest(array['terms', 'standards', 'rewards']) d;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.5-interim') from generate_series(1, 11) n;
select ops.set_policy_requirements('founder:v81ch', '1.0-interim', '1.5-interim', '1.0-interim', '1.0-interim', 'v81ch test: 1.5 required');

-- This week's confirmed Clique points: 03 1235, 04 1234, 05 1231, 06 1225, 07 1224, 08 1000, 09 999 (and a 10 point
-- approved referral, which would put 09 above 08 if referrals counted), P 5000, the founder 9000, the tester 8000.
select pg_temp.loy(n, p) from (values ('01', 9000), ('02', 8000), ('03', 1235), ('04', 1234), ('05', 1231), ('06', 1225), ('07', 1224),
                                      ('08', 1000), ('09', 999), ('10', 5000)) v(n, p);
select pg_temp.referral('09', 10);
create temporary table v81_before as select pg_temp.stored() as s;

\o
do $$
declare r jsonb; s text;
begin
  -- Off, as on member Production: every member function refuses; the refresh does nothing.
  perform pg_temp.ok(not ops.feature_on('community_champions'), 'community_champions starts off');
  perform pg_temp.ok(pg_temp.raw('03') ->> 'error' = 'not_available', 'app_champions refuses while off');
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_champions_opt_in()') ->> 'error' = 'not_available', 'app_champions_opt_in refuses while off');
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_champions_set_show(true)') ->> 'error' = 'not_available', 'app_champions_set_show(boolean) refuses while off');
  perform pg_temp.ok(pg_temp.q('03', $q$select public.app_champions_set_show(true, '2026-12-25')$q$) ->> 'error' = 'not_available', 'app_champions_set_show(boolean, text) refuses while off');
  perform pg_temp.ok(sim.champions_refresh() ->> 'refreshed' = 'false', 'the refresh does nothing while off');
  perform pg_temp.ok(not exists (select 1 from sim.champions_totals), 'no totals while off');
  perform pg_temp.ok(not exists (select 1 from social.champion_preferences where member_id::text like '00000000-0000-4000-8000-0000e81c00%'), 'no choice recorded while off');

  -- The founder's approvals as recorded: no privacy version; the extra row fields of Dec 25; referral sources excluded.
  perform pg_temp.ok(not exists (select 1 from ops.champions_privacy_versions), 'no privacy notice version is approved');
  perform pg_temp.ok((select array_agg(field order by field) from ops.champions_board_fields) = array['interest', 'member_id'], 'the Dec 25 row fields are recorded');
  perform pg_temp.ok((select array_agg(earning_source order by earning_source) from sim.champions_source_categories where category = 'excluded')
                     = array['own_audience_referral', 'qualified_referral', 'referral'], 'referral sources count on no board');

  -- Referral points: in the unfiltered entries, not in the counted ones.
  perform pg_temp.ok(exists (select 1 from sim.champions_counted_entries_all(now() - interval '1 day') e where e.member_id = pg_temp.u('09') and e.category = 'qualified_referral'),
                     'the unfiltered entries carry the referral');
  perform pg_temp.ok(not exists (select 1 from sim.champions_counted_entries(now() - interval '1 day') e where e.category in ('qualified_referral', 'own_audience_referral', 'referral')),
                     'the counted entries carry no referral');
end $$;

-- On, inside this transaction only.
update ops.feature_switches set enabled = true where feature = 'community_champions';
do $$
declare r jsonb;
begin
  r := sim.champions_refresh();
  perform pg_temp.ok(r ->> 'refreshed' = 'true', 'the refresh runs once on: ' || r::text);
  perform pg_temp.ok((select points from sim.champions_totals where period = 'week' and member_id = pg_temp.u('09')) = 999, '09''s total leaves the referral out');
  perform pg_temp.ok(not exists (select 1 from sim.champions_totals where member_id in (pg_temp.u('01'), pg_temp.u('02'))), 'no total for the founder or the tester');
end $$;
\o /dev/null
-- Choices: 03..06 with the new client (records the 2026-12-25 wording), 07..09 with the earlier client (no wording), P, the
-- founder and the tester too; V never.
select pg_temp.q(n, $q$select public.app_champions_set_show(true, '2026-12-25')$q$) from unnest(array['03', '04', '05', '06']) n;
select pg_temp.q(n, 'select public.app_champions_set_show(true)') from unnest(array['01', '02', '07', '08', '09', '10']) n;
insert into social.creator_topics (user_id, topic) select pg_temp.u('03'), s.slug from social.topics s where s.active order by s.sort_order limit 1;
insert into social.creator_topics (user_id, topic) select pg_temp.u('07'), s.slug from social.topics s where s.active order by s.sort_order limit 1;
\o

do $$
declare r jsonb; e jsonb;
begin
  -- Until the founder approves a version, the board is empty for everyone, shown or not.
  perform pg_temp.ok(pg_temp.empty('11') and pg_temp.empty('03') and pg_temp.empty('09'), 'empty for everyone before a privacy version is approved');
  perform pg_temp.ok((pg_temp.raw('03') ->> 'show_in_champions')::boolean, 'the caller''s own choice is still reported');
  perform ops.set_champions_privacy_versions('founder:v81ch', array['1.6-interim'], 'v81ch test: 1.6 covers the leaderboard');
  perform pg_temp.ok(pg_temp.empty('11'), 'still empty while nobody accepted the approved version');
  perform pg_temp.accept(n, 'privacy', '1.6-interim') from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '11']) n;

  -- The viewer (accepted, never opted in): everyone shown who accepted, rounded, ranked by the exact points; 09 below 08.
  e := '[[1, "Member 03", 1240], [2, "Member 04", 1230], [3, "Member 05", 1230], [4, "Member 06", 1230], [5, "Member 07", 1220], [6, "Member 08", 1000], [7, "Member 09", 1000]]';
  perform pg_temp.ok(pg_temp.board('11') = e, 'the viewer''s board: ' || pg_temp.board('11')::text);
  perform pg_temp.ok(pg_temp.raw('11') -> 'me' = 'null'::jsonb and not (pg_temp.raw('11') ->> 'show_in_champions')::boolean, 'the viewer is not shown');
  perform pg_temp.ok(pg_temp.board('11', 'month') = e and pg_temp.board('11', 'all') = e, 'the month and all-time boards (launched today)');
  -- A shown member: their own row and me exact, everyone else rounded.
  r := pg_temp.raw('04');
  perform pg_temp.ok(pg_temp.board('04') = '[[1, "Member 03", 1240], [2, "Member 04", 1234], [3, "Member 05", 1230], [4, "Member 06", 1230], [5, "Member 07", 1220], [6, "Member 08", 1000], [7, "Member 09", 1000]]',
                     'a shown member''s own points exact: ' || pg_temp.board('04')::text);
  perform pg_temp.ok(r -> 'me' = '{"position": 2, "points": 1234}'::jsonb, 'me is exact: ' || (r -> 'me')::text);
  perform pg_temp.ok(pg_temp.board('09') -> 6 = '[7, "Member 09", 999]'::jsonb, '09 sees its own 999, no referral');
  -- P accepted only 1.5: never listed, and reads an empty board. The founder and the tester: never listed, empty.
  perform pg_temp.ok(pg_temp.empty('10'), 'a member without the approved version reads an empty board');
  perform pg_temp.ok(pg_temp.empty('01') and pg_temp.empty('02'), 'the founder and the tester read an empty board');
  perform pg_temp.ok(not (pg_temp.raw('11') -> 'rows')::text ~ 'Member (01|02|10)', 'the founder, the tester and P are never listed');
  -- Only the answer's keys; extras only for the new wording, member_id the row's own, interest from the posting topic.
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(pg_temp.raw('11')) k) = array['me', 'period', 'rows', 'show_in_champions'], 'the answer''s keys');
  perform pg_temp.ok((select bool_and(case when x ->> 'display_name' in ('Member 03', 'Member 04', 'Member 05', 'Member 06')
                                           then x ->> 'member_id' = pg_temp.u(right(x ->> 'display_name', 2))::text
                                           else not (x ? 'member_id') and not (x ? 'interest') end)
                      from jsonb_array_elements(pg_temp.raw('11') -> 'rows') x), 'member_id only for opt-ins under the 2026-12-25 wording');
  perform pg_temp.ok((pg_temp.raw('11') -> 'rows' -> 0) ? 'interest' and not ((pg_temp.raw('11') -> 'rows' -> 4) ? 'interest'),
                     'the interest for 03 (new wording), none for 07 (earlier wording)');
  perform pg_temp.ok((select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) <@ array['display_name', 'interest', 'member_id', 'points', 'position'])
                      from jsonb_array_elements(pg_temp.raw('11') -> 'rows') x), 'rows carry nothing else');
  -- The opt-in wording.
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_champions_opt_in()') = '{"opt_in_wording": "2026-12-25", "show_in_champions": true, "my_opt_in_wording": "2026-12-25"}'::jsonb, 'opt_in for a new-wording member');
  perform pg_temp.ok(pg_temp.q('07', 'select public.app_champions_opt_in()') = '{"opt_in_wording": "2026-12-25", "show_in_champions": true, "my_opt_in_wording": null}'::jsonb, 'opt_in for an earlier-wording member');
  perform pg_temp.ok(pg_temp.q('11', 'select public.app_champions_opt_in()') ->> 'show_in_champions' = 'false', 'opt_in for a member never shown');
  perform pg_temp.ok(pg_temp.q('08', $q$select public.app_champions_set_show(true, '2025-01-01')$q$) ->> 'error' = 'invalid_request', 'another wording is refused');
  perform pg_temp.ok(pg_temp.q(null, 'select public.app_champions(''week'')') ? 'error' and pg_temp.q(null, 'select public.app_champions_opt_in()') ? 'error', 'visitors cannot call it');
end $$;

do $$
begin
  -- The adult check (founder decision Dec 25, 2026), read live like every other: a member who has not confirmed they are
  -- 18 or older never appears, positions close up, and such a caller sees an empty board. (The test setup confirmed
  -- every account; here one listed member's and the viewer's confirmations are taken away, then given back.)
  delete from ops.age_attestations where user_id in (pg_temp.u('06'), pg_temp.u('11'));
  perform pg_temp.ok(pg_temp.board('04') = '[[1, "Member 03", 1240], [2, "Member 04", 1234], [3, "Member 05", 1230], [4, "Member 07", 1220], [5, "Member 08", 1000], [6, "Member 09", 1000]]',
                     'a member without the 18+ confirmation is never listed: ' || pg_temp.board('04')::text);
  perform pg_temp.ok(sim.champions_board(pg_temp.u('11'), 'week') -> 'rows' = '[]'::jsonb and sim.champions_board(pg_temp.u('11'), 'week') -> 'me' = 'null'::jsonb,
                     'a caller without the 18+ confirmation sees an empty board');
  perform pg_temp.ok(sim.champions_board(pg_temp.u('06'), 'all') -> 'me' = 'null'::jsonb, 'nor itself');
  perform pg_temp.ok(not (pg_temp.raw('03') -> 'rows')::text ~ 'Member 06', 'on every period');
  insert into ops.age_attestations (user_id, wording_version, source) values (pg_temp.u('06'), 'adult-v1', 'test'), (pg_temp.u('11'), 'adult-v1', 'test');
  perform pg_temp.ok(pg_temp.board('11') -> 3 = '[4, "Member 06", 1230]'::jsonb, 'confirmed again: listed again at once');
end $$;

do $$
begin
  -- Blocks both ways, on the very next read: V blocks 05; 08 blocks V. Positions close up.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('11'), pg_temp.u('05')), (pg_temp.u('08'), pg_temp.u('11'));
  perform pg_temp.ok(pg_temp.board('11') = '[[1, "Member 03", 1240], [2, "Member 04", 1230], [3, "Member 06", 1230], [4, "Member 07", 1220], [5, "Member 09", 1000]]',
                     'blocked either way: gone, no gap: ' || pg_temp.board('11')::text);
  perform pg_temp.ok(pg_temp.board('04') -> 2 = '[3, "Member 05", 1230]'::jsonb, 'others still see 05');
  -- Opting out: gone on the very next read, for everyone; the earlier call clears the recorded wording.
  perform pg_temp.q('03', 'select public.app_champions_set_show(false)');
  perform pg_temp.ok(pg_temp.board('11') -> 0 = '[1, "Member 04", 1230]'::jsonb, 'an opted-out member is gone at once');
  perform pg_temp.q('04', 'select public.app_champions_set_show(true)');
  perform pg_temp.ok(not ((pg_temp.raw('11') -> 'rows' -> 0) ? 'member_id'), 'turning it on with the earlier client records no wording, so no photo');
  -- Withdrawing the approved version empties the board again for everyone.
  perform ops.set_champions_privacy_versions('founder:v81ch', null, 'v81ch test: withdrawn');
  perform pg_temp.ok(pg_temp.empty('11') and pg_temp.empty('04'), 'withdrawing the approval empties the board');
end $$;

do $$
declare t text;
begin
  -- Members and visitors cannot read any Champions table, or run the helpers or the refresh.
  foreach t in array array['social.champion_preferences', 'sim.champions_settings', 'sim.champions_totals', 'sim.champions_week_holds',
                           'ops.champions_privacy_versions', 'ops.champions_privacy_version_events', 'ops.champions_board_fields',
                           'ops.champions_board_fields_events', 'sim.champions_source_categories', 'sim.champions_source_category_events'] loop
    perform pg_temp.ok(pg_temp.q('03', format('select to_jsonb(count(*)) from %s', t)) ? 'error' and pg_temp.q(null, format('select to_jsonb(count(*)) from %s', t)) ? 'error',
                       t || ' is closed to members and visitors');
  end loop;
  foreach t in array array['select to_jsonb(sim.champions_refresh())', 'select to_jsonb(ops.champions_excluded(gen_random_uuid()))',
                           'select ops.set_champions_privacy_versions(''x'', array[''1.6-interim''], ''x'')', 'select sim.champions_board(gen_random_uuid(), ''week'')',
                           'select to_jsonb(count(*)) from sim.champions_counted_entries(now())'] loop
    perform pg_temp.ok(pg_temp.q('03', t) ? 'error', 'members cannot run: ' || t);
  end loop;
  -- Nothing written but Champions rows: the ledgers, awards and acceptances (apart from this test's own) are unchanged.
  perform pg_temp.ok(split_part((select s from v81_before), '|', 1) = split_part(pg_temp.stored(), '|', 1)
                     and split_part((select s from v81_before), '|', 2) = split_part(pg_temp.stored(), '|', 2)
                     and split_part((select s from v81_before), '|', 3) = split_part(pg_temp.stored(), '|', 3), 'no point, ledger or award row written');
  raise notice 'PASS: v8.1 champions member (20270131700000): off refuses; on, empty until an approved privacy version is accepted; rounded others, own exact; no referral points; founder, tester, unapproved and unconfirmed-18+ members never listed; blocks and opt-out at once; extras only under the 2026-12-25 wording; tables closed; nothing economic written';
end $$;

rollback;
