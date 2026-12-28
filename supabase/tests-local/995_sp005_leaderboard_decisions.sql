-- TEST ONLY (throwaway databases). SP-PRODUCT-005D leaderboard decisions (20270129550000, founder decisions Dec 18,
-- 2026). One transaction, rolled back. Proves, on the very next read with no refresh:
--   * the approved privacy versions: the list starts empty; only the owner can change it (anon and authenticated are
--     refused, service_role has no privilege); an actor label without an email address and a reason are required and
--     each version must be in the policy version format; every change is recorded with before and after; the history
--     is append-only (update, delete and truncate refused); members and visitors cannot read either table;
--   * the gate: with no version approved every view of both boards (app_champions_period week, month, all and clique,
--     and app_champions week, month and all) is empty, even with privacy 1.5-interim required and accepted by
--     everyone; with 1.6-interim approved, a member who accepted only 1.5-interim, or 1.5-interim and 1.7-interim
--     (newer, not approved), is neither shown nor able to read (no number is compared); exactly 1.6-interim works; withdrawing the
--     approval empties every view again at once; the numeric functions of 20270129400000 are gone and nothing reads them;
--   * rounding: other members' points rounded to the nearest 10 (half up) while positions, movement and rising follow
--     the exact points (02 1235 -> 1240; 03 1234, 04 1231 and 05 1225 all -> 1230 at positions 2, 3 and 4 with their
--     own movement; 12 4 -> 0); the caller's own row and me exact; no other member's exact total in any answer; the
--     same in My Clique and in app_champions;
--   * a member who accepted the approved notice but has not opted in still sees the board (Q3).
--
--   F 01 founder  02..13 ranked members  P 15 privacy 1.5 only  Q 16 privacy 1.5 and 1.7  V 18 the viewer  N 19 never opted in
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99500' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 leaderboard decisions: %', what; end if;
end $$;
create function pg_temp.raw(m text, scope text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions_period(%L)', scope));
$$;
create function pg_temp.today(m text, period text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions(%L)', period));
$$;
-- The rows a member sees: [[position, name, points], ...] (or the error), from either board's answer.
create function pg_temp.rows_of(r jsonb) returns jsonb language sql as $$
  select case when r ? 'error' then r else
    coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::bigint) order by (x ->> 'position')::int)
              from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb) end;
$$;
create function pg_temp.board(m text, scope text default 'week') returns jsonb language sql as $$ select pg_temp.rows_of(pg_temp.raw(m, scope)) $$;
create function pg_temp.names(m text, scope text default 'week') returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'display_name' order by (x ->> 'position')::int), '{}') from jsonb_array_elements(pg_temp.raw(m, scope) -> 'rows') x;
$$;
-- Whether every view of both boards is empty for this caller (no rows, no me, no rising).
create function pg_temp.all_empty(m text) returns boolean language sql as $$
  select bool_and(r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb and coalesce(r -> 'rising', '[]'::jsonb) = '[]'::jsonb and not (r ? 'error'))
  from (select pg_temp.raw(m, s) as r from unnest(array['week', 'month', 'all', 'clique']) s
        union all
        select pg_temp.today(m, s) from unnest(array['week', 'month', 'all']) s) x;
$$;
create function pg_temp.show(m text, on_ boolean) returns void language plpgsql as $$
declare r jsonb := pg_temp.q(m, format('select public.app_champions_set_show(%L::boolean)', on_));
begin
  perform pg_temp.ok(not (r ? 'error'), 'member ' || m || ' sets show ' || on_ || ': ' || r::text);
