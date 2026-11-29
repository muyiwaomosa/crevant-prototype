-- Staging-safe, read-only: Connection progression (20261230000000, SP-GAM-002).
-- Catalog reads and the rule tables only, plus aggregate counts reported, never failed. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('sim.connection_rules') is not null as connection_progression_applied \gset
\if :connection_progression_applied

do $$
declare
  bad text[] := '{}';
  t text;
  r record;
  award text := (select prosrc from pg_proc where oid = 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure);
  score text := (select prosrc from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure);
  member text := (select prosrc from pg_proc where oid = 'public.app_member_connection(uuid)'::regprocedure);
  overview text := (select prosrc from pg_proc where oid = 'public.app_founder_connection_overview()'::regprocedure);
begin
  -- The earlier rule version is kept as it was (no repricing).
  if (select string_agg(action || ':' || points || ':' || redeemable || ':' || coalesce(daily_cap::text, '-'), ',' order by action)
      from sim.point_rules where version = 'd6-v1')
     is distinct from 'ad_view:0:false:-,clique:0:false:-,external_share:5:false:10,follow:0:false:-,like:0:false:-,meaningful_comment:2:false:20,own_audience_referral:20:false:5,qualified_referral:100:true:5,repost:5:false:10,save:2:false:20' then
    bad := bad || 'the d6-v1 point rules changed'::text;
  end if;
  if exists (select 1 from sim.point_rules where version = 'd6-v1' and (clique_points is not null or label is not null)) then
    bad := bad || 'the d6-v1 rules gained Clique points or labels'::text;
  end if;
  -- The SP-GAM-002 schedule: general and Clique (exactly the multiplier), recognition only.
  if (select string_agg(action || ':' || points || ':' || coalesce(clique_points::text, '-') || ':' || redeemable, ',' order by action)
      from sim.point_rules where version = 'gam2-v1' and label is not null)
     is distinct from 'external_share:5:25:false,like:1:5:false,meaningful_comment:3:15:false,original_post:10:-:false,qualified_referral_recognition:20:-:false,repost:5:25:false,save:2:10:false' then
    bad := bad || 'the gam2-v1 recognition schedule is not the approved one'::text;
  end if;
  if exists (select 1 from sim.point_rules p join sim.connection_rules c on c.version = p.version
             where p.clique_points is not null and p.clique_points <> p.points * c.clique_multiplier) then
    bad := bad || 'a Clique rate is not exactly the multiplier'::text;
  end if;
  if exists (select 1 from sim.point_rules p where p.version = 'gam2-v1' and p.points > 0 and p.daily_cap is null
             and p.action <> 'qualified_referral_recognition') then
    bad := bad || 'an action that earns points has no daily limit'::text;
  end if;
  if exists (select 1 from sim.point_rules p where p.version = 'gam2-v1' and p.redeemable and p.action <> 'qualified_referral') then
    bad := bad || 'a new action is reward-eligible'::text;
  end if;
  -- Levels start at zero; the settings and levels are private and append-only.
  if exists (select 1 from sim.connection_rules c where not exists (select 1 from sim.connection_levels l where l.version = c.version and l.level = 1 and l.threshold = 0)) then
    bad := bad || 'a rule version has no first level from zero'::text;
  end if;
  foreach t in array array['sim.connection_rules', 'sim.connection_levels', 'sim.point_rules', 'sim.points_ledger'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ' is directly readable or writable');
    end if;
  end loop;
  foreach t in array array['connection_rules_append_only:sim.connection_rules', 'connection_levels_append_only:sim.connection_levels',
                           'points_ledger_append_only:sim.points_ledger'] loop
    if not exists (select 1 from pg_trigger where tgrelid = split_part(t, ':', 2)::regclass and tgname = split_part(t, ':', 1) and tgenabled <> 'D') then
      bad := bad || (split_part(t, ':', 2) || ' is not append-only');
    end if;
  end loop;
  -- Award sources: likes, posts and the referral recognition.
  foreach t in array array['rewards_likes:social.likes', 'rewards_posts:social.posts', 'rewards_referral_recognition:sim.points_ledger'] loop
    if not exists (select 1 from pg_trigger where tgrelid = split_part(t, ':', 2)::regclass and tgname = split_part(t, ':', 1) and tgenabled <> 'D') then
      bad := bad || (split_part(t, ':', 1) || ' is missing or disabled');
    end if;
  end loop;
  -- The award keeps its safeguards and adds the Clique age and the per-pair limit.
  if position('p_creator = p_member' in coalesce(award, '')) = 0 or position('sim.award:redeemable' in coalesce(award, '')) = 0
     or position('restored:%' in coalesce(award, '')) = 0 or position('clique_min_age' in coalesce(award, '')) = 0
     or position('pair_daily_cap' in coalesce(award, '')) = 0 then
    bad := bad || 'sim.award lost a safeguard (self, redeemable lock, restorations, Clique age, per-pair limit)'::text;
  end if;
  -- The score is recognition only.
  if position('not l.redeemable' in coalesce(score, '')) = 0 then
    bad := bad || 'the Connection Score can include reward-eligible points'::text;
  end if;
  -- Scores on other profiles: behind the switch, members only; the founder's overview founder only.
  if not exists (select 1 from ops.feature_switches where feature = 'profile_scores')
     or position('ops.feature_on(''profile_scores'')' in coalesce(member, '')) = 0 then
    bad := bad || 'another member''s score is not behind the profile_scores switch'::text;
  end if;
  if position('social.current_founder()' in coalesce(overview, '')) = 0 then
    bad := bad || 'the connection overview is not founder only'::text;
  end if;
  foreach t in array array['public.app_connection_progress()', 'public.app_points_schedule()', 'public.app_latest_award(uuid, text)',
                           'public.app_member_connection(uuid)', 'public.app_my_referral_journey()', 'public.app_founder_connection_overview()'] loop
    if has_function_privilege('anon', t, 'EXECUTE') or not has_function_privilege('authenticated', t, 'EXECUTE') then
      bad := bad || (t || ' is callable by visitors or not by members');
    end if;
    select p.prosecdef, p.proconfig into r from pg_proc p where p.oid = t::regprocedure;
    if not r.prosecdef or r.proconfig is null or not ('search_path=""' = any (r.proconfig) or 'search_path=' = any (r.proconfig)) then
      bad := bad || (t || ' is not security definer with an empty search path');
    end if;
  end loop;
  foreach t in array array['sim.award(uuid, text, text, uuid, uuid)', 'sim.capture_connection()', 'sim.referral_recognition()',
                           'sim.connection_score(uuid)', 'sim.connection_level(bigint)', 'sim.connection_settings()', 'sim.day_start(text)'] loop
    if has_function_privilege('anon', t, 'EXECUTE') or has_function_privilege('authenticated', t, 'EXECUTE') then
      bad := bad || (t || ' is callable by members or visitors');
    end if;
  end loop;
  -- Nothing else reads the score: never feeds, discovery, ranking, advertising, qualification or money.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where p.prosrc ~ 'sim\.connection_(score|level|levels|rules|settings)'
               and (n.nspname || '.' || p.proname) not in ('sim.connection_level', 'sim.connection_settings', 'sim.award',
                     'public.app_connection_progress', 'public.app_member_connection', 'public.app_founder_connection_overview')) then
    bad := bad || 'something other than the connection functions reads the Connection Score or its rules'::text;
  end if;
  if exists (select 1 from pg_proc p where p.prosrc ~ 'qualification_target' and p.proname not in ('app_connection_progress', 'app_founder_connection_overview')) then
    bad := bad || 'the qualification target is used by something other than display'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: connection progression: %', bad;
  end if;
  raise notice 'PASS: connection progression: d6-v1 is kept as it was; gam2-v1 is the approved recognition schedule with Clique exactly 5x, daily limits and the safeguards; the score is recognition only and read by nothing else; another member''s score is behind profile_scores; members only, never visitors';
end $$;

do $$
begin
  raise notice 'INFO: connection progression: rule version %, Clique minimum age %, per-pair limit %, profile scores %; % recognition awards under gam2-v1 (% with the Clique multiplier)',
    (select rule_version from sim.reward_settings where id),
    (sim.connection_settings()).clique_min_age, (sim.connection_settings()).pair_daily_cap,
    case when ops.feature_on('profile_scores') then 'on' else 'off' end,
    (select count(*) from sim.points_ledger where rule_version = 'gam2-v1' and not redeemable and reverses is null),
    (select count(*) from sim.points_ledger where rule_version = 'gam2-v1' and clique and reverses is null);
end $$;

\else
\echo 'Skipped 046_connection_progression.sql: 20261230000000 is not applied here.'
\endif
