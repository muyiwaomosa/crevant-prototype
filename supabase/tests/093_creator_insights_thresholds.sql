-- Staging-safe, read-only: SP-ACT-001 viewed-state safeguard condition, the
-- member's creator insights apply the app's small-count minimums on the
-- server (20270124100000).
--   * ops.creator_insights_thresholded (raw insights in, the member's answer
--     out) is immutable, reads nothing, is owner only, and is pinned here at
--     every boundary on made-up input: people counts (reached, returning,
--     connections this and last week) 0 stays 0, 1 to 4 is null, 5 and 6
--     stay; follow sources below the minimum (and any other) are folded into
--     other, which is left out below the minimum, at the minimum and above it
--     is kept; top posts with 4 views are left out, 5 and 6 kept, in order;
--     everything else (followers, new followers, Clique, posts, money) is
--     passed through; the answer says both minimums;
--   * public.app_creator_insights keeps its signature, return type, security
--     definer, empty search path and grants (signed-in members only), takes
--     the caller from social.current_member() (no member argument), computes
--     the caller's raw insights once and answers them only through
--     ops.creator_insights_thresholded with ops.follow_source_minimum();
--   * ops.creator_insights is still owner only, and still called only by
--     app_creator_insights and the founder's ops.sample_creators_report
--     (which keeps raw counts).
-- Catalog reads and calls of an immutable function on literal input only.
-- Skipped until 20270124100000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.creator_insights_thresholded(jsonb, integer)') is not null as creator_thresholds_applied \gset
\if :creator_thresholds_applied

do $$
declare
  bad text[] := '{}';
  r record;
  n integer;
  got jsonb;
  -- Made-up raw insights: one people count at a time, the rest fixed.
  raw jsonb;
  base constant jsonb := '{"days": 7,
    "attention": {"followers": 3, "new_followers": 2, "new_followers_before": 1, "clique": 1, "posts": 2, "reached": 0,
                  "sources": {}, "top_posts": []},
    "retention": {"returning": 0, "connections_this_week": 0, "connections_last_week": 0, "active_supporters": 1},
    "money": {"actual_income_cents": 0, "simulated_by_month": []}}'::jsonb;
  people constant text[][] := array[array['attention', 'reached'], array['retention', 'returning'],
                                    array['retention', 'connections_this_week'], array['retention', 'connections_last_week']];
  path text[];
