-- TEST ONLY (throwaway databases). Test ads in videos (20270205000000). One transaction, rolled back. Proves:
--   1. Off by default, apart from the feed's switch; the founder's preview works while off and counts nothing.
--   2. Under 3 minutes none; from 3 one before; from 8 also half way; from 15 at a third and two thirds; the founder's limits.
--   3. Never in a reaction, the member's own video, one they can't see, for who hasn't accepted 1.9 or is in the ad free group.
--   4. A real business only with its permission; only ads that are on and have a video; hidden once, hidden in the feed and in videos.
--   5. What happened is kept once, only the caller's own, and never which video. 6. The founder's totals, ads and places from 10 members.
--   7. The lab's chances follow the same rules. 8. Nothing economic is written.
--
--   01 founder  02 member on 1.9  03 author  04 member on 1.8  10 to 19 more on 1.9
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000ad71de' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: video ads: %', what; end if;
end $$;
create function pg_temp.plan(m text, post text, preview boolean default false) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_ad_video(%L, %L)', pg_temp.u(post), preview)) $$;
create function pg_temp.spots(m text, post text, preview boolean default false) returns text language sql as $$ select pg_temp.plan(m, post, preview) ->> 'spots' $$;
create function pg_temp.ads(m text, post text, preview boolean default false) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'ad' order by x ->> 'ad'), '{}') from jsonb_array_elements(pg_temp.plan(m, post, preview) -> 'ads') x $$;
create function pg_temp.shown(m text, id uuid, post text, ad text, spot int) returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_video_shown(%L, %L, %L, %s))', id, pg_temp.u(post), ad, spot)) ->> 'error' $$;
create function pg_temp.mark(m text, id uuid, what text, s int default null) returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_ad_video_mark(%L, %L, %L))', id, what, s)) ->> 'error' $$;
create function pg_temp.report() returns jsonb language sql as $$ select pg_temp.q('01', 'select public.app_founder_ad_video(30)') $$;
create function pg_temp.set(one_in int, breaks int, m text default '01') returns text language sql as $$
  select pg_temp.q(m, format('select to_jsonb(public.app_founder_ad_video_save(%s, %s))', one_in, breaks)) ->> 'error' $$;
