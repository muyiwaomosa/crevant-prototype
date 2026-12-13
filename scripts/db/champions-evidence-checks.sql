-- TEST ONLY (throwaway local database; never Staging or Production). SP-UX-002 v1.3 S7 Community Champions
-- evidence checks, run by scripts/db/champions-evidence.sh after champions-evidence-seed.sql. Prints one PASS or
-- FAIL line per check. One transaction, rolled back: the database is left as seeded (refreshed, nobody toggled)
-- for the browser evidence.
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select champions_evidence.u(n) $$;
-- A call as a member (or the error).
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', champions_evidence.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return jsonb_build_object('error', sqlerrm);
end $$;
create function pg_temp.check(cond boolean, what text, detail text default null) returns text language sql as $$
  select case when cond is true then 'PASS  ' || what else 'FAIL  ' || what || coalesce(' :: ' || detail, '') end;
$$;
-- The answer a member gets, and its rows as [[position, name, points], ...].
create function pg_temp.ans(m text, period text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions(%L)', period));
$$;
create function pg_temp.board(m text, period text default 'week') returns jsonb language sql as $$
  select coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::bigint) order by (x ->> 'position')::int)
                   from jsonb_array_elements(pg_temp.ans(m, period) -> 'rows') x), '[]'::jsonb);
$$;
create function pg_temp.names(m text, period text default 'week') returns text[] language sql as $$
  select coalesce(array_agg(x ->> 1 order by (x ->> 0)::int), '{}') from jsonb_array_elements(pg_temp.board(m, period)) x;
$$;
create function pg_temp.contiguous(b jsonb) returns boolean language sql as $$
  select coalesce(array_agg((x ->> 0)::int order by (x ->> 0)::int), '{}') = coalesce(array(select generate_series(1, jsonb_array_length(b))), '{}')
  from jsonb_array_elements(b) x;
$$;
-- The independent expectation from the seed plan: each shown member's counted points in the period (the held
-- week left out unless released), ordered as the ranking must be.
create function pg_temp.expected(period text, shown uuid[], held_released boolean default false) returns jsonb language sql as $$
  with p as (
    select pl.member_id, sum(pl.points)::bigint as pts
    from champions_evidence.plan pl
    where pl.member_id = any (shown)
      and case period when 'week' then sim.champions_week_of(pl.at) = sim.champions_week_of(now())
                      when 'month' then sim.champions_month_of(pl.at) = sim.champions_month_of(now())
                      else true end
      and (held_released or not (pl.member_id = champions_evidence.u('33') and sim.champions_week_of(pl.at) = sim.champions_week_of(now())))
    group by pl.member_id
  )
  select coalesce(jsonb_agg(jsonb_build_array(r.pos, r.display_name, r.pts) order by r.pos), '[]'::jsonb)
  from (select row_number() over (order by p.pts desc, pr.display_name collate "C", p.member_id) as pos, pr.display_name, p.pts
        from p join public.profiles pr on pr.id = p.member_id) r;
