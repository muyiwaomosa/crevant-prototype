-- Staging-safe, read-only: premium redesign v8, Community Champions photos and interests (20270131400000; founder
-- decisions Dec 25, 2026).
--   * the decision is recorded: ops.champions_board_fields (member_id, interest) and its append-only history, closed to
--     members and visitors; only the owner may change it (ops.set_champions_board_fields);
--   * the opt-in wording: social.champion_preferences.opt_in_wording; sim.champions_opt_in_wording() = '2026-12-25';
--     app_champions_set_show(boolean, text) members only, owner-run, requiring the current wording to turn it on; the
--     earlier app_champions_set_show(boolean) records none; app_champions_opt_in() reads the caller's own;
--   * sim.champions_row_extras: server only, gives extras only for opt-ins under the current wording, approved fields
--     and profiles not hidden, and reads no points; the three boards add it to each listed row (the answers keep
--     their shape), and still round other members' points and apply every check of before;
--   * nothing here writes points, awards, ledgers or totals.
-- Reads only. Skipped until 20270131400000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('sim.champions_row_extras(uuid)') is not null as v8ch_applied \gset
\if :v8ch_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  d text;
  w text;
begin
  foreach f in array array['ops.set_champions_board_fields(text, text[], text)'::regprocedure, 'sim.champions_row_extras(uuid)'::regprocedure,
                           'sim.champions_opt_in_wording()'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s is callable by a client role', f);
    end if;
  end loop;
  foreach w in array array['ops.champions_board_fields', 'ops.champions_board_fields_events'] loop
    if not (select relrowsecurity from pg_class where oid = w::regclass)
       or has_table_privilege('authenticated', w, 'SELECT') or has_table_privilege('anon', w, 'SELECT') then
      bad := bad || format('%s is not closed to members and visitors', w);
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.champions_board_fields_events'::regclass and tgname = 'champions_board_fields_events_no_update') then
    bad := bad || 'the fields history is not append-only'::text;
  end if;
  if sim.champions_opt_in_wording() <> '2026-12-25' then
    bad := bad || 'the current opt-in wording is not 2026-12-25'::text;
  end if;
  f := 'public.app_champions_opt_in()'::regprocedure;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
     or position('no-store' in pg_get_functiondef(f)) = 0 or position('v_uid' in pg_get_functiondef(f)) = 0 then
    bad := bad || 'app_champions_opt_in is not an owner-run members-only read of the caller''s own wording'::text;
  end if;
  f := 'public.app_champions_set_show(boolean, text)'::regprocedure;
  if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
     or position('sim.champions_opt_in_wording()' in pg_get_functiondef(f)) = 0 then
    bad := bad || 'app_champions_set_show(boolean, text) is not an owner-run members-only call requiring the current wording'::text;
  end if;
  if position('opt_in_wording = null' in pg_get_functiondef('public.app_champions_set_show(boolean)'::regprocedure)) = 0 then
    bad := bad || 'the earlier app_champions_set_show(boolean) does not clear the recorded wording'::text;
  end if;
  d := pg_get_functiondef('sim.champions_row_extras(uuid)'::regprocedure);
  if position('c.opt_in_wording = sim.champions_opt_in_wording()' in d) = 0 or position('d.hidden_at is not null' in d) = 0
     or position('ops.champions_board_fields' in d) = 0 or d ~ 'points|champions_totals' then
    bad := bad || 'sim.champions_row_extras is not limited to current-wording opt-ins, approved fields and visible profiles, or reads points'::text;
  end if;
  foreach f in array array['sim.champions_board(uuid, text)'::regprocedure, 'sim.champions_period_board(uuid, text)'::regprocedure,
                           'sim.champions_category_board(uuid, text, text)'::regprocedure] loop
    d := pg_get_functiondef(f);
    foreach w in array array['sim.champions_row_extras(', 'pg_catalog.round(', 'c.show_in_champions',
                             'not ops.champions_excluded(t.member_id)', 'sim.champions_privacy_approved(t.member_id)', 'b.blocked_id'] loop
      if position(w in d) = 0 then
        bad := bad || format('%s lacks %s', f, w);
      end if;
    end loop;
  end loop;
  foreach f in array array['sim.champions_row_extras(uuid)'::regprocedure, 'public.app_champions_opt_in()'::regprocedure,
                           'public.app_champions_set_show(boolean, text)'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    foreach w in array array['points_ledger', 'loyalty_', 'recognition_awards', 'shadow_', 'award_holds', 'champions_totals'] loop
      if position(w in d) > 0 then
        bad := bad || format('%s mentions %s', f, w);
      end if;
    end loop;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8 champions avatars: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: v8 champions avatars: fields recorded (%), opt-in wording % (% members shown, % under it), extras only for current-wording opt-ins, boards otherwise as before, nothing written',
    (select coalesce(string_agg(field, ', ' order by field), 'none') from ops.champions_board_fields), sim.champions_opt_in_wording(),
    (select count(*) from social.champion_preferences where show_in_champions),
    (select count(*) from social.champion_preferences where show_in_champions and opt_in_wording = sim.champions_opt_in_wording());
end $$;

\else
\echo 'SKIP: 147_v8_champions_avatars.sql (20270131400000 not applied)'
\endif
