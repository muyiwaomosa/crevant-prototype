-- Staging-safe, read-only: SP-ACT-001 founder decisions F13 (20270124000000),
-- the viewed-state safeguard's two exceptions, and F10 to F12 on the R3 code.
--   F13 founder activity is separately identifiable: the reporting classes and
--       activation measures reports carry founder_activity, identify the
--       founder by the founder cohort (as the North Star's founder_dependent
--       flag), stay owner only with an empty search path, and the founder
--       functions are still founder-only calls of one ops report each. The
--       North Star (ops.connections) and the class rule
--       (analytics.reporting_class) are unchanged: neither leaves the founder
--       out.
--   Viewed state: its two readers outside the social core,
--       ops.creator_insights and analytics.activation_member_rows, are owner
--       only (no client role, not even the service role); the views over the
--       per-member rows are owner only; the per-member rows carry no post,
--       creator or viewer column; the insights name no person and list only
--       the creator's own posts; members reach the insights only through
--       app_creator_insights, for themselves (social.current_member()), and
--       the founder reaches the per-member rows only through the activation
--       measures report (aggregates). Nothing else calls them: no settlement,
--       qualification, eligibility, points or rewards function.
--   F10 to F12: the sample creator earnings refresh runs the existing
--       qualification check and release and writes no qualification or
--       decision itself; no sim function tells sample creators, synthetic
--       accounts or reporting classes apart, except the guard that keeps a
--       sample account from earning consumer points (20270121000000); the
--       content advertising split is 40/20/40.
-- Catalog reads only. Skipped until 20270124000000 is applied.

\set ON_ERROR_STOP on
select coalesce((select position('founder_activity' in p.prosrc) > 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'ops' and p.proname = 'reporting_classes_report'), false) as founder_reporting_applied \gset
\if :founder_reporting_applied

do $$
declare
  bad text[] := '{}';
  fn text;
  src text;
  r record;
  reports constant text[] := array['ops.reporting_classes_report(integer)', 'ops.activation_measures_report()'];
  founder_fns constant text[] := array['public.app_founder_reporting_classes(integer)', 'public.app_founder_activation_measures()'];
  viewed_readers constant text[] := array['ops.creator_insights(uuid, integer)', 'analytics.activation_member_rows()'];
  member_views constant text[] := array['analytics.activation_members', 'analytics.activation_measures', 'analytics.activation_by_link'];