begin
  -- 1. The helper: immutable, reads nothing, owner only.
  select p.prosrc, p.provolatile, p.prosecdef, p.proconfig into r from pg_proc p
  where p.oid = 'ops.creator_insights_thresholded(jsonb, integer)'::regprocedure;
  if r.provolatile <> 'i' or r.prosecdef or coalesce(array_to_string(r.proconfig, ','), '') not like '%search_path=""%'
     or r.prosrc ~* '\m(from|join)\s+(social|ops|sim|analytics|public|auth)\.' or r.prosrc ~* '\m(insert|update|delete)\M' then
    bad := bad || 'ops.creator_insights_thresholded is not an immutable function that reads nothing'::text;
  end if;
  if has_function_privilege('public', 'ops.creator_insights_thresholded(jsonb, integer)', 'execute')
     or has_function_privilege('anon', 'ops.creator_insights_thresholded(jsonb, integer)', 'execute')
     or has_function_privilege('authenticated', 'ops.creator_insights_thresholded(jsonb, integer)', 'execute')
     or has_function_privilege('service_role', 'ops.creator_insights_thresholded(jsonb, integer)', 'execute') then
    bad := bad || 'ops.creator_insights_thresholded is callable by a client role'::text;
  end if;

  -- 2. People counts at the boundary: 0 -> 0, 1..4 -> null, 5 and 6 -> the count.
  for i in 1 .. array_length(people, 1) loop
    path := array[people[i][1], people[i][2]];
    foreach n in array array[0, 1, 4, 5, 6] loop
      got := ops.creator_insights_thresholded(jsonb_set(base, path, to_jsonb(n)), 5) #> path;
      if (n between 1 and 4 and got is distinct from 'null'::jsonb) or (n not between 1 and 4 and got is distinct from to_jsonb(n)) then
        bad := bad || format('%s at %s answers %s', array_to_string(path, '.'), n, coalesce(got::text, 'nothing'));
      end if;
    end loop;
  end loop;

  -- 3. Follow sources, minimum 5: below folds into other; other left out below 5, kept at and above.
  raw := jsonb_set(base, '{attention,sources}', '{"search": 4, "discover": 5, "profile": 6}');
  got := ops.creator_insights_thresholded(raw, 5) #> '{attention,sources}';
  if got is distinct from '{"discover": 5, "profile": 6}'::jsonb then bad := bad || ('sources, other below 5: ' || got::text); end if;
  raw := jsonb_set(base, '{attention,sources}', '{"search": 4, "other": 1, "discover": 5}');
  got := ops.creator_insights_thresholded(raw, 5) #> '{attention,sources}';
  if got is distinct from '{"discover": 5, "other": 5}'::jsonb then bad := bad || ('sources, other at 5: ' || got::text); end if;
  raw := jsonb_set(base, '{attention,sources}', '{"search": 4, "feed": 2, "other": 6, "discover": 0}');
  got := ops.creator_insights_thresholded(raw, 5) #> '{attention,sources}';
  if got is distinct from '{"other": 12}'::jsonb then bad := bad || ('sources, other above 5: ' || got::text); end if;
  -- The minimum in force is the one given (the app's, from app_my_audience): 2 folds into other, left out below 3; unusable -> 5.
  got := ops.creator_insights_thresholded(jsonb_set(base, '{attention,sources}', '{"search": 2, "discover": 3}'), 3) #> '{attention,sources}';
  if got is distinct from '{"discover": 3}'::jsonb then bad := bad || ('sources, minimum 3: ' || got::text); end if;
  if (ops.creator_insights_thresholded(base, 0) ->> 'follow_source_minimum')::int <> 5
     or (ops.creator_insights_thresholded(base, null) ->> 'follow_source_minimum')::int <> 5 then
    bad := bad || 'an unusable follow source minimum is not 5'::text;
  end if;

  -- 4. Top posts: fewer than 5 views left out, 5 and 6 kept, order kept.
  raw := jsonb_set(base, '{attention,top_posts}',
    '[{"post_id": "p6", "views": 6}, {"post_id": "p4", "views": 4}, {"post_id": "p5", "views": 5}, {"post_id": "p0", "views": 0}]');
  got := ops.creator_insights_thresholded(raw, 5) #> '{attention,top_posts}';
  if got is distinct from '[{"post_id": "p6", "views": 6}, {"post_id": "p5", "views": 5}]'::jsonb then bad := bad || ('top posts: ' || got::text); end if;

  -- 5. Everything else as it was; both minimums said.
  got := ops.creator_insights_thresholded(base, 5);
  if got - 'people_minimum' - 'follow_source_minimum' is distinct from base
     or (got ->> 'people_minimum')::int <> 5 or (got ->> 'follow_source_minimum')::int <> 5 then
    bad := bad || ('figures without people counts changed: ' || got::text);
  end if;

  -- 6. The member's wrapper: unchanged contract, the caller's own insights only, thresholded.
  select p.prosrc, p.pronargs, p.prosecdef, p.provolatile, p.proconfig, pg_catalog.pg_get_function_result(p.oid) as res into r
  from pg_proc p where p.oid = 'public.app_creator_insights(integer)'::regprocedure;
  if r.pronargs <> 1 or r.res <> 'jsonb' or not r.prosecdef or r.provolatile <> 's'
     or coalesce(array_to_string(r.proconfig, ','), '') not like '%search_path=""%' then
    bad := bad || 'app_creator_insights changed its signature, result, security or search path'::text;
  end if;
  if position('v_uid uuid := social.current_member();' in r.prosrc) = 0
     or (select count(*) from regexp_matches(r.prosrc, 'ops\.creator_insights\(', 'g')) <> 1
     or position('return ops.creator_insights_thresholded(ops.creator_insights(v_uid, p_days), ops.follow_source_minimum());' in r.prosrc) = 0
     or (select count(*) from regexp_matches(r.prosrc, '\mreturn\M', 'g')) <> 1 then
    bad := bad || 'app_creator_insights does not answer only the caller''s own insights, thresholded'::text;
  end if;
  if has_function_privilege('anon', 'public.app_creator_insights(integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.app_creator_insights(integer)', 'execute') then
    bad := bad || 'app_creator_insights privileges changed'::text;
  end if;

  -- 7. The raw computation: owner only; only the member's wrapper and the founder's report call it.
  if has_function_privilege('authenticated', 'ops.creator_insights(uuid, integer)', 'execute')
     or has_function_privilege('anon', 'ops.creator_insights(uuid, integer)', 'execute')
     or has_function_privilege('service_role', 'ops.creator_insights(uuid, integer)', 'execute') then
    bad := bad || 'ops.creator_insights is callable by a client role'::text;
  end if;
  for r in select n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~ '\mops\.creator_insights(_thresholded)?\M'
             and (n.nspname, p.proname) not in (('public', 'app_creator_insights'), ('ops', 'sample_creators_report'), ('ops', 'creator_insights')) loop
    bad := bad || (r.name || ' calls ops.creator_insights or its thresholds');
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: creator insights thresholds: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: creator insights thresholds: people counts null from 1 to 4 (0 and 5 up shown), follow sources folded below the minimum, top posts below 5 views left out, server side, for the caller''s own insights only';
end $$;

\else
\echo 'Skipped 093_creator_insights_thresholds.sql: 20270124100000 is not applied here.'
\endif
