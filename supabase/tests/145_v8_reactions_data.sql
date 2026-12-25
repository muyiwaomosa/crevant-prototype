-- Staging-safe, read-only: premium redesign v8, the Reactions rail and Top reactions (20270131200000).
--   * app_reactions_feed and app_top_reactions: owner-run, stable, empty search path, members only (never anon);
--   * the helpers social.reaction_visible_to, social.reaction_rank_counted and social.reaction_media_json: server only,
--     with the caller's privileges (as every social helper);
--   * no new switch (the reads are gated by design_v3 and reactions), and neither read nor helper names a points,
--     award, ledger, balance, shadow or view table (ranking reads likes only);
--   * reported, not required: how much each window of Top reactions would hold for a member with no blocks, mutes,
--     consents or snoozes, and how many reactions the rail rules let through (before relationships).
-- Reads only. Skipped until 20270131200000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_top_reactions(text, integer)') is not null as v8rx_applied \gset
\if :v8rx_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  d text;
  w text;
  n_rail bigint;
  n_today bigint;
  n_week bigint;
  n_all bigint;
  v_viewer uuid := gen_random_uuid();
begin
  foreach f in array array['public.app_reactions_feed(timestamptz, uuid, integer)'::regprocedure, 'public.app_top_reactions(text, integer)'::regprocedure] loop
    if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not a stable owner-run function with an empty search path for members only', f);
    end if;
    d := pg_get_functiondef(f);
    if position('ops.feature_on(''design_v3'')' in d) = 0 or position('ops.feature_on(''reactions'')' in d) = 0 then
      bad := bad || format('%s is not gated by design_v3 and reactions', f);
    end if;
    if position('no-store' in d) = 0 then
      bad := bad || format('%s does not send Cache-Control: no-store', f);
    end if;
  end loop;
  foreach f in array array['social.reaction_visible_to(uuid, uuid)'::regprocedure, 'social.reaction_rank_counted(uuid)'::regprocedure,
                           'social.reaction_media_json(uuid)'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or not (select not prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is not server only, with the caller''s privileges and an empty search path', f);
    end if;
  end loop;
  if position('ops.champions_excluded' in pg_get_functiondef('social.reaction_rank_counted(uuid)'::regprocedure)) = 0 then
    bad := bad || 'social.reaction_rank_counted is not the Champions exclusion'::text;
  end if;
  foreach f in array array['public.app_reactions_feed(timestamptz, uuid, integer)'::regprocedure, 'public.app_top_reactions(text, integer)'::regprocedure,
                           'social.reaction_visible_to(uuid, uuid)'::regprocedure, 'social.reaction_rank_counted(uuid)'::regprocedure,
                           'social.reaction_media_json(uuid)'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    foreach w in array array['points_ledger', 'loyalty_ledger', 'loyalty_awards', 'loyalty_cp_awards', 'recognition_awards', 'shadow_ledger',
                             'shadow_reaction_links', 'award_holds', 'post_views', 'balances', 'insert into', 'update ', 'delete from'] loop
      if position(w in d) > 0 then
        bad := bad || format('%s mentions %s (the reads must not touch economics or write anything)', f, w);
      end if;
    end loop;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8 reactions: %', array_to_string(bad, '; ');
  end if;

  -- Reported: what the rules let through today, for a member with no blocks, mutes, consents or snoozes.
  select count(*) into n_rail from social.reactions x where social.reaction_visible_to(x.post_id, v_viewer);
  with likers as materialized (select distinct l.user_id from social.likes l join social.reactions x on x.post_id = l.post_id),
       ok_likers as materialized (select k.user_id from likers k where social.reaction_rank_counted(k.user_id)),
       eligible as materialized (
         select x.post_id, s.author_id from social.reactions x join social.posts s on s.id = x.post_id
         where social.reaction_rank_counted(s.author_id) and social.reaction_visible_to(x.post_id, v_viewer)),
       c as (
         select e.post_id,
                count(*) filter (where l.created_at >= now() - interval '24 hours') as t,
                count(*) filter (where l.created_at >= now() - interval '7 days') as wk,
                count(*) as a
         from eligible e join social.likes l on l.post_id = e.post_id join ok_likers k on k.user_id = l.user_id
         where l.user_id <> e.author_id
         group by e.post_id)
  select count(*) filter (where c.t > 0), count(*) filter (where c.wk > 0), count(*) filter (where c.a > 0)
    into n_today, n_week, n_all from c;
  raise notice 'PASS: v8 reactions: both reads are members-only, gated by design_v3 (%) and reactions (%), read no economics; the helpers are server only. Rail rules let % reaction(s) through before relationships; Top reactions would hold today %, this week %, all time % (of at most 20 each)',
    case when ops.feature_on('design_v3') then 'on' else 'off' end, case when ops.feature_on('reactions') then 'on' else 'off' end,
    n_rail, least(n_today, 20), least(n_week, 20), least(n_all, 20);
  raise notice 'v8 reactions: before the cap of 20: today %, week %, all time %; reactions stored %', n_today, n_week, n_all, (select count(*) from social.reactions);
end $$;

\else
\echo 'SKIP: 145_v8_reactions_data.sql (20270131200000 not applied)'
\endif
