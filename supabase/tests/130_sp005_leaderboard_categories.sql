-- Staging-safe, read-only: SP-PRODUCT-005D leaderboard categories (20270130100000, founder decisions Dec 18, 2026):
-- Overall, Top Creators, Top Supporters, Rising Members and My Clique; referral points on no board.
--   * sim.champions_source_categories (the category of each earning source), its history
--     sim.champions_source_category_events and the category totals: row level security on, no privilege for anon,
--     authenticated or service_role; the history append-only;
--   * every earning source the loyalty ledger can produce now, and every counted legacy action, has a category (fail
--     closed otherwise: no confirmed points may carry an unmapped source); the referral sources are excluded (founder
--     decision Dec 18); where the revised engine's own mapping (sim.loyalty_cp_source_category) exists, it agrees;
--   * ops.set_champions_source_category: owner-run with an empty search path, no client role may run it and no function
--     calls it; actor label without an email address, reason, advisory lock and record;
--   * sim.champions_counted_entries leaves out the excluded sources and is the only reader of
--     sim.champions_counted_entries_all; the refresh reads sim.champions_counted_entries;
--   * the category totals are written only by their two statement triggers on the Overall totals;
--   * sim.champions_category_board answers Overall through sim.champions_period_board(p_uid, p_period) unchanged and
--     applies every Dec 18 safeguard in Top Creators and Top Supporters (approved privacy version for the caller and
--     every row, opt-in, access, exclusions, age, blocks both ways, positions from the exact points, others rounded to the
--     nearest 10, the caller exact, rising only with 10 visible, Top Creators only with 5 other visible members), the
--     same output shape; app_champions_category behind both switches, members only, no-store, read through the board
--     alone; the helpers write nothing and no client role may run them.
-- Catalog and table reads only. Skipped until 20270130100000 is applied.

\set ON_ERROR_STOP on
select to_regclass('sim.champions_source_categories') is not null as sp005_leaderboard_categories_applied \gset
\if :sp005_leaderboard_categories_applied

do $$
declare
  bad text[] := '{}';
  t text;
  f regprocedure;
  src text;
  w text;
