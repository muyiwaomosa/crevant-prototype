-- Staging-safe, read-only: the creator path and active points (20270207000000).
--   * the table is closed to everyone but the engine, and a creator's row can't name who viewed;
--   * the member reads are owner-run, empty search path, members only, the caller's own rows only;
--   * nobody can call the inner functions; active points count only with their switch AND the documents that describe them;
--   * nothing writes an existing ledger, balance, reward setting, view or viewing session, and nothing else reads these points;
--   * the triggers swallow their own errors, so a view, a comment or a Clique addition never fails because of points.
-- Reads only. Skipped until 20270207000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('sim.active_points') is not null as creator_path_applied \gset
\if :creator_path_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  r record;
  x text;
  d text;
begin
  if not (select relrowsecurity from pg_class where oid = 'sim.active_points'::regclass) then
    bad := bad || 'sim.active_points has no row security'::text;
  end if;
  foreach x in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(x, 'sim.active_points', 'SELECT, INSERT, UPDATE, DELETE') then
      bad := bad || format('%s can use sim.active_points', x);
    end if;
  end loop;
  if (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'sim.active_points'::regclass and attnum > 0 and not attisdropped)
     <> array['id', 'member_id', 'kind', 'day', 'creator_id', 'post_id', 'times', 'points', 'created_at']
     or not exists (select 1 from pg_constraint where conrelid = 'sim.active_points'::regclass and conname = 'active_points_no_viewer') then
    bad := bad || 'sim.active_points keeps something else than the reviewed columns, or could name a viewer'::text;
  end if;
  foreach f in array array['public.app_active_points()'::regprocedure, 'public.app_my_creator_path()'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or position('social.current_member()' in d) = 0 then
      bad := bad || format('%s is not an owner-run function with an empty search path for signed-in members only', f);
    end if;
    if d ~* '\m(insert|update|delete)\s' then
      bad := bad || format('%s writes', f);
    end if;
  end loop;
  foreach f in array array['ops.creator_path_open(uuid)'::regprocedure, 'ops.active_points_on()'::regprocedure, 'sim.active_points_rules()'::regprocedure,
                           'sim.active_points_today()'::regprocedure, 'sim.active_points_supporter(uuid, text, uuid, uuid)'::regprocedure,
                           'sim.active_points_from_views()'::regprocedure, 'sim.active_points_from_clique()'::regprocedure,
                           'sim.active_points_from_comments()'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s can be called from outside', f);
    end if;
    d := regexp_replace((select prosrc from pg_proc where oid = f), '--[^\n]*', '', 'g');
    if d ~* '(insert\s+into|update|delete\s+from)\s+(social|ops|ads|public)\.' or d ~* '(insert\s+into|update|delete\s+from)\s+sim\.(?!active_points\M)'
       or d ~ '\msim\.(reading_[a-z_]+|qualifications|award|reverse|loyalty_award)\M' then
      bad := bad || format('%s writes something else than sim.active_points, or reads viewing sessions', f);
    end if;
  end loop;
  foreach f in array array['sim.active_points_from_views()'::regprocedure, 'sim.active_points_from_clique()'::regprocedure, 'sim.active_points_from_comments()'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    if position('exception when others then' in d) = 0 or position('ops.active_points_on()' in d) = 0 then
      bad := bad || format('%s does not swallow its own errors or does not check that active points are on', f);
    end if;
  end loop;
  d := (select prosrc from pg_proc where oid = 'ops.active_points_on()'::regprocedure);
  if position('ops.feature_on(''active_points'')' in d) = 0 or position('ops.policy_requirements' in d) = 0 or position('sim.reward_settings' in d) = 0 then
    bad := bad || 'active points do not wait for their switch, their documents and the rewards pause'::text;
  end if;
  for r in
    select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'social', 'sim', 'ads', 'ops', 'analytics', 'intel', 'taxonomy', 'focus')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '\msim\.active_points\M'
      and p.oid not in ('public.app_active_points()'::regprocedure, 'sim.active_points_supporter(uuid, text, uuid, uuid)'::regprocedure,
                        'sim.active_points_from_views()'::regprocedure)
  loop
    bad := bad || (r.name || ' uses the active points');
  end loop;
  if (select string_agg(concat_ws(':', kind, points, a_day), ' ') from sim.active_points_rules()) <> 'view:1:500 clique:10:5 comment:2:10 return:2:10' then
    bad := bad || 'the amounts and limits are not the reviewed ones'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: creator path: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: creator path and active points: a closed table that can''t name a viewer, the caller''s own totals only, counting only with its switch and documents, nothing else written or read by anyone else (creator_path is %, active_points is %)',
    case when ops.feature_on('creator_path') then 'on' else 'off' end, case when ops.feature_on('active_points') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: creator path (20270207000000 is not applied)'
\endif
