-- Staging-safe, read-only: the connection economy (20261230000000, SP-GAM-002/003).
-- Catalog reads and the rule tables only, plus aggregate counts reported, never failed. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('sim.connection_rules') is not null as connection_progression_applied \gset
\if :connection_progression_applied

do $$
declare
  bad text[] := '{}';
  t text;
  r record;
  -- The award rules (20261231300000 keeps them as sim.award_core, behind the policy check in sim.award).
  award text := (select prosrc from pg_proc where oid = coalesce(to_regprocedure('sim.award_core(uuid, text, text, uuid, uuid)'),
                                                                 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure));
  score text := (select prosrc from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure);
  member text := (select prosrc from pg_proc where oid = 'public.app_member_connection(uuid)'::regprocedure);
  close text := (select prosrc from pg_proc where oid = 'public.app_founder_close_month(date)'::regprocedure);
  setter text := (select prosrc from pg_proc where oid = 'ops.set_economy_setting(text, text, boolean, text)'::regprocedure);
  founder_fns text[] := array['public.app_founder_connection_overview()', 'public.app_founder_points_reconciliation()',
                              'public.app_founder_integrity_scan()', 'public.app_founder_integrity_flags(integer)',
                              'public.app_founder_hold_award(bigint, text)', 'public.app_founder_release_award(bigint, text)',
                              'public.app_founder_decide_connection_qualification(uuid, boolean, text, text, text)'];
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
  -- The SP-GAM-003 schedule: general / Clique / rewarded a day.
  if (select string_agg(action || ':' || points || ':' || coalesce(clique_points::text, '-') || ':' || coalesce(daily_cap::text, '-'), ',' order by action)
      from sim.point_rules where version = 'gam2-v1' and label is not null)
     is distinct from 'external_share:5:25:3,like:0:-:10,meaningful_comment:3:15:5,original_post:0:-:2,qualified_referral_recognition:20:-:2,repost:5:25:3,save:2:10:5,video_completion:3:15:5' then
    bad := bad || 'the gam2-v1 schedule is not the approved one'::text;
  end if;
  if exists (select 1 from sim.point_rules where version = 'gam2-v1' and action in ('follow', 'clique', 'post_open', 'ad_view', 'like') and (points <> 0 or clique_points is not null)) then
    bad := bad || 'likes, following, the Clique, opening a post or ads earn points'::text;
  end if;
  -- Points on hold never count toward qualification (sim.qualifying_score) in eligibility, approval or display.
  if position('sim.qualifying_score' in coalesce((select prosrc from pg_proc where oid = 'sim.check_connection_qualification(uuid)'::regprocedure), '')) = 0
     or position('below_target_without_held_points' in coalesce((select prosrc from pg_proc where oid = 'public.app_founder_decide_connection_qualification(uuid, boolean, text, text, text)'::regprocedure), '')) = 0
     or position('sim.award_held' in coalesce((select prosrc from pg_proc where oid = 'sim.qualifying_score(uuid)'::regprocedure), '')) = 0 then
    bad := bad || 'points on integrity hold can count toward qualification'::text;
  end if;
  if exists (select 1 from sim.point_rules p join sim.connection_rules c on c.version = p.version
             where p.clique_points is not null and p.clique_points <> p.points * c.clique_multiplier) then
    bad := bad || 'a Clique rate is not exactly the multiplier'::text;
  end if;
  if exists (select 1 from sim.point_rules p where p.version = 'gam2-v1' and p.points > 0 and p.daily_cap is null) then
    bad := bad || 'an action that earns points has no daily limit'::text;
  end if;
  if (select daily_issuance_cap from sim.connection_rules where version = 'gam2-v1') <> 200
     or (select clique_multiplier from sim.connection_rules where version = 'gam2-v1') <> 5
     or (select clique_min_age from sim.connection_rules where version = 'gam2-v1') < interval '24 hours'
     or not (select share_requires_verification from sim.connection_rules where version = 'gam2-v1') then
    bad := bad || 'the gam2-v1 limits, Clique rule or share verification are not the approved ones'::text;
  end if;
  if exists (select 1 from sim.connection_rules c where not exists (select 1 from sim.connection_levels l where l.version = c.version and l.level = 1 and l.threshold = 0)) then
    bad := bad || 'a rule version has no first level from zero'::text;
  end if;
  -- Private, append-only records.
  foreach t in array array['sim.connection_rules', 'sim.connection_levels', 'sim.point_rules', 'sim.points_ledger', 'sim.unrewarded',
                           'sim.award_holds', 'sim.award_hold_releases', 'sim.integrity_flags', 'sim.economy_events',
                           'sim.video_sessions', 'sim.share_links', 'sim.share_opens'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ' is directly readable or writable');
    end if;
  end loop;
  foreach t in array array['connection_rules_append_only:sim.connection_rules', 'connection_levels_append_only:sim.connection_levels',
                           'points_ledger_append_only:sim.points_ledger', 'unrewarded_append_only:sim.unrewarded',
                           'award_holds_append_only:sim.award_holds', 'award_hold_releases_append_only:sim.award_hold_releases',
                           'integrity_flags_append_only:sim.integrity_flags', 'economy_events_append_only:sim.economy_events',
                           'rewards_likes:social.likes', 'rewards_posts:social.posts', 'rewards_comment_duplicates:social.comments',
                           'rewards_referral_recognition:sim.points_ledger', 'rewards_share_verification:sim.points_ledger',
                           'rewards_share_verification:sim.unrewarded', 'rewards_connection_qualification:sim.points_ledger'] loop
    if not exists (select 1 from pg_trigger where tgrelid = split_part(t, ':', 2)::regclass and tgname = split_part(t, ':', 1) and tgenabled <> 'D') then
      bad := bad || (split_part(t, ':', 1) || ' on ' || split_part(t, ':', 2) || ' is missing or disabled');
    end if;
  end loop;
  -- Each award settles at most once.
  if not exists (select 1 from pg_indexes where schemaname = 'sim' and indexname = 'points_ledger_settled_once') then
    bad := bad || 'an award can settle twice'::text;
  end if;
  -- The award keeps its safeguards and adds the Clique age, the limits and share verification.
  if position('p_creator = p_member' in coalesce(award, '')) = 0 or position('sim.award:redeemable' in coalesce(award, '')) = 0
     or position('restored:%' in coalesce(award, '')) = 0 or position('clique_min_age' in coalesce(award, '')) = 0
     or position('daily_issuance_cap' in coalesce(award, '')) = 0 or position('creator_daily_cap' in coalesce(award, '')) = 0
     or position('share_requires_verification' in coalesce(award, '')) = 0 or position('sim.unrewarded' in coalesce(award, '')) = 0 then
    bad := bad || 'sim.award lost a safeguard (self, referral lock, restorations, Clique age, limits, share verification)'::text;
  end if;
  -- The score: standing awards only, never settlement rows, each contribution once.
  if position('l.reverses is null' in coalesce(score, '')) = 0 or position('not l.redeemable or l.economy' in coalesce(score, '')) = 0 then
    bad := bad || 'the Connection Score can count settlements or legacy reward-eligible points'::text;
  end if;
  -- The month close never allocates more than the pool and settles only what it allocates.
  if position('v_allocated > v_pool' in coalesce(close, '')) = 0 or position('sim.in_pool' in coalesce(close, '')) = 0
     or position('v_pool > 0' in coalesce(close, '')) = 0 then
    bad := bad || 'the month close can settle without funds or allocate more than the pool'::text;
  end if;
  -- The economy switch: owner only, recorded.
  if has_function_privilege('authenticated', 'ops.set_economy_setting(text, text, boolean, text)', 'EXECUTE')
     or has_function_privilege('anon', 'ops.set_economy_setting(text, text, boolean, text)', 'EXECUTE')
     or position('sim.economy_events' in coalesce(setter, '')) = 0 or position('reason_required' in coalesce(setter, '')) = 0 then
    bad := bad || 'the economy setting can be changed by members, or unrecorded'::text;
  end if;
  -- Scores on other profiles: behind the switch.
  if not exists (select 1 from ops.feature_switches where feature = 'profile_scores')
     or position('ops.feature_on(''profile_scores'')' in coalesce(member, '')) = 0 then
    bad := bad || 'another member''s score is not behind the profile_scores switch'::text;
  end if;
  foreach t in array founder_fns loop
    if position('social.current_founder()' in coalesce((select prosrc from pg_proc where oid = t::regprocedure), '')) = 0 then
      bad := bad || (t || ' is not founder only');
    end if;
  end loop;
  foreach t in array array['public.app_connection_progress()', 'public.app_points_schedule()', 'public.app_latest_award(uuid, text)',
                           'public.app_member_connection(uuid)', 'public.app_my_referral_journey()', 'public.app_video_session_start(uuid)',
                           'public.app_video_session_report(uuid, jsonb, boolean)', 'public.app_share_link(uuid, text)',
                           'public.app_open_shared(uuid)'] || founder_fns loop
    if has_function_privilege('anon', t, 'EXECUTE') or not has_function_privilege('authenticated', t, 'EXECUTE') then
      bad := bad || (t || ' is callable by visitors or not by members');
    end if;
    select p.prosecdef, p.proconfig into r from pg_proc p where p.oid = t::regprocedure;
    if not r.prosecdef or r.proconfig is null or not ('search_path=""' = any (r.proconfig) or 'search_path=' = any (r.proconfig)) then
      bad := bad || (t || ' is not security definer with an empty search path');
    end if;
  end loop;
  for r in select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'sim' and p.proname in ('award', 'capture_connection', 'referral_recognition', 'share_verification',
             'connection_score', 'qualifying_score', 'connection_level', 'connection_settings', 'connection_qualification', 'check_connection_qualification',
             'member_accounting', 'in_pool', 'award_held', 'integrity_scan', 'merge_intervals', 'normalized_text', 'day_start', 'outstanding') loop
    if has_function_privilege('anon', r.f, 'EXECUTE') or has_function_privilege('authenticated', r.f, 'EXECUTE') then
      bad := bad || (r.f || ' is callable by members or visitors');
    end if;
  end loop;
  -- Nothing ranks by the score: no feed, discovery, search or advertising function reads it.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where p.prosrc ~ 'sim\.connection_(score|level)\M'
               and (n.nspname || '.' || p.proname) not in ('sim.connection_level', 'sim.check_connection_qualification', 'sim.qualifying_score',
                     'public.app_connection_progress', 'public.app_member_connection', 'public.app_founder_connection_overview',
                     'public.app_founder_points_reconciliation',
                     -- Boost your score (20261231500000): the member's own score, read only.
                     'public.app_boost_overview',
                     -- Rewards consolidation (20270117000000): the member's own lifetime in app_points_balance, read only.
                     'sim.consolidated_points')) then
    bad := bad || 'something other than the connection functions reads the Connection Score'::text;
  end if;
  if exists (select 1 from pg_proc p where (p.proname ~ '(feed|discover|search|ad_for|home|catch_up|suggested)') and p.prosrc ~ 'sim\.connection_') then
    bad := bad || 'a feed, discovery, search or advertising function reads the connection economy'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: connection progression: %', bad;
  end if;
  raise notice 'PASS: connection progression: d6-v1 kept; gam2-v1 is the approved schedule with Clique exactly 5x after 24 hours, daily, issuance and per-creator limits and verified shares; each award settles once; the close never settles without funds or beyond the pool; the economy switch is owner only and recorded; the score ranks nothing; members only, never visitors';
end $$;

do $$
begin
  raise notice 'INFO: connection economy: rule version %, unified economy %, original posts in the pool %, profile scores %; % gam2-v1 awards (% Clique, % in the economy), % unrewarded, % open flags, % held',
    (select rule_version from sim.reward_settings where id),
    (select unified_economy from sim.reward_settings where id),
    (select original_posts_in_pool from sim.reward_settings where id),
    case when ops.feature_on('profile_scores') then 'on' else 'off' end,
    (select count(*) from sim.points_ledger where rule_version = 'gam2-v1' and reverses is null and points > 0),
    (select count(*) from sim.points_ledger where rule_version = 'gam2-v1' and clique and reverses is null),
    (select count(*) from sim.points_ledger where economy and reverses is null and points > 0),
    (select count(*) from sim.unrewarded), (select count(*) from sim.integrity_flags), (select count(*) from sim.award_holds);
end $$;

\else
\echo 'Skipped 046_connection_progression.sql: 20261230000000 is not applied here.'
\endif
