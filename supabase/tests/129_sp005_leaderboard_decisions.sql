-- Staging-safe, read-only: SP-PRODUCT-005D leaderboard decisions (20270129550000, founder decisions Dec 18, 2026).
--   * ops.champions_privacy_versions (the privacy notice versions approved for the leaderboard) and its history
--     ops.champions_privacy_version_events: row level security on, no privilege for anon, authenticated or service_role;
--     each version in the policy version format; the history append-only (update, delete and truncate refused by
--     ops.history_append_only); the list is exactly the after of the newest recorded change (empty with no change);
--   * ops.set_champions_privacy_versions: owner-run with an empty search path, no client role may run it; requires an
--     actor label without an email address and a reason, serialized by an advisory lock, records before and after;
--   * sim.champions_privacy_approved: owner-only, stable, reads the approved list and the member's privacy acceptances,
--     and compares no version as a number; the numeric functions of 20270129400000 are gone and no function reads them;
--   * both boards (sim.champions_period_board for app_champions_period, sim.champions_board for app_champions) check the
--     approved version for the caller and every row, number positions from the exact points and round every other
--     member's points to the nearest 10 (half up), the caller's own exact; app_champions reads the totals only through
--     sim.champions_board, behind community_champions, no-store; the helpers write nothing.
-- Catalog and table reads only. Skipped until 20270129550000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.champions_privacy_versions') is not null as sp005_leaderboard_decisions_applied \gset
\if :sp005_leaderboard_decisions_applied

do $$
declare
  bad text[] := '{}';
  t text;
  f regprocedure;
  src text;
  w text;
begin
  -- The approved list and its history: closed, append-only, consistent.
  foreach t in array array['ops.champions_privacy_versions', 'ops.champions_privacy_version_events'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege('service_role', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
      bad := bad || format('%s is open to a client role', t);
    end if;
  end loop;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.champions_privacy_versions'::regclass and contype = 'c'
                            and pg_get_constraintdef(oid) ~ 'version')) !~ '\^\[1-9\]\[0-9\]\{0,3\}' then
    bad := bad || 'an approved version is not limited to the policy version format'::text;
  end if;
  if (select count(*) from pg_trigger g join pg_proc p on p.oid = g.tgfoid
      where g.tgrelid = 'ops.champions_privacy_version_events'::regclass and not g.tgisinternal and g.tgenabled <> 'D'
        and p.oid = 'ops.history_append_only()'::regprocedure) <> 2
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'ops.champions_privacy_version_events'::regclass and not g.tgisinternal
                    and g.tgtype & 32 = 32) then
    bad := bad || 'the approval history is not append-only (update, delete and truncate)'::text;
  end if;
  if coalesce((select pg_catalog.jsonb_agg(v.version order by v.version) from ops.champions_privacy_versions v), '[]'::jsonb)
     <> coalesce((select e.after_versions from ops.champions_privacy_version_events e order by e.id desc limit 1), '[]'::jsonb) then
    bad := bad || 'the approved versions differ from the newest recorded change'::text;
  end if;

  -- The setter: the founder in the SQL Editor only.
  f := 'ops.set_champions_privacy_versions(text, text[], text)'::regprocedure;
  src := (select prosrc from pg_proc where oid = f);
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE')
     or not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or position('''actor_required''' in src) = 0 or position('strpos(p_actor, ''@'') > 0' in src) = 0 or position('''reason_required''' in src) = 0
     or position('pg_advisory_xact_lock' in src) = 0 or position('insert into ops.champions_privacy_version_events' in src) = 0 then
    bad := bad || 'the approval setter is open to a client role or lacks its actor, reason, lock or record'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema') and p.oid <> f
               and p.prosrc ~ 'set_champions_privacy_versions') then
    bad := bad || 'a function calls the approval setter'::text;
  end if;

  -- The gate: an exact approved version, never a number.
  f := 'sim.champions_privacy_approved(uuid)'::regprocedure;
  src := (select prosrc from pg_proc where oid = f);
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE')
     or not (select provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or position('ops.champions_privacy_versions v on v.version = a.version' in src) = 0 or position('a.document = ''privacy''' in src) = 0
     or src ~ '(regexp_match|::integer|::int|>=|<=|10000|10005|greatest|split_part)' then
    bad := bad || 'the approved version check is open to a client role, or compares versions other than exactly'::text;
  end if;
  if to_regprocedure('sim.champions_privacy_minimum()') is not null or to_regprocedure('sim.champions_privacy_accepted(uuid, integer)') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~ 'champions_privacy_(minimum|accepted)') then
    bad := bad || 'the numeric privacy version check is still there'::text;
  end if;

  -- Both boards: the approved version for the caller and every row, positions from the exact points, others rounded.
  foreach f in array array['sim.champions_period_board(uuid, text)'::regprocedure, 'sim.champions_board(uuid, text)'::regprocedure] loop
    src := (select prosrc from pg_proc where oid = f);
    foreach w in array array['sim.champions_privacy_approved(p_uid)', 'sim.champions_privacy_approved(t.member_id)', 'ops.champions_excluded(p_uid)',
                             'not ops.champions_excluded(t.member_id)', 'ops.member_access_active(t.member_id)', 'c.show_in_champions',
                             '(b.blocker_id = p_uid and b.blocked_id = t.member_id)', '(b.blocker_id = t.member_id and b.blocked_id = p_uid)',
                             'then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points', 'order by v.points desc'] loop
      if position(replace(w, 'r.points', case when f = 'sim.champions_board(uuid, text)'::regprocedure then 'v.points' else 'r.points' end) in src) = 0 then
        bad := bad || format('%s lacks %s', f, w);
      end if;
    end loop;
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or src ~* '(insert\s+into|update\s+\w+\.\w+\s+set|delete\s+from)' then
      bad := bad || format('%s is reachable by a client role or writes', f);
    end if;
  end loop;
  if position('m.member_id = p_uid' in (select prosrc from pg_proc where oid = 'sim.champions_period_board(uuid, text)'::regprocedure)) = 0
     or position('r.member_id = p_uid then r.points' in (select prosrc from pg_proc where oid = 'sim.champions_period_board(uuid, text)'::regprocedure)) = 0
     or position('v.member_id = p_uid then v.points' in (select prosrc from pg_proc where oid = 'sim.champions_board(uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'a board does not keep the caller''s own points exact'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_champions(text)'::regprocedure);
  if position('ops.feature_on(''community_champions'')' in src) = 0 or position('[{"Cache-Control": "no-store"}]' in src) = 0
     or position('sim.champions_board(v_uid, p_period)' in src) = 0 or src ~ 'sim\.champions_(totals|previous_totals)'
     or position('social.current_member()' in src) = 0 or has_function_privilege('anon', 'public.app_champions(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_champions(text)', 'EXECUTE') then
    bad := bad || 'app_champions is not behind its switch, no-store, for members only and read through sim.champions_board alone'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005D leaderboard decisions: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005D leaderboard decisions: % privacy version(s) approved for the leaderboard (%), % recorded change(s); the list and its append-only history closed; the setter owner-only; both boards check the exact approved version for the caller and every row, rank by the exact points and round other members'' points to the nearest 10; no numeric version check left',
    (select count(*) from ops.champions_privacy_versions),
    coalesce((select string_agg(version, ', ' order by version) from ops.champions_privacy_versions), 'none'),
    (select count(*) from ops.champions_privacy_version_events);
end $$;

\else
\echo 'SKIP: 129_sp005_leaderboard_decisions.sql (20270129550000 not applied)'
\endif