begin
  -- 1. F13: the founder's share, owner only, the founder identified by the founder cohort.
  foreach fn in array reports loop
    select p.prosrc, p.prosecdef, p.provolatile, p.proconfig into r from pg_proc p where p.oid = fn::regprocedure;
    if not r.prosecdef or r.provolatile <> 's' or coalesce(array_to_string(r.proconfig, ','), '') not like '%search_path=""%' then
      bad := bad || (fn || ' is not a stable security definer with an empty search path');
    end if;
    if has_function_privilege('public', fn, 'execute') or has_function_privilege('anon', fn, 'execute')
       or has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('service_role', fn, 'execute') then
      bad := bad || (fn || ' is callable by a client role');
    end if;
    if position('''founder_activity''' in r.prosrc) = 0 or position('a.cohort = ''founder''' in r.prosrc) = 0 then
      bad := bad || (fn || ' does not report the founder''s share by the founder cohort');
    end if;
    if r.prosrc ~* '\m(insert|update|delete)\M' then
      bad := bad || (fn || ' writes');
    end if;
  end loop;
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.reporting_classes_report(integer)'::regprocedure);
  if position('''by_founder''' in src) = 0 or position('''with_founder_content''' in src) = 0 or position('''excluding_founder''' in src) = 0
     or position('''founder_dependent''' in src) = 0 or position('''class_3_isolation''' in src) = 0 or position('''connections_this_week''' in src) = 0 then
    bad := bad || 'the reporting classes report lacks a founder breakdown or an earlier key'::text;
  end if;
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.activation_measures_report()'::regprocedure);
  if position('''class_1_activated_7d_excluding_founder''' in src) = 0 or position('''by_class''' in src) = 0 or position('''by_link''' in src) = 0 then
    bad := bad || 'the activation measures report lacks the founder breakdown or an earlier key'::text;
  end if;
  foreach fn in array founder_fns loop
    src := (select p.prosrc from pg_proc p where p.oid = fn::regprocedure);
    if not (select p.prosecdef from pg_proc p where p.oid = fn::regprocedure) or (select p.prorettype <> 'jsonb'::regtype from pg_proc p where p.oid = fn::regprocedure)
       or has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute')
       or position('social.current_founder()' in src) = 0 or src !~ 'return ops\.(reporting_classes|activation_measures)_report\(' then
      bad := bad || (fn || ' is not a founder-only call of its ops report answering jsonb');
    end if;
  end loop;
  -- The North Star and the class rule are unchanged: the founder is flagged (founder_dependent), never left out.
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.connections(timestamptz, timestamptz)'::regprocedure);
  if (select count(*) from regexp_matches(src, 'founder', 'g')) <> 1 or position('m.cohort = ''founder''' in src) = 0
     or (select array_to_string(p.proargnames, ',') from pg_proc p where p.oid = 'ops.connections(timestamptz, timestamptz)'::regprocedure)
        <> 'p_from,p_to,consumer,creator,test,founder_dependent' then
    bad := bad || 'the North Star (ops.connections) does more with the founder than flag founder-dependent pairs'::text;
  end if;
  if (select p.prosrc ~ 'founder' from pg_proc p where p.oid = 'analytics.reporting_class(uuid, uuid)'::regprocedure) then
    bad := bad || 'the reporting class rule treats the founder apart'::text;
  end if;

  -- 2. Viewed state: the two readers outside the social core.
  foreach fn in array viewed_readers loop
    if has_function_privilege('public', fn, 'execute') or has_function_privilege('anon', fn, 'execute')
       or has_function_privilege('authenticated', fn, 'execute') or has_function_privilege('service_role', fn, 'execute') then
      bad := bad || (fn || ' is callable by a client role');
    end if;
  end loop;
  foreach fn in array member_views loop
    if has_table_privilege('anon', fn, 'select') or has_table_privilege('authenticated', fn, 'select') or has_table_privilege('service_role', fn, 'select') then
      bad := bad || (fn || ' is readable by a client role');
    end if;
  end loop;
  -- The per-member rows: first moments and flags only, never a post, a creator or a viewer.
  if exists (select 1 from pg_proc p, unnest(p.proargnames, p.proargmodes) a(name, mode)
             where p.oid = 'analytics.activation_member_rows()'::regprocedure and a.mode = 't'
               and a.name in ('post_id', 'creator_id', 'author_id', 'viewer_id', 'viewed_at', 'opened_at', 'body', 'excerpt')) then
    bad := bad || 'analytics.activation_member_rows answers a post, creator or viewer'::text;
  end if;
  -- The insights: counts and the creator's own posts; no key names a person.
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.creator_insights(uuid, integer)'::regprocedure);
  if src ~ '''(viewer_id|viewer|viewers|user_id|member_id|follower_id|fan_id|username|display_name|email)'''
     or position('from social.posts s where s.author_id = v_uid and s.deleted_at is null and s.created_at >= v_from - interval ''21 days''' in src) = 0
     or position('count(distinct x.viewer_id)' in src) = 0 then
    bad := bad || 'ops.creator_insights names a person or lists posts other than the creator''s own'::text;
  end if;
  -- Members: only their own, through app_creator_insights (one integer argument, the caller from social.current_member()).
  select p.prosrc, p.pronargs, p.proargtypes::text as args into r from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure;
  if r.pronargs <> 1 or position('v_uid uuid := social.current_member();' in r.prosrc) = 0
     or (select count(*) from regexp_matches(r.prosrc, 'ops\.creator_insights\(', 'g')) <> 1 or position('ops.creator_insights(v_uid, p_days)' in r.prosrc) = 0
     or has_function_privilege('anon', 'public.app_creator_insights(integer)', 'execute') then
    bad := bad || 'app_creator_insights does not answer only the signed-in member''s own insights'::text;
  end if;
  -- Callers: nothing else reaches them, so no settlement, qualification, eligibility, points or rewards function does.
  for r in select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~ '\mops\.creator_insights\M'
             and (n.nspname, p.proname) not in (('public', 'app_creator_insights'), ('ops', 'sample_creators_report'), ('ops', 'creator_insights')) loop
    bad := bad || (r.name || ' calls ops.creator_insights');
  end loop;
  for r in select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname not in ('pg_catalog', 'information_schema')
             and p.prosrc ~ '\manalytics\.(activation_member_rows|activation_members|activation_measures|activation_by_link)\M'
             and (n.nspname, p.proname) not in (('ops', 'activation_measures_report'), ('analytics', 'activation_member_rows')) loop
    bad := bad || (r.name || ' reads the per-member activation rows');
  end loop;
  if exists (select 1 from pg_depend d join pg_rewrite rw on rw.oid = d.objid join pg_class v on v.oid = rw.ev_class
             where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_proc'::regclass
               and d.refobjid = 'analytics.activation_member_rows()'::regprocedure
               and v.oid <> 'analytics.activation_members'::regclass)
     or exists (select 1 from pg_depend d join pg_rewrite rw on rw.oid = d.objid join pg_class v on v.oid = rw.ev_class
                where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass
                  and d.refobjid = 'analytics.activation_members'::regclass
                  and v.oid not in ('analytics.activation_members'::regclass, 'analytics.activation_measures'::regclass, 'analytics.activation_by_link'::regclass)) then
    bad := bad || 'another view reads the per-member activation rows'::text;
  end if;

  -- 3. F10 to F12: the existing engine, no special treatment of sample creators in it.
  src := (select p.prosrc from pg_proc p where p.oid = 'ops.sample_creator_earnings_refresh(text, uuid, text)'::regprocedure);
  if position('sim.check_qualification(p_user, ''creator'')' in src) = 0 or position('sim.release_qualified(p_user)' in src) = 0
     or src ~* '(insert\s+into|update|delete\s+from)\s+sim\.' or src ~ 'qualification_decisions' then
    bad := bad || 'the sample creator earnings refresh does more than run the existing qualification check and release'::text;
  end if;
  for r in select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'sim' and p.proname <> 'sample_award_guard'
             -- Active points (20270207000000, check 165): a sample creator earns none, as under the Rewards Rules (section 2).
             and p.proname <> 'active_points_from_views'
             and p.prosrc ~ '\m(ops\.(is_sample|is_managed|is_synthetic|managed_accounts|synthetic_accounts)|analytics\.reporting_class)\M' loop
    bad := bad || ('sim.' || r.proname || ' tells sample creators, synthetic accounts or reporting classes apart');
  end loop;
  if (select (s.creator_cents, s.pool_cents, s.splitpost_cents) <> (4000::bigint, 2000::bigint, 4000::bigint) from sim.split('content_ad', 10000) s) then
    bad := bad || 'the content advertising split is not 40/20/40'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: founder reporting identity and safeguards: %', bad;
  end if;
  raise notice 'PASS: founder reporting identity (20270124000000): founder_activity in the reporting classes and activation measures, by the founder cohort, owner only; the North Star and the class rule unchanged; viewed state read outside the social core only by two owner-only functions, members only their own insights, nothing in settlement, qualification or rewards reading them; the sample creator refresh runs the existing check; no sim function treats sample creators apart; the split is 40/20/40';
end $$;

\else
\echo 'Skipped 092_founder_reporting_identity.sql: 20270124000000 is not applied here.'
\endif
