-- TEST ONLY (throwaway databases). Test ads in the feed (20270201000000). One transaction, rolled back. Proves:
--   1. Off by default: nothing is offered, nothing can be recorded.
--   2. On, only for a member who accepted privacy notice 1.8 or later.
--   3. A view counts once whatever is repeated; a tap, a pass and a hide count once each, only on the caller's own view.
--   4. A hidden ad is named to the member who hid it, and to nobody else. At most 200 a day are counted.
--   5. The founder's totals: genuine members only (not the founder or a tester), post views since the first test ad, per ad
--      only from 10 members; nobody else can read them; readable after the switch goes off.
--   6. No point, ledger, view or real ad impression is written; deleting the account deletes its rows.
--
--   01 founder  02 member  03 member  04 tester  05 on notice 1.7 only  10 to 17 more members
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000ad7e50' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: test ads: %', what; end if;
end $$;
create function pg_temp.seen(m text, id text, ad text, slot int default 1) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_test_seen(%L, %L, %s))', pg_temp.u(id), ad, slot)) $$;
create function pg_temp.mark(m text, id text, what text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_test_mark(%L, %L))', pg_temp.u(id), what)) $$;
create function pg_temp.other() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from ads.impressions), (select count(*) from social.post_views)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'adtest-' || n || '@example.test', now(), '{}', now()
from unnest(array['01', '02', '03', '04', '05', '10', '11', '12', '13', '14', '15', '16', '17']) n;
reset role;
select ops.set_external_access('ad-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('ad-test', null, null, null, null, 'ad test: none required');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'ad-test');
select ops.grant_member_access(pg_temp.u('04'), 'tester', 'ad-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'ad-test') from unnest(array['02', '03', '05', '10', '11', '12', '13', '14', '15', '16', '17']) n;
update public.profiles set username = 'adtest_' || right(id::text, 2), display_name = 'Ad test ' || right(id::text, 2)
where id in (select id from auth.users where email like 'adtest-%');
insert into ops.age_attestations (user_id, wording_version, source)
select id, 'adult-v1', 'test' from auth.users where email like 'adtest-%' on conflict do nothing;
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
select id, 'privacy', case when id = pg_temp.u('05') then '1.7-interim' else '1.8-interim' end, 'accept-v1', now(), 'in_app' from auth.users where email like 'adtest-%';
insert into social.posts (id, author_id, body) values (pg_temp.u('90'), pg_temp.u('03'), 'One'), (pg_temp.u('91'), pg_temp.u('03'), 'Two');

-- 1. Off.
select pg_temp.ok(not ops.feature_on('ad_test'), 'the switch starts off');
select pg_temp.ok((pg_temp.q('02', 'select public.app_features()') ->> 'ad_test')::boolean = false, 'app_features says off');
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') = '{"available": false}', 'nothing is offered while off');
select pg_temp.ok(pg_temp.seen('02', 'a1', 'coffee') ->> 'error' = 'not_available', 'nothing is recorded while off');
select pg_temp.ok(pg_temp.mark('02', 'a1', 'click') ->> 'error' = 'not_available', 'nothing is marked while off');

-- 2. On, for who accepted 1.8.
update ops.feature_switches set enabled = true where feature = 'ad_test';
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') = '{"available": true, "hidden": []}', 'offered with notice 1.8');
select pg_temp.ok(pg_temp.q('05', 'select public.app_ad_test()') = '{"available": false}', 'not offered with notice 1.7');
select pg_temp.ok(pg_temp.seen('05', 'a9', 'coffee') ->> 'error' = 'not_available', 'nothing recorded with notice 1.7');

-- 3. Once each.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('90'), now() - interval '1 day', 'visible');
select pg_temp.other() as other_before \gset
select pg_temp.ok(pg_temp.seen('02', 'a1', 'coffee') = 'null' or true, 'seen');
select pg_temp.seen('02', 'a1', 'coffee'), pg_temp.seen('02', 'a2', 'baking', 2);
select pg_temp.ok((select count(*) from ops.ad_test_views where member_id = pg_temp.u('02')) = 2, 'a repeated view counts once');
select pg_temp.ok(pg_temp.seen('02', 'a3', 'Not An Ad') ->> 'error' = 'invalid_request' and pg_temp.seen('02', 'a3', 'coffee', 0) ->> 'error' = 'invalid_request', 'a bad ad or place is refused');
select pg_temp.mark('02', 'a1', 'click'), pg_temp.mark('02', 'a1', 'click'), pg_temp.mark('02', 'a1', 'pass'), pg_temp.mark('03', 'a2', 'click'), pg_temp.mark('02', 'a4', 'click');
select pg_temp.ok((select clicked_at is not null and passed_at is not null and hidden_at is null from ops.ad_test_views where id = pg_temp.u('a1')), 'a tap and a pass are recorded');
select pg_temp.ok((select clicked_at is null from ops.ad_test_views where id = pg_temp.u('a2')), 'nobody marks someone else''s view');
select pg_temp.ok((select count(*) from ops.ad_test_views) = 2, 'marking an ad never seen records nothing');
select pg_temp.ok(pg_temp.mark('02', 'a1', 'buy') ->> 'error' = 'invalid_request', 'an unknown mark is refused');
select pg_temp.ok(pg_temp.q('02', 'select count(*) from ops.ad_test_views') ->> 'error' like '%denied%', 'members can''t read the table');

-- 4. Hidden, and the daily limit.
select pg_temp.mark('02', 'a2', 'hide');
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') -> 'hidden' = '["baking"]', 'the caller''s hidden ad');
select pg_temp.ok(pg_temp.q('03', 'select public.app_ad_test()') -> 'hidden' = '[]', 'nobody else''s');
insert into ops.ad_test_views (id, member_id, ad, slot) select gen_random_uuid(), pg_temp.u('17'), 'coffee', 1 from generate_series(1, 200);
select pg_temp.seen('17', 'b1', 'coffee');
select pg_temp.ok((select count(*) from ops.ad_test_views where member_id = pg_temp.u('17')) = 200, 'at most 200 a day');
delete from ops.ad_test_views where member_id = pg_temp.u('17');

-- 5. The founder's totals.
select pg_temp.seen('01', 'c1', 'coffee'), pg_temp.seen('04', 'c2', 'coffee');
select pg_temp.ok(pg_temp.other() = :'other_before', 'nothing economic, no view and no real ad impression is written');
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('91'), now(), 'visible'), (pg_temp.u('01'), pg_temp.u('90'), now(), 'visible'),
  (pg_temp.u('05'), pg_temp.u('90'), now(), 'visible');