end $$;
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'lbd-test', now(), 'in_app');
$$;
create function pg_temp.events() returns bigint language sql as $$ select count(*) from ops.champions_privacy_version_events $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'lbd-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 19) n;
reset role;
update public.profiles set username = 'lbd_' || right(id::text, 2), display_name = 'Champ ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d99500%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('lbd-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:lbd', null, null, null, null, 'lbd test: none while granting');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'lbd-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'lbd-test') from generate_series(2, 19) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 19) n on conflict do nothing;
-- Everyone accepted the documents and privacy 1.5-interim (newer than 1.4, required below); Q also accepted 1.7-interim.
select pg_temp.accept(lpad(n::text, 2, '0'), d, '1.0-interim') from generate_series(1, 19) n, unnest(array['terms', 'standards', 'rewards']) d;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.5-interim') from generate_series(1, 19) n;
select pg_temp.accept('16', 'privacy', '1.7-interim');
select ops.set_policy_requirements('founder:lbd', '1.0-interim', '1.5-interim', '1.0-interim', '1.0-interim', 'lbd test: 1.5 required');

-- The totals (as the refresh would write them). This week, exact: 02 1235, 03 1234, 04 1231, 05 1225, 06 1224, V 1001,
-- 07 1000, 08 999, 09 15, 10 14, 11 5, 12 4, 13 3; P 5000 and Q 4000 (they would top the board if shown); the founder
-- 9000. Month and all-time: the same plus 2000 and 5000. The previous week: the exact reverse for 02..13 (13 2000 down
-- to 02 900), none for V.
update sim.champions_settings set launched_on = (now() at time zone 'America/Toronto')::date - 200 where id;
with w (n, pts) as (values ('01', 9000), ('02', 1235), ('03', 1234), ('04', 1231), ('05', 1225), ('06', 1224), ('18', 1001), ('07', 1000),
                           ('08', 999), ('09', 15), ('10', 14), ('11', 5), ('12', 4), ('13', 3), ('15', 5000), ('16', 4000), ('19', 3000))
insert into sim.champions_totals (period, period_start, member_id, points)
select p.period, case p.period when 'week' then sim.champions_week_of(now()) when 'month' then sim.champions_month_of(now())
                               else (now() at time zone 'America/Toronto')::date - 200 end,
       pg_temp.u(w.n), w.pts + case p.period when 'month' then 2000 when 'all' then 5000 else 0 end
from w, (values ('week'), ('month'), ('all')) p(period);
insert into sim.champions_previous_totals (period, period_start, member_id, points)
select 'week', sim.champions_week_of(now()) - 7, pg_temp.u(lpad(n::text, 2, '0')), 900 + (n - 2) * 100 from generate_series(2, 13) n;
-- Everyone but V and N chose to appear, long ago.
insert into social.champion_preferences (member_id, show_in_champions, updated_at)
select pg_temp.u(lpad(n::text, 2, '0')), true, now() - interval '70 days' from generate_series(1, 16) n;
-- V's Clique: 02..06, since last month.
insert into social.follows (follower_id, creator_id) select pg_temp.u('18'), pg_temp.u(c) from unnest(array['02', '03', '04', '05', '06']) c;
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u('18'), pg_temp.u(c), now() - interval '30 days' from unnest(array['02', '03', '04', '05', '06']) c;
update ops.feature_switches set enabled = true where feature in ('community_champions', 'champions_periods');

