-- Staging-safe, read-only: SP-MVP-EXT-001 round 3 stream A (20270114000000).
-- The classification gate fails closed and shadow mode keeps labels away from
-- Discover, ads, rewards and Home:
--   * intel.gate names every refusal, prices_not_set included, and checks the
--     switch, the caps, the real provider switch, shadow mode and the prices
--     before it compares any spend;
--   * every reader of intel.post_labels outside the classification schema is
--     either the author's or the founder's own view, a worker function, or a
--     Discover reader that requires content_classification on AND shadow mode
--     off; the one exception (founder, Dec 5, 2026, 20270117000000) is a
--     creator's own labels: the author's own write, and Discover's creator
--     subject reader, which reads only source creator labels and only while
--     goal_discover is on (since D7, 20270118100000: while creator_profiles
--     is on; check 083 holds both to that);
--   * nothing in the ads or sim (points, rewards, loyalty) schemas and no Home
--     feed function reads labels, directly or through the Discover readers.
-- Catalog reads only. Skipped until classification is applied.

\set ON_ERROR_STOP on
select to_regnamespace('intel') is not null as classification_applied \gset
\if :classification_applied

do $$
declare
  src text := (select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'intel' and p.proname = 'gate');
  st text;
  pos integer;
  last_pos integer := 0;
  unguarded text[];
  leaks text[];