create function pg_temp.other() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.video_sessions), (select count(*) from social.post_views),
                        (select count(*) from ads.impressions), (select count(*) from ads.campaigns)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'vads-' || n || '@example.test', now(), '{}', now() from unnest(array['01', '02', '03', '04', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19']) n;
reset role;
select ops.set_external_access('video-ads', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('video-ads', null, null, null, null, 'video ads test: none required');
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'video-ads');
select ops.grant_member_access(id, 'fan', 'video-ads') from auth.users where email like 'vads-%' and id <> pg_temp.u('01');
update public.profiles set username = 'vads_' || right(id::text, 2), display_name = 'Video ads ' || right(id::text, 2) where id in (select id from auth.users where email like 'vads-%');
insert into ops.age_attestations (user_id, wording_version, source) select id, 'adult-v1', 'test' from auth.users where email like 'vads-%' on conflict do nothing;
insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
select id, 'privacy', case when id = pg_temp.u('04') then '1.8-interim' else '1.9-interim' end, 'accept-v1', now(), 'in_app' from auth.users where email like 'vads-%';

-- Videos of 03: 2:59.9, 3, 7:59.9, 8, 14:59.9, 15 and 20 minutes. 90: a text post. 98: a reaction by 03 with a 10 minute video. 99: 02's own, 10 minutes.
insert into social.posts (id, author_id, body)
select pg_temp.u(p), pg_temp.u(case when p = '99' then '02' else '03' end), 'Video ' || p from unnest(array['90', '91', '92', '93', '94', '95', '96', '97', '98', '99']) p;
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, duration_ms, codec, declared_bytes)
select pg_temp.u('b' || n), pg_temp.u(case when n = 9 then '02' else '03' end), 'video', pg_temp.u(case when n = 9 then '02' else '03' end) || '/' || pg_temp.u('b' || n) || '.mp4', pg_temp.u(case when n = 9 then '02' else '03' end) || '/' || pg_temp.u('b' || n) || '-poster.jpg', 'published',
       1280, 720, 1000000, 1000, now(), ms, 'avc1', 1000
from (values (1, 179900), (2, 180000), (3, 479900), (4, 480000), (5, 899900), (6, 900000), (7, 1200000), (8, 600000), (9, 600000)) x(n, ms);
insert into social.post_media (post_id, upload_id, kind) select pg_temp.u('9' || n), pg_temp.u('b' || n), 'video' from generate_series(1, 9) n;
insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (pg_temp.u('98'), pg_temp.u('03'), pg_temp.u('90'), pg_temp.u('02'));
insert into storage.buckets (id, name, public) values ('ad-creatives', 'ad-creatives', true) on conflict (id) do nothing;
insert into storage.objects (bucket_id, name, metadata)
select 'ad-creatives', c.image, '{"mimetype": "image/webp", "size": 60000}'::jsonb from ops.ad_test_campaigns c where c.ad like 'pesa%'
union all select 'ad-creatives', c.video, '{"mimetype": "video/mp4", "size": 3000000}'::jsonb from ops.ad_test_campaigns c where c.ad in ('pesa_send_home', 'pesa_family');
select pg_temp.other() as other_before \gset

-- 1. Off, and the founder's preview.
select pg_temp.ok(not ops.feature_on('ad_test_video') and (pg_temp.q('02', 'select public.app_features()') ->> 'ad_test_video')::boolean = false, 'the switch starts off');
update ops.feature_switches set enabled = true where feature = 'ad_test';
select pg_temp.ok(pg_temp.plan('02', '94') = '{"spots": [], "ads": []}' and pg_temp.shown('02', gen_random_uuid(), '94', 'pesa_family', 0) = 'not_available', 'the feed''s switch turns nothing on in videos');
select pg_temp.ok(pg_temp.ads('01', '94', true) = array['pesa_family', 'pesa_send_home'] and pg_temp.spots('01', '94', true) = '[0, 4]', 'the founder''s preview shows the pesa ads that have a video, before permission: ' || pg_temp.plan('01', '94', true)::text);
select pg_temp.ok(pg_temp.plan('02', '94', true) ? 'error', 'nobody else has a preview');

-- 2. The rules, with one ad on.
update ops.feature_switches set enabled = true where feature = 'ad_test_video';
select pg_temp.ok(pg_temp.ads('02', '94') = '{}', 'nothing without the permission');
update ops.ad_test_advertisers set permission = 'Someone at pesa, by email', permission_at = now() where name = 'pesa';
select pg_temp.ok(pg_temp.ads('02', '94') = '{}', 'nothing while each ad is off');
update ops.ad_test_campaigns set enabled = true where ad in ('pesa_send_home', 'pesa_family', 'pesa_no_borders');
select pg_temp.ok(pg_temp.ads('02', '94') = array['pesa_family', 'pesa_send_home'], 'only those that have a video, and none of the made up ones: ' || pg_temp.ads('02', '94')::text);
select pg_temp.ok(array_agg(pg_temp.spots('02', p) order by p) = array['[]', '[0]', '[0]', '[0, 4]', '[0, 7]', '[0, 5, 10]', '[0, 6, 13]'], 'where they go: ' || array_agg(pg_temp.spots('02', p) order by p)::text)
from unnest(array['91', '92', '93', '94', '95', '96', '97']) p;
select pg_temp.ok(pg_temp.set(1, 1) is null, 'the founder sets the breaks');
select pg_temp.ok(pg_temp.spots('02', '97') = '[0, 10]' and pg_temp.spots('02', '94') = '[0, 4]', 'one break at most');
select pg_temp.set(1, 0);
select pg_temp.ok(pg_temp.spots('02', '97') = '[0]', 'only before');
select pg_temp.set(10, 2);
select pg_temp.ok((select count(*) from generate_series(1, 300) where pg_temp.spots('02', '94') <> '[]') between 5 and 80, '1 video in 10');
select pg_temp.set(1, 2);
select pg_temp.ok(pg_temp.set(0, 2) = 'invalid_request' and pg_temp.set(1, 3) = 'invalid_request' and pg_temp.set(1, 2, '02') is not null, 'bounds, and the founder alone');
select pg_temp.ok((select count(*) from ops.ad_video_settings) = 4, 'each change is a row');

-- 3. Never.
select pg_temp.ok(pg_temp.spots('02', p) = '[]' and pg_temp.shown('02', gen_random_uuid(), p, 'pesa_family', 0) = 'not_available', 'none in ' || p) from unnest(array['90', '91', '98', '99']) p;
select pg_temp.ok(pg_temp.spots('04', '94') = '[]' and pg_temp.shown('04', gen_random_uuid(), '94', 'pesa_family', 0) = 'not_available', 'none before 1.9 is accepted');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('03'), pg_temp.u('02'));
select pg_temp.ok(pg_temp.spots('02', '94') = '[]', 'none across a block');
delete from social.blocks where blocker_id = pg_temp.u('03');
insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent) select posts_per_ad, 50, 77, cpm_cents, cpc_cents, creator_percent, fan_pool_percent from ops.ad_test_setting();
insert into ops.ad_test_members (round, member_id, grp) values (77, pg_temp.u('02'), 'control'), (77, pg_temp.u('10'), 'ads');
select pg_temp.ok(pg_temp.spots('02', '94') = '[]' and pg_temp.shown('02', gen_random_uuid(), '94', 'pesa_family', 0) = 'not_available' and pg_temp.spots('10', '94') = '[0, 4]', 'the ad free group sees none here either');
delete from ops.ad_test_members where round = 77;
delete from ops.ad_test_settings where round = 77;