-- ===========================================================================
-- 1. The approved list and its setter.
do $$
declare r jsonb; n bigint;
begin
  perform pg_temp.ok(not exists (select 1 from ops.champions_privacy_versions) and pg_temp.events() = 0, 'the approved list starts empty, with no history');
  perform pg_temp.ok(to_regprocedure('sim.champions_privacy_minimum()') is null and to_regprocedure('sim.champions_privacy_accepted(uuid, integer)') is null,
                     'the numeric check of 20270129400000 is gone');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                                 where s.nspname not in ('pg_catalog', 'information_schema', 'pg_temp') and s.nspname !~ '^pg_temp'
                                   and p.prosrc ~ 'champions_privacy_(minimum|accepted)'),
                     'no function reads a privacy version number for Champions');
  -- Only the owner: members and visitors are refused, service_role has no privilege.
  r := pg_temp.q('18', 'select ops.set_champions_privacy_versions(''founder:me'', array[''1.6-interim''], ''a member tries'')');
  perform pg_temp.ok(r ->> 'error' ~ 'permission denied', 'a member cannot approve a version: ' || r::text);
  r := pg_temp.q(null, 'select ops.set_champions_privacy_versions(''founder:me'', array[''1.6-interim''], ''a visitor tries'')');
  perform pg_temp.ok(r ->> 'error' ~ 'permission denied', 'a visitor cannot approve a version: ' || r::text);
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.set_champions_privacy_versions(text, text[], text)', 'EXECUTE')
                     and not has_function_privilege('anon', 'ops.set_champions_privacy_versions(text, text[], text)', 'EXECUTE')
                     and not has_function_privilege('service_role', 'ops.set_champions_privacy_versions(text, text[], text)', 'EXECUTE'),
                     'no client role may run the setter');
  perform pg_temp.ok(pg_temp.q('18', 'select to_jsonb(count(*)) from ops.champions_privacy_versions') ? 'error'
                     and pg_temp.q(null, 'select to_jsonb(count(*)) from ops.champions_privacy_versions') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from ops.champions_privacy_version_events') ? 'error'
                     and pg_temp.q('18', format('select to_jsonb(sim.champions_privacy_approved(%L))', pg_temp.u('02'))) ? 'error'
                     and pg_temp.q('18', format('select sim.champions_board(%L, ''week'')', pg_temp.u('18'))) ? 'error',
                     'members and visitors cannot read the list, its history or the helpers');
  perform pg_temp.ok(not exists (select 1 from ops.champions_privacy_versions) and pg_temp.events() = 0, 'the refusals changed nothing');
  -- An actor label (no email), a reason and versions in the policy format are required.
  foreach r in array array[
    jsonb_build_array(null, '1.6-interim', 'why', 'actor_required'), jsonb_build_array('', '1.6-interim', 'why', 'actor_required'),
    jsonb_build_array('founder@example.test', '1.6-interim', 'why', 'actor_required'), jsonb_build_array('founder:lbd', '1.6-interim', null, 'reason_required'),
    jsonb_build_array('founder:lbd', '1.6-interim', '  ', 'reason_required'),
    jsonb_build_array('founder:lbd', 'v1.6', 'why', 'invalid_version'), jsonb_build_array('founder:lbd', '1.6-Interim', 'why', 'invalid_version'),
    jsonb_build_array('founder:lbd', '>=1.5', 'why', 'invalid_version')] loop
    begin
      perform ops.set_champions_privacy_versions(r ->> 0, array[r ->> 1], r ->> 2);
      raise exception 'FAIL: sp005 leaderboard decisions: the setter accepted %', r::text;
    exception when others then
      perform pg_temp.ok(sqlerrm = r ->> 3, 'refused ' || r::text || ': ' || sqlerrm);
    end;
  end loop;
  perform pg_temp.ok(not exists (select 1 from ops.champions_privacy_versions) and pg_temp.events() = 0, 'refused calls changed and recorded nothing');
  -- Clearing an empty list is recorded too.
  perform pg_temp.ok(ops.set_champions_privacy_versions('founder:lbd', null, 'lbd test: none approved yet') = '[]'::jsonb, 'an empty list');
  perform pg_temp.ok((select before_versions = '[]'::jsonb and after_versions = '[]'::jsonb and changed_by = 'founder:lbd'
                      and reason = 'lbd test: none approved yet' and db_session_user = session_user
                      from ops.champions_privacy_version_events order by id desc limit 1), 'the event records before and after');
  raise notice 'PASS: sp005 leaderboard decisions: the approved privacy versions start empty; only the owner may set them (anon and authenticated refused, no service_role privilege), with an actor label (no email), a reason and versions in the policy format; members and visitors read neither the list nor its history; the numeric check is gone';
