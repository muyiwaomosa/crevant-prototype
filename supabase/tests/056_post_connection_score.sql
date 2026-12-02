-- Staging-safe, read-only: SP-UX-002 migration M6b (20261231910000): the
-- Post Connection Score (UX-45). Catalog reads only (the switch's state is
-- reported, not required: the founder turns it on once the calculation is
-- approved and notice v1.1 is in force). Skipped until applied.

\set ON_ERROR_STOP on
select to_regprocedure('social.post_connection_scores(uuid[])') is not null as post_connection_score_applied \gset
\if :post_connection_score_applied

do $$
declare
  bad text[] := '{}';
  calc regprocedure := 'social.post_connection_scores(uuid[])'::regprocedure;
  cards regprocedure := to_regprocedure('public.app_post_connection_scores(uuid[])');
  detail regprocedure := to_regprocedure('public.app_post_connection_score_detail(uuid)');
  src text;
  f regprocedure;
begin
  -- The switch exists, and only the founder function changes it (recorded, with a reason).
  if not exists (select 1 from ops.feature_switches where feature = 'post_connection_scores') then
    bad := bad || 'the post_connection_scores switch is missing'::text;
  end if;
  if not exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts') then
    bad := bad || 'the switch list lost an earlier switch'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'members or visitors can read or change switches directly'::text;
  end if;
  -- The calculation: server only, read only, fixed weights, current state, and nothing economic read.
  src := (select prosrc from pg_proc where oid = calc);
  if has_function_privilege('authenticated', calc, 'EXECUTE') or has_function_privilege('anon', calc, 'EXECUTE')
     or (select provolatile from pg_proc where oid = calc) <> 's' or (select prosecdef from pg_proc where oid = calc) then
    bad := bad || 'social.post_connection_scores: callable by members or visitors, not stable, or owner-run'::text;
  end if;
  if position('2 * t.saves + 3 * t.comments + 3 * t.videos + 5 * t.reposts + 5 * t.verified_shares' in src) = 0 then
    bad := bad || 'social.post_connection_scores: the fixed weights (2, 3, 3, 5, 5) are not the constants in the function'::text;
  end if;
  if src ~* '(point_rules|reward_settings|connection_settings|connection_rules|clique|points_ledger|unrewarded|rule_version|paused|earnings|qualification)'
     or src ~* '\m(insert|update|delete)\M\s' or position('social.likes' in src) > 0 then
    bad := bad || 'social.post_connection_scores: reads point rules, the rule version, the Clique, caps, rewards or likes, or writes'::text;
  end if;
  if position('s.deleted_at is null' in src) = 0 or position('c.deleted_at is null' in src) = 0
     or position('social.meaningful_comment(c.body)' in src) = 0 or position('sim.normalized_text' in src) = 0
     or position('x.member_id <> p.author_id' in src) = 0 or position('social.listed_members' in src) = 0
     or position('ops.enforcement_lifts' in src) = 0 or position('social.blocks' in src) = 0
     or position('vs.outcome is distinct from ''artificial''' in src) = 0 then
    bad := bad || 'social.post_connection_scores: live posts, meaningful non-duplicate comments, author exclusion or contributor eligibility missing'::text;
  end if;
  -- The member functions: owner-run with an empty search path, members only, behind the switch, thresholds.
  foreach f in array array[cards, detail] loop
    if f is null then
      bad := bad || 'a Post Connection Score member function is missing'::text;
      continue;
    end if;
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or position('social.current_member()' in (select prosrc from pg_proc where oid = f)) = 0
       or position('if not ops.feature_on(''post_connection_scores'') then' in (select prosrc from pg_proc where oid = f)) = 0 then
      bad := bad || (f::text || ': not owner-run with an empty search path, callable by visitors, or not behind the switch');
    end if;
  end loop;
  if cards is not null then
    src := (select prosrc from pg_proc where oid = cards);
    if position('social.visible_members' in src) = 0 or position('c.contributors >= 5' in src) = 0 or position('n.viewers >= 5' in src) = 0
       or position('c.score > 0' in src) = 0 or position('> 100' in src) = 0
       or pg_get_function_result(cards) <> 'TABLE(post_id uuid, score bigint)' then
      bad := bad || 'app_post_connection_scores: visibility, the thresholds or the answer''s shape is wrong'::text;
    end if;
  end if;
  if detail is not null then
    src := (select prosrc from pg_proc where oid = detail);
    if position('s.author_id = v_uid' in src) = 0 or position('''suppressed'')::boolean' in src) = 0 then
      bad := bad || 'app_post_connection_score_detail: not author-only, or not suppressed as Post Insights'::text;
    end if;
  end if;
  -- Never a ranking signal: nothing else reads it.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'social', 'sim', 'ops', 'ads')
               and p.proname not in ('post_connection_scores', 'app_post_connection_scores', 'app_post_connection_score_detail')
               and p.prosrc ~ 'post_connection_score') then
    bad := bad || 'another function (Home, Discover, resurfacing) reads the Post Connection Score'::text;
  end if;
  if to_regclass('sim.video_sessions_by_post') is null or to_regclass('sim.share_links_by_post') is null then
    bad := bad || 'the post indexes on sim.video_sessions or sim.share_links are missing'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: post connection score rules: %', bad;
  end if;
  raise notice 'PASS: post connection score rules: fixed weights in a read-only server function that reads no rule, reward, Clique or pause setting; members get it only while post_connection_scores is on (now %): others at 5 contributors, the author at 5 viewers and in Insights; nothing else reads it',
    case when (select enabled from ops.feature_switches where feature = 'post_connection_scores') then 'on' else 'off' end;
end $$;

\else
\echo 'Skipped 056_post_connection_score.sql: 20261231910000 is not applied here.'
\endif