-- 5. What happened, once each, the caller's own.
select pg_temp.ok(pg_temp.shown('02', pg_temp.u('c1'), '96', 'pesa_family', 2) is null and pg_temp.shown('02', pg_temp.u('c2'), '94', 'pesa_family', 2) = 'not_available'
                  and pg_temp.shown('02', pg_temp.u('c2'), '94', 'pesa_one_wallet', 0) = 'not_available' and pg_temp.shown('02', pg_temp.u('c2'), '94', 'pesa_family', 3) = 'invalid_request', 'only a place the video has and an ad that is on');
select pg_temp.ok((select minutes = 15 and spot = 2 from ops.ad_video_views where id = pg_temp.u('c1'))
                  and not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'ad_video_views' and column_name ~ 'post|video'), 'the length, never which video');
select pg_temp.mark('02', pg_temp.u('c1'), 'start'), pg_temp.mark('02', pg_temp.u('c1'), 'skip', 7), pg_temp.mark('02', pg_temp.u('c1'), 'finish'), pg_temp.mark('02', pg_temp.u('c1'), 'skip', 9), pg_temp.mark('10', pg_temp.u('c1'), 'click');
select pg_temp.ok((select started_at is not null and skipped_s = 7 and finished_at is null and clicked_at is null from ops.ad_video_views where id = pg_temp.u('c1')), 'skipped once, at 7 seconds, and only by its member');
select pg_temp.ok(pg_temp.mark('02', pg_temp.u('c1'), 'pay') = 'invalid_request', 'nothing else can be marked');
select pg_temp.ok(pg_temp.q('02', 'select count(*) from ops.' || t) ->> 'error' like '%denied%', 'members can''t read ' || t) from unnest(array['ad_video_views', 'ad_video_settings']) t;

-- 4. Hidden once, hidden in both.
select pg_temp.shown('02', pg_temp.u('c3'), '92', 'pesa_send_home', 0);
select pg_temp.mark('02', pg_temp.u('c3'), 'hide');
select pg_temp.ok(pg_temp.ads('02', '94') = array['pesa_family'] and pg_temp.q('02', 'select public.app_ad_test()') -> 'hidden' = '["pesa_send_home"]', 'hidden in videos: hidden on Home too');
select pg_temp.q('02', format('select to_jsonb(public.app_ad_test_placed(%L, %L, 1, %L))', pg_temp.u('c4'), 'pesa_family', 'home'));
select pg_temp.q('02', format('select to_jsonb(public.app_ad_test_mark(%L, %L))', pg_temp.u('c4'), 'hide'));
select pg_temp.ok(pg_temp.ads('02', '94') = '{}', 'hidden on Home: hidden in videos too');
delete from ops.ad_video_views;