end $$;

-- ===========================================================================
-- 2. The gate: nothing approved, nothing shown, even with 1.5-interim required and accepted.
do $$
declare m text;
begin
  foreach m in array array['18', '02', '15', '16', '19'] loop
    perform pg_temp.ok(pg_temp.all_empty(m), 'no version approved: every view of both boards is empty for ' || m);
  end loop;
  perform pg_temp.ok(pg_temp.raw('18') ->> 'show_in_champions' = 'false' and pg_temp.raw('02') ->> 'show_in_champions' = 'true'
                     and pg_temp.today('02') ->> 'show_in_champions' = 'true', 'the caller''s own choice is still answered');
  raise notice 'PASS: sp005 leaderboard decisions: with no privacy version approved every period view and app_champions answer an empty board, though privacy 1.5-interim (newer than 1.4) is required and accepted';
end $$;

-- ===========================================================================
-- 3. 1.6-interim approved: exact match only.
do $$
declare r jsonb; e jsonb;
begin
  r := ops.set_champions_privacy_versions('founder:lbd', array['1.6-interim', '1.6-interim'], 'lbd test: 1.6 covers the leaderboard');
  perform pg_temp.ok(r = '["1.6-interim"]'::jsonb, 'approved once: ' || r::text);
  e := (select to_jsonb(x) - 'id' - 'changed_at' from ops.champions_privacy_version_events x order by id desc limit 1);
  perform pg_temp.ok(e ->> 'before_versions' = '[]' and e ->> 'after_versions' = '["1.6-interim"]' and e ->> 'changed_by' = 'founder:lbd', 'recorded: ' || e::text);
  perform pg_temp.ok((select approved_by = 'founder:lbd' and reason = 'lbd test: 1.6 covers the leaderboard' from ops.champions_privacy_versions where version = '1.6-interim'),
                     'who and why are kept');
  -- Approved, but nobody accepted 1.6 yet (everyone has 1.5, Q 1.7 too): still empty.
  perform pg_temp.ok(pg_temp.all_empty('18') and pg_temp.all_empty('16'), '1.6 approved but accepted by nobody: still empty');
  -- Everyone but P (1.5 only) and Q (1.5 and 1.7) accepts 1.6.
  perform pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.6-interim') from generate_series(1, 19) n where n not in (15, 16);
  perform pg_temp.ok(pg_temp.names('18') = array['Champ 02', 'Champ 03', 'Champ 04', 'Champ 05', 'Champ 06', 'Champ 07', 'Champ 08', 'Champ 09',
                                                 'Champ 10', 'Champ 11', 'Champ 12', 'Champ 13'],
                     'V (not opted in) sees the board: 02..13, never P (1.5 only), Q (1.7, newer but not approved), the founder or N: '
                     || array_to_string(pg_temp.names('18'), ', '));
  perform pg_temp.ok(pg_temp.rows_of(pg_temp.today('18'))::text !~ 'Champ 1[56]', 'nor in app_champions');
  perform pg_temp.ok(pg_temp.all_empty('15') and pg_temp.all_empty('16'), 'P and Q cannot read any view of either board');
  perform pg_temp.ok(pg_temp.raw('18') -> 'me' = 'null'::jsonb and pg_temp.today('18') -> 'me' = 'null'::jsonb, 'V has not opted in: no own place');
  -- Exactly the approved version: once P accepts 1.6-interim, P appears and can read.
  begin
    perform pg_temp.accept('15', 'privacy', '1.6-interim');
    perform pg_temp.ok((pg_temp.names('18'))[1] = 'Champ 15' and not pg_temp.all_empty('15'), 'once P accepts 1.6, P appears and reads');
    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then raise; end if;
  end;
  -- Approving 1.7 as well admits Q; the first approval of 1.6 is kept.
  begin
    perform ops.set_champions_privacy_versions('founder:other', array['1.7-interim', '1.6-interim'], 'lbd test: 1.7 too');
    perform pg_temp.ok((select approved_by from ops.champions_privacy_versions where version = '1.6-interim') = 'founder:lbd'
                       and (select approved_by from ops.champions_privacy_versions where version = '1.7-interim') = 'founder:other',
                       'a version kept keeps its first approval');
    perform pg_temp.ok((pg_temp.names('18'))[1] = 'Champ 16' and not ('Champ 15' = any (pg_temp.names('18'))), 'with 1.7 approved, Q appears; P (1.5) still does not');
    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then raise; end if;
  end;
  raise notice 'PASS: sp005 leaderboard decisions: only an exact approved version counts: a member who accepted 1.5-interim, or also 1.7-interim (newer, not approved), is neither shown nor able to read; accepting exactly 1.6-interim works; a member who has not opted in still sees the board';
