-- Staging-safe, read-only: SP-UX-002 UX-47 build B (20261231920000): the
-- founder-managed campaign lifecycle and total delivery limit. Catalog reads
-- only (the ads switch and the campaigns are reported, not required).
-- Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('ads.campaign_status_events') is not null as ads_lifecycle_applied \gset
\if :ads_lifecycle_applied

do $$
declare
  bad text[] := '{}';
  st regprocedure := to_regprocedure('public.app_founder_set_campaign_status(uuid, text, text)');
  src text;
  f regprocedure;
begin
  -- The delivery limit: optional, positive, and enforced where ads are chosen and recorded.
  if not exists (select 1 from pg_constraint where conname = 'campaigns_delivery_limit_check' and conrelid = 'ads.campaigns'::regclass) then
    bad := bad || 'ads.campaigns.delivery_limit has no check'::text;
  end if;
  if position('c.delivery_limit is null' in (select prosrc from pg_proc where oid = 'ads.choose(uuid, text, text)'::regprocedure)) = 0
     or position('feature_on' in (select prosrc from pg_proc where oid = 'ads.choose(uuid, text, text)'::regprocedure)) = 0 then
    bad := bad || 'ads.choose: the delivery limit or the ads switch is not applied when serving'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'impressions_delivery_limit' and tgrelid = 'ads.impressions'::regclass and tgenabled <> 'D') then
    bad := bad || 'the serving trigger for the delivery limit is missing'::text;
  end if;
  -- Status changes: founder only, allowed transitions, recorded.
  if st is null then
    bad := bad || 'public.app_founder_set_campaign_status(uuid, text, text) is missing'::text;
  else
    src := (select prosrc from pg_proc where oid = st);
    if position('social.current_founder()' in src) = 0 or position('campaign_ended' in src) = 0 or position('invalid_transition' in src) = 0
       or position('creative_ready' in src) = 0 or position('advertiser_not_approved' in src) = 0
       or position('insert into ads.campaign_status_events' in src) = 0 then
      bad := bad || 'app_founder_set_campaign_status: not founder-only, transitions not enforced, or not recorded'::text;
    end if;
  end if;
  if position('public.app_founder_set_campaign_status(p_campaign, p_status, null)'
              in (select prosrc from pg_proc where oid = 'public.app_founder_set_campaign_status(uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'the two-argument status change does not go through the recorded one'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_founder_save_campaign(jsonb)'::regprocedure);
  if position('social.current_founder()' in src) = 0 or position('campaign_live' in src) = 0 or position('campaign_ended' in src) = 0 then
    bad := bad || 'app_founder_save_campaign: live campaigns are not locked or ended ones not final'::text;
  end if;
  -- The log: append-only and private.
  if not exists (select 1 from pg_trigger where tgname = 'campaign_status_events_append_only' and tgrelid = 'ads.campaign_status_events'::regclass) then
    bad := bad || 'the status log can be rewritten'::text;
  end if;
  if has_table_privilege('authenticated', 'ads.campaign_status_events', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon', 'ads.campaign_status_events', 'SELECT,INSERT,UPDATE,DELETE')
     or not (select relrowsecurity from pg_class where oid = 'ads.campaign_status_events'::regclass) then
    bad := bad || 'members or visitors can reach the status log'::text;
  end if;
  foreach f in array array[st, 'public.app_founder_ads_lifecycle()'::regprocedure, 'public.app_founder_set_campaign_status(uuid, text)'::regprocedure] loop
    if f is null then continue; end if;
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or position('social.current_founder()' in (select prosrc from pg_proc where oid = f)) = 0
       or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || (f::text || ': not owner-run, not founder-only, or callable by visitors');
    end if;
  end loop;
  if has_function_privilege('authenticated', 'ads.enforce_delivery_limit()', 'EXECUTE')
     or has_function_privilege('authenticated', 'ads.campaign_status_events_append_only()', 'EXECUTE') then
    bad := bad || 'a lifecycle helper is callable by members'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: ads lifecycle rules: %', bad;
  end if;
  raise notice 'PASS: ads lifecycle rules: the total delivery limit is applied when serving, status changes are founder-only, follow draft-live-paused-ended with ended final, and are recorded in a private append-only log; live campaigns are locked for editing (ads switch now %, % live campaigns)',
    case when ops.feature_on('ads') then 'on' else 'off' end, (select count(*) from ads.campaigns where status = 'active');
end $$;

\else
\echo 'Skipped 054_ads_lifecycle.sql: 20261231920000 is not applied here.'
\endif
