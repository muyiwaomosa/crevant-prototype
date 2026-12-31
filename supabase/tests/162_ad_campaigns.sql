-- Staging-safe, read-only: test advertisers and campaigns (20270204000000).
--   * the tables are closed to everyone but its owner's functions, and only the founder's functions change them;
--   * no ad for a real business is on without its permission on record; an address holds nothing after ? or #;
--   * what a member is offered passes the permission and Member Privacy Notice 1.9;
--   * nothing reads real advertising or anything economic.
-- Reads only. Skipped until 20270204000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.ad_test_campaigns') is not null as ad_campaigns_applied \gset
\if :ad_campaigns_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  r text;
  t text;
begin
  foreach t in array array['ops.ad_test_advertisers', 'ops.ad_test_campaigns'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || format('%s has no row security', t);
    end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, t, 'SELECT, INSERT, UPDATE, DELETE') then
        bad := bad || format('%s can use %s', r, t);
      end if;
    end loop;
  end loop;
  foreach f in array array['public.app_founder_ad_campaigns(integer)'::regprocedure, 'public.app_founder_ad_advertiser_save(uuid, text, boolean, text)'::regprocedure,
                           'public.app_founder_ad_campaign_save(jsonb)'::regprocedure, 'public.app_founder_ad_discover(boolean)'::regprocedure] loop
    if (select position('social.current_founder()' in prosrc) from pg_proc where oid = f) = 0 then
      bad := bad || format('%s is not the founder''s alone', f);
    end if;
  end loop;
  if (select prosrc !~ 'social\.current_member\(\)' or prosrc !~ 'ops\.feature_on\(''ad_test''\)' or prosrc !~ 'ops\.ad_test_ads_for\(v_uid\)'
      from pg_proc where oid = 'public.app_ad_test_placed(uuid, text, integer, text)'::regprocedure) then
    bad := bad || 'app_ad_test_placed counts an ad the caller could not be shown'::text;
  end if;
  if (select prosrc !~ 'a\.made_up or \(a\.permission is not null and ops\.ad_test_real_notice_accepted\(p_member\)\)' from pg_proc where oid = 'ops.ad_test_ads_for(uuid)'::regprocedure) then
    bad := bad || 'an ad for a real business is offered without its permission or notice 1.9'::text;
  end if;
  foreach f in array array['public.app_ad_test()'::regprocedure, 'public.app_ad_test_placed(uuid, text, integer, text)'::regprocedure, 'public.app_founder_ad_campaigns(integer)'::regprocedure,
                           'public.app_founder_ad_advertiser_save(uuid, text, boolean, text)'::regprocedure, 'public.app_founder_ad_campaign_save(jsonb)'::regprocedure, 'public.app_founder_ad_discover(boolean)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    if (select prosrc from pg_proc where oid = f) ~* '(\mads\.|\msim\.|points|ledger|loyalty|award|balance|clique)' then
      bad := bad || format('%s reads real advertising, something economic or the Clique', f);
    end if;
  end loop;
  foreach f in array array['ops.ad_test_real_notice_accepted(uuid)'::regprocedure, 'ops.ad_test_file_ready(text, boolean)'::regprocedure,
                           'ops.ad_test_ads_for(uuid)'::regprocedure, 'ops.ad_test_card(ops.ad_test_campaigns)'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s can be called from outside', f);
    end if;
  end loop;
  if exists (select 1 from ops.ad_test_campaigns c join ops.ad_test_advertisers a on a.id = c.advertiser_id where c.enabled and not a.made_up and a.permission is null) then
    bad := bad || 'an ad for a real business is on without its permission on record'::text;
  end if;
  if exists (select 1 from ops.ad_test_campaigns c join ops.ad_test_advertisers a on a.id = c.advertiser_id where a.made_up <> (c.url is null) or c.url ~ '[?#@]') then
    bad := bad || 'an address is missing, belongs to a made up business or could carry something about who tapped'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: ad campaigns: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: ad campaigns: closed tables only the founder changes, no real business without its permission and notice 1.9, plain addresses, nothing economic (% on, Discover %)',
    (select count(*) from ops.ad_test_campaigns where enabled), case when (ops.ad_test_setting()).discover then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 162_ad_campaigns.sql (20270204000000 not applied)'
\endif
