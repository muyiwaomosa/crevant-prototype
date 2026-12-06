-- SP-ACT-001 viewed-state safeguard condition (privacy fix): the member's
-- creator insights apply the app's small-count minimums on the server.
-- Held from member Production until the founder authorizes its release
-- (supabase/members-held-migrations.txt). public.app_creator_insights is
-- already on member Production; this only takes information away.
--
-- The defect: public.app_creator_insights (20261210000000, 20261214000000;
-- computed by ops.creator_insights since 20270122000000) answers raw counts
-- of people. The app hides small ones, but a direct call does not: with one
-- follower, "reached": 1 says that this follower viewed a post. The same
-- kind of defect 20270115000000 fixed on the server for app_my_audience.
--
-- The fix mirrors exactly what the app already does, so what a member sees
-- does not change:
--   * people counts: attention.reached, retention.returning,
--     retention.connections_this_week and retention.connections_last_week.
--     The app shows 0, or "Fewer than 5" for 1 to 4, or the count from 5
--     (src/app/insights.tsx peopleFigure, PEOPLE_MINIMUM = VIEWER_THRESHOLD
--     = 5, src/app/api.ts). The server now answers 0, or null for 1 to 4, or
--     the count from 5, and says the minimum it used (people_minimum: 5, the
--     same 5 as social.audience_figures, 20261231400000), so the app still
--     reads "Fewer than 5";
--   * attention.sources, new follows per source: folded exactly as the app's
--     suppressFollowSources (src/app/privacyThresholds.ts) with the same
--     minimum (ops.follow_source_minimum(), which app_my_audience gives the
--     app): a source below the minimum, and any 'other' count, go into
--     'other', which is left out while it is itself below the minimum. The
--     answer says the minimum (follow_source_minimum);
--   * attention.top_posts: a post with fewer than 5 views is left out, as
--     the app's withThresholdedTopPosts (src/app/api.ts) and the hub's
--     fallback list (src/app/insights.tsx) already leave it out.
-- Followers, new followers, Clique and posts stay as they are (the app shows
-- them unchanged); active supporters, ad impressions and simulated money are
-- unchanged.
--
-- The member's wrapper is replaced (same signature, return type, security
-- definer, empty search path and grants) and applies the minimums through
-- one new owner-only, immutable function, ops.creator_insights_thresholded
-- (raw insights in, the member's answer out; it reads nothing, so the
-- staging-safe check 093 can pin it at every boundary). ops.creator_insights
-- is unchanged, so the founder's view of a sample creator
-- (ops.sample_creators_report, through app_founder_sample_creators, founder
-- only) keeps raw counts. No table and no privilege change.
-- Rollback (staging only): scripts/db/staging-rollback-creator-insights-thresholds.sql.

-- The member's answer from raw insights: the app's minimums, applied on the server. Reads nothing.
create function ops.creator_insights_thresholded(p_raw jsonb, p_source_minimum integer)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with m as (
    -- The app's minimum for counts of people (VIEWER_THRESHOLD, PEOPLE_MINIMUM) and social.audience_figures': 5.
    -- The app's minimum for new follows per source: the database's, as app_my_audience gives it (5 when unusable).
    select 5 as people, case when p_source_minimum between 1 and 100 then p_source_minimum else 5 end as sources),
  s as (
    select e.key as src, (e.value #>> '{}')::bigint as n
    from pg_catalog.jsonb_each(coalesce(p_raw #> '{attention,sources}', '{}'::jsonb)) e
    where (e.value #>> '{}')::bigint > 0),
  folded as (select coalesce(sum(s.n), 0)::bigint as n from s, m where s.src = 'other' or s.n < m.sources)
  select p_raw
    || pg_catalog.jsonb_build_object(
         'people_minimum', m.people,
         'follow_source_minimum', m.sources,
         'attention', coalesce(p_raw -> 'attention', '{}'::jsonb) || pg_catalog.jsonb_build_object(
           'reached', (select case when x.n > 0 and x.n < m.people then null else x.n end
                       from (select (p_raw #>> '{attention,reached}')::bigint as n) x),
           'sources', (select coalesce(pg_catalog.jsonb_object_agg(k.src, k.n), '{}'::jsonb) from (
                         select s.src, s.n from s where s.src <> 'other' and s.n >= m.sources
                         union all
                         select 'other', f.n from folded f where f.n >= m.sources) k),
           'top_posts', coalesce((select pg_catalog.jsonb_agg(t.post order by t.ord)
                                  from pg_catalog.jsonb_array_elements(coalesce(p_raw #> '{attention,top_posts}', '[]'::jsonb)) with ordinality t(post, ord)
                                  where (t.post ->> 'views')::bigint >= m.people), '[]'::jsonb)),
         'retention', coalesce(p_raw -> 'retention', '{}'::jsonb) || pg_catalog.jsonb_build_object(
           'returning', (select case when x.n > 0 and x.n < m.people then null else x.n end
                         from (select (p_raw #>> '{retention,returning}')::bigint as n) x),
           'connections_this_week', (select case when x.n > 0 and x.n < m.people then null else x.n end
                                     from (select (p_raw #>> '{retention,connections_this_week}')::bigint as n) x),
           'connections_last_week', (select case when x.n > 0 and x.n < m.people then null else x.n end
                                     from (select (p_raw #>> '{retention,connections_last_week}')::bigint as n) x)))
  from m;
$$;
comment on function ops.creator_insights_thresholded(jsonb, integer) is 'SP-ACT-001 viewed-state safeguard (20270124100000): a member''s creator insights from the raw ones, with the app''s minimums applied on the server: reached, returning and connections null from 1 to 4 (people_minimum 5); new follows per source folded into other below the given minimum (5 when outside 1 to 100), other left out below it; top posts with fewer than 5 views left out. Reads nothing. Called by app_creator_insights.';
revoke all on function ops.creator_insights_thresholded(jsonb, integer) from public, anon, authenticated, service_role;

create or replace function public.app_creator_insights(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- The member's own insights, computed once (20270122000000), with the app's minimums applied here (20270124100000).
  return ops.creator_insights_thresholded(ops.creator_insights(v_uid, p_days), ops.follow_source_minimum());
end;
$$;
comment on function public.app_creator_insights(integer) is 'The member''s own creator intelligence (Attention, Retention, Money) for the last 7 to 90 days. Aggregates only. Simulated earnings and actual income (zero in the pilot) are separate; non-binding Support Intent stays in app_my_audience (intent is never combined with simulated money). Since 20270124100000 small counts are suppressed on the server as the app shows them (ops.creator_insights_thresholded): reached, returning and connections are null from 1 to 4 (people_minimum 5); new follows per source are folded into other below follow_source_minimum; top posts with fewer than 5 views are left out.';
revoke all on function public.app_creator_insights(integer) from public, anon;
grant execute on function public.app_creator_insights(integer) to authenticated;
