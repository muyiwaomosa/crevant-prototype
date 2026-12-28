-- Staging-safe, read-only: premium redesign v8, the small reads (20270131300000).
--   * app_member_since, app_insights_totals, app_activity_new_posts and app_posts_takes: owner-run, stable, empty
--     search path, members only (never anon), no-store, gated by design_v3 (Activity's new posts also by
--     activity_centre and activity_feed, as app_activity_feed);
--   * app_posts_takes reads takes only through app_post_takes (its rules), and app_insights_totals reads only the
--     caller's own posts (social.current_member());
--   * no new switch, nothing written, and no points, award, ledger, balance, shadow or view table named.
-- Reads only. Skipped until 20270131300000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_posts_takes(uuid[], integer)') is not null as v8sr_applied \gset
\if :v8sr_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  d text;
  w text;
begin
  foreach f in array array['public.app_member_since(uuid)'::regprocedure, 'public.app_insights_totals(integer)'::regprocedure,
                           'public.app_activity_new_posts(timestamptz, integer)'::regprocedure, 'public.app_posts_takes(uuid[], integer)'::regprocedure] loop
    if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('public', f, 'EXECUTE') then
      bad := bad || format('%s is not a stable owner-run function with an empty search path for members only', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if position('ops.feature_on(''design_v3'')' in d) = 0 then
      bad := bad || format('%s is not gated by design_v3', f);
    end if;
    if position('no-store' in d) = 0 then
      bad := bad || format('%s does not send Cache-Control: no-store', f);
    end if;
    if position('social.current_member()' in d) = 0 then
      bad := bad || format('%s does not check the signed-in member', f);
    end if;
    foreach w in array array['points_ledger', 'loyalty_', 'recognition_awards', 'shadow_', 'award_holds', 'post_views', 'balances',
                             'insert into', 'update ', 'delete from'] loop
      if position(w in d) > 0 then
        bad := bad || format('%s mentions %s (the reads must not touch economics or write anything)', f, w);
      end if;
    end loop;
  end loop;
  d := (select prosrc from pg_proc where oid = 'public.app_activity_new_posts(timestamptz, integer)'::regprocedure);
  if position('ops.feature_on(''activity_centre'')' in d) = 0 or position('ops.feature_on(''activity_feed'')' in d) = 0 then
    bad := bad || 'app_activity_new_posts is not gated like app_activity_feed'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_posts_takes(uuid[], integer)'::regprocedure);
  if position('public.app_post_takes(' in d) = 0 or position('social.reactions' in d) > 0 or position('social.posts' in d) > 0 then
    bad := bad || 'app_posts_takes does not read takes only through app_post_takes'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_insights_totals(integer)'::regprocedure);
  if (select count(*) from regexp_matches(d, 's\.author_id = v_uid|r\.original_creator_id = v_uid', 'g')) <> 12 or d ~ 'p_member|p_creator' then
    bad := bad || 'app_insights_totals does not read only the caller''s own posts'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8 small reads: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: v8 small reads: Member since, Insights totals, Activity''s new posts and batched takes are owner-run members-only reads behind design_v3 (now %), no-store, writing nothing and touching no economics',
    case when ops.feature_on('design_v3') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 146_v8_small_reads.sql (20270131300000 not applied)'
\endif
