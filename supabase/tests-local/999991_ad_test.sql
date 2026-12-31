-- TEST ONLY (throwaway databases). Test ads in the feed (20270201000000). One transaction, rolled back. Proves:
--   1. Off by default: nothing is offered, nothing can be recorded. 2. On, only for who accepted privacy notice 1.8 or later.
--   3. An impression, a viewable one, a tap, a pass, carrying on and a hide count once each, only on the caller's own.
--   4. A hidden ad is named to who hid it only; at most 200 a day. 5. Visits can't claim time that hasn't passed.
--   6. The founder's totals: genuine members only (not the founder or a tester), content views during visits, who left at an
--      ad, per ad only from 10 members; readable after the switch goes off; no point, ledger, view or real ad row is written.
--   7. Settings: the founder's alone, bounded, each change kept. 8. The ad free group. 9. All gone with the account.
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
create function pg_temp.shown(m text, id text, ad text, slot int default 1) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_test_shown(%L, %L, %s))', pg_temp.u(id), ad, slot)) $$;
create function pg_temp.mark(m text, id text, what text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_test_mark(%L, %L))', pg_temp.u(id), what)) $$;
create function pg_temp.visit(m text, id text, secs int) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_test_visit(%L, %s))', pg_temp.u(id), secs)) $$;
create function pg_temp.save(m text, every int, control int, cpm int default 600, cpc int default 50, creator int default 50, pool int default 0) returns jsonb language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_founder_ad_test_save(%s, %s, %s, %s, %s, %s))', every, control, cpm, cpc, creator, pool)) $$;
create function pg_temp.report() returns jsonb language sql as $$ select pg_temp.q('01', 'select public.app_founder_ad_test(30)') $$;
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
select pg_temp.ok(pg_temp.shown('02', 'a1', 'coffee') ->> 'error' = 'not_available' and pg_temp.mark('02', 'a1', 'click') ->> 'error' = 'not_available'
                  and pg_temp.visit('02', 'e1', 0) ->> 'error' = 'not_available', 'nothing is recorded while off');

-- 2. On, for who accepted 1.8. Without an ad free group everyone is shown ads and nobody is drawn.
update ops.feature_switches set enabled = true where feature = 'ad_test';
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') - array['ads', 'discover'] = '{"available": true, "show": true, "every": 5, "hidden": []}', 'offered with notice 1.8');
select pg_temp.ok(pg_temp.q('05', 'select public.app_ad_test()') = '{"available": false}', 'not offered with notice 1.7');
select pg_temp.ok(pg_temp.shown('05', 'a9', 'coffee') ->> 'error' = 'not_available' and pg_temp.visit('05', 'e9', 0) ->> 'error' = 'not_available', 'nothing recorded with notice 1.7');
select pg_temp.ok(not exists (select 1 from ops.ad_test_members), 'nobody is drawn without an ad free group');

