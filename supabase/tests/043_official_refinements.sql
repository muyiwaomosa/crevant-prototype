-- SP-UX-004 acceptance refinements to the official account (20261227000000). Read-only.
-- Catalog reads, the official record and its profile details only. Runs on
-- staging and member Production.
\set ON_ERROR_STOP on
-- Skipped only while 20261227000000 is neither recorded nor present. Once it is
-- recorded in the migration history, the check always runs, so a recorded
-- migration whose objects are missing or changed fails instead of skipping.
select to_regclass('supabase_migrations.schema_migrations') is not null as has_history \gset
\if :has_history
select exists (select 1 from supabase_migrations.schema_migrations where version = '20261227000000') as recorded \gset
\else
select false as recorded \gset
\endif
select :'recorded'::boolean or to_regprocedure('ops.official_no_creator_revenue()') is not null as official_refinements_applied \gset
\if :official_refinements_applied

do $$
declare
  bad text[] := '{}';
  serve text;
  setup text;
  guard text;
  details text;
  v_official uuid;
  d record;
begin
  if to_regprocedure('ops.official_no_creator_revenue()') is null or to_regprocedure('ops.setup_official_account(uuid, text)') is null
     or to_regprocedure('social.set_official_bio_and_link(uuid)') is null or to_regclass('social.official_account') is null then
    raise exception 'FAIL: official refinements: the revenue guard, the setup or the official record is missing';
  end if;
  serve := (select prosrc from pg_proc where oid = 'public.app_ad_for(text, uuid)'::regprocedure);
  setup := (select prosrc from pg_proc where oid = 'ops.setup_official_account(uuid, text)'::regprocedure);
  guard := (select prosrc from pg_proc where oid = 'ops.official_no_creator_revenue()'::regprocedure);
  details := (select prosrc from pg_proc where oid = 'social.set_official_bio_and_link(uuid)'::regprocedure);
  -- 1. No content ad on an official post (and still none on the member's own post).
  if position('v_creator = v_uid or social.is_official(v_creator)' in serve) = 0 then
    bad := bad || 'a content ad can be served on an official post'::text;
  end if;
  if position('matched_category' in serve) = 0 or position('pg_advisory_xact_lock' in serve) = 0 or position('>= 6' in serve) = 0 then
    bad := bad || 'serving lost the category attribution, the serve lock or the frequency caps'::text;
  end if;
  -- 2. Simulated revenue never names the official account as its creator.
  if not exists (select 1 from pg_trigger where tgrelid = 'sim.revenue_entries'::regclass and tgname = 'revenue_entries_not_official'
                 and tgenabled <> 'D' and tgfoid = 'ops.official_no_creator_revenue()'::regprocedure) then
    bad := bad || 'the revenue guard is off'::text;
  end if;
  if position('official_not_a_creator' in guard) = 0 or position('social.is_official(new.creator_id)' in guard) = 0 then
    bad := bad || 'the revenue guard does not refuse the official account'::text;
  end if;
  if exists (select 1 from sim.revenue_entries r where social.is_official(r.creator_id)) then
    bad := bad || 'simulated revenue names the official account as its creator'::text;
  end if;
  -- 3. Setup sets the bio and link; it stays owner only.
  if position('social.set_official_bio_and_link(p_user)' in setup) = 0 or position('onboarded_at' in setup) > 0
     or position('https://splitpost.ca' in details) = 0 or position('social.official_account' in details) = 0 or position('onboarded_at' in details) > 0 then
    bad := bad || 'the official setup does not set the bio and link, or marks setup done'::text;
  end if;
  if has_function_privilege('authenticated', 'ops.setup_official_account(uuid, text)', 'EXECUTE')
     or has_function_privilege('anon', 'ops.setup_official_account(uuid, text)', 'EXECUTE')
     or has_function_privilege('service_role', 'ops.setup_official_account(uuid, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'ops.official_no_creator_revenue()', 'EXECUTE')
     or has_function_privilege('authenticated', 'social.set_official_bio_and_link(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'social.set_official_bio_and_link(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'social.set_official_bio_and_link(uuid)', 'EXECUTE') then
    bad := bad || 'members, visitors or the service role can run the official setup or the guard'::text;
  end if;
  -- The official account, once set up, carries the bio and link.
  v_official := (select o.user_id from social.official_account o where o.id);
  if v_official is not null then
    select x.bio, x.website into d from social.profile_details x where x.user_id = v_official;
    if d.bio is distinct from 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.'
       or d.website is distinct from 'https://splitpost.ca' then
      bad := bad || 'the official account does not carry its bio and link in bio'::text;
    end if;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: official refinements: %', bad;
  end if;
  raise notice 'PASS: official refinements: no content ad on official posts; simulated revenue never names the official account; setup sets its bio and link in bio, owner only (official account set up: %)',
    v_official is not null;
end $$;

\else
\echo 'Skipped 043_official_refinements.sql: 20261227000000 is not applied here.'
\endif