end $$;

-- ===========================================================================
-- 4. Rounding: other members' points to the nearest 10 (half up); positions, movement and rising from the exact points.
do $$
declare
  full_ jsonb := '[[1, "Champ 02", 1240], [2, "Champ 03", 1230], [3, "Champ 04", 1230], [4, "Champ 05", 1230], [5, "Champ 06", 1220], [6, "Champ 18", 1001],
                   [7, "Champ 07", 1000], [8, "Champ 08", 1000], [9, "Champ 09", 20], [10, "Champ 10", 10], [11, "Champ 11", 10], [12, "Champ 12", 0], [13, "Champ 13", 0]]';
  r jsonb;
  t text;
begin
  perform pg_temp.show('18', true);
  r := pg_temp.raw('18');
  perform pg_temp.ok(pg_temp.rows_of(r) = full_, 'V''s week: others rounded, V''s own row exact, positions from the exact points: ' || pg_temp.rows_of(r)::text);
  perform pg_temp.ok(r -> 'me' = '{"position": 6, "points": 1001, "movement": null}'::jsonb, 'V''s own place and exact points: ' || (r -> 'me')::text);
  -- 03, 04 and 05 all show 1230 but keep their own places and movement (previous week, exact: 02 900 .. 13 2000).
  perform pg_temp.ok((select jsonb_agg(jsonb_build_array(x ->> 'display_name', (x ->> 'points')::int, (x ->> 'position')::int, (x ->> 'movement')::int) order by (x ->> 'position')::int)
                      from jsonb_array_elements(r -> 'rows') x where x ->> 'points' = '1230')
                     = '[["Champ 03", 1230, 2, 9], ["Champ 04", 1230, 3, 7], ["Champ 05", 1230, 4, 5]]'::jsonb,
                     'the same rounded points, different exact ranks and movement');
  perform pg_temp.ok(r -> 'rising' = '[{"display_name": "Champ 02", "gained": 11}, {"display_name": "Champ 03", "gained": 9}, {"display_name": "Champ 04", "gained": 7}]'::jsonb,
                     'rising from the exact ranking: ' || (r -> 'rising')::text);
  foreach t in array array['1235', '1234', '1231', '1225', '1224', '999', '15', '14', '"points": 5', '"points": 4', '"points": 3'] loop
    perform pg_temp.ok(position(t in r::text) = 0, 'no other member''s exact total (' || t || ') leaves the database: ' || r::text);
  end loop;
  -- Another caller: their own row exact, V rounded.
  r := pg_temp.raw('03');
  perform pg_temp.ok(pg_temp.rows_of(r) -> 1 = '[2, "Champ 03", 1234]'::jsonb and pg_temp.rows_of(r) -> 5 = '[6, "Champ 18", 1000]'::jsonb
                     and r -> 'me' = '{"position": 2, "points": 1234, "movement": 9}'::jsonb, '03 sees their own 1234 and V as 1000: ' || r::text);
  -- Month and all-time: rounded the same way.
  perform pg_temp.ok(pg_temp.board('18', 'month') -> 0 = '[1, "Champ 02", 3240]'::jsonb and pg_temp.board('18', 'all') -> 5 = '[6, "Champ 18", 6001]'::jsonb
                     and pg_temp.board('18', 'all') -> 11 = '[12, "Champ 12", 5000]'::jsonb, 'month and all-time rounded, V''s own exact');
  -- My Clique: V and 02..06, rounded, V exact.
  perform pg_temp.ok(pg_temp.board('18', 'clique') = '[[1, "Champ 02", 1240], [2, "Champ 03", 1230], [3, "Champ 04", 1230], [4, "Champ 05", 1230], [5, "Champ 06", 1220], [6, "Champ 18", 1001]]'::jsonb,
                     'My Clique rounded, V exact: ' || pg_temp.board('18', 'clique')::text);
  -- app_champions: the same rounding and exact own points.
  r := pg_temp.today('18');
  perform pg_temp.ok(pg_temp.rows_of(r) = full_ and r -> 'me' = '{"position": 6, "points": 1001}'::jsonb, 'app_champions rounded the same way: ' || r::text);
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r) k) = array['me', 'period', 'rows', 'show_in_champions']
                     and (select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['display_name', 'points', 'position']) from jsonb_array_elements(r -> 'rows') x),
                     'app_champions keeps its shape');
  r := pg_temp.today('12', 'all');
  perform pg_temp.ok(pg_temp.rows_of(r) -> 11 = '[12, "Champ 12", 5004]'::jsonb and r -> 'me' = '{"position": 12, "points": 5004}'::jsonb
                     and pg_temp.rows_of(r) -> 12 = '[13, "Champ 13", 5000]'::jsonb, '12 sees their own exact 5004 and 13 (5003) as 5000');
  raise notice 'PASS: sp005 leaderboard decisions: other members'' points rounded to the nearest 10 (half up) on the server in every view of both boards, the caller''s own row and me exact, positions, movement and rising from the exact points; no other member''s exact total in any answer';