begin
  if src is null then
    raise exception 'FAIL: classification fail closed: intel.gate is missing';
  end if;
  -- Every refusal, in the order it is decided: nothing about spend is consulted before the switches, caps and prices.
  foreach st in array array['''off''', '''caps_not_set''', '''real_provider_off''', '''shadow_required''', '''prices_not_set''',
                             '''monthly_cap_reached''', '''daily_cap_reached''', '''no_taxonomy'''] loop
    pos := strpos(src, 'v_state := ' || st);
    if pos = 0 or pos < last_pos then
      raise exception 'FAIL: classification fail closed: intel.gate does not decide % (or not in the fail-closed order)', st;
    end if;
    last_pos := pos;
  end loop;
  if src !~ 'price_input_per_mtok_usd > 0 and s\.price_output_per_mtok_usd > 0' then
    raise exception 'FAIL: classification fail closed: intel.gate does not refuse an external provider with a zero price';
  end if;

  -- Readers of labels outside intel: own views (author, founder), the worker, or Discover behind the switch and shadow mode.
  select coalesce(array_agg(distinct n.nspname || '.' || p.proname), '{}') into unguarded
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('intel', 'pg_catalog', 'information_schema')
    and p.prosrc ~ 'intel\.post_labels'
    and not (n.nspname = 'public' and p.proname ~ '^(svc_classify_|app_founder_|app_my_|app_remove_post_label$|app_propose_post_label$|app_withdraw_label_proposal$|app_observed_creator_profile$)')
    and not (p.prosrc ~ 'shadow_mode' and p.prosrc ~ 'content_classification')
    -- Creator labels (20270117000000): the author's own write, and Discover's creator subject reader, which must read
    -- only source creator labels and only while goal_discover is on (creator_profiles since D7, 20270118100000).
    and not (n.nspname = 'public' and p.proname = 'app_set_post_labels')
    -- SP-ACT-001 (20270121000000): the sample publishing worker writes its own new post's creator labels as
    -- app_set_post_labels does, only while creator_profiles is on (check 089); it reads no label.
    and not (n.nspname = 'ops' and p.proname = 'sample_publish_one'
             and p.prosrc ~ 'ops\.feature_on\(''creator_profiles''\)' and p.prosrc !~ 'from intel\.post_labels')
    -- SP-ACT-001 visual content (20270125000000): when a photo and its alt text are added to a published sample post,
    -- this helper moves that one post's own creator labels to its new content hash. One update, no read of labels.
    and not (n.nspname = 'ops' and p.proname = 'sample_rehash_labels'
             and p.prosrc ~ 'update intel\.post_labels l set content_hash' and p.prosrc ~ 'l\.post_id = p_post' and p.prosrc ~ 'l\.source = ''creator'''
             and p.prosrc !~ 'from intel\.post_labels' and (select count(*) from regexp_matches(p.prosrc, 'intel\.post_labels', 'g')) = 1)
    -- SP-UX-002 v1.3 (20270126000000): public post topics read only the creator's own topic labels of visible posts,
    -- only while ux13_post_layout is on, in one read.
    and not (n.nspname = 'public' and p.proname = 'app_post_topics'
             and p.prosrc ~ 'x\.source = ''creator''' and p.prosrc ~ 'x\.facet = ''topic'''
             and p.prosrc ~ 'ops\.feature_on\(''ux13_post_layout''\)'
             and (select count(*) from regexp_matches(p.prosrc, 'intel\.post_labels', 'g')) = 1)
    -- SP-UX-002 v1.3 S4 (20270126300000): topic pages read only the creator's own topic and subject labels, accepted
    -- or confirmed, only while ux13_discover is on, in one read, and nothing else of the intel schema.
    and not (n.nspname = 'public' and p.proname = 'app_topic_posts'
             and p.prosrc ~ 'x\.source = ''creator''' and p.prosrc ~ 'x\.facet in \(''topic'', ''interest''\)'
             and p.prosrc ~ 'x\.review_state in \(''accepted'', ''confirmed''\)'
             and p.prosrc ~ 'ops\.feature_on\(''ux13_discover''\)'
             and (select count(*) from regexp_matches(p.prosrc, 'intel\.post_labels', 'g')) = 1
             and (select count(*) from regexp_matches(p.prosrc, 'intel\.', 'g')) = 1)
    -- SP-UX-002 v1.3 S5 (20270126600000): Home suggestions read only the creator's own topic and subject labels of
    -- the given posts, accepted or confirmed, only while ux13_home_suggestions is on, in one read of intel. Home itself
    -- (app_home_*) still never reads labels (checked below).
    and not (n.nspname = 'ops' and p.proname = 'home_topic_labels'
             and p.prosrc ~ 'x\.source = ''creator''' and p.prosrc ~ 'x\.facet in \(''topic'', ''interest''\)'
             and p.prosrc ~ 'x\.review_state in \(''accepted'', ''confirmed''\)'
             and p.prosrc ~ 'ops\.feature_on\(''ux13_home_suggestions''\)'
             and (select count(*) from regexp_matches(p.prosrc, 'intel\.', 'g')) = 1)
    -- SP-UX-002 v1.3 measures (20270126600000, AC-10-2): topics per post reads only the count of the creator's own
    -- topic labels, accepted or confirmed, in one read of intel, and returns counts only (topics, posts); it is read
    -- only by the founder's ops.home_measures_report (checked in 820).
    and not (n.nspname = 'ops' and p.proname = 'post_topic_counts'
             and p.prosrc ~ 'x\.source = ''creator''' and p.prosrc ~ 'x\.facet = ''topic'''
             and p.prosrc ~ 'x\.review_state in \(''accepted'', ''confirmed''\)'
             and p.prosrc ~ 'pg_catalog\.count\(distinct x\.node_id\) from intel\.post_labels x'
             and pg_get_function_result(p.oid) = 'TABLE(topics integer, posts bigint)'
             and (select count(*) from regexp_matches(p.prosrc, 'intel\.', 'g')) = 1)
    and not (n.nspname = 'discover' and p.proname = 'creator_subjects'
             and p.prosrc ~ 'x\.source = ''creator''' and p.prosrc ~ 'ops\.feature_on\(''(goal_discover|creator_profiles)''\)'
             and (select count(*) from regexp_matches(p.prosrc, 'intel\.post_labels', 'g')) = 1);
  if cardinality(unguarded) > 0 then
    raise exception 'FAIL: classification fail closed: labels are read outside the classification views without the switch and shadow mode: %', unguarded;
  end if;

  -- Ads, points, rewards and loyalty (sim) and Home never read labels, directly or through Discover's readers.
  select coalesce(array_agg(distinct n.nspname || '.' || p.proname), '{}') into leaks
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname in ('ads', 'sim') or (n.nspname = 'public' and p.proname ~ '^(app_home|app_feed|app_ads|app_points|app_reward|app_loyalty|app_my_points|app_boost)'))
    and p.prosrc ~ '(intel\.|discover\.post_labels|discover\.creator_observed_topics)';
  if cardinality(leaks) > 0 then
    raise exception 'FAIL: classification fail closed: ads, rewards, loyalty or Home read labels: %', leaks;
  end if;
  raise notice 'PASS: classification fail closed: the gate refuses (off, caps, real provider, shadow, prices, monthly, daily, taxonomy) before spending; labels reach Discover only with the switch on and shadow mode off, and never ads, rewards or Home';
end $$;

\else
\echo 'Skipped 079_classification_fail_closed.sql: 20270105000000 is not applied here.'
\endif