select pg_temp.q('01', 'select public.app_founder_ad_test(30)') as r \gset
select pg_temp.ok((:'r'::jsonb - 'since') = '{"on": true, "seen": 2, "clicks": 1, "passed": 1, "hidden": 1, "members": 1, "post_views": 1, "by_ad": null}',
                  'totals: genuine members, post views since the first test ad, no per ad under 10 members: ' || :'r');
select pg_temp.seen(n, 'd' || right(n, 1), 'coffee') from unnest(array['10', '11', '12', '13', '14', '15', '16', '17']) n;
select pg_temp.seen('03', 'd9', 'baking');
select pg_temp.ok(pg_temp.q('01', 'select public.app_founder_ad_test(30)') -> 'by_ad'
                  = '[{"ad": "coffee", "seen": 9, "clicks": 1, "hidden": 0}, {"ad": "baking", "seen": 2, "clicks": 0, "hidden": 1}]', 'per ad from 10 members');
select pg_temp.ok(pg_temp.q('02', 'select public.app_founder_ad_test(30)') ? 'error', 'a member can''t read the totals');
update ops.feature_switches set enabled = false where feature = 'ad_test';
select pg_temp.ok((pg_temp.q('01', 'select public.app_founder_ad_test()') ->> 'seen')::int = 11, 'still readable once off');

-- 6. Gone with the account.
set role supabase_auth_admin;
delete from auth.users where id = pg_temp.u('02');
reset role;
select pg_temp.ok(not exists (select 1 from ops.ad_test_views where member_id = pg_temp.u('02')), 'deleted with the account');

\o
select 'PASS: test ads: off by default, notice 1.8 only, each view and tap once, own rows only, founder totals of genuine members, nothing economic' as result;
rollback;