$$;
create function pg_temp.opted() returns uuid[] language sql as $$
  select array(select champions_evidence.u(n) from unnest(array['11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '33']) n);
$$;
create function pg_temp.without(n text) returns uuid[] language sql as $$
  select array(select x from unnest(pg_temp.opted()) x where x <> champions_evidence.u(n));
$$;

-- 1. Populated rankings, every period.
select pg_temp.check((select enabled from ops.feature_switches where feature = 'community_champions'), 'community_champions switch is on in the throwaway database');
select pg_temp.check((select count(*) from sim.champions_week_holds where member_id = pg_temp.u('33') and decision is null) = 1,
                     'the refresh held Test Held Week''s week (400 against a median week of 8) for founder review');
select pg_temp.check(jsonb_array_length(pg_temp.board('17', 'week')) = 10, 'weekly ranking is populated (10 members)', pg_temp.board('17', 'week')::text);
select pg_temp.check(jsonb_array_length(pg_temp.board('17', 'month')) >= 10, 'monthly ranking is populated (10 or more members)', pg_temp.board('17', 'month')::text);
select pg_temp.check(jsonb_array_length(pg_temp.board('17', 'all')) = 11, 'all-time ranking is populated (11 members)', pg_temp.board('17', 'all')::text);
select pg_temp.check(pg_temp.board('17', 'week') = pg_temp.expected('week', pg_temp.opted()), 'weekly positions and points equal the independent sum of the seeded counted entries',
                     pg_temp.board('17', 'week')::text || ' vs ' || pg_temp.expected('week', pg_temp.opted())::text);
select pg_temp.check(pg_temp.board('17', 'month') = pg_temp.expected('month', pg_temp.opted()), 'monthly positions and points equal the independent sum',
                     pg_temp.board('17', 'month')::text || ' vs ' || pg_temp.expected('month', pg_temp.opted())::text);
select pg_temp.check(pg_temp.board('17', 'all') = pg_temp.expected('all', pg_temp.opted()), 'all-time positions and points equal the independent sum',
                     pg_temp.board('17', 'all')::text || ' vs ' || pg_temp.expected('all', pg_temp.opted())::text);
select pg_temp.check(pg_temp.board('17', 'week') <> pg_temp.board('17', 'all'), 'week and all-time rankings differ (periods are really separate)');
select pg_temp.check((pg_temp.ans('17', 'week') -> 'me') = '{"position": 7, "points": 120}'::jsonb, 'the viewer (Test Champion 07) gets their own position: #7 with 120 this week',
                     (pg_temp.ans('17', 'week') -> 'me')::text);

-- 2. Only opted-in members.
select pg_temp.check(not exists (select 1 from unnest(array['week', 'month', 'all']) per, unnest(pg_temp.names('17', per)) nm
                                 where nm in ('Test No Preference', 'Test Opted Out', 'Test Founder')),
                     'no preference row, preference off and team accounts never shown in any period');
select pg_temp.check((select points from sim.champions_totals where period = 'week' and member_id = pg_temp.u('31')) = 999
                     and (select points from sim.champions_totals where period = 'week' and member_id = pg_temp.u('32')) = 888,
                     'yet Test No Preference (999) and Test Opted Out (888) do have totals: the filter is applied live at read time');
select pg_temp.check(not exists (select 1 from social.champion_preferences where member_id = pg_temp.u('31')), 'Test No Preference has no preference row at all');
select pg_temp.check(not exists (select 1 from sim.champions_totals where member_id = pg_temp.u('01')), 'the team account (Test Founder, 777) gets no totals');
select pg_temp.check(pg_temp.ans('31', 'week') ->> 'show_in_champions' = 'false' and pg_temp.ans('31', 'week') -> 'me' = 'null'::jsonb,
                     'a member with no preference row sees show_in_champions false and no own position');

-- 3. Contiguous positions.
select pg_temp.check(pg_temp.contiguous(pg_temp.board(v, per)), 'positions contiguous 1..n: ' || per || ' as viewer ' || v)
from unnest(array['17', '11', '31']) v, unnest(array['week', 'month', 'all']) per;

-- 4. Display name, position and counted points only.
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(pg_temp.ans('17', 'week')) k) = array['me', 'period', 'rows', 'show_in_champions'],
                     'top level: period, the caller''s own preference and position, rows (nothing else)');
select pg_temp.check((select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['display_name', 'points', 'position'])
                      from unnest(array['week', 'month', 'all']) per, jsonb_array_elements(pg_temp.ans('17', per) -> 'rows') x),
                     'every row in every period: display_name, position and points only');
select pg_temp.check(pg_temp.ans('17', 'all')::text !~ '0000ce|test_champion_|username|member_id|email|example\.test',
                     'no id, username or email anywhere in the answer');

-- 5. Privacy, immediate: Test Champion 02 turns "show in Champions" off. NO refresh in between.
select pg_temp.q('12', 'select public.app_champions_set_show(false)') = '{"show_in_champions": false}'::jsonb as ok \gset
select pg_temp.check(:'ok' = 't', 'Test Champion 02 turns show in Champions off (app_champions_set_show(false))');
select pg_temp.check(not ('Test Champion 02' = any (pg_temp.names('17', per))), 'opt-out: Test Champion 02 is gone from ' || per || ' on the very next call (no refresh)')
from unnest(array['week', 'month', 'all']) per;
select pg_temp.check(pg_temp.board('17', per) = pg_temp.expected(per, pg_temp.without('12')) and pg_temp.contiguous(pg_temp.board('17', per)),
                     'opt-out: ' || per || ' positions renumbered with no gap',
                     pg_temp.board('17', per)::text)
from unnest(array['week', 'month', 'all']) per;
select pg_temp.check(pg_temp.board('17', 'week') -> 1 = '[2, "Test Champion 03", 220]'::jsonb and jsonb_array_length(pg_temp.board('17', 'week')) = 9,
                     'opt-out: Test Champion 03 moves up to #2 this week; 9 rows', pg_temp.board('17', 'week')::text);
