-- Staging-safe, read-only: Splitpost v8.1, the Reactions rail and Top reactions for member Production (20270131800000,
-- 20270131200000's five functions word for word; ops.champions_excluded from 20270131700000). The same assertions as
-- 145_v8_reactions_data.sql (which stays listed under the held 20270131200000), so they hold on member Production too:
--   * app_reactions_feed and app_top_reactions: owner-run, stable, empty search path, members only (never anon);
--   * the helpers social.reaction_visible_to, social.reaction_rank_counted and social.reaction_media_json: server only,
--     with the caller's privileges (as every social helper);
--   * no new switch (the reads are gated by design_v3 and reactions), and neither read nor helper names a points,
--     award, ledger, balance, shadow or view table (ranking reads likes only);
--   * reported, not required: how much each window of Top reactions would hold for a member with no blocks, mutes,
--     consents or snoozes, and how many reactions the rail rules let through (before relationships).
-- Reads only. Skipped until 20270131800000 is applied (on Staging, where 20270131200000 ran, it passes as well).

\set ON_ERROR_STOP on
select to_regprocedure('public.app_top_reactions(text, integer)') is not null and to_regprocedure('ops.champions_excluded(uuid)') is not null as v81rx_applied \gset
\if :v81rx_applied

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
    raise exception 'FAIL: v8.1 reactions member: %', array_to_string(bad, '; ');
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
  raise notice 'PASS: v8.1 reactions member: both reads are members-only, gated by design_v3 (%) and reactions (%), read no economics; the helpers are server only. Rail rules let % reaction(s) through before relationships; Top reactions would hold today %, this week %, all time % (of at most 20 each)',
    case when ops.feature_on('design_v3') then 'on' else 'off' end, case when ops.feature_on('reactions') then 'on' else 'off' end,
    n_rail, least(n_today, 20), least(n_week, 20), least(n_all, 20);
  raise notice 'v8 reactions: before the cap of 20: today %, week %, all time %; reactions stored %', n_today, n_week, n_all, (select count(*) from social.reactions);
end $$;

-- Diagnosis of Top reactions (counts only: no names, ids or content; reads only). For each window (likes in the last
-- 24 hours, 7 days, all time): reactions with any like, and with a like not their reactor's own; likes on reactions,
-- the reactor's own, and those dropped because the liker, the reactor, or both are excluded (ops.champions_excluded,
-- through social.reaction_rank_counted); and how many distinct reactors and likers are excluded.
do $$
declare
  w record;
  m text := '';
begin
  for w in
    with lk as materialized (
           select l.user_id as liker, s.author_id as reactor, x.post_id, l.created_at,
                  not social.reaction_rank_counted(l.user_id) as liker_x, not social.reaction_rank_counted(s.author_id) as reactor_x
           from social.likes l join social.reactions x on x.post_id = l.post_id join social.posts s on s.id = x.post_id),
         win(name, since) as (values ('today', now() - interval '24 hours'), ('week', now() - interval '7 days'), ('all', null::timestamptz))
    select win.name,
           count(distinct lk.post_id) as with_any,
           count(distinct lk.post_id) filter (where lk.liker <> lk.reactor) as with_other,
           count(lk.post_id) as likes,
           count(lk.post_id) filter (where lk.liker = lk.reactor) as own,
           count(lk.post_id) filter (where lk.liker <> lk.reactor and lk.liker_x and not lk.reactor_x) as liker_only,
           count(lk.post_id) filter (where lk.liker <> lk.reactor and lk.reactor_x and not lk.liker_x) as reactor_only,
           count(lk.post_id) filter (where lk.liker <> lk.reactor and lk.liker_x and lk.reactor_x) as both_x,
           count(lk.post_id) filter (where lk.liker <> lk.reactor and not lk.liker_x and not lk.reactor_x) as counted
    from win left join lk on win.since is null or lk.created_at >= win.since
    group by win.name order by min(case win.name when 'today' then 1 when 'week' then 2 else 3 end)
  loop
    m := m || format('; %s: reactions with any like %s (with a like not the reactor''s own %s), likes %s = reactor''s own %s + dropped liker excluded only %s + reactor excluded only %s + both excluded %s + counted %s',
                     w.name, w.with_any, w.with_other, w.likes, w.own, w.liker_only, w.reactor_only, w.both_x, w.counted);
  end loop;
  raise notice 'v8 reactions diagnosis: reactions stored %, with no like at all % %', (select count(*) from social.reactions),
    (select count(*) from social.reactions x where not exists (select 1 from social.likes l where l.post_id = x.post_id)), m;
  raise notice 'v8 reactions diagnosis: distinct reactors % (excluded %), distinct likers of reactions % (excluded %), excluded members in all %',
    (select count(distinct s.author_id) from social.reactions x join social.posts s on s.id = x.post_id),
    (select count(*) from (select distinct s.author_id from social.reactions x join social.posts s on s.id = x.post_id) r where not social.reaction_rank_counted(r.author_id)),
    (select count(distinct l.user_id) from social.likes l join social.reactions x on x.post_id = l.post_id),
    (select count(*) from (select distinct l.user_id from social.likes l join social.reactions x on x.post_id = l.post_id) k where not social.reaction_rank_counted(k.user_id)),
    (select count(*) from public.profiles p where not social.reaction_rank_counted(p.id));
end $$;

\else
\echo 'SKIP: 151_v81_reactions_member.sql (20270131800000 not applied)'
\endif
