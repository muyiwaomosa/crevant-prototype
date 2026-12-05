-- Staging-safe, read-only: SP-MVP-EXT-001 stream D (20270111000000), what
-- the Discover ranking must never use and what it must never touch.
-- Catalog reads only. Skipped until applied.
--
-- Proves:
--   * relevance never comes from popularity or rewards: no Discover ranking
--     function reads likes, views, opens, outside shares, video sessions,
--     reading records, follower counts, the repost lift, scores, points,
--     ledgers, rewards, earnings, sim.* or ads.*; For you reads likes only
--     for the two display columns Discover has always shown;
--   * private sensitive preferences never reach advertising: no function in
--     the ads schema, and no ad function in public, reads the discover
--     schema, the focus store or the member's Discover settings; and the
--     Discover ranking reads nothing of ads;
--   * Home and today's Discover are untouched: the Home feed functions and
--     app_discover_feed read nothing of the new ranking, the goal_discover
--     switch, the focus store or labels; since D7 (20270118100000) today's
--     Discover reads one thing of it: a post's creator subject, through
--     discover.post_subjects (behind creator_profiles).

\set ON_ERROR_STOP on
select to_regprocedure('public.app_discover_for_you(integer)') is not null as discover_ranking_applied \gset
\if :discover_ranking_applied

do $$
declare
  bad text[] := '{}';
  r record;
  code text;
  -- What relevance must never be built from (comments removed first).
  forbidden constant text := '(social\.(likes|post_views|post_opens|shares|share_events|video_sessions|video_plays)\M|\msim\.|\mads\.|\mintel\.reading|reading_(sessions|qualifications)|follower_count|followers_count|discover_repost_lift|post_connection|connection_progress|profile_scores|points|ledger|reward|\mearnings?\M|payout|wallet|\mlevel\M)';
begin
  -- Self-test of the reading: a reference is found, a comment is not.
  if regexp_replace('select 1 -- from social.likes', '--[^\n]*', '', 'g') ~* forbidden
     or not ('select count(*) from social.likes l' ~* forbidden) or not ('select sum(points) from x' ~* forbidden) then
    bad := bad || 'the popularity check cannot tell a reference from a comment'::text;
  end if;

  -- 1. The ranking itself.
  for r in
    select p.oid::regprocedure::text as name, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as code
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discover'
  loop
    if r.code ~* forbidden then
      bad := bad || (r.name || ' reads popularity, rewards or ads');
    end if;
  end loop;
  -- For you: the two display columns only.
  code := replace(replace(regexp_replace((select prosrc from pg_proc where oid = 'public.app_discover_for_you(integer)'::regprocedure), '--[^\n]*', '', 'g'),
                          '(select count(*) from social.likes l where l.post_id = s.id)', ''),
                  'exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid)', '');
  if code ~* forbidden then
    bad := bad || 'app_discover_for_you reads popularity, rewards or ads beyond the displayed like count'::text;
  end if;

  -- 2. Advertising never reads private preferences.
  for r in
    select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname in ('ads', 'sim') or (n.nspname = 'public' and (p.proname like 'app\_ad%' or p.proname like 'app\_founder\_ad%'
                                                                       or p.proname like 'svc\_ad%' or p.proname like '%sponsor%')))
      and regexp_replace(coalesce(p.prosrc, ''), '--[^\n]*', '', 'g') ~ '(\m"?discover"?\.|\mfocus\.|member_settings|perspectives|goal_discover)'
  loop
    bad := bad || (r.name || ' (advertising or rewards) reads Discover preferences or the focus store');
  end loop;
  for r in
    select c.oid::regclass::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'ads' and c.relkind in ('v', 'm') and pg_get_viewdef(c.oid) ~ '(\m"?discover"?\.|\mfocus\.)'
  loop
    bad := bad || (r.name || ' (an advertising view) reads Discover preferences or the focus store');
  end loop;

  -- 3. Home and today's Discover are untouched.
  for r in
    select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('app_home_feed_page', 'app_feed', 'app_feed_items_page', 'app_feed_resurfaced', 'app_unseen_creators',
                        'app_discover_feed', 'app_discover', 'app_discover_empty_reason', 'app_suggested_creators', 'app_discover_people')
      -- D7 (20270118100000): today's Discover may read a post's creator subject (discover.post_subjects, a public
      -- choice of the post's author, behind creator_profiles), and nothing else of the ranking, focus areas or labels.
      and replace(regexp_replace(coalesce(p.prosrc, ''), '--[^\n]*', '', 'g'), 'discover.post_subjects(', '')
          ~ '(\m"?discover"?\.|goal_discover|app_discover_for_you|\mfocus\.|\mintel\.|post_labels)'
  loop
    bad := bad || (r.name || ' (Home or today''s Discover) reads the new ranking, its switch, focus areas or labels');
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: discover ranking separation: %', bad;
  end if;
  raise notice 'PASS: discover ranking separation: the ranking never reads likes, views, opens, shares, reading or video records, follower counts, the repost lift, scores, points, ledgers, rewards, earnings or ads (For you shows the like count only); no advertising or rewards function reads Discover preferences or the focus store; Home and today''s Discover read none of the new ranking';
end $$;

\else
\echo 'Skipped 074_discover_ranking_separation.sql: 20270111000000 is not applied here.'
\endif
