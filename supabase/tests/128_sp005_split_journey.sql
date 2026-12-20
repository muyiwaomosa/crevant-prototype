-- Staging-safe, read-only: SP-PRODUCT-005D split journey and Champions periods (20270129400000).
--   * split_journey and champions_periods are off unless a recorded founder change turned them on;
--   * sim.champions_previous_totals: points only (no position, name or visibility column), row level security on, no
--     client privilege, removed with the account (on delete cascade); rows only for the immediately previous week and
--     month, and none while champions_periods is off;
--   * the three member functions are owner-run, stable, with an empty search path, for signed-in members only (never
--     visitors), and refuse (not_available) behind their switches; app_champions_period marks its answer no-store and
--     reaches the totals only through sim.champions_period_board;
--   * the board applies, in the same query, the opt-in, active access, the exclusions, the adult attestation, the
--     privacy version, blocks both ways and (My Clique) the caller's own Clique; never reads a follower of a creator;
--     returns exactly scope, show_in_champions, me, rows and rising, and a row exactly position, display_name, points,
--     movement and rising; never a username, id or avatar;
--   * the helpers are owner-only (no client role can run them) and write nothing;
--   * app_activity_summary keeps new and unread_replies and adds conversations_unread only while conversations is on;
--   * app_champions, app_champions_set_show and app_my_milestones are unchanged by this migration.
-- Since 20270129550000 (the founder's leaderboard decisions, check 129) the privacy check is the approved version
-- (sim.champions_privacy_approved) in place of the numeric one, which is dropped; every other pin here is unchanged.
-- Catalog and table reads only. Skipped until 20270129400000 is applied.

\set ON_ERROR_STOP on
select to_regclass('sim.champions_previous_totals') is not null as sp005_split_journey_applied \gset
\if :sp005_split_journey_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  src text;
  w text;
  -- 20270129550000 replaced the numeric privacy check with the approved version (check 129).
  decided boolean := to_regclass('ops.champions_privacy_versions') is not null;
  helpers regprocedure[];
begin
  -- The switches.
  foreach w in array array['split_journey', 'champions_periods'] loop
    if ops.feature_on(w) and not exists (select 1 from ops.feature_switch_events e where e.feature = w and e.enabled and e.changed_by like 'founder:%') then
      bad := bad || format('%s is on with no recorded founder change', w);
    end if;
  end loop;

  -- The previous totals: points only, closed, removed with the account.
  if (select array_agg(column_name::text order by column_name) from information_schema.columns
      where table_schema = 'sim' and table_name = 'champions_previous_totals') <> array['computed_at', 'member_id', 'period', 'period_start', 'points'] then
    bad := bad || 'sim.champions_previous_totals holds more than points'::text;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'sim.champions_previous_totals'::regclass)
     or has_table_privilege('anon', 'sim.champions_previous_totals', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated', 'sim.champions_previous_totals', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('service_role', 'sim.champions_previous_totals', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'sim.champions_previous_totals is open to a client role'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'sim.champions_previous_totals'::regclass and c.contype = 'f'
                 and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c') then
    bad := bad || 'sim.champions_previous_totals is not removed with the account'::text;
  end if;
  if exists (select 1 from sim.champions_previous_totals x
             where (x.period = 'week' and x.period_start <> sim.champions_week_of(x.computed_at) - 7)
                or (x.period = 'month' and x.period_start <> (sim.champions_month_of(x.computed_at) - interval '1 month')::date)) then
    bad := bad || 'a previous total is older than the immediately previous period'::text;
  end if;
  if not ops.feature_on('champions_periods') and exists (select 1 from sim.champions_previous_totals x
                                                          where x.computed_at > coalesce((select max(e.changed_at) from ops.feature_switch_events e
                                                                                          where e.feature = 'champions_periods' and not e.enabled), '-infinity')) then
    bad := bad || 'previous totals were written while champions_periods is off'::text;
  end if;

  -- The member functions.
  foreach f in array array['public.app_champions_period(text)'::regprocedure, 'public.app_my_points_by_source()'::regprocedure,
                           'public.app_my_achievements()'::regprocedure] loop
    if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not a stable owner-run read with an empty search path for members only', f);
    end if;
    src := (select prosrc from pg_proc where oid = f);
    if position('social.current_member()' in src) = 0 or position('''not_available''' in src) = 0 then
      bad := bad || format('%s does not refuse behind its switch for the signed-in member', f);
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_champions_period(text)'::regprocedure);
  if position('ops.feature_on(''community_champions'')' in src) = 0 or position('ops.feature_on(''champions_periods'')' in src) = 0
     or position('[{"Cache-Control": "no-store"}]' in src) = 0 or position('sim.champions_period_board(v_uid, p_period)' in src) = 0
     or src ~ 'sim\.champions_(totals|previous_totals)' then
    bad := bad || 'app_champions_period is not behind both switches, no-store, and read through the board alone'::text;
  end if;
  foreach f in array array['public.app_my_points_by_source()'::regprocedure, 'public.app_my_achievements()'::regprocedure] loop
    if position('ops.feature_on(''split_journey'')' in (select prosrc from pg_proc where oid = f)) = 0 then
      bad := bad || format('%s is not behind split_journey', f);
    end if;
  end loop;

  -- The board: every check live, the caller's own Clique only, exactly the agreed keys.
  src := (select prosrc from pg_proc where oid = 'sim.champions_period_board(uuid, text)'::regprocedure);
  foreach w in array array['c.show_in_champions', 'ops.member_access_active(t.member_id)', 'not ops.champions_excluded(t.member_id)',
                           'ops.adult_attested(t.member_id)',
                           case when decided then 'sim.champions_privacy_approved(t.member_id)' else 'sim.champions_privacy_accepted(t.member_id, v_min)' end,
                           '(b.blocker_id = p_uid and b.blocked_id = t.member_id)', '(b.blocker_id = t.member_id and b.blocked_id = p_uid)',
                           'ops.champions_excluded(p_uid)',
                           case when decided then 'sim.champions_privacy_approved(p_uid)' else 'sim.champions_privacy_accepted(p_uid, v_min)' end,
                           'm.fan_id = p_uid and m.creator_id = t.member_id',
                           'n.everyone >= 10', 'm.movement >= 3', 'limit 3', '(select n.others from counts n) < 5', 'm.position <= 50',
                           'v.chosen_at <= v_prev_from', 'sim.champions_previous_totals'] loop
    if position(w in src) = 0 then
      bad := bad || format('the Champions board lacks %s', w);
    end if;
  end loop;
  if src ~ 'm\.creator_id = p_uid|fan_id = t\.member_id|social\.follows' then
    bad := bad || 'the Champions board reads who follows or keeps a creator'::text;
  end if;
  if src ~* '''(username|id|member_id|avatar|avatar_url|computed_at|updated_at|chosen_at)''' then
    bad := bad || 'the Champions board returns an id, username, avatar or timestamp'::text;
  end if;
  if position('''scope'', p_period,' in src) = 0 or position('''show_in_champions'', v_show' in src) = 0
     or position('''position'', m.position, ''display_name'', m.display_name, ''points'', m.points, ''movement'', m.movement,' in src) = 0
     or position('''display_name'', x.display_name, ''gained'', x.movement' in src) = 0 then
    bad := bad || 'the Champions board does not return exactly the agreed shape'::text;
  end if;

  -- The helpers: owner-only, write nothing.
  helpers := array['sim.champions_period_board(uuid, text)'::regprocedure, 'sim.split_journey_entries(uuid)'::regprocedure,
                    'sim.split_journey_sources(uuid)'::regprocedure, 'sim.split_journey_achievements(uuid)'::regprocedure]
             || case when decided then array[to_regprocedure('sim.champions_privacy_approved(uuid)')]
                     else array[to_regprocedure('sim.champions_privacy_minimum()'), to_regprocedure('sim.champions_privacy_accepted(uuid, integer)')] end;
  if array_position(helpers, null) is not null then
    bad := bad || 'a privacy helper of the Champions board is missing'::text;
  end if;
  foreach f in array array_remove(helpers, null) loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select coalesce(proconfig, '{}') @> array['search_path=""'] and provolatile = 's' from pg_proc where oid = f)
       or (select prosrc from pg_proc where oid = f) ~* '(insert\s+into|update\s+\w+\.\w+\s+set|delete\s+from)' then
      bad := bad || format('%s is reachable by a client role or writes', f);
    end if;
  end loop;
  if position('ops.feature_on(''champions_periods'')' in (select prosrc from pg_proc where oid = 'sim.champions_refresh()'::regprocedure)) = 0
     or has_function_privilege('authenticated', 'sim.champions_refresh()', 'EXECUTE') then
    bad := bad || 'the refresh keeps previous totals without champions_periods, or is open to members'::text;
  end if;

  -- The Conversations count beside the unchanged bell.
  src := (select prosrc from pg_proc where oid = 'public.app_activity_summary()'::regprocedure);
  if position('''unread_replies''' in src) = 0 or position('social.bell_unread_after(v_uid, s.id, v_seen)' in src) = 0
     or position('''conversations_unread''' in src) = 0
     or position('if ops.feature_on(''conversations'') then' in src) = 0 then
    bad := bad || 'app_activity_summary lost the bell counts or counts conversations without the switch'::text;
  end if;

  -- Unchanged.
  foreach w in array array['public.app_champions(text)', 'public.app_champions_set_show(boolean)', 'public.app_my_milestones()'] loop
    if to_regprocedure(w) is not null and position('20270129400000' in coalesce(obj_description(to_regprocedure(w), 'pg_proc'), '')) > 0 then
      bad := bad || format('%s was changed', w);
    end if;
  end loop;
  if position('sim.champions_previous_totals' in (select prosrc from pg_proc where oid = 'public.app_champions(text)'::regprocedure)) > 0 then
    bad := bad || 'app_champions reads the previous totals'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005D split journey: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005D split journey: split_journey %, champions_periods %; previous totals points only, closed and removed with the account (% rows); member functions owner-run, behind their switches, no-store for the board; every privacy check live in the board; helpers owner-only; the bell unchanged with the Conversations count beside it',
    case when ops.feature_on('split_journey') then 'on' else 'off' end, case when ops.feature_on('champions_periods') then 'on' else 'off' end,
    (select count(*) from sim.champions_previous_totals);
end $$;

\else
\echo 'SKIP: 128_sp005_split_journey.sql (20270129400000 not applied)'
\endif
