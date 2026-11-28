-- Sponsored distribution to several approved categories (20261226000000). Read-only.
-- Catalog reads and campaign category lists only. Runs on staging and member Production.
\set ON_ERROR_STOP on
-- Skipped only while 20261226000000 is neither recorded nor present. Once it is
-- recorded in the migration history, the check always runs, so a recorded
-- migration whose objects are missing or changed fails instead of skipping.
select to_regclass('supabase_migrations.schema_migrations') is not null as has_history \gset
\if :has_history
select exists (select 1 from supabase_migrations.schema_migrations where version = '20261226000000') as recorded \gset
\else
select false as recorded \gset
\endif
select :'recorded'::boolean or to_regprocedure('ads.category_is_sensitive(text, text)') is not null as ads_multi_category_applied \gset
\if :ads_multi_category_applied

do $$
declare
  bad text[] := '{}';
  s text;
  targeting text := (select prosrc from pg_proc where oid = 'ads.check_targeting()'::regprocedure);
  serve text := (select prosrc from pg_proc where oid = 'public.app_ad_for(text, uuid)'::regprocedure);
  choose text := (select prosrc from pg_proc where oid = 'ads.choose(uuid, text, text)'::regprocedure);
  once_ text := (select prosrc from pg_proc where oid = 'ads.impressions_once()'::regprocedure);
  report text := (select prosrc from pg_proc where oid = 'ads.campaign_report(uuid)'::regprocedure);
  mine text := (select prosrc from pg_proc where oid = 'public.app_my_campaign_report(uuid)'::regprocedure);
begin
  if to_regprocedure('ads.category_is_sensitive(text, text)') is null then
    raise exception 'FAIL: ads multi category: ads.category_is_sensitive is missing';
  end if;
  -- The reviewed list can never hold a sensitive category, and none is on it.
  if not exists (select 1 from pg_constraint where conrelid = 'ads.categories'::regclass and conname = 'categories_not_sensitive' and convalidated) then
    bad := bad || 'the reviewed category list does not refuse sensitive categories'::text;
  end if;
  if exists (select 1 from ads.categories c where ads.category_is_sensitive(c.slug, c.label)) then
    bad := bad || 'a sensitive category is on the reviewed list'::text;
  end if;
  foreach s in array array['health', 'religion', 'faith_books', 'politics', 'dating', 'sexual_wellness', 'ethnic_foods', 'debt_relief', 'payday_loans',
                           'crypto', 'alcohol', 'gambling', 'firearms', 'tobacco', 'pregnancy', 'disability_aids', 'recently_viewed', 'engagement_activity'] loop
    if not ads.category_is_sensitive(s) then
      bad := bad || ('a sensitive category is not recognised: ' || s);
    end if;
  end loop;
  -- Campaigns and advertisers refuse sensitive and unlisted categories, and keep each once.
  if position('ads.category_is_sensitive' in targeting) = 0 or position('sensitive_ad_category' in targeting) = 0
     or position('invalid_ad_category' in targeting) = 0 or position('with ordinality' in targeting) = 0 then
    bad := bad || 'campaign targeting does not refuse sensitive categories or keep each category once'::text;
  end if;
  foreach s in array array['campaigns', 'advertisers'] loop
    if not exists (select 1 from pg_trigger where tgrelid = ('ads.' || s)::regclass and tgname = s || '_targeting' and tgenabled <> 'D') then
      bad := bad || ('the targeting check is off for ads.' || s);
    end if;
  end loop;
  if exists (select 1 from ads.campaigns c, unnest(c.categories) t where ads.category_is_sensitive(t) or not exists (select 1 from ads.categories k where k.slug = t))
     or exists (select 1 from ads.advertisers a, unnest(a.categories) t where ads.category_is_sensitive(t) or not exists (select 1 from ads.categories k where k.slug = t)) then
    bad := bad || 'a campaign or advertiser has a sensitive or unlisted category'::text;
  end if;
  if exists (select 1 from ads.campaigns c where cardinality(c.categories) <> (select count(distinct t) from unnest(c.categories) t)) then
    bad := bad || 'a campaign lists a category twice'::text;
  end if;
  -- Matching is still any-of, from declared preferences only, with the caps.
  if position('any (l.categories)' in choose) = 0 or choose ~* '(member_topics|follows|search_metrics|profile_details|clique|likes|comments)' then
    bad := bad || 'matching is not any-of declared preferences, or reads content interests'::text;
  end if;
  -- One served ad, one attributed category, recorded once.
  if not exists (select 1 from pg_attribute where attrelid = 'ads.impressions'::regclass and attname = 'matched_category' and not attisdropped) then
    bad := bad || 'served ads do not record the category matched'::text;
  end if;
  if position('matched_category' in once_) = 0 then
    bad := bad || 'the category a served ad matched can be rewritten'::text;
  end if;
  if position('matched_category' in serve) = 0 or position('limit 1' in serve) = 0 or position('pg_advisory_xact_lock' in serve) = 0
     or position('>= 6' in serve) = 0 or position('20 seconds' in serve) = 0 then
    bad := bad || 'serving lost the one-category attribution, the serve lock or the frequency caps'::text;
  end if;
  -- Reports: each member once, by-category delivery, small groups withheld for advertisers.
  if position('count(distinct p.member_id)' in report) = 0 or position('by_category' in report) = 0 or position('matched_category' in report) = 0 then
    bad := bad || 'the report counts a member twice or has no category breakdown'::text;
  end if;
  if position('by_category' in mine) = 0 or position('private_count' in mine) = 0 then
    bad := bad || 'the advertiser''s report can show a category figure under 10'::text;
  end if;
  if has_function_privilege('authenticated', 'ads.category_is_sensitive(text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'ads.category_is_sensitive(text, text)', 'EXECUTE') then
    bad := bad || 'members or visitors can call ads functions directly'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: ads multi category: %', bad;
  end if;
  raise notice 'PASS: ads multi category: sensitive categories can never be listed or attached; each campaign category is kept once; matching is any-of declared preferences; each served ad records one category, once; reports count each member once and withhold small groups (% campaigns, % with several categories)',
    (select count(*) from ads.campaigns), (select count(*) from ads.campaigns where cardinality(categories) > 1);
end $$;

\else
\echo 'Skipped 042_ads_multi_category.sql: 20261226000000 is not applied here.'
\endif