select pg_temp.check(pg_temp.ans('17', 'week') -> 'me' = '{"position": 6, "points": 120}'::jsonb, 'opt-out: the viewer''s own position closes up to #6');
select pg_temp.check(pg_temp.ans('12', 'week') -> 'me' = 'null'::jsonb and pg_temp.ans('12', 'week') ->> 'show_in_champions' = 'false'
                     and not ('Test Champion 02' = any (pg_temp.names('12', 'week'))), 'opt-out: Test Champion 02 no longer sees themself either');
select pg_temp.check((select points from sim.champions_totals where period = 'week' and member_id = pg_temp.u('12')) = 210,
                     'opt-out: Test Champion 02''s stale totals row is still there (proves the read path, not a refresh, hides them)');
select pg_temp.q('12', 'select public.app_champions_set_show(true)') = '{"show_in_champions": true}'::jsonb as ok \gset
select pg_temp.check(:'ok' = 't' and pg_temp.board('17', 'week') = pg_temp.expected('week', pg_temp.opted()) and pg_temp.board('17', 'week') -> 2 = '[3, "Test Champion 02", 210]'::jsonb,
                     'opt back in: Test Champion 02 reappears at #3 on the next call (no refresh)', pg_temp.board('17', 'week')::text);

-- The viewer's own toggle.
select pg_temp.q('17', 'select public.app_champions_set_show(false)') ->> 'show_in_champions' as ok \gset
select pg_temp.check(:'ok' = 'false' and pg_temp.ans('17', 'week') -> 'me' = 'null'::jsonb and not ('Test Champion 07' = any (pg_temp.names('17', 'week')))
                     and not ('Test Champion 07' = any (pg_temp.names('11', 'week'))) and pg_temp.contiguous(pg_temp.board('11', 'week')),
                     'viewer opts out: gone from their own and others'' rankings on the next call, positions contiguous');
select pg_temp.q('17', 'select public.app_champions_set_show(true)') ->> 'show_in_champions' as ok \gset
select pg_temp.check(:'ok' = 'true' and pg_temp.ans('17', 'week') -> 'me' = '{"position": 7, "points": 120}'::jsonb, 'viewer opts back in: #7 again on the next call');

-- 6. Never cached: the no-store header, and a read in the same session reflects a change made between two calls.
select set_config('response.headers', '', true) is not null as ok \gset
select pg_temp.ans('17', 'week') is not null as ok \gset
select pg_temp.check(current_setting('response.headers', true)::jsonb = '[{"Cache-Control": "no-store"}]'::jsonb,
                     'every app_champions answer is marked Cache-Control: no-store', current_setting('response.headers', true));
select pg_temp.check((select provolatile from pg_proc where oid = 'public.app_champions(text)'::regprocedure) <> 'i',
                     'app_champions is not immutable (never memoised across calls)');

-- 7. The held week: excluded until the founder releases it.
select pg_temp.check(not ('Test Held Week' = any (pg_temp.names('17', 'week'))), 'held week: Test Held Week is not in this week''s ranking while held');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.board('17', 'all')) x where x ->> 1 = 'Test Held Week' and (x ->> 2)::int = 32),
                     'held week: all-time shows only their earlier weeks (32), not the held 400');
select sim.champions_review_week(pg_temp.u('33'), sim.champions_week_of(now()), true, 'evidence:founder', 'Synthetic evidence: released.') is null as ok \gset
select sim.champions_refresh() ->> 'refreshed' as ok \gset
select pg_temp.check(:'ok' = 'true' and pg_temp.board('17', 'week') -> 0 = '[1, "Test Held Week", 400]'::jsonb
                     and pg_temp.board('17', 'week') = pg_temp.expected('week', pg_temp.opted(), true) and pg_temp.contiguous(pg_temp.board('17', 'week')),
                     'held week released: Test Held Week appears at #1 (400) after the next refresh, everyone renumbered', pg_temp.board('17', 'week')::text);
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.board('17', 'all')) x where x ->> 1 = 'Test Held Week' and (x ->> 2)::int = 432),
                     'held week released: all-time now counts it (432)');

-- 8. No direct table access for members.
select pg_temp.check(pg_temp.q('17', 'select to_jsonb(count(*)) from sim.champions_totals') ->> 'error' ~ 'permission denied'
                     and pg_temp.q('17', 'select to_jsonb(count(*)) from social.champion_preferences') ->> 'error' ~ 'permission denied',
                     'a member cannot read the totals or preferences tables directly');

rollback;