-- 3. Impressions, viewable ones and what follows, once each.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('90'), now() - interval '1 day', 'visible');
select pg_temp.other() as other_before \gset
select pg_temp.shown('02', 'a1', 'coffee'), pg_temp.shown('02', 'a1', 'coffee'), pg_temp.shown('02', 'a2', 'baking', 2), pg_temp.shown('02', 'a5', 'coffee', 3);
select pg_temp.ok((select count(*) = 3 and count(viewed_at) = 0 from ops.ad_test_views where member_id = pg_temp.u('02')), 'an impression counts once and is not viewable by itself');
select pg_temp.mark('02', 'a5', 'pass'), pg_temp.mark('02', 'a5', 'stay');
select pg_temp.ok((select passed_at is null and stayed_at is null from ops.ad_test_views where id = pg_temp.u('a5')), 'passing one that was never in view counts nothing');
select pg_temp.ok(pg_temp.shown('02', 'a3', 'Not An Ad') ->> 'error' = 'invalid_request' and pg_temp.shown('02', 'a3', 'coffee', 0) ->> 'error' = 'invalid_request', 'a bad ad or place is refused');
select pg_temp.mark('02', 'a1', 'view'), pg_temp.mark('02', 'a1', 'click'), pg_temp.mark('02', 'a1', 'click'), pg_temp.mark('02', 'a1', 'pass'), pg_temp.mark('03', 'a2', 'click'), pg_temp.mark('02', 'a4', 'click');
select pg_temp.ok((select viewed_at is not null and clicked_at is not null and passed_at is not null and hidden_at is null from ops.ad_test_views where id = pg_temp.u('a1')), 'a view, a tap and a pass are recorded');
select pg_temp.ok((select clicked_at is null from ops.ad_test_views where id = pg_temp.u('a2')), 'nobody marks someone else''s');
select pg_temp.ok((select count(*) from ops.ad_test_views) = 3, 'marking an ad never shown records nothing');
select pg_temp.ok(pg_temp.mark('02', 'a1', 'buy') ->> 'error' = 'invalid_request', 'an unknown mark is refused');
select pg_temp.ok(pg_temp.q('02', 'select count(*) from ops.' || t) ->> 'error' like '%denied%', 'members can''t read ' || t)
from unnest(array['ad_test_views', 'ad_test_visits', 'ad_test_members', 'ad_test_settings']) t;

-- 4. Hidden, and the daily limit.
select pg_temp.mark('02', 'a2', 'hide');
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') -> 'hidden' = '["baking"]', 'the caller''s hidden ad');
select pg_temp.ok(pg_temp.q('03', 'select public.app_ad_test()') -> 'hidden' = '[]', 'nobody else''s');
insert into ops.ad_test_views (id, member_id, ad, slot) select gen_random_uuid(), pg_temp.u('17'), 'coffee', 1 from generate_series(1, 200);
select pg_temp.shown('17', 'b1', 'coffee');
select pg_temp.ok((select count(*) from ops.ad_test_views where member_id = pg_temp.u('17')) = 200, 'at most 200 a day');
delete from ops.ad_test_views where member_id = pg_temp.u('17');

-- 5. Visits: never longer than the time that really passed, only one's own.
select pg_temp.visit('02', 'e1', 0), pg_temp.visit('02', 'e1', 5000), pg_temp.visit('03', 'e1', 60);
select pg_temp.ok((select count(*) = 1 and max(seconds) <= 1 from ops.ad_test_visits), 'a visit can''t claim time that hasn''t passed, or be someone else''s');
update ops.ad_test_visits set started_at = now() - interval '10 minutes' where id = pg_temp.u('e1');
select pg_temp.visit('02', 'e1', 120), pg_temp.visit('02', 'e1', 60);
select pg_temp.ok((select seconds from ops.ad_test_visits) = 120, 'seconds only grow');
select pg_temp.ok(pg_temp.visit('02', 'e1', -1) ->> 'error' = 'invalid_request', 'a bad number is refused');

-- 6. The founder's totals. The founder and a tester see ads and are never counted.
select pg_temp.shown('01', 'c1', 'coffee'), pg_temp.mark('01', 'c1', 'click'), pg_temp.shown('04', 'c2', 'coffee'), pg_temp.visit('01', 'e2', 0), pg_temp.visit('04', 'e3', 0);
select pg_temp.ok(pg_temp.other() = :'other_before', 'nothing economic, no view and no real ad impression is written');
-- Counted: 02's view during the visit. Not: 02's of yesterday, 03's without a visit, the founder's.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('02'), pg_temp.u('91'), now(), 'visible'), (pg_temp.u('01'), pg_temp.u('90'), now(), 'visible'),
  (pg_temp.u('05'), pg_temp.u('90'), now(), 'visible');
-- Two seen an hour ago: one they scrolled past at once, one after which nothing happened for 40 minutes.
insert into ops.ad_test_views (id, member_id, ad, slot, shown_at, viewed_at, passed_at) values
  (pg_temp.u('a6'), pg_temp.u('02'), 'walks', 4, now() - interval '1 hour', now() - interval '1 hour', now() - interval '59 minutes'),
  (pg_temp.u('a7'), pg_temp.u('02'), 'walks', 5, now() - interval '1 hour', now() - interval '1 hour', now() - interval '20 minutes');
