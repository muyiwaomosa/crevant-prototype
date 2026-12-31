-- TEST ONLY (throwaway databases). Test advertisers and campaigns (20270204000000). One transaction, rolled back. Proves:
--   1. Right after the migration members get the four made up ads and nothing else; Discover and every real ad are off.
--   2. Only the founder sees or changes them. 3. An ad for a real business can't be turned on without its permission and its picture.
--   4. On, it is offered only to who accepted privacy notice 1.9. 5. An address that could carry anything about the member is refused.
--   6. Only an ad the caller may be shown is counted, with where it was; Discover needs its own yes and 1.9.
--   7. Results per ad and place, from 10 members. 8. Taking the permission away turns its ads off.
--   9. The settings keep the Discover choice, and an app from before still works. 10. Nothing economic is written.
--
--   01 founder  02 member on 1.9  03 member on 1.8  10 to 19 more on 1.9
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000ad7e60' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: ad campaigns: %', what; end if;
end $$;
create function pg_temp.ads(m text) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'ad' order by x ->> 'ad'), '{}') from jsonb_array_elements(pg_temp.q(m, 'select public.app_ad_test()') -> 'ads') x $$;
create function pg_temp.placed(m text, ad text, place text default 'home', id uuid default gen_random_uuid()) returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_test_placed(%L, %L, 1, %L))', id, ad, place)) ->> 'error' $$;
create function pg_temp.camp(p jsonb, m text default '01') returns jsonb language sql as $$ select pg_temp.q(m, format('select to_jsonb(public.app_founder_ad_campaign_save(%L))', p)) $$;
create function pg_temp.adv(id uuid, name text, made_up boolean, permission text, m text default '01') returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_founder_ad_advertiser_save(%L, %L, %L, %L))', id, name, made_up, permission)) $$;
create function pg_temp.pesa() returns uuid language sql as $$ select id from ops.ad_test_advertisers where name = 'pesa' $$;
create function pg_temp.home(over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('ad', ad, 'advertiser', advertiser_id, 'headline', headline, 'body', body, 'cta', cta, 'url', url, 'image', image, 'image_alt', image_alt, 'video', video, 'enabled', true) || over
  from ops.ad_test_campaigns where ad = 'pesa_send_home' $$;
create function pg_temp.other() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from ads.impressions), (select count(*) from ads.campaigns), (select count(*) from social.post_views)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'adcamp-' || n || '@example.test', now(), '{}', now() from unnest(array['01', '02', '03', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19']) n;
reset role;
select ops.set_external_access('ad-camp', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('ad-camp', null, null, null, null, 'ad campaigns test: none required');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ad-camp');
select ops.grant_member_access(id, 'fan', 'ad-camp') from auth.users where email like 'adcamp-%' and id <> pg_temp.u('01');
update public.profiles set username = 'adcamp_' || right(id::text, 2), display_name = 'Ad camp ' || right(id::text, 2) where id in (select id from auth.users where email like 'adcamp-%');
insert into ops.age_attestations (user_id, wording_version, source) select id, 'adult-v1', 'test' from auth.users where email like 'adcamp-%' on conflict do nothing;
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
select id, 'privacy', case when id = pg_temp.u('03') then '1.8-interim' else '1.9-interim' end, 'accept-v1', now(), 'in_app' from auth.users where email like 'adcamp-%';
select pg_temp.other() as economics_before \gset

-- 1. Nothing new for members.
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') = '{"available": false}', 'nothing is offered while ad_test is off');
select pg_temp.ok(pg_temp.placed('02', 'baking') = 'not_available', 'nothing is counted while off');
update ops.feature_switches set enabled = true where feature = 'ad_test';
select pg_temp.ok(pg_temp.ads('02') = array['baking', 'notebooks', 'phone_stand', 'walks'] and pg_temp.ads('03') = pg_temp.ads('02'), 'the four made up ads');
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') @> '{"available": true, "show": true, "every": 5, "hidden": [], "discover": false}', 'the rest as before, Discover off');
select pg_temp.ok((select count(*) = 6 and bool_and(not c.enabled and c.url = 'https://www.pesa.co/') from ops.ad_test_campaigns c where c.advertiser_id = pg_temp.pesa()), 'six for pesa, off');
select pg_temp.ok((select name = 'pesa' and not made_up and permission is null from ops.ad_test_advertisers where id = pg_temp.pesa()), 'pesa, with a small p and no permission yet');

-- 2. The founder's alone.
select pg_temp.ok(pg_temp.q('02', 'select public.app_founder_ad_campaigns(30)') ->> 'error' is not null and pg_temp.camp(pg_temp.home(), '02') ->> 'error' is not null
  and pg_temp.adv(null, 'Mine', true, null, '02') ->> 'error' is not null and pg_temp.q('02', 'select to_jsonb(public.app_founder_ad_discover(true))') ->> 'error' is not null, 'a member can do none of it');
select pg_temp.ok(jsonb_array_length(pg_temp.q('01', 'select public.app_founder_ad_campaigns(30)') -> 'campaigns') = 10, 'the founder sees all ten');

-- 3. Permission and picture first.
select pg_temp.ok(pg_temp.camp(pg_temp.home()) ->> 'error' = 'ad_permission_needed', 'not on without permission');
select pg_temp.ok(pg_temp.adv(pg_temp.pesa(), 'pesa', true, null) ->> 'error' = 'invalid_request', 'a real business can''t become a made up one');
select pg_temp.ok(pg_temp.adv(pg_temp.pesa(), 'pesa', false, 'yes') ->> 'error' = 'invalid_request', 'a permission says who and when');
select pg_temp.ok(pg_temp.adv(null, 'PESA', false, null) ->> 'error' = 'ad_name_taken', 'one of each name');
select pg_temp.ok(pg_temp.adv(pg_temp.pesa(), 'pesa', false, 'A person at pesa, by email, Jan 4, 2027') ->> 'error' is null, 'permission recorded');
select pg_temp.ok(pg_temp.camp(pg_temp.home()) ->> 'error' = 'ad_file_missing', 'not on without its picture');
select pg_temp.ok(pg_temp.camp(pg_temp.home('{"enabled": false, "headline": "Send money home today."}')) ->> 'error' is null, 'a change while off');
select pg_temp.ok((select headline from ops.ad_test_campaigns where ad = 'pesa_send_home') = 'Send money home today.', 'words can change while off');
do $$
begin
  if to_regclass('storage.objects') is null then
    create schema if not exists storage;
    create table storage.objects (bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
  end if;
end $$;
insert into storage.objects (bucket_id, name, metadata) values ('ad-creatives', 'pesa/send-home.webp', '{"mimetype": "video/mp4"}');
select pg_temp.ok(pg_temp.camp(pg_temp.home()) ->> 'error' = 'ad_file_missing', 'a file of the wrong kind is no picture');
update storage.objects set metadata = '{"mimetype": "image/webp"}' where bucket_id = 'ad-creatives' and name = 'pesa/send-home.webp';
select pg_temp.ok(pg_temp.camp(pg_temp.home()) ->> 'error' is null, 'on with both');

-- 4. Notice 1.9.
select pg_temp.ok('pesa_send_home' = any (pg_temp.ads('02')) and cardinality(pg_temp.ads('02')) = 5, 'offered to a member on 1.9, and no other of the six');
select pg_temp.ok(cardinality(pg_temp.ads('03')) = 4 and pg_temp.placed('03', 'pesa_send_home') = 'not_available', 'never to a member on 1.8');
select pg_temp.ok((select (select array_agg(k order by k) from jsonb_object_keys(x) k) = array['ad', 'body', 'cta', 'headline', 'image', 'image_alt', 'image_focus', 'made_up', 'name', 'url']
  from jsonb_array_elements(pg_temp.q('02', 'select public.app_ad_test()') -> 'ads') x where x ->> 'ad' = 'pesa_send_home'), 'what a member gets, and nothing more');
select pg_temp.ok(pg_temp.camp(pg_temp.home('{"headline": "Send money home."}')) ->> 'error' is null, 'a change while on');
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') -> 'ads' @> '[{"ad": "pesa_send_home", "headline": "Send money home.", "url": "https://www.pesa.co/"}]', 'and changes at once');
select pg_temp.ok(not (pg_temp.q('02', 'select public.app_ad_test()')::text ~ 'permission'), 'members never see the permission');

-- 5. Addresses.
select pg_temp.ok(pg_temp.camp(pg_temp.home(jsonb_build_object('url', x))) ->> 'error' = 'invalid_request', 'refused: ' || x)
from unnest(array['http://www.pesa.co/', 'https://www.pesa.co/?ref=ada', 'https://www.pesa.co/#ada', 'https://ada@www.pesa.co/', 'javascript:alert(1)', 'https://localhost/']) x;
select pg_temp.ok(pg_temp.camp(pg_temp.home('{"url": ""}')) ->> 'error' = 'ad_address' and
  pg_temp.camp((select jsonb_build_object('ad', ad, 'advertiser', advertiser_id, 'headline', headline, 'cta', cta, 'image', image, 'image_alt', image_alt, 'enabled', true, 'url', 'https://example.com/') from ops.ad_test_campaigns where ad = 'baking')) ->> 'error' = 'ad_address', 'a real one has an address, a made up one has none');
select pg_temp.ok(pg_temp.camp(pg_temp.home('{"image": "../secret.webp", "enabled": false}')) ->> 'error' = 'invalid_request' and pg_temp.camp(pg_temp.home('{"headline": ""}')) ->> 'error' = 'invalid_request'
  and pg_temp.camp(pg_temp.home('{"advertiser": "x"}')) ->> 'error' = 'invalid_request' and pg_temp.camp(pg_temp.home('{"ad": "nope"}')) ->> 'error' = 'invalid_request', 'nothing half filled');
select pg_temp.camp(pg_temp.home() - 'ad' || '{"headline": "Another"}') #>> '{}' as made \gset
select pg_temp.ok(:'made' ~ '^ad_[0-9a-f]{12}$' and (select enabled from ops.ad_test_campaigns where ad = :'made'), 'a new one has its own name to count by');

-- 6. Counting.
select pg_temp.ok(pg_temp.placed('02', 'baking', 'home', pg_temp.u('a1')) is null and pg_temp.placed('02', 'pesa_one_wallet') = 'not_available' and pg_temp.placed('02', 'baking', 'elsewhere') = 'invalid_request', 'only one that is on, somewhere real');
select pg_temp.ok(pg_temp.placed('02', 'baking', 'discover') = 'not_available', 'Discover is off');
select pg_temp.ok(pg_temp.q('01', 'select to_jsonb(public.app_founder_ad_discover(true))') ->> 'error' is null, 'Discover turned on');
select pg_temp.ok((pg_temp.q('02', 'select public.app_ad_test()') ->> 'discover')::boolean
  and not (pg_temp.q('03', 'select public.app_ad_test()') ->> 'discover')::boolean, 'Discover on, for who is on 1.9');
select pg_temp.ok(pg_temp.placed('02', 'pesa_send_home', 'discover', pg_temp.u('a2')) is null and pg_temp.placed('03', 'baking', 'discover') = 'not_available', 'counted there for them only');
select pg_temp.ok((select array_agg(ad || ' ' || place order by ad) from ops.ad_test_views where member_id = pg_temp.u('02')) = array['baking home', 'pesa_send_home discover'], 'with where it was');
select pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_ad_test_mark(%L, %L))', pg_temp.u('a2'), 'view')) ->> 'error' is null, 'and marked as before');
select pg_temp.ok(pg_temp.q('02', format('select to_jsonb(public.app_ad_test_shown(%L, %L, 1))', pg_temp.u('a3'), 'walks')) ->> 'error' is null, 'the older way');
select pg_temp.ok((select place from ops.ad_test_views where id = pg_temp.u('a3')) = 'home', 'an app from before still counts');

-- 7. Results.
select pg_temp.ok(pg_temp.q('01', 'select public.app_founder_ad_campaigns(30)') -> 'results' = '[]', 'withheld under 10 members');
insert into ops.ad_test_views (id, member_id, ad, slot, place, viewed_at, clicked_at)
select gen_random_uuid(), pg_temp.u(n), 'pesa_send_home', 1, 'home', now(), case when n = '10' then now() end from unnest(array['10', '11', '12', '13', '14', '15', '16', '17', '18', '19']) n;
select pg_temp.ok(pg_temp.q('01', 'select public.app_founder_ad_campaigns(30)') -> 'results' = '[{"ad": "pesa_send_home", "place": "home", "shown": 10, "viewed": 10, "clicks": 1, "hidden": 0, "members": 10}]', 'per ad and place from 10');

-- 9. The settings keep it.
select pg_temp.q('01', 'select to_jsonb(public.app_founder_ad_test_save(8, 0, 700, 40, 50, 0))');
select pg_temp.ok((select posts_per_ad = 8 and cpm_cents = 700 and discover from ops.ad_test_setting()), 'the settings keep the Discover choice');
select pg_temp.q('01', 'select to_jsonb(public.app_founder_ad_discover(false))');
select pg_temp.ok((select posts_per_ad = 8 and cpm_cents = 700 and not discover from ops.ad_test_setting()), 'and Discover keeps the settings');

-- 8. Permission gone.
select pg_temp.ok(pg_temp.adv(pg_temp.pesa(), 'pesa', false, null) ->> 'error' is null, 'permission taken away');
select pg_temp.ok(not exists (select 1 from ops.ad_test_campaigns where advertiser_id = pg_temp.pesa() and enabled)
  and cardinality(pg_temp.ads('02')) = 4, 'its ads are off');

-- 10.
select pg_temp.ok(pg_temp.other() = :'economics_before', 'no point, ledger row, real ad or view was written');

\o
select 'PASS: ad campaigns: made up ads as before, the founder alone manages them, a real business needs its permission, its picture and notice 1.9, plain addresses, Discover and results per place, nothing economic' as result;
rollback;