end $$;

-- ===========================================================================
-- 5. Withdrawing the approval empties every view at once; the history is append-only.
do $$
declare n bigint := pg_temp.events();
begin
  perform pg_temp.ok(ops.set_champions_privacy_versions('founder:lbd', array[]::text[], 'lbd test: withdrawn') = '[]'::jsonb, 'withdrawn');
  perform pg_temp.ok(pg_temp.events() = n + 1 and (select before_versions = '["1.6-interim"]'::jsonb and after_versions = '[]'::jsonb
                                                   from ops.champions_privacy_version_events order by id desc limit 1), 'the withdrawal is recorded');
  perform pg_temp.ok(pg_temp.all_empty('18') and pg_temp.all_empty('02'), 'every view of both boards is empty again on the next read');
  begin
    update ops.champions_privacy_version_events set reason = 'rewritten';
    raise exception 'FAIL: sp005 leaderboard decisions: an event was updated';
  exception when others then
    perform pg_temp.ok(sqlerrm !~ '^FAIL', 'update refused: ' || sqlerrm);
  end;
  begin
    delete from ops.champions_privacy_version_events;
    raise exception 'FAIL: sp005 leaderboard decisions: an event was deleted';
  exception when others then
    perform pg_temp.ok(sqlerrm !~ '^FAIL', 'delete refused: ' || sqlerrm);
  end;
  begin
    truncate ops.champions_privacy_version_events;
    raise exception 'FAIL: sp005 leaderboard decisions: the events were truncated';
  exception when others then
    perform pg_temp.ok(sqlerrm !~ '^FAIL', 'truncate refused: ' || sqlerrm);
  end;
  perform pg_temp.ok(pg_temp.events() = n + 1, 'the history is whole');
  raise notice 'PASS: sp005 leaderboard decisions: withdrawing the approval empties every view on the next read; every change is recorded and the history refuses update, delete and truncate';
end $$;

rollback;