-- 6. The totals.
select pg_temp.shown('1' || n, pg_temp.u('d' || n), '94', 'pesa_family', 0), pg_temp.shown('1' || n, pg_temp.u('e' || n), '94', 'pesa_send_home', 1) from generate_series(0, 9) n;
select pg_temp.mark('1' || n, pg_temp.u('d' || n), 'start') from generate_series(0, 9) n;
select pg_temp.mark('1' || n, pg_temp.u('d' || n), 'finish') from generate_series(0, 3) n;
select pg_temp.mark('1' || n, pg_temp.u('d' || n), 'skip', 6) from generate_series(4, 7) n;
select pg_temp.mark('1' || n, pg_temp.u('d' || n), 'went_on') from generate_series(0, 5) n;
select pg_temp.mark('10', pg_temp.u('d0'), 'click'), pg_temp.mark('10', pg_temp.u('e0'), 'fail');
select pg_temp.shown('01', gen_random_uuid(), '94', 'pesa_family', 0);
update ops.ad_video_views set shown_at = now() - interval '1 hour';
-- Of 20 shown one failed. Before: the 9 that never played. During: 2 of the 10 that did. After: 2 of the 8 that ended.
select pg_temp.ok(pg_temp.report() @> '{"on": true, "settings": {"one_in": 1, "breaks": 2}, "ready": 2, "members": 10, "shown": 20, "started": 10, "viewed": 4, "finished": 4, "skipped": 4, "clicks": 1, "failed": 1,
  "settled": 19, "left_before": 9, "left_during": 2, "left_after": 2, "bytes": 30000000, "by_spot": [{"spot": 0, "started": 10, "finished": 4, "skipped": 4, "clicks": 1, "members": 10}],
  "by_ad": [{"ad": "pesa_family", "started": 10, "finished": 4, "skipped": 4, "clicks": 1, "members": 10}]}', 'the totals, without the founder''s own: ' || pg_temp.report()::text);
select pg_temp.ok(pg_temp.q('02', 'select public.app_founder_ad_video(30)') ? 'error', 'a member can''t read them');

-- 7. The lab, by the same rules.
insert into ops.video_plays (id, band, minutes, team, own, reaction, chosen, watched_s, bytes, passed)
values (gen_random_uuid(), 2, 2, false, false, false, true, 60, 1, 6), (gen_random_uuid(), 2, 3, false, false, false, true, 60, 1, 6), (gen_random_uuid(), 3, 8, false, false, false, true, 60, 1, 1 << 4),
       (gen_random_uuid(), 3, 8, false, false, false, true, 60, 1, 2), (gen_random_uuid(), 4, 15, false, false, false, true, 60, 1, (1 << 16) - 1), (gen_random_uuid(), 4, 20, false, true, false, true, 60, 1, (1 << 20) - 1);
select pg_temp.ok((select jsonb_agg(jsonb_build_array(b -> 'plays', b -> 'before_ads', b -> 'break_ads') order by b -> 'band') from jsonb_array_elements(pg_temp.q('01', 'select public.app_founder_video_lab(30)') -> 'bands') b)
                  = '[[1, 0, 0], [1, 1, 0], [2, 2, 1], [2, 1, 2]]', 'the lab''s chances: ' || pg_temp.q('01', 'select public.app_founder_video_lab(30)')::text);
select pg_temp.ok(pg_temp.other() = :'other_before', 'nothing economic, no viewing session or view is written');
update ops.feature_switches set enabled = false where feature = 'ad_test_video';
select pg_temp.ok(pg_temp.mark('10', pg_temp.u('e1'), 'start') = 'not_available' and (pg_temp.report() ->> 'shown')::int = 20, 'off: nothing more is counted, and the totals stay');

\o
select 'PASS: video ads: off by default and apart from the feed, placed by length, never in reactions, own videos, before 1.9 or for the ad free group, real businesses only with permission, hidden everywhere at once, no video named, totals from genuine members, the lab by the same rules, nothing economic' as result;
rollback;