select pg_temp.report() as r \gset
select pg_temp.ok((:'r'::jsonb - 'since' - 'every_since') = '{"on": true, "shown": 5, "viewed": 4, "clicks": 1, "passed": 3, "hidden": 1, "settled": 2, "abandoned": 1, "members": 1,
  "content_views": 1, "content_views_ads": 1, "by_ad": null, "groups": null, "control_since": null,
  "settings": {"every": 5, "control": 0, "cpm_cents": 600, "cpc_cents": 50, "creator": 50, "fan_pool": 0}}', 'totals: ' || :'r');
select pg_temp.shown(n, 'd' || right(n, 1), 'coffee'), pg_temp.mark(n, 'd' || right(n, 1), 'view') from unnest(array['10', '11', '12', '13', '14', '15', '16', '17']) n;
select pg_temp.shown('03', 'd9', 'baking'), pg_temp.mark('03', 'd9', 'view');
select pg_temp.ok(pg_temp.report() -> 'by_ad'
                  = '[{"ad": "coffee", "shown": 10, "viewed": 9, "clicks": 1, "hidden": 0}, {"ad": "baking", "shown": 2, "viewed": 2, "clicks": 0, "hidden": 1}, {"ad": "walks", "shown": 2, "viewed": 2, "clicks": 0, "hidden": 0}]',
                  'per ad from 10 members: ' || (pg_temp.report() ->> 'by_ad'));

-- 7. The settings: the founder's alone, within bounds, each change kept; they pay and switch nothing.
select pg_temp.ok(pg_temp.q('02', 'select public.app_founder_ad_test(30)') ? 'error' and pg_temp.save('02', 5, 0) ? 'error', 'a member can''t read the totals or change the settings');
select pg_temp.ok(bool_and(pg_temp.save('01', e, c, m, k, cr, f) ->> 'error' = 'invalid_request'), 'out of bounds is refused')
from (values (2, 0, 1, 1, 50, 0), (31, 0, 1, 1, 50, 0), (5, 51, 1, 1, 50, 0), (5, 0, -1, 1, 50, 0), (5, 0, 1, 10001, 50, 0), (5, 0, 1, 1, 60, 41)) x(e, c, m, k, cr, f);
select pg_temp.save('01', 5, 0), pg_temp.save('01', 8, 0, 900, 25, 40, 20);
select pg_temp.ok((select count(*) = 2 and max(round) = 1 from ops.ad_test_settings), 'a change is a new row, no change is none, and the comparison is untouched');
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') ->> 'every' = '8', 'the app follows how often');
select pg_temp.ok(pg_temp.report() -> 'settings' = '{"every": 8, "control": 0, "cpm_cents": 900, "cpc_cents": 25, "creator": 40, "fan_pool": 20}', 'the settings are read back');

