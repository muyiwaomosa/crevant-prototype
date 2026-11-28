-- TEST ONLY (throwaway databases). One sponsored campaign for several approved
-- commercial categories (20261226000000): sensitive categories refused, any-of
-- matching, one recipient however many categories they chose (one served ad,
-- the same caps, one category attributed), preferences, exclusions and hiding
-- honoured, and reports that count each member and each served ad once.
--
--   F = ...f001 founder   C = ...c001 creator   R = ...ac01 the advertiser's own account
--   A = ...a001 chose Pets and Kids & family   B = ...b001 chose Pets   D = ...d001 chose Kids & family
--   E = ...e001 chose Travel only   X = ...aa01 chose Pets, excluded Kids & family
--   H = ...ab01 chose both, then hides the advertiser   1001 to 1012: twelve members who chose both
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-ecec0000' || n)::uuid, 'mc-' || n || '@example.test', now(), '{}'
from unnest(array['f001', 'c001', 'ac01', 'a001', 'b001', 'd001', 'e001', 'aa01', 'ab01',
                  '1001', '1002', '1003', '1004', '1005', '1006', '1007', '1008', '1009', '1010', '1011', '1012']) n;
reset role;
update public.profiles p set username = 'mc_' || substr(p.id::text, 33, 4), display_name = 'Mc ' || substr(p.id::text, 33, 4)
where p.id::text like '00000000-0000-4000-8000-ecec0000%';
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-ecec0000f001' where id;
select ops.grant_member_access('00000000-0000-4000-8000-ecec0000f001', 'founder', 'mc-test');
select ops.grant_member_access(p.id, 'fan', 'mc-test') from public.profiles p
where p.id::text like '00000000-0000-4000-8000-ecec0000%' and p.id <> '00000000-0000-4000-8000-ecec0000f001';

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-ecec0000' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-ecec0000' || n || '","role":"authenticated"}', true) $$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;
create function pg_temp.expect_error(sql text, expected text, what text)
returns void language plpgsql as $$
declare got text;
begin
  begin execute sql; exception when others then got := sqlerrm; end;
  if got is null then raise exception 'FAIL: % succeeded, expected "%"', what, expected; end if;
  if got !~ expected then raise exception 'FAIL: % failed with "%", expected "%"', what, got, expected; end if;
