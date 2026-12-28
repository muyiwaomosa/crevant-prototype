-- Staging-safe, read-only: SP-UX-002 v1.3 as released to member Production (20270126000000, 20270126100000,
-- 20270126300000, 20270126600000; the Group D migrations 20270126400000 and 20270126500000 stay held).
--   * the ten v1.3 switches exist, and the Group D switches (feedback_recognition, community_champions) are off while
--     their migrations are not recorded (a switch can never be on without what it switches);
--   * the v1.3 member functions are callable by signed-in members only (never anon), and the server functions
--     (analytics and ops) by no client role;
--   * every function of the four migrations is security definer with an empty search path;
--   * the v1.3 tables are private (row level security on, no anon or authenticated privilege).
-- Catalog and switch reads only: it holds before and after Groups A and B are activated.
-- Skipped until 20270126600000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_home_show_fewer(text)') is not null as ux13_applied \gset
\if :ux13_applied

do $$
declare
  bad text[] := '{}';
  f text;
  r text;
  member_fns text[] := array['public.app_post_topics(uuid[])', 'public.app_my_feedback(integer)',
                             'public.app_home_page(text, timestamptz, uuid, integer)', 'public.app_my_interests()',
                             'public.app_set_my_interests(text[], boolean, boolean)', 'public.app_topic_catalog()',
                             'public.app_topic_posts(text, timestamptz, uuid, integer, text)', 'public.app_popular_posts(text, integer)',
                             'public.app_search_all(text)', 'public.app_discover_creators(text, integer)',
                             'public.app_home_show_fewer(text)', 'public.app_founder_home_measurement(integer)',
                             'public.app_founder_home_recommendations()', 'public.app_founder_feedback_link(uuid, uuid)'];
  server_fns text[];
  tables text[] := array['social.member_interest_nodes', 'sim.recognition_awards', 'ops.ux13_settings', 'analytics.home_served',
                         'analytics.home_loads', 'analytics.home_post_measures', 'analytics.home_measure_runs',
                         'social.member_interest_settings', 'ops.home_alerts', 'ops.home_daily_checks', 'analytics.home_reach_daily',
                         'analytics.home_reach_states', 'social.member_topic_snoozes', 'analytics.home_mix_daily'];
  t text;
begin
  -- The switches.
  if (select count(*) from ops.feature_switches s where s.feature in ('ux13_navigation', 'ux13_post_layout', 'ux13_layout',
        'ux13_three_topics', 'ux13_my_interests', 'ux13_discover', 'ux13_feedback', 'ux13_home_suggestions',
        'feedback_recognition', 'community_champions')) <> 10 then
    bad := bad || 'the ten v1.3 switches are not all there'::text;
  end if;
  if to_regprocedure('public.app_champions(text)') is null and ops.feature_on('community_champions') then
    bad := bad || 'community_champions is on without its migration'::text;
  end if;
  if to_regprocedure('public.app_my_feedback_recognition()') is null and ops.feature_on('feedback_recognition') then
    bad := bad || 'feedback_recognition is on without its migration'::text;
  end if;
  -- Member functions: signed-in members only.
  foreach f in array member_fns loop
    if has_function_privilege('anon', f, 'execute') then
      bad := bad || format('%s is callable by anon', f);
    end if;
    if not has_function_privilege('authenticated', f, 'execute') then
      bad := bad || format('%s is not callable by signed-in members', f);
    end if;
  end loop;
  -- Server functions of the four migrations (analytics and ops schemas): no client role.
  select array_agg(p.oid::regprocedure::text) into server_fns from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname, p.proname) in (('analytics', 'home_measure'), ('analytics', 'home_measure_healthy'), ('analytics', 'home_reach_collect'),
        ('analytics', 'home_reach_evaluate'), ('analytics', 'home_reach_pairs'), ('ops', 'home_comparison_bucket'), ('ops', 'home_coverage_check'),
        ('ops', 'home_daily_check'), ('ops', 'home_in_comparison'), ('ops', 'home_measurement_report'), ('ops', 'home_measures_report'),
        ('ops', 'home_mix_record'), ('ops', 'home_recommendations_report'), ('ops', 'home_record'), ('ops', 'home_suggest'),
        ('ops', 'home_suspend'), ('ops', 'home_topic_labels'), ('ops', 'post_topic_counts'), ('ops', 'topic_page_record'));
  if coalesce(cardinality(server_fns), 0) < 19 then
    bad := bad || format('expected the 19 v1.3 server functions, found %s', coalesce(cardinality(server_fns), 0));
  end if;
  foreach f in array coalesce(server_fns, '{}') loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'execute') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_proc p
             where p.oid = any ((member_fns || coalesce(server_fns, '{}'))::regprocedure[])
               and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%')) then
    bad := bad || 'a v1.3 function is not security definer with an empty search path'::text;
  end if;
  -- Private tables.
  foreach t in array tables loop
    if to_regclass(t) is null then
      bad := bad || format('%s is missing', t);
    elsif not (select c.relrowsecurity from pg_class c where c.oid = t::regclass)
          or has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')
          or has_table_privilege('anon', t, 'insert') or has_table_privilege('authenticated', t, 'insert') then
      bad := bad || format('%s is not private', t);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-UX-002 v1.3 released set: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-UX-002 v1.3 released set: switches present (Group D off without its migrations), member functions for signed-in members only, server functions and tables private, every function security definer with an empty search path';
end $$;

\else
\echo 'Skipped 097_ux13_groups_ab.sql: 20270126600000 is not applied here'
\endif