-- 8. The ad free group: drawn once, kept, shown and recorded no ads, never the founder or a tester; afresh when its size changes.
select pg_temp.save('01', 8, 50);
select pg_temp.q(n, 'select public.app_ad_test()') from unnest(array['01', '02', '03', '04', '10', '11', '12', '13', '14', '15', '16', '17']) n;
select pg_temp.ok((select count(*) = 10 and bool_and(round = 2) from ops.ad_test_members), 'every counted member is drawn, the founder and the tester are not');
update ops.ad_test_members set grp = case when member_id = pg_temp.u('02') then 'control' else 'ads' end;
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') @> '{"available": true, "show": false}' and (select grp from ops.ad_test_members where member_id = pg_temp.u('02')) = 'control', 'the group is kept, and control is shown none');
select pg_temp.ok(pg_temp.shown('02', 'f1', 'coffee') ->> 'error' = 'not_available', 'no impression is recorded for the ad free group');
select pg_temp.visit('02', 'f2', 0), pg_temp.visit('03', 'f3', 0);
select pg_temp.ok((select array_agg(grp order by grp) from ops.ad_test_visits where round = 2) = array['ads', 'control'], 'visits carry the group');
select pg_temp.ok(pg_temp.report() -> 'groups' = 'null', 'groups under 10 members are withheld');
-- Ten in each, made here: joined 20 days ago; the ad free ones all came back, half of the others the next day and none in week two.
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select ('00000000-0000-4000-8000-0000ad7e51' || lpad(i::text, 2, '0'))::uuid, 'adtest-g' || i || '@example.test', now(), '{}', now() from generate_series(1, 20) i;
reset role;
select ops.grant_member_access(id, 'fan', 'ad-test') from auth.users where email like 'adtest-g%';
delete from ops.ad_test_members;
delete from ops.ad_test_visits;
insert into ops.ad_test_members (round, member_id, grp, assigned_at)
select 2, ('00000000-0000-4000-8000-0000ad7e51' || lpad(i::text, 2, '0'))::uuid, case when i <= 10 then 'control' else 'ads' end, now() - interval '20 days' from generate_series(1, 20) i;
insert into ops.ad_test_visits (id, member_id, round, grp, started_at, last_at, seconds)
select gen_random_uuid(), m.member_id, 2, m.grp, now() - interval '20 days' + d * interval '1 day' + interval '1 hour', now() - interval '20 days' + d * interval '1 day' + interval '2 hours', 600
from ops.ad_test_members m cross join unnest(array[0, 1, 9]) d
where d = 0 or m.grp = 'control' or (d = 1 and right(m.member_id::text, 1)::int < 5);
insert into social.likes (user_id, post_id) select m.member_id, pg_temp.u('90') from ops.ad_test_members m where m.grp = 'control';
insert into social.post_views (viewer_id, post_id, viewed_at, basis) select v.member_id, pg_temp.u('91'), v.started_at, 'visible' from ops.ad_test_visits v where v.grp = 'control' and v.started_at < now() - interval '19 days 12 hours';
select pg_temp.report() as g \gset
select pg_temp.ok(:'g'::jsonb -> 'groups' = '{"ads": {"members": 10, "visits": 15, "seconds": 9000, "actions": 0, "views": 0, "day1_due": 10, "day1_back": 5, "day7_due": 10, "day7_back": 0},
  "control": {"members": 10, "visits": 30, "seconds": 18000, "actions": 10, "views": 10, "day1_due": 10, "day1_back": 10, "day7_due": 10, "day7_back": 10}}', 'the comparison: ' || (:'g'::jsonb ->> 'groups'));
select pg_temp.ok((:'g'::jsonb ->> 'content_views')::int = 10 and (:'g'::jsonb ->> 'content_views_ads')::int = 0, 'views of the ad free group are kept apart');
select pg_temp.save('01', 8, 20);
select pg_temp.ok((select (ops.ad_test_setting()).round) = 3 and pg_temp.report() -> 'groups' = 'null', 'a new size starts a new comparison');
select pg_temp.save('01', 8, 0);
select pg_temp.ok(pg_temp.q('02', 'select public.app_ad_test()') @> '{"show": true}', 'without the group everyone is shown ads again');

update ops.feature_switches set enabled = false where feature = 'ad_test';
select pg_temp.ok((pg_temp.report() ->> 'shown')::int = 14, 'still readable once off');

-- 9. Gone with the account.
set role supabase_auth_admin;
delete from auth.users where id = pg_temp.u('02') or email like 'adtest-g%';
reset role;
select pg_temp.ok(not exists (select 1 from ops.ad_test_views where member_id = pg_temp.u('02')) and not exists (select 1 from ops.ad_test_visits) and not exists (select 1 from ops.ad_test_members), 'deleted with the account');

\o
select 'PASS: test ads: off by default, notice 1.8 only, impressions and viewable ones apart, own rows only, founder totals of genuine members, the ad free group and settings, nothing economic' as result;
rollback;
