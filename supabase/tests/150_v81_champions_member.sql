-- Staging-safe, read-only: Splitpost v8.1, Community Champions for member Production, prepared, not activated
-- (20270131700000, which carries 20270126500000 and the Weekly, Monthly and All-time board parts of 20270129550000,
-- 20270130100000 and 20270131400000). True on member Production after it, and on Staging (where it changed nothing):
--   * every Champions table (choice, settings, totals, held weeks, approved privacy versions, approved row fields,
--     source categories, and their histories) has row level security on and no privilege for anon, authenticated or
--     service_role; the histories are append-only;
--   * every helper, the refresh and the founder's setters are owner-only (no client role may run them);
--   * the member functions (app_champions, app_champions_opt_in, both app_champions_set_show) are owner-run with an empty
--     search path, members only, and refuse unless community_champions is on; app_champions reads the totals only
--     through sim.champions_board, which checks the approved privacy version, the opt-in, exclusions and blocks for the
--     caller and every row (the 18+ confirmation included), rounds other members' points and adds only the approved extras;
--   * referral points count on no board (the counted entries leave out every excluded source; the referral sources are
--     excluded); the refresh does nothing while community_champions is off; no trigger on a point, ledger or award table
--     reaches any Champions function;
--   * where pg_cron is installed, the refresh runs daily at 05:53 UTC (exactly one job, ux13-champions-refresh).
-- Catalog and table reads only; switch states are reported, never asserted. Skipped until 20270131700000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_champions_opt_in()') is not null and to_regclass('ops.champions_privacy_versions') is not null
       and to_regclass('sim.champions_source_categories') is not null as v81ch_applied \gset
\if :v81ch_applied

do $$
declare
  bad text[] := '{}';
  t text;
  f regprocedure;
  d text;
  w text;
