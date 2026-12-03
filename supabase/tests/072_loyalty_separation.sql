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
--     sim.reverse; sim.award and sim.award_core never mention loyalty;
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

  -- sim.award and sim.award_core never reach the loyalty engine.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'sim' and p.proname in ('award', 'award_core', 'capture', 'reverse') and p.prosrc ~* 'loyalty') then
    bad := bad || 'the legacy award functions mention loyalty'::text;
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
               or (n.nspname = 'ops' and p.proname like 'set\_loyalty\_%'))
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
  raise notice 'PASS: loyalty separation (C2 foundations): no classification, taxonomy or focus read (not a financial eligibility mechanism); no like, comment, save, repost, share, view or open earns; no existing reward control or the legacy ledger is written; the engine refuses while off or paused; nothing else reads its records';
end $$;

\else
\echo 'Skipped 072_loyalty_separation.sql: 20270110000000 is not applied here.'
\endif
