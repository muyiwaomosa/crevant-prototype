-- Staging-safe, read-only: SP-MVP-EXT-001 integration (20270106500000) and
-- the separation of streams A, B and C from Home, Discover, ads and rewards.
-- Catalog reads only. Skipped until applied.
--
-- Proves:
--   * the classifier snapshot exists, is server only, and reads only the taxonomy;
--   * the observed creator profile and the backfill are members only, owner-run,
--     empty search path, refuse or answer nothing while their switches are off,
--     and only the founder may read another member's observed profile;
--   * the observed profile never reads or writes the declared profile, the focus
--     store, problems or perspectives, and no other function reads it;
--   * labels (intel), the focus store, the creator profile store and the reading
--     records never reach Home, Discover, ads or rewards: no function in the ads
--     or sim schemas reads intel, focus or the taxonomy; no function writes
--     social.posts.topic from intel; the feed, ranking and ad functions read none of it;
--   * app_features names every SP-MVP-EXT-001 switch.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_observed_creator_profile(uuid)') is not null as integration_applied \gset
\if :integration_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
  r record;
begin
  -- The snapshot: server only, reads the taxonomy only.
  if has_function_privilege('authenticated', 'taxonomy.classifier_snapshot()', 'EXECUTE')
     or has_function_privilege('anon', 'taxonomy.classifier_snapshot()', 'EXECUTE') then
    bad := bad || 'members can call taxonomy.classifier_snapshot'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'taxonomy.classifier_snapshot()'::regprocedure);
  -- Outcomes: none offered (20270106500000), or, from B2 (20270109000000), offered only while the
  -- classification_outcomes switch (created off) is on; then capabilities too, and nothing else changes.
  if src ~ '(intel\.|social\.|focus\.|sim\.|ads\.)' or position('d.status = ''active''' in src) = 0
     or (position('''outcome'', ''[]''::jsonb' in src) = 0
         and (position('ops.feature_on(''classification_outcomes'')' in src) = 0
              or position('(sw.outcomes_on and d.kind in (''outcome'', ''capability''))' in src) = 0)) then
    bad := bad || 'taxonomy.classifier_snapshot reads beyond the active taxonomy, or offers inactive ids or outcomes'::text;
  end if;

  -- The two functions: members only, owner-run, empty search path, gated by the existing switches.
  foreach f in array array['public.app_observed_creator_profile(uuid)', 'public.app_founder_classification_backfill(integer, text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || (f || ': wrong grants');
    end if;
    if not (select p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') = 'search_path=""' from pg_proc p where p.oid = f::regprocedure) then
      bad := bad || (f || ': not security definer with an empty search path');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_observed_creator_profile(uuid)'::regprocedure);
  if position('social.current_member()' in src) = 0 or position('perform social.current_founder();' in src) = 0
     or position('not ops.feature_on(''content_classification'') or not ops.feature_on(''creator_profiles'')' in src) = 0
     or (position('''opt_in'', ''pending_p18''' in src) = 0
         -- 20270108000000 (A2, P18): pending until observed_summary_consent is on, then the creator's own decision (check 068).
         and not (position('v_opt_in := ''pending_p18''' in src) > 0 and position('signals.consent_state(v_target, ''recommendation_signal'')' in src) > 0)) then
    bad := bad || 'app_observed_creator_profile: not own or founder only, not gated by both switches, or P18 not marked pending'::text;
  end if;
  if src ~ 'social\.creator_(purposes|subjects|outcomes|background|profile_settings|topics)|focus\.|insert |update |delete '
     or src ~ '''(problem|perspective)''' then
    bad := bad || 'app_observed_creator_profile reads or writes the declared profile or focus store, or uses problems or perspectives'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_founder_classification_backfill(integer, text)'::regprocedure);
  if position('social.current_founder()' in src) = 0 or position('if not ops.feature_on(''content_classification'') then' in src) = 0
     or position('intel.gate(v_est)' in src) = 0 or position('order by p.created_at desc' in src) = 0 or position('p_limit > 500' in src) = 0 then
    bad := bad || 'app_founder_classification_backfill: not founder only, not refused while off, not capped by the gate and count, or not newest first'::text;
  end if;

  -- Nobody else reads the observed profile.
  for r in
    select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~ 'app_observed_creator_profile'
      and p.oid <> 'public.app_observed_creator_profile(uuid)'::regprocedure
  loop
    bad := bad || (r.name || ' reads the observed creator profile');
  end loop;

  -- Separation: ads and rewards never read labels, the focus store, the creator profile store or the taxonomy.
  for r in
    select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('ads', 'sim')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '(\mintel\.|\mfocus\.|\mtaxonomy\.|social\.creator_(purposes|subjects|outcomes|background))'
  loop
    bad := bad || (r.name || ' (ads or rewards) reads classification, focus, taxonomy or declared creator data');
  end loop;
  -- Home, Discover ranking, ad matching and creator insights read none of it. (D7, 20270118100000: today's Discover
  -- reads a post's creator subject through discover.post_subjects only; checks 073 and 074 hold it to that.)
  for r in
    select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'ads' or (n.nspname = 'public' and (p.proname in ('app_discover_feed', 'app_discover', 'app_home_feed_page', 'app_feed',
             'app_feed_items_page', 'app_feed_resurfaced', 'app_suggested_creators', 'app_discover_people', 'app_ad_for',
             'app_creator_insights', 'app_my_audience_summary', 'app_my_top_posts', 'app_post_insights_detail')
             or p.proname like 'app\_post\_connection%')))
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '(\mintel\.|post_labels|\mfocus\.|\mtaxonomy\.|reading_(sessions|qualifications)|app_observed_creator_profile)'
  loop
    bad := bad || (r.name || ' (Home, Discover, ads or insights) reads labels, focus, taxonomy or reading records');
  end loop;
  -- posts.topic (what Discover and ads use) is never written from classification.
  for r in
    select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname in ('intel', 'taxonomy', 'focus') or p.prosrc ~ 'intel\.')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* 'update\s+social\.posts'
  loop
    bad := bad || (r.name || ' writes social.posts');
  end loop;

  -- app_features names every SP-MVP-EXT-001 switch that exists.
  foreach f in array array['focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions'] loop
    if exists (select 1 from ops.feature_switches where feature = f)
       and position(format('%L, ops.feature_on(%L)', f, f) in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
      bad := bad || ('app_features does not name ' || f);
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: intelligence integration: %', bad;
  end if;
  raise notice 'PASS: intelligence integration: snapshot server only; observed profile own or founder only, switched, P18 pending; backfill founder only, capped, newest first; ads, rewards, Home, Discover and insights read no labels, focus, taxonomy or reading records; posts.topic never written; app_features names every switch';
end $$;

\else
\echo 'Skipped 066_intelligence_integration.sql: 20270106500000 is not applied here.'
\endif