begin
  -- The tables: closed.
  foreach t in array array['sim.champions_source_categories', 'sim.champions_source_category_events', 'sim.champions_category_totals',
                           'sim.champions_category_previous_totals'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege('service_role', t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
      bad := bad || format('%s is open to a client role', t);
    end if;
  end loop;
  if (select count(*) from pg_trigger g where g.tgrelid = 'sim.champions_source_category_events'::regclass and not g.tgisinternal
      and g.tgenabled <> 'D' and g.tgfoid = 'ops.history_append_only()'::regprocedure) <> 2 then
    bad := bad || 'the category history is not append-only (update, delete and truncate)'::text;
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.champions_source_categories'::regclass and contype = 'c'
                            and pg_get_constraintdef(oid) ~ 'category')) !~ 'supporter.*creator.*overall.*excluded' then
    bad := bad || 'a source category is not one of supporter, creator, overall or excluded'::text;
  end if;

  -- Every source the ledgers produce has a category; referrals are excluded; the revised engine's mapping agrees.
  foreach w in array array['view', 'creator_share', 'reaction_share', 'qualified_referral', 'own_audience_referral', 'feedback_recognition'] loop
    if not exists (select 1 from sim.champions_source_categories c where c.earning_source = w) then
      bad := bad || format('the earning source %s has no leaderboard category', w);
    end if;
  end loop;
  if exists (select 1 from (select distinct l.earning_source as s from sim.loyalty_ledger l where l.points > 0 and l.reverses is null) x
             where not exists (select 1 from sim.champions_source_categories c where c.earning_source = x.s)) then
    bad := bad || 'confirmed loyalty points carry an earning source with no leaderboard category'::text;
  end if;
  if exists (select 1 from sim.champions_source_categories c
             where c.earning_source in ('qualified_referral', 'own_audience_referral', 'referral') and c.category <> 'excluded')
     or (select count(*) from sim.champions_source_categories c where c.earning_source in ('qualified_referral', 'own_audience_referral')) <> 2 then
    bad := bad || 'referral points count on a leaderboard board (founder decision Dec 18: none)'::text;
  end if;
  -- The engine's map (sim.loyalty_cp_source_category): supporter, creator, other (Overall only) or excluded (no board):
  -- the referral sources compare as 'excluded' on both sides.
  if to_regprocedure('sim.loyalty_cp_source_category(text)') is not null then
    execute $q$
      select coalesce(array_agg(format('the revised engine classifies %s differently', c.earning_source)), '{}')
      from sim.champions_source_categories c
      where sim.loyalty_cp_source_category(c.earning_source) is distinct from
            case c.category when 'supporter' then 'supporter' when 'creator' then 'creator' when 'excluded' then 'excluded' else 'other' end$q$
    into t;
    bad := bad || t::text[];
  end if;

  -- The setter: the founder in the SQL Editor only.
  f := 'ops.set_champions_source_category(text, text, text, text)'::regprocedure;
  src := (select prosrc from pg_proc where oid = f);
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE')
     or not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or position('''actor_required''' in src) = 0 or position('strpos(p_actor, ''@'') > 0' in src) = 0 or position('''reason_required''' in src) = 0
     or position('pg_advisory_xact_lock' in src) = 0 or position('insert into sim.champions_source_category_events' in src) = 0 then
    bad := bad || 'the category setter is open to a client role or lacks its actor, reason, lock or record'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema') and p.oid <> f and p.prosrc ~ 'set_champions_source_category') then
    bad := bad || 'a function calls the category setter'::text;
  end if;

  -- Overall without the excluded sources.
  src := (select prosrc from pg_proc where oid = 'sim.champions_counted_entries(timestamptz)'::regprocedure);
  if position('sim.champions_counted_entries_all(p_since)' in src) = 0 or position('c.category = ''excluded''' in src) = 0 then
    bad := bad || 'the counted entries do not leave out the excluded sources'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema')
               and p.oid <> 'sim.champions_counted_entries(timestamptz)'::regprocedure and p.prosrc ~ 'champions_counted_entries_all') then
    bad := bad || 'a function reads the counted entries before the source categories'::text;
  end if;
  if position('sim.champions_counted_entries(' in (select prosrc from pg_proc where oid = 'sim.champions_refresh()'::regprocedure)) = 0 then
    bad := bad || 'the refresh does not read sim.champions_counted_entries'::text;
  end if;

  -- The category totals: written only by their triggers on the Overall totals.
  if (select count(*) from pg_trigger g where not g.tgisinternal and g.tgenabled <> 'D'
        and ((g.tgrelid = 'sim.champions_totals'::regclass and g.tgfoid = 'sim.champions_category_sync()'::regprocedure)
          or (g.tgrelid = 'sim.champions_previous_totals'::regclass and g.tgfoid = 'sim.champions_category_previous_sync()'::regprocedure))) <> 2 then
    bad := bad || 'the category totals are not recomputed with the Overall totals'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema')
               and p.oid not in ('sim.champions_category_sync()'::regprocedure, 'sim.champions_category_previous_sync()'::regprocedure)
               and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+sim\.champions_category_(previous_)?totals') then
    bad := bad || 'another function writes the category totals'::text;
  end if;

  -- The board: Overall unchanged, every safeguard in each category.
  src := (select prosrc from pg_proc where oid = 'sim.champions_category_board(uuid, text, text)'::regprocedure);
  foreach w in array array['return sim.champions_period_board(p_uid, p_period);', 'sim.champions_category_totals t', 'sim.champions_category_previous_totals x',
                           't.category = p_category', 'x.category = p_category',
                           'c.show_in_champions', 'ops.member_access_active(t.member_id)', 'not ops.champions_excluded(t.member_id)',
                           'ops.adult_attested(t.member_id)', 'sim.champions_privacy_approved(t.member_id)', 'sim.champions_privacy_approved(p_uid)',
                           '(b.blocker_id = p_uid and b.blocked_id = t.member_id)', '(b.blocker_id = t.member_id and b.blocked_id = p_uid)',
                           'ops.champions_excluded(p_uid)', 'ops.member_access_active(p_uid)', 'ops.adult_attested(p_uid)',
                           'order by v.points desc', 'then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points', 'r.member_id = p_uid then r.points',
                           'n.everyone >= 10', 'm.movement >= 3', 'limit 3', 'p_category = ''creators'' and (select n.others from counts n) < 5', 'm.position <= 50',
                           'v.chosen_at <= v_prev_from', '''scope'', p_period,', '''show_in_champions'', v_show',
                           '''position'', m.position, ''display_name'', m.display_name, ''points'', m.points, ''movement'', m.movement,',
                           '''display_name'', x.display_name, ''gained'', x.movement'] loop
    if position(w in src) = 0 then
      bad := bad || format('the category board lacks %s', w);
    end if;
  end loop;
  if src ~ 'sim\.champions_(totals|previous_totals)\M' or src ~* '''(username|id|member_id|avatar|avatar_url|computed_at|updated_at|chosen_at)''' then
    bad := bad || 'the category board reads the Overall totals directly or returns an id, username, avatar or timestamp'::text;
  end if;

  -- The member function.
  f := 'public.app_champions_category(text, text)'::regprocedure;
  src := (select prosrc from pg_proc where oid = f);
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
     or position('social.current_member()' in src) = 0 or position('''not_available''' in src) = 0
     or position('ops.feature_on(''community_champions'')' in src) = 0 or position('ops.feature_on(''champions_periods'')' in src) = 0
     or position('[{"Cache-Control": "no-store"}]' in src) = 0 or position('sim.champions_category_board(v_uid, p_period, p_category)' in src) = 0
     or position('(p_period = ''clique'' and p_category <> ''overall'')' in src) = 0
     or src ~ 'sim\.champions_(totals|previous_totals|category_totals|category_previous_totals)' then
    bad := bad || 'app_champions_category is not behind both switches, members only, no-store and read through the category board alone'::text;
  end if;

  -- The helpers: owner-only, stable, write nothing.
  foreach f in array array['sim.champions_category_board(uuid, text, text)'::regprocedure, 'sim.champions_category_of(text)'::regprocedure,
                           'sim.champions_source_entries(timestamptz)'::regprocedure, 'sim.champions_category_entries()'::regprocedure,
                           'sim.champions_counted_entries(timestamptz)'::regprocedure, 'sim.champions_counted_entries_all(timestamptz)'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select coalesce(proconfig, '{}') @> array['search_path=""'] and provolatile = 's' from pg_proc where oid = f)
       or (select prosrc from pg_proc where oid = f) ~* '(insert\s+into|update\s+\w+\.\w+\s+set|delete\s+from)' then
      bad := bad || format('%s is reachable by a client role or writes', f);
    end if;
  end loop;
  foreach f in array array['sim.champions_category_sync()'::regprocedure, 'sim.champions_category_previous_sync()'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is reachable by a client role', f);
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005D leaderboard categories: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005D leaderboard categories: % source(s) mapped (% excluded from every board: %), % recorded change(s); the tables closed and the history append-only; the setter owner-only; Overall without referral points; the category totals recomputed with the Overall totals; Top Creators and Top Supporters behind every Dec 18 safeguard',
    (select count(*) from sim.champions_source_categories),
    (select count(*) from sim.champions_source_categories where category = 'excluded'),
    coalesce((select string_agg(earning_source, ', ' order by earning_source) from sim.champions_source_categories where category = 'excluded'), 'none'),
    (select count(*) from sim.champions_source_category_events);
end $$;

\else
\echo 'SKIP: 130_sp005_leaderboard_categories.sql (20270130100000 not applied)'
\endif