end; $$;
grant execute on function pg_temp.expect_error(text, text, text) to authenticated, anon;
-- Runs one statement as a member (or the founder) and returns its result as text.
create function pg_temp.as_(n text, sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_member(n);
  execute 'set local role authenticated';
  execute sql into v;
  execute 'reset role';
  return v;
exception when others then
  execute 'reset role';
  raise;
end $$;
create function pg_temp.serve(n text, surface text, post uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.as_member(n);
  execute 'set local role authenticated';
  select impression_id into v from public.app_ad_for(surface, post);
  execute 'reset role';
  return v;
end $$;
create function pg_temp.event(n text, imp uuid, kind text) returns void language plpgsql as $$
begin
  perform pg_temp.as_member(n);
  execute 'set local role authenticated';
  perform public.app_ad_event(imp, kind);
  execute 'reset role';
end $$;
create function pg_temp.report() returns jsonb language plpgsql as $$
begin
  return pg_temp.as_('f001', format('select public.app_founder_campaign_report(%L)::text', pg_temp.g('7001')))::jsonb;
end $$;
create function pg_temp.imps(n text) returns bigint language sql as $$
  select count(*) from ads.impressions i where i.member_id = pg_temp.g(n) $$;

-- No other live campaign competes for these members' slots.
create temporary table mc_paused as select id from ads.campaigns where status = 'active';
update ads.campaigns set status = 'paused' where id in (select id from mc_paused);
insert into social.posts (id, author_id, body)
select pg_temp.g(n), pg_temp.g('c001'), 'Multi category test post ' || n from unnest(array['9001', '9002', '9003', '9004']) n;

-- Preferences: chosen by the members themselves, except the twelve, inserted directly (test only).
do $$
begin
  perform pg_temp.as_('a001', $q$select public.app_set_ad_preference('pets', 'chosen')::text$q$);
  perform pg_temp.as_('a001', $q$select public.app_set_ad_preference('kids_family', 'chosen')::text$q$);
  perform pg_temp.as_('b001', $q$select public.app_set_ad_preference('pets', 'chosen')::text$q$);
  perform pg_temp.as_('d001', $q$select public.app_set_ad_preference('kids_family', 'chosen')::text$q$);
  perform pg_temp.as_('e001', $q$select public.app_set_ad_preference('travel', 'chosen')::text$q$);
  perform pg_temp.as_('aa01', $q$select public.app_set_ad_preference('pets', 'chosen')::text$q$);
  perform pg_temp.as_('aa01', $q$select public.app_set_ad_preference('kids_family', 'excluded')::text$q$);
  perform pg_temp.as_('ab01', $q$select public.app_set_ad_preference('pets', 'chosen')::text$q$);
  perform pg_temp.as_('ab01', $q$select public.app_set_ad_preference('kids_family', 'chosen')::text$q$);
end $$;
insert into ads.preferences (member_id, category)
select ('00000000-0000-4000-8000-ecec0000' || n)::uuid, k
from generate_series(1001, 1012) n, unnest(array['pets', 'kids_family']) k;

-- ---------------------------------------------------------------------------
-- 1. Sensitive and unlisted categories can never be listed, attached or chosen.
do $$
declare
  adv uuid;
begin
  perform pg_temp.expect_error($q$insert into ads.categories (slug, label, sort_order) values ('religion', 'Religion & faith', 999)$q$,
                               'categories_not_sensitive', 'adding a religion category to the reviewed list');
  perform pg_temp.expect_error($q$insert into ads.categories (slug, label, sort_order) values ('wellness_products', 'Wellness products', 999)$q$,
                               'categories_not_sensitive', 'adding a health category to the reviewed list');
  perform pg_temp.expect_error($q$insert into ads.categories (slug, label, sort_order) values ('recently_viewed', 'Things you looked at', 999)$q$,
                               'categories_not_sensitive', 'adding a category made of private engagement activity');
  perform pg_temp.expect_error($q$update ads.categories set label = 'Pets & dating' where slug = 'pets'$q$,
                               'categories_not_sensitive', 'renaming a reviewed category into a sensitive one');
  if exists (select 1 from ads.categories c where ads.category_is_sensitive(c.slug, c.label)) or (select count(*) from ads.categories) <> 15 then
    raise exception 'FAIL: the reviewed list changed or holds a sensitive category';
  end if;

  adv := pg_temp.as_('f001', format($q$select public.app_founder_save_advertiser(%L::jsonb)::text$q$, jsonb_build_object(
    'name', 'Mc Pet & Kid Co', 'website', 'https://mc.example', 'offering', 'Pet beds and kids'' bunk beds',
    'problem_solved', 'Beds that last', 'desired_outcome', 'One bed for years', 'customer_needs', 'Families with pets',
    'objective', 'sales', 'conversion_action', 'Order', 'categories', jsonb_build_array('pets', 'kids_family'))))::uuid;
  perform set_config('mc.adv', adv::text, false);
  perform pg_temp.as_('f001', format($q$select public.app_founder_review_advertiser(%L, true, 'Meets the Advertising Policy.')::text$q$, adv));

  perform pg_temp.expect_error(format($q$select pg_temp.as_('f001', format('select public.app_founder_save_advertiser(%%L::jsonb)::text', %L::jsonb))$q$,
    jsonb_build_object('name', 'Mc Dating', 'website', 'https://d.example', 'offering', 'x', 'problem_solved', 'x', 'desired_outcome', 'x',
                       'customer_needs', 'x', 'objective', 'sales', 'conversion_action', 'x', 'categories', jsonb_build_array('dating'))),
    'sensitive_ad_category', 'onboarding an advertiser for a dating category');
  perform pg_temp.expect_error(format($q$select pg_temp.as_('f001', format('select public.app_founder_save_campaign(%%L::jsonb)::text', %L::jsonb))$q$,
    jsonb_build_object('advertiser_id', adv, 'name', 'Bad', 'placement', 'both', 'categories', jsonb_build_array('pets', 'religion'),
                       'starts_on', current_date, 'ends_on', current_date + 30, 'headline', 'h', 'body', 'b', 'cta_label', 'c', 'landing_url', 'https://mc.example')),
    'sensitive_ad_category', 'a campaign with a religion category among approved ones');
  perform pg_temp.expect_error(format($q$select pg_temp.as_('f001', format('select public.app_founder_save_campaign(%%L::jsonb)::text', %L::jsonb))$q$,
    jsonb_build_object('advertiser_id', adv, 'name', 'Bad', 'placement', 'both', 'categories', jsonb_build_array('pets', 'gardening'),
                       'starts_on', current_date, 'ends_on', current_date + 30, 'headline', 'h', 'body', 'b', 'cta_label', 'c', 'landing_url', 'https://mc.example')),
    'invalid_ad_category', 'a campaign with a category that is not on the reviewed list');
  perform pg_temp.expect_error($q$select pg_temp.as_('b001', 'select public.app_set_ad_preference(''religion'', ''chosen'')::text')$q$,
                               'invalid_request', 'a member choosing a religion category');
  if exists (select 1 from ads.campaigns where name = 'Bad') or exists (select 1 from ads.advertisers where name = 'Mc Dating') then
    raise exception 'FAIL: a refused campaign or advertiser was saved';
  end if;
  raise notice 'PASS: sensitive categories (religion, health, dating, engagement activity) can never be listed, attached to a campaign or advertiser, or chosen; unlisted ones are refused';
end $$;

-- ---------------------------------------------------------------------------
-- 2. One campaign, several categories, each kept once in the order chosen.
do $$
declare
  m uuid;
begin
  m := pg_temp.as_('f001', format($q$select public.app_founder_save_campaign(%L::jsonb)::text$q$, jsonb_build_object(
    'advertiser_id', current_setting('mc.adv')::uuid, 'name', 'Mc beds for everyone', 'placement', 'both',
    'categories', jsonb_build_array('pets', 'kids_family', 'pets'), 'allow_general', false, 'daily_cap', 3,
    'starts_on', current_date, 'ends_on', current_date + 30, 'headline', 'Beds that last', 'body', 'For pets and kids.',
    'cta_label', 'See beds', 'landing_url', 'https://mc.example/beds')))::uuid;
  -- A fixed id makes the rest of the test readable.
  set local session_replication_role = replica;
  update ads.campaigns set id = pg_temp.g('7001') where id = m;
  set local session_replication_role = origin;
  if (select categories from ads.campaigns where id = pg_temp.g('7001')) <> array['pets', 'kids_family'] then
    raise exception 'FAIL: the categories were not kept once each, in order: %', (select categories from ads.campaigns where id = pg_temp.g('7001'));
  end if;
  perform pg_temp.as_('f001', format($q$select public.app_founder_set_campaign_status(%L, 'active')::text$q$, pg_temp.g('7001')));
  perform pg_temp.expect_error(format($q$update ads.campaigns set categories = categories || '{health}' where id = %L$q$, pg_temp.g('7001')),
                               'sensitive_ad_category', 'adding a health category to a live campaign');
  if (select categories from ads.campaigns where id = pg_temp.g('7001')) <> array['pets', 'kids_family'] then
    raise exception 'FAIL: a refused change altered the campaign';
  end if;
  if pg_temp.report()->'categories' <> '[{"slug":"pets","label":"Pets"},{"slug":"kids_family","label":"Kids & family products"}]'::jsonb then
    raise exception 'FAIL: the report does not list the campaign''s categories: %', pg_temp.report()->'categories';
  end if;
  raise notice 'PASS: a campaign keeps several approved categories, each once, in the order chosen; a sensitive one can''t be added later';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Any-of matching, one served ad, one attributed category.
do $$
declare
  r record;
  n text;
  v uuid;
begin
  foreach n in array array['a001', 'b001', 'd001'] loop
    v := pg_temp.serve(n, 'feed', null);
    if v is null then raise exception 'FAIL: % matches one of the categories but was not served', n; end if;
    select * into r from ads.impressions where id = v;
    if r.campaign_id <> pg_temp.g('7001') or r.match <> 'preference' or pg_temp.imps(n) <> 1 then
      raise exception 'FAIL: % was not served the campaign once by preference: %', n, row_to_json(r);
    end if;
    if r.matched_category <> (case n when 'b001' then 'pets' else 'kids_family' end)
       or r.matched <> (select label from ads.categories where slug = r.matched_category) then
      raise exception 'FAIL: % was attributed to % (%), not the first chosen category', n, r.matched_category, r.matched;
    end if;
  end loop;
  if pg_temp.serve('e001', 'feed', null) is not null or pg_temp.imps('e001') <> 0 then
    raise exception 'FAIL: a member who chose none of the categories was served (no non-personalized fallback)';
  end if;
  if pg_temp.serve('aa01', 'feed', null) is not null or pg_temp.imps('aa01') <> 0 then
    raise exception 'FAIL: a member who excluded one of the campaign''s categories was served';
  end if;
  raise notice 'PASS: members who chose any one of the categories are served once, attributed to one category (the one Why this ad names); others and a member who excluded one category are not';
end $$;

-- ---------------------------------------------------------------------------
-- 4. Frequency: a member who matches two categories is capped like anyone else.
do $$
begin
  if pg_temp.serve('a001', 'feed', null) is not null then
    raise exception 'FAIL: the same slot was served twice within 20 seconds';
  end if;
  if pg_temp.serve('a001', 'content', pg_temp.g('9001')) is null or pg_temp.serve('a001', 'content', pg_temp.g('9002')) is null then
    raise exception 'FAIL: A was not served up to the campaign''s daily cap';
  end if;
  if pg_temp.serve('a001', 'content', pg_temp.g('9003')) is not null or pg_temp.imps('a001') <> 3 then
    raise exception 'FAIL: matching two categories let A pass the campaign cap of 3 (% served)', pg_temp.imps('a001');
  end if;
  if pg_temp.serve('b001', 'content', pg_temp.g('9001')) is null or pg_temp.serve('b001', 'content', pg_temp.g('9002')) is null
     or pg_temp.serve('b001', 'content', pg_temp.g('9003')) is not null or pg_temp.imps('b001') <> 3 then
    raise exception 'FAIL: B (one category) was not capped at the same 3 (% served)', pg_temp.imps('b001');
  end if;
  if (select count(*) from ads.impressions where member_id = pg_temp.g('a001') and matched_category = 'kids_family') <> 3 then
    raise exception 'FAIL: A''s serves were split or attributed twice';
  end if;
  raise notice 'PASS: a member matching two categories gets the same campaign cap (3 a day) and slot spacing as a member matching one, each serve attributed once';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Preferences and hiding are honoured.
do $$
declare
  v uuid := pg_temp.serve('ab01', 'feed', null);
begin
  if v is null then raise exception 'FAIL: H was not served'; end if;
  perform pg_temp.event('ab01', v, 'hidden_advertiser');
  if pg_temp.serve('ab01', 'content', pg_temp.g('9001')) is not null or pg_temp.imps('ab01') <> 1 then
    raise exception 'FAIL: the campaign was served again after its advertiser was hidden';
  end if;
  perform pg_temp.as_('d001', 'select public.app_clear_ad_preferences()::text');
  if pg_temp.serve('d001', 'content', pg_temp.g('9001')) is not null or pg_temp.imps('d001') <> 1 then
    raise exception 'FAIL: the campaign was served after the member removed their preferences';
  end if;
  raise notice 'PASS: hiding the advertiser and removing preferences stop the campaign for that member';
end $$;

-- ---------------------------------------------------------------------------
-- 6. Reports: each served ad and each member once.
do $$
declare
  n int;
  v uuid;
  i record;
  r jsonb;
  eligible bigint;
  pref_rows bigint;
begin
  for n in 1001..1012 loop
    v := pg_temp.serve(n::text, 'feed', null);
    if v is null then raise exception 'FAIL: member % was not served', n; end if;
    perform pg_temp.event(n::text, v, 'view');
  end loop;
  for i in select id, member_id from ads.impressions where member_id in (pg_temp.g('a001'), pg_temp.g('d001')) loop
    perform pg_temp.event(substr(i.member_id::text, 33, 4), i.id, 'view');
    perform pg_temp.event(substr(i.member_id::text, 33, 4), i.id, 'view'); -- a repeated view counts once
  end loop;
  perform pg_temp.event('b001', (select id from ads.impressions where member_id = pg_temp.g('b001') order by served_at limit 1), 'view');
  perform pg_temp.event('a001', (select id from ads.impressions where member_id = pg_temp.g('a001') order by served_at limit 1), 'click');
  perform pg_temp.event('a001', (select id from ads.impressions where member_id = pg_temp.g('a001') order by served_at limit 1), 'click');
  perform pg_temp.as_('f001', format($q$select public.app_founder_record_conversions(%L, %L, 4, 'Order ids checked with the advertiser')::text$q$,
                                     pg_temp.g('7001'), date_trunc('month', current_date)::date));
  r := pg_temp.report();
  -- Served: A 3, B 3, D 1, H 1 and the twelve: 20 rows. Seen: A 3, B 1, D 1, the twelve: 17.
  if (r->>'served')::int <> 20 or (r->>'served')::int <> (select count(*) from ads.impressions where campaign_id = pg_temp.g('7001'))
     or (r->>'impressions')::int <> 17 or (r->>'clicks')::int <> 1 or (r->>'verified_conversions')::int <> 4 then
    raise exception 'FAIL: served, impressions, clicks or conversions counted wrongly: %', r;
  end if;
  -- Reach: fifteen different members saw it (A once although she saw it three times).
  if (r->>'reach')::int <> 15 then
    raise exception 'FAIL: reach counted a member more than once: %', r->'reach';
  end if;
  -- By category: each preference serve belongs to one category, so they add up exactly.
  if (r->'by_category'->'kids_family'->>'impressions')::int <> 16 or (r->'by_category'->'pets'->>'impressions')::int <> 1
     or (r->'by_category'->'kids_family'->>'clicks')::int <> 1 or (r->'by_category'->'pets'->>'clicks')::int <> 0
     or (r->'by_category'->'kids_family'->>'impressions')::int + (r->'by_category'->'pets'->>'impressions')::int
        <> (r->'by_match'->'preference'->>'impressions')::int
     or (r->'by_match'->'preference'->>'impressions')::int <> (r->>'impressions')::int then
    raise exception 'FAIL: delivery by category does not add up to the preference delivery: %', r;
  end if;
  -- Eligible audience: every member who chose either category and excluded none of it, once.
  select count(distinct p.member_id), count(*) into eligible, pref_rows
  from ads.preferences p
  where p.category in ('pets', 'kids_family')
    and not exists (select 1 from ads.exclusions x where x.member_id = p.member_id
                    and ((x.kind = 'category' and x.target in ('pets', 'kids_family')) or (x.kind = 'campaign' and x.target = pg_temp.g('7001')::text)
                         or (x.kind = 'advertiser' and x.target = current_setting('mc.adv'))));
  -- A, B and the twelve at least; never X (excluded a category), H (hid the advertiser), D (removed preferences) or E.
  if (r->>'eligible_audience')::bigint <> eligible or eligible < 14 or pref_rows <= eligible then
    raise exception 'FAIL: the eligible audience is % (expected %, from % preference rows)', r->'eligible_audience', eligible, pref_rows;
  end if;
  raise notice 'PASS: the report counts 20 served ads, 17 impressions, 1 click and 4 conversions once each; reach 15 and the audience (%) count each member once (% preference rows); by category adds up to the preference delivery', eligible, pref_rows;
end $$;

-- 7. The advertiser's own report withholds category figures under 10.
update ads.advertisers set requested_by = pg_temp.g('ac01') where id = current_setting('mc.adv')::uuid;
do $$
declare
  r jsonb := pg_temp.as_('ac01', format('select public.app_my_campaign_report(%L)::text', pg_temp.g('7001')))::jsonb;
begin
  if (r->'by_category'->'kids_family'->>'impressions')::int <> 16 or r->'by_category'->'pets'->'impressions' <> 'null'::jsonb
     or r->'by_category'->'kids_family'->'clicks' <> 'null'::jsonb or (r->>'impressions')::int <> 17 or r ? 'advertiser_satisfaction' then
    raise exception 'FAIL: the advertiser''s report shows a category figure under 10: %', r->'by_category';
  end if;
  perform pg_temp.expect_error(format($q$select pg_temp.as_('b001', format('select public.app_my_campaign_report(%%L)::text', %L))$q$, pg_temp.g('7001')),
                               'not_found', 'another member reading the advertiser''s report');
  raise notice 'PASS: the advertiser sees delivery by category, with figures under 10 withheld, and nobody else can';
end $$;

-- 8. The attributed category is recorded once.
do $$
begin
  perform pg_temp.expect_error(format($q$update ads.impressions set matched_category = 'pets' where member_id = %L$q$, pg_temp.g('a001')),
                               'recorded once', 'rewriting the category a served ad matched');
  raise notice 'PASS: the category a served ad matched can''t be rewritten';
end $$;

-- Leave other tests' campaigns as they were.
update ads.campaigns set status = 'paused' where id = pg_temp.g('7001');
update ads.campaigns set status = 'active' where id in (select id from mc_paused);
