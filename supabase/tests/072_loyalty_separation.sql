-- Staging-safe, read-only: SP-MVP-EXT-001 C2 (20270110000000), what the
-- loyalty engine must never touch and what must never touch it. Catalog reads
-- only. Skipped until applied.
--
-- Proves (founder direction Dec 3, 7.4, 7.12 and 8):
--   * classification is not a financial eligibility mechanism: no loyalty
--     function reads intel.*, taxonomy.* or focus.*;
--   * only server-confirmed qualified views earn: no loyalty function reads
--     likes, comments, saves, reposts, shares, views or opens, and no trigger
--     on those tables reaches the engine;
--   * existing reward controls are untouched: no loyalty function writes the
--     legacy gam2-v1 ledger, the point rules, the reward settings (paused,
--     caps), the connection rules or sim.unrewarded, or calls sim.award or
--     sim.reverse; the legacy award functions never call a loyalty function
--     or touch a loyalty record;
--   * once the legacy handover (20270116000000) is applied, sim.award and
--     sim.award_core stop legacy content and engagement issuance while the
--     clique_loyalty switch is on or the handover is recorded, so the two
--     engines never issue together;
--   * the one member-facing balance reads the legacy gam2-v1 ledger without
--     valuing, settling or converting anything, and never claims redeemable
--     value;
--   * the engine refuses while its switch is off or rewards are paused;
--   * nobody else (ads, Discover, Home, insights, classification, the
--     founder's other reads) reads the loyalty records;
--   * the qualification trigger swallows its own errors (a qualification
--     never fails because of the engine) and acts only while the switch is on.

\set ON_ERROR_STOP on
select to_regclass('sim.loyalty_awards') is not null as clique_loyalty_applied \gset
\if :clique_loyalty_applied

do $$
declare
  bad text[] := '{}';
  r record;
  code text;
  hook text;
  handover boolean;
begin
  for r in
    select n.nspname || '.' || p.proname as name, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'sim' and p.proname like 'loyalty\_%')
       or (n.nspname = 'public' and (p.proname like 'app\_loyalty\_%' or p.proname like 'app\_founder\_loyalty\_%'
                                     or p.proname in ('app_points_balance', 'app_points_activity')))
       or (n.nspname = 'ops' and p.proname like 'set\_loyalty\_%')
  loop
    code := regexp_replace(r.prosrc, '--[^\n]*', '', 'g');
    if code ~ '\m(intel|taxonomy|focus)\.' then
      bad := bad || (r.name || ' reads classification, the taxonomy or member focus');
    end if;
    if code ~ '\msocial\.(likes|comments|saves|reposts|shares|post_views|post_opens)\M' or code ~ '\mads\.' then
      bad := bad || (r.name || ' reads likes, comments, saves, reposts, shares, views, opens or ads');
    end if;
    if code ~* '(insert\s+into|update|delete\s+from)\s+sim\.(points_ledger|point_rules|reward_settings|connection_rules|unrewarded|award_holds|reading_[a-z_]+)\M'
       or code ~ '\msim\.(award|award_core|reverse)\s*\(' then
      bad := bad || (r.name || ' writes an existing reward control, the legacy ledger or the reading records');
    end if;
  end loop;

  -- The one balance reads the legacy ledger as it is: it never values, settles or converts points.
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_points_balance(uuid)'::regprocedure);
  if code ~ '\msim\.(open_pool_cents|outstanding|split|settle[a-z_]*)\s*\(' or code !~ '''redeemable'', false' then
    bad := bad || 'the one balance values, settles or converts points, or claims redeemable value'::text;
  end if;

  -- The engine refuses while its switch is off or rewards are paused.
  code := (select prosrc from pg_proc where oid = 'sim.loyalty_award(uuid, uuid)'::regprocedure);
  if position('if not ops.feature_on(''clique_loyalty'') then' in code) = 0 or position('''not_available''' in code) = 0
     or position('from sim.reward_settings' in code) = 0 or position('''rewards_paused''' in code) = 0 then
    bad := bad || 'sim.loyalty_award does not refuse while the switch is off or rewards are paused'::text;
  end if;

  -- The legacy award functions never reach the loyalty engine: they call none of its functions and touch none of
  -- its records. (They may and, once 20270116000000 is applied, must check the clique_loyalty switch: see below.)
  for r in
    select n.nspname || '.' || p.proname as name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'sim' and p.proname in ('award', 'award_core', 'capture', 'capture_connection', 'reverse')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '\msim\.loyalty_[a-z_]+\M'
  loop
    bad := bad || (r.name || ' reaches the loyalty engine');
  end loop;

  -- The legacy handover (20270116000000): the two engines never issue together. Once it is applied, sim.award and
  -- sim.award_core must stop legacy content and engagement issuance while the clique_loyalty switch is on or the
  -- handover is recorded, through sim.legacy_content_stopped, which must check both.
  handover := to_regprocedure('sim.legacy_content_stopped(text)') is not null;
  if handover then
    code := regexp_replace((select prosrc from pg_proc where oid = 'sim.legacy_content_stopped(text)'::regprocedure), '--[^\n]*', '', 'g');
    if position('ops.feature_on(''clique_loyalty'')' in code) = 0 or position('sim.legacy_content_retired()' in code) = 0 then
      bad := bad || 'sim.legacy_content_stopped does not check both the clique_loyalty switch and the recorded handover'::text;
    end if;
    if position('sim.legacy_handover' in regexp_replace((select prosrc from pg_proc where oid = 'sim.legacy_content_retired()'::regprocedure), '--[^\n]*', '', 'g')) = 0 then
      bad := bad || 'sim.legacy_content_retired does not read the recorded handover'::text;
    end if;
    for r in
      select p.oid::regprocedure::text as name
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'sim' and p.proname in ('award', 'award_core')
        and position('if sim.legacy_content_stopped(p_action) then' in p.prosrc) = 0
    loop
      bad := bad || (r.name || ' does not stop legacy issuance while clique_loyalty is on or the handover is recorded');
    end loop;
  end if;

  -- Nobody else reads the loyalty records.
  for r in
    select n.nspname || '.' || p.proname as name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'social', 'sim', 'ads', 'ops', 'analytics', 'intel', 'taxonomy', 'focus')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '\msim\.loyalty_(awards|ledger|configs|settings|emergency|review_signals|signal_resolutions|control_events)\M'
      and not ((n.nspname = 'sim' and p.proname like 'loyalty\_%')
               or (n.nspname = 'public' and (p.proname like 'app\_loyalty\_%' or p.proname like 'app\_founder\_loyalty\_%'
                                             or p.proname in ('app_points_balance', 'app_points_activity')))
               or (n.nspname = 'ops' and p.proname like 'set\_loyalty\_%')
               -- Rewards consolidation (20270117000000, founder Dec 5): confirmed loyalty points settle (read only, never
               -- written) and the founder sees the referral versus consumption mix.
               or (n.nspname = 'sim' and p.proname in ('settlement_candidates', 'founder_points_mix'))
               -- SP-ACT-001 (20270122000000, check 090): the owner-only engagement facts and Boost reach read points and
               -- awards by reporting class (never written); the owner-only settlement rehearsal writes controlled rewards
               -- for synthetic fans inside a subtransaction that is always rolled back.
               or (n.nspname = 'analytics' and p.proname in ('engagement_fact_rows', 'boost_rows'))
               or (n.nspname = 'ops' and p.proname = 'synthetic_settlement_rehearsal')
               -- SP-UX-002 v1.3 Community Champions (20270126500000, pack §3): the one owner-only reader of the counted
               -- categories reads confirmed loyalty entries and open review signals (never written; pinned below).
               or (n.nspname = 'sim' and p.proname = 'champions_counted_entries'
                   and p.prosrc !~* '(insert\s+into|update|delete\s+from)\s+sim\.'
                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE'))
               -- SP-PRODUCT-005D leaderboard categories (20270130100000, check 130): the counted entries before the source
               -- categories (sim.champions_counted_entries renamed, unchanged) and the same entries with their earning
               -- source for Top Creators and Top Supporters; owner-only, never written, pinned like the above.
               or (n.nspname = 'sim' and p.proname in ('champions_counted_entries_all', 'champions_source_entries')
                   and p.prosrc !~* '(insert\s+into|update|delete\s+from)\s+sim\.'
                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE'))
               -- SP-PRODUCT-005D (20270129400000, check 128): the one owner-only reader of a member's own confirmed entries by
               -- source for the split journey (points by source and achievements); never written, pinned like the above.
               or (n.nspname = 'sim' and p.proname = 'split_journey_entries'
                   and p.prosrc !~* '(insert\s+into|update|delete\s+from)\s+sim\.'
                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE'))
               -- SP-PRODUCT-003 v3.1 Package B (20270127000000, checks 104 and 860): the founder-only shadow engine reads
               -- the live engine's own decisions (awards) and confirmed points so that every live eligibility, duplicate and
               -- integrity check applies unchanged to the proposed economy; owner-only, never written (pinned here).
               or (n.nspname = 'sim' and p.proname like 'shadow\_%'
                   and p.prosrc !~* '(insert\s+into|update|delete\s+from)\s+sim\.loyalty_'
                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')))
  loop
    bad := bad || (r.name || ' reads the loyalty records');
  end loop;

  -- No trigger on likes, comments, saves, reposts, shares, views or opens reaches the engine.
  if exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
             where not g.tgisinternal and (p.proname like 'loyalty\_%' or p.prosrc ~ 'loyalty_award')
               and g.tgrelid in (select to_regclass(x) from unnest(array['social.likes', 'social.comments', 'social.saves', 'social.reposts',
                                                                          'social.shares', 'social.post_views', 'social.post_opens']) x)) then
    bad := bad || 'a like, comment, save, repost, share, view or open reaches the loyalty engine'::text;
  end if;
  -- Only the qualification trigger awards; it acts only while the switch is on and swallows its own errors.
  hook := (select prosrc from pg_proc where oid = 'sim.loyalty_on_qualification()'::regprocedure);
  if position('if ops.feature_on(''clique_loyalty'') then' in hook) = 0 or position('exception when others then' in hook) = 0
     or position('return null;' in hook) = 0 or hook ~ 'new\.[a-z_]+\s*:=' then
    bad := bad || 'the qualification trigger may fail a qualification or act while the switch is off'::text;
  end if;
  if exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
             where not g.tgisinternal and p.prosrc ~ 'sim\.loyalty_award\(' and g.tgfoid <> 'sim.loyalty_on_qualification()'::regprocedure) then
    bad := bad || 'a trigger other than the qualification trigger awards loyalty points'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: loyalty separation: %', bad;
  end if;
  raise notice 'PASS: loyalty separation (C2 foundations): no loyalty function reads classification, the taxonomy or member focus, or likes, comments, saves, reposts, shares, views, opens or ads; no loyalty function writes an existing reward control, the legacy ledger or the reading records; the loyalty engine refuses while its switch is off or rewards are paused; the legacy award functions never reach the loyalty engine%; nothing else reads its records; only the qualification trigger awards',
    case when handover then ' and stop legacy content and engagement issuance while clique_loyalty is on or the handover is recorded'
         else ' (the legacy handover, 20270116000000, is not applied here)' end;
end $$;

\else
\echo 'Skipped 072_loyalty_separation.sql: 20270110000000 is not applied here.'
\endif