begin
  foreach t in array array['social.champion_preferences', 'sim.champions_settings', 'sim.champions_totals', 'sim.champions_week_holds',
                           'ops.champions_privacy_versions', 'ops.champions_privacy_version_events', 'ops.champions_board_fields',
                           'ops.champions_board_fields_events', 'sim.champions_source_categories', 'sim.champions_source_category_events'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege('service_role', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
      bad := bad || format('%s is open to a client role', t);
    end if;
  end loop;
  foreach t in array array['ops.champions_privacy_version_events', 'ops.champions_board_fields_events', 'sim.champions_source_category_events'] loop
    if (select count(*) from pg_trigger g join pg_proc p on p.oid = g.tgfoid
        where g.tgrelid = t::regclass and not g.tgisinternal and p.oid = 'ops.history_append_only()'::regprocedure) < 2 then
      bad := bad || format('%s is not append-only', t);
    end if;
  end loop;
  foreach t in array array['social.champion_preferences', 'sim.champions_totals', 'sim.champions_week_holds'] loop
    if not exists (select 1 from pg_constraint c where c.conrelid = t::regclass and c.contype = 'f'
                   and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c') then
      bad := bad || format('%s is not removed with the account', t);
    end if;
  end loop;

  foreach f in array array['sim.champions_week_of(timestamptz)'::regprocedure, 'sim.champions_month_of(timestamptz)'::regprocedure,
                           'ops.champions_excluded(uuid)'::regprocedure, 'sim.champions_counted_entries(timestamptz)'::regprocedure,
                           'sim.champions_counted_entries_all(timestamptz)'::regprocedure, 'sim.champions_refresh()'::regprocedure,
                           'sim.champions_review_week(uuid, date, boolean, text, text)'::regprocedure, 'sim.champions_configure(numeric, integer, text)'::regprocedure,
                           'ops.set_champions_privacy_versions(text, text[], text)'::regprocedure, 'sim.champions_privacy_approved(uuid)'::regprocedure,
                           'ops.set_champions_source_category(text, text, text, text)'::regprocedure, 'ops.set_champions_board_fields(text, text[], text)'::regprocedure,
                           'sim.champions_opt_in_wording()'::regprocedure, 'sim.champions_row_extras(uuid)'::regprocedure,
                           'sim.champions_board(uuid, text)'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s is callable by a client role', f);
    end if;
  end loop;

  foreach f in array array['public.app_champions(text)'::regprocedure, 'public.app_champions_opt_in()'::regprocedure,
                           'public.app_champions_set_show(boolean)'::regprocedure, 'public.app_champions_set_show(boolean, text)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or position('ops.feature_on(''community_champions'')' in pg_get_functiondef(f)) = 0 then
      bad := bad || format('%s is not an owner-run members-only function behind community_champions', f);
    end if;
  end loop;
  d := pg_get_functiondef('public.app_champions(text)'::regprocedure);
  if position('sim.champions_board(v_uid, p_period)' in d) = 0 or position('champions_totals' in d) > 0 or position('no-store' in d) = 0 then
    bad := bad || 'app_champions does not read the totals only through sim.champions_board, no-store'::text;
  end if;
  d := pg_get_functiondef('sim.champions_board(uuid, text)'::regprocedure);
  foreach w in array array['sim.champions_privacy_approved(p_uid)', 'sim.champions_privacy_approved(t.member_id)', 'not ops.champions_excluded(p_uid)',
                           'ops.adult_attested(p_uid)', 'ops.adult_attested(t.member_id)',
                           'not ops.champions_excluded(t.member_id)', 'ops.member_access_active(t.member_id)', 'c.show_in_champions', 'b.blocked_id',
                           'pg_catalog.round(v.points / 10.0) * 10', 'when v.member_id = p_uid then v.points', 'sim.champions_row_extras(r.member_id)',
                           'order by v.points desc'] loop
    if position(w in d) = 0 then
      bad := bad || format('sim.champions_board lacks %s', w);
    end if;
  end loop;
  d := pg_get_functiondef('sim.champions_privacy_approved(uuid)'::regprocedure);
  if position('ops.champions_privacy_versions' in d) = 0 or position('ops.policy_acceptances' in d) = 0 or d ~ '10000' then
    bad := bad || 'the privacy gate is not exactly an approved, accepted version'::text;
  end if;
  d := pg_get_functiondef('sim.champions_counted_entries(timestamptz)'::regprocedure);
  if position('sim.champions_counted_entries_all(p_since)' in d) = 0 or position('c.category = ''excluded''' in d) = 0 then
    bad := bad || 'the counted entries do not leave out the excluded sources'::text;
  end if;
  if (select count(*) from sim.champions_source_categories where category = 'excluded' and earning_source in ('qualified_referral', 'own_audience_referral')) <> 2 then
    bad := bad || 'a referral source is not excluded from every board'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'sim.champions_refresh()'::regprocedure);
  if position('if not ops.feature_on(''community_champions'') then' in d) = 0 then
    bad := bad || 'the refresh does not stop while community_champions is off'::text;
  end if;
  d := pg_get_functiondef('ops.champions_excluded(uuid)'::regprocedure);
  foreach w in array array['ops.is_sample(p_member)', 'social.is_official(p_member)', '''founder''', '''tester''', 'ops.admins', 'sim.financial_holds'] loop
    if position(w in d) = 0 then
      bad := bad || format('ops.champions_excluded lacks %s', w);
    end if;
  end loop;
  -- No point, ledger or award table has a trigger reaching a Champions function.
  if exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
             where not g.tgisinternal and g.tgrelid in (select oid from pg_class where relnamespace = 'sim'::regnamespace
                                                         and relname ~ '^(points_ledger|loyalty_ledger|loyalty_awards|point_rules|awards?)$')
               and (p.proname ~ 'champion' or p.prosrc ~ 'champion')) then
    bad := bad || 'a trigger on a point, ledger or award table reaches Champions'::text;
  end if;
  -- The daily refresh (05:53 UTC, as on Staging), wherever pg_cron is installed: exactly one job, that schedule and command.
  if to_regclass('cron.job') is not null then
    if (select count(*) from cron.job j where j.jobname = 'ux13-champions-refresh') <> 1
       or exists (select 1 from cron.job j where j.jobname = 'ux13-champions-refresh'
                  and (j.schedule <> '53 5 * * *' or j.command <> 'select sim.champions_refresh()')) then
      bad := bad || 'the daily refresh job is not exactly ux13-champions-refresh, 53 5 * * *, select sim.champions_refresh()'::text;
    end if;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8.1 champions member: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: v8.1 champions member: tables closed, helpers owner-only, members-only functions behind community_champions (now %), board behind the approved privacy notice (approved: %) and the 18+ confirmation, rounded, referral sources excluded, extras approved (%), % members shown, daily refresh %',
    case when ops.feature_on('community_champions') then 'on' else 'off' end,
    (select coalesce(string_agg(version, ', ' order by version), 'none') from ops.champions_privacy_versions),
    (select coalesce(string_agg(field, ', ' order by field), 'none') from ops.champions_board_fields),
    (select count(*) from social.champion_preferences where show_in_champions),
    case when to_regclass('cron.job') is null then 'not scheduled (pg_cron not installed)' else 'scheduled 53 5 * * *' end;
end $$;

\else
\echo 'SKIP: 150_v81_champions_member.sql (20270131700000 not applied)'
\endif
