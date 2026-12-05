-- Staging-safe, read-only: SP-UX-003 D7, Discover eligibility (20270118100000).
--   * the three new reads (app_discover_topics, app_discover_topic_posts,
--     app_discover_people_cards) run as their owner with an empty search
--     path, for signed-in members only (never visitors);
--   * discover.post_subjects and discover.creator_subjects are server only;
--     the subject reader is gated on creator_profiles and reads only accepted
--     creator subject labels of visible posts; post_subjects reads labels only
--     through it;
--   * every Discover read keeps the exclusions: live posts only (a hide sets
--     deleted_at), never the member's own, 30 days, followed and muted
--     creators left out, visible members only (blocks either way, suspension);
--   * no new read uses popularity, rewards, ads, the focus store or a private
--     creator profile field, and the People cards return no follower count.
-- Catalog reads only. Skipped until 20270118100000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_discover_topics()') is not null as discover_d7_applied \gset
\if :discover_d7_applied

do $$
declare
  bad text[] := '{}';
  fn text;
  src text;
  readers constant text[] := array['public.app_discover_topics()', 'public.app_discover_topic_posts(text, integer)',
                                   'public.app_discover_people_cards(text, text, integer)'];
  forbidden constant text := '(social\.(post_views|post_opens|shares|share_events|video_sessions|video_plays)\M|\msim\.|\mads\.|reading_(sessions|qualifications)|follower_count|followers_count|discover_repost_lift|post_connection|profile_scores|points|ledger|reward|\mearnings?\M|\mfocus\.|member_selections|aspiration|creator_outcomes|creator_background|background_description|creator_purposes)';
begin
  -- 1. The new reads.
  foreach fn in array readers loop
    if not (select p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
            from pg_proc p where p.oid = fn::regprocedure) then
      bad := bad || (fn || ' does not run as its owner with an empty search path');
    end if;
    if has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute') then
      bad := bad || (fn || ' is not for signed-in members only');
    end if;
    src := regexp_replace((select p.prosrc from pg_proc p where p.oid = fn::regprocedure), '--[^\n]*', '', 'g');
    if position('social.current_member()' in src) = 0 then
      bad := bad || (fn || ' does not check membership');
    end if;
    -- The displayed like count is the only read of likes (as Discover has always shown it).
    if replace(replace(src, '(select count(*) from social.likes l where l.post_id = s.id)', ''),
               'exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid)', '') ~* forbidden
       or replace(replace(src, '(select count(*) from social.likes l where l.post_id = s.id)', ''),
               'exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid)', '') ~ 'social\.likes' then
      bad := bad || (fn || ' reads popularity, rewards, ads, focus or a private creator profile field');
    end if;
  end loop;
  if pg_get_function_result('public.app_discover_people_cards(text, text, integer)'::regprocedure) ~ 'follower'
     or position('member_topics' in regexp_replace((select prosrc from pg_proc where oid = 'public.app_discover_people_cards(text, text, integer)'::regprocedure), '--[^\n]*', '', 'g')) = 0 then
    bad := bad || 'app_discover_people_cards returns a follower count, or does not decide its reason from the member''s own interests'::text;
  end if;

  -- 2. The subject readers.
  foreach fn in array array['discover.post_subjects(uuid[])', 'discover.creator_subjects(uuid[], bigint)'] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
       or has_function_privilege('service_role', fn, 'execute') then
      bad := bad || (fn || ' is callable by a client role');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'discover.creator_subjects(uuid[], bigint)'::regprocedure);
  if position('ops.feature_on(''creator_profiles'')' in src) = 0 or position('x.source = ''creator''' in src) = 0
     or position('x.facet = ''interest''' in src) = 0 or position('p.deleted_at is null and p.hidden_at is null' in src) = 0 then
    bad := bad || 'discover.creator_subjects is not the creator_profiles-gated reader of accepted creator subjects of visible posts'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'discover.post_subjects(uuid[])'::regprocedure);
  if position('discover.creator_subjects(' in src) = 0 or src ~ '\mintel\.' then
    bad := bad || 'discover.post_subjects reads labels other than through discover.creator_subjects'::text;
  end if;

  -- 3. The exclusions, in every Discover read of posts.
  foreach fn in array array['public.app_discover_feed(text, integer)', 'public.app_discover_content(text, integer)',
                            'public.app_discover_topic_posts(text, integer)', 'public.app_discover_empty_reason()'] loop
    src := (select prosrc from pg_proc where oid = fn::regprocedure);
    if position('s.deleted_at is null' in src) = 0 or position('s.author_id <> v_uid' in src) = 0
       or position('interval ''30 days''' in src) = 0 or position('social.visible_members' in src) = 0
       or position('from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id' in src) = 0
       or position('from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id' in src) = 0 then
      bad := bad || (fn || ' lost an exclusion (deleted or hidden, own, 30 days, visible members, follows, mutes)');
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: discover eligibility: %', bad;
  end if;
  raise notice 'PASS: discover eligibility (20270118100000): the three new reads run as their owner for signed-in members only, without popularity, rewards, ads, focus or private creator fields (no follower count); creator subjects are server only, behind creator_profiles, accepted creator labels of visible posts only; every Discover read keeps its exclusions (deleted or hidden, own, 30 days, visible members, follows, mutes)';
end $$;

\else
\echo 'Skipped 086_discover_eligibility.sql: 20270118100000 is not applied here.'
\endif
