-- TEST ONLY (throwaway databases). SP-UX-002 migration M6 (20261231900000):
-- Discover affinity rules and member controls, built inactive behind the
-- discover_affinity switch (created off). One transaction, rolled back at the
-- end, so nothing here stays (and earlier tests' posts are moved out of the
-- 30-day window inside it, so For you holds only this file's posts).
--
-- Acceptance criteria (docs/sp-ux-002/discover-rules-proposal.md section 9,
-- and the M6 brief):
--   0. switch off (and a chosen topic, switch on or off): exactly
--      20261231500000's answer, row for row, for every member and setting;
--   1. declared first, affinity after it in each round, with its reason line;
--   2. affinity at most a third of tier 1 (never above 10 of 30), at most 3 topics;
--   3. threshold: 2 distinct posts; likes, views and opens never count;
--   4. exploration: 4 of 30 at positions 7, 14, 21 and 28, different topics;
--   5. topic cap: at most 12 of 30, deferred (never emptied) otherwise;
--   6. saved, commented and (even undone) reposted posts excluded; liked not;
--   7. health, faith and family never inferred; declaring them still works;
--   8. personalisation off: declared only (the no-engagement page);
--   9. reset (and off then on) ignores earlier signals;
--  10. creator cap, rounds, rotation, repost lift; no interests = M2's order
--      less the topic cap;
--  11. the member functions: own data only, stored whatever the switch,
--      rate limited, members only.
--
-- Ids: 00000000-0000-4000-8000-0b49xxxxxxxx. Viewers a1 (A), a2 (A's twin),
-- b1, c1, c2, d1, f1, G = a7, H = a8, K = a9, X = aa, e1..e3; creators c00000NN (NN 01..58, two
-- posts each, b0NN0001 newer and b0NN0002 older) and c00000NN (NN 61..89, one
-- post each, b0NN0001, for engagement); reposters f0000001..f0000003.
\set ON_ERROR_STOP on
\o /dev/null
\set m2fn `sed -n '/^create or replace function public.app_discover_feed(/,/^\$\$;$/p' supabase/migrations/20261231500000_ux_refinement.sql | sed 's/public\.app_discover_feed(/pg_temp.m2_discover_feed(/'`

begin;

-- 20261231500000's app_discover_feed, word for word from its migration, under a temporary name.
:m2fn
grant execute on function pg_temp.m2_discover_feed(text, integer) to authenticated;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0b49' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon;
create function pg_temp.topic_of(nn integer) returns text language sql immutable as $$
  select case when nn <= 10 then 'food' when nn <= 20 then 'money' when nn <= 30 then 'tech' when nn <= 34 then 'travel'
              when nn <= 38 then 'music' when nn <= 42 then 'film' when nn <= 46 then 'comedy' when nn <= 50 then 'gaming'
              when nn <= 54 then 'wellness' when nn <= 56 then 'faith' when nn <= 58 then 'family'
              when nn <= 62 then 'travel' when nn <= 64 then 'music' when nn <= 66 then 'film' when nn <= 68 then 'comedy'
              when nn <= 70 then 'gaming' when nn <= 75 then 'wellness' when nn <= 80 then 'faith' when nn <= 85 then 'family'
              else 'travel' end;
$$;
create function pg_temp.c(nn integer) returns text language sql immutable as $$ select 'c00000' || lpad(nn::text, 2, '0') $$;
create function pg_temp.p(nn integer, k integer default 1) returns uuid language sql immutable as $$ select pg_temp.u('b0' || lpad(nn::text, 2, '0') || '000' || k) $$;
grant execute on function pg_temp.p(integer, integer) to authenticated;

-- Only this file's posts are in the window.
update social.posts set created_at = created_at - interval '90 days' where created_at > now() - interval '31 days';
-- The switch starts off, as the migration created it.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'discover_affinity') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'discover_affinity') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'discover_affinity') then
    raise exception 'FAIL: discover affinity: the switch was not created off by the migration';
  end if;
  raise notice 'PASS: discover affinity: discover_affinity exists, off, set by the migration, with no recorded change';
end $$;

create temp table m6_members as
select n from unnest(array['000000a1', '000000a2', '000000b1', '000000c1', '000000c2', '000000d1', '000000f1', '000000a7',
                           '000000a8', '000000a9', '000000aa', '000000e1', '000000f2', '000000e2', '000000e3']) n
union all select pg_temp.c(nn) from generate_series(1, 58) nn
union all select pg_temp.c(nn) from generate_series(61, 89) nn
union all select 'f000000' || k from generate_series(1, 3) k;
grant select on m6_members to supabase_auth_admin;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'm6-' || n || '@example.test', now(), '{}' from m6_members;
reset role;
update public.profiles p set username = 'm6_' || m.n, display_name = 'M6 ' || m.n from m6_members m where p.id = pg_temp.u(m.n);
select count(ops.grant_member_access(pg_temp.u(n), 'fan', 'm6-test')) as members from m6_members;
-- The reposters' accounts are a month old (a legitimate repost lift).
update auth.users set created_at = now() - interval '30 days' where id in (select pg_temp.u('f000000' || k) from generate_series(1, 3) k);

insert into social.posts (id, author_id, body, topic, created_at)
select pg_temp.p(nn, k), pg_temp.u(pg_temp.c(nn)), 'M6 post ' || nn || '/' || k, pg_temp.topic_of(nn),
       now() - make_interval(hours => nn + (k - 1) * 100)
from generate_series(1, 58) nn, generate_series(1, 2) k;
insert into social.posts (id, author_id, body, topic, created_at)
select pg_temp.p(nn), pg_temp.u(pg_temp.c(nn)), 'M6 engagement post ' || nn, pg_temp.topic_of(nn), now() - make_interval(hours => nn)
from generate_series(61, 89) nn;
-- Three legitimate reposts of C05's newer post (a lift of 2 places in its band).
insert into social.reposts (reposter_id, post_id) select pg_temp.u('f000000' || k), pg_temp.p(5) from generate_series(1, 3) k;

-- Declared interests.
insert into social.member_topics (user_id, topic)
select pg_temp.u(v), t from unnest(array['000000a1', '000000a2', '000000aa']) v, unnest(array['food', 'money', 'tech']) t
union all select pg_temp.u(v), 'food' from unnest(array['000000b1', '000000c1', '000000d1', '000000a7', '000000a8', '000000a9']) v
union all select pg_temp.u('000000c2'), 'wellness';

-- Pages, as the viewer sees them, from either function.
create temp table m6_pages (name text, fn text, pos integer, id uuid, topic text, reason text, tier integer, author uuid, r jsonb);
grant all on m6_pages to authenticated;
create function pg_temp.snap(p_name text, p_viewer text, p_topic text default null, p_limit integer default 30, p_fn text default 'public.app_discover_feed')
returns void language plpgsql as $$
begin
  delete from m6_pages where name = p_name and fn = p_fn;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_viewer), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute format('insert into m6_pages select %L, %L, f.n, f.id, f.topic, f.reason, f.tier, f.author_id, to_jsonb(f) - ''n''
                  from (select x.*, row_number() over () as n from %s(%L, %s) x) f', p_name, p_fn, p_fn, p_topic, coalesce(p_limit::text, 'null'));
  reset role;
end;
$$;
create function pg_temp.page(p_name text, p_fn text default 'public.app_discover_feed') returns jsonb language sql as $$
  select coalesce(jsonb_agg(r order by pos), '[]') from m6_pages where name = p_name and fn = p_fn;
$$;
create function pg_temp.ids(p_name text) returns uuid[] language sql as $$
  select coalesce(array_agg(id order by pos), '{}') from m6_pages where name = p_name and fn = 'public.app_discover_feed';
$$;
create function pg_temp.call(p_viewer text, p_sql text) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_viewer), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql into v;
  reset role;
  return v;
end;
$$;
create function pg_temp.learned(p_viewer text) returns jsonb language sql as $$
  select pg_temp.call(p_viewer, 'select public.app_discover_settings() -> ''learned_topics''');
$$;
create function pg_temp.switch(p_on boolean) returns void language sql as $$
  update ops.feature_switches set enabled = p_on where feature = 'discover_affinity';
$$;
-- Every member and setting below gets, with the switch off, exactly 20261231500000's answer.
create function pg_temp.same_as_m2(p_label text) returns void language plpgsql as $$
declare
  v text;
  t text;
  l integer;
  n integer := 0;
begin
  foreach v in array array['000000a1', '000000a2', '000000b1', '000000c1', '000000c2', '000000d1', '000000f1', '000000a7', '000000a8', '000000a9', '000000aa', '000000e1'] loop
    foreach t in array array[null, 'food', 'travel', 'wellness'] loop
      foreach l in array array[30, 50, 5, 1, 0, -3, 99, null] loop
        perform pg_temp.snap('cmp', v, t, l);
        perform pg_temp.snap('cmp', v, t, l, 'pg_temp.m2_discover_feed');
        if pg_temp.page('cmp') <> pg_temp.page('cmp', 'pg_temp.m2_discover_feed') then
          raise exception 'FAIL: discover affinity (%): % (topic %, limit %) differs from 20261231500000: % vs %',
            p_label, v, t, l, pg_temp.page('cmp'), pg_temp.page('cmp', 'pg_temp.m2_discover_feed');
        end if;
        n := n + 1;
      end loop;
    end loop;
  end loop;
  if (select count(*) from m6_pages where name = 'cmp' and fn = 'public.app_discover_feed') = 0 then
    raise exception 'FAIL: discover affinity (%): the comparison compared nothing', p_label;
  end if;
  raise notice 'PASS: discover affinity (%): % pages (12 members, For you and three chosen topics, 8 page sizes) are row for row 20261231500000''s', p_label, n;
end;
$$;

-- ===========================================================================
-- 0. Switch off: identical to 20261231500000.

do $$
declare
  src text := (select prosrc from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure);
  m2 text := (select prosrc from pg_proc where proname = 'm2_discover_feed' and pronamespace = pg_my_temp_schema());
  q text := substring(m2 from 'v_has_interests := exists.*limit least\(greatest\(coalesce\(p_limit, 30\), 1\), 50\);');
begin
  -- D7 (20270118100000) admits posts without a topic (and reads a post's creator subject), so the branch is no longer
  -- 20261231500000's text; it keeps its order exactly, and the row-for-row comparisons below (this file's posts all
  -- have a topic) prove the answer for categorized posts is unchanged. Check 520 covers posts without a topic.
  if to_regprocedure('discover.post_subjects(uuid[])') is not null then
    if position('if p_topic is not null or not ops.feature_on(''discover_affinity'') then' in src) = 0
       or position('order by e.t, e.nth, e.band_pos - e.lift, e.lift desc, e.band_pos' in src) = 0
       or position('order by pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id) as band_pos' in src) = 0
       or position('where r.t = 2 and (select count(*) from tier_one) < 6' in src) = 0 then
      raise exception 'FAIL: discover affinity: the switch-off branch lost 20261231500000''s tiers or order';
    end if;
    raise notice 'PASS: discover affinity: with the switch off (or a chosen topic) the function keeps 20261231500000''s tiers and order, with the D7 eligibility';
    return;
  end if;
  if q is null or length(q) < 3000 or position(q in src) = 0
     or position('if p_topic is not null or not ops.feature_on(''discover_affinity'') then' || chr(10) || '  ' || q || chr(10) || '    return;' in src) = 0 then
    raise exception 'FAIL: discover affinity: the switch-off branch is not 20261231500000''s query word for word';
  end if;
  raise notice 'PASS: discover affinity: with the switch off (or a chosen topic) the function runs 20261231500000''s query word for word';
end $$;
select pg_temp.same_as_m2('switch off, before any engagement');

-- ===========================================================================
-- 4, 5, 10. Switch on, no engagement: exploration floor, topic cap, creator cap.

select pg_temp.switch(true);
select pg_temp.snap('a0', '000000a1');
select pg_temp.snap('a0_50', '000000a1', null, 50);
do $$
declare
  f jsonb := pg_temp.page('a0');
begin
  if jsonb_array_length(f) <> 30 then
    raise exception 'FAIL: discover affinity: A''s page has % posts', jsonb_array_length(f);
  end if;
  if (select array_agg(pos order by pos) from m6_pages where name = 'a0' and tier = 2) <> array[7, 14, 21, 28] then
    raise exception 'FAIL: discover affinity: exploration is not at positions 7, 14, 21 and 28: %', (select array_agg(pos order by pos) from m6_pages where name = 'a0' and tier = 2);
  end if;
  if (select count(distinct topic) from m6_pages where name = 'a0' and tier = 2) <> 4
     or exists (select 1 from m6_pages where name = 'a0' and tier = 2 and (topic in ('food', 'money', 'tech') or reason <> 'New on Splitpost, outside your interests: ' || (select label from social.topics where slug = topic))) then
    raise exception 'FAIL: discover affinity: the 4 exploration posts are not 4 different new topics, labelled';
  end if;
  if exists (select 1 from m6_pages where name = 'a0' and tier = 1 and (topic not in ('food', 'money', 'tech') or reason !~ '^Because you''re interested in ')) then
    raise exception 'FAIL: discover affinity: a tier 1 post outside A''s interests or without the declared reason';
  end if;
  if (select max(c) from (select count(*) c from m6_pages where name in ('a0', 'a0_50') group by name, author) x) > 2 then
    raise exception 'FAIL: discover affinity: a creator has more than 2 posts on a page';
  end if;
  if (select max(c) from (select count(*) c from m6_pages where name = 'a0' group by topic) x) > 12
     or (select max(c) from (select count(*) c from m6_pages where name = 'a0_50' group by topic) x) > 20 then
    raise exception 'FAIL: discover affinity: a topic exceeds 40%% of a page';
  end if;
  -- 50 posts: 7 exploration places, at every 7th position.
  if (select array_agg(pos order by pos) from m6_pages where name = 'a0_50' and tier = 2) <> array[7, 14, 21, 28, 35, 42, 49] then
    raise exception 'FAIL: discover affinity: 50 posts do not have 7 exploration places at every 7th: %', (select array_agg(pos order by pos) from m6_pages where name = 'a0_50' and tier = 2);
  end if;
  -- Rounds: every creator's first post before anyone's second, among A's tier 1.
  if exists (select 1 from m6_pages x join m6_pages y on y.name = x.name and y.tier = 1 and y.pos < x.pos
             where x.name = 'a0_50' and x.tier = 1 and right(x.id::text, 1) = '1'
               and right(y.id::text, 1) = '2' and exists (select 1 from m6_pages z where z.name = 'a0_50' and z.author = y.author and z.pos < y.pos)) then
    raise exception 'FAIL: discover affinity: a creator''s second post came before another creator''s first';
  end if;
  raise notice 'PASS: discover affinity on, interests and no engagement: 30 posts, exploration at 7, 14, 21 and 28 from 4 different new topics (7 places in 50), declared posts with their reason, at most 2 per creator, rounds kept, no topic above 40%%';
end $$;

-- The topic cap: D declares only Food (20 posts); 12 of 30 at most.
select pg_temp.snap('d0', '000000d1');
do $$
begin
  if (select count(*) from m6_pages where name = 'd0') <> 30 or (select count(*) from m6_pages where name = 'd0' and topic = 'food') <> 12 then
    raise exception 'FAIL: discover affinity: D''s page is not 30 posts with 12 Food: %', pg_temp.page('d0');
  end if;
  if (select array_agg(pos order by pos) from m6_pages where name = 'd0' and tier = 2 and pos % 7 = 0) <> array[7, 14, 21, 28] then
    raise exception 'FAIL: discover affinity: D''s exploration places are missing';
  end if;
  raise notice 'PASS: discover affinity: no topic fills more than 12 of 30 (D: 12 Food, the rest new topics)';
end $$;
-- When nothing else can fill the page, the capped posts come at the end instead of leaving it short.
savepoint only_food;
update social.posts set created_at = created_at - interval '60 days' where topic <> 'food' and created_at > now() - interval '30 days';
select pg_temp.snap('d1', '000000d1');
do $$
begin
  if (select count(*) from m6_pages where name = 'd1') <> 20 or exists (select 1 from m6_pages where name = 'd1' and topic <> 'food')
     or (select array_agg(id order by pos) from m6_pages where name = 'd1' and pos <= 12) <> (select array_agg(id order by pos) from m6_pages where name = 'd0' and topic = 'food') then
    raise exception 'FAIL: discover affinity: with only Food available the page is not 12 then the 8 deferred: %', pg_temp.page('d1');
  end if;
  raise notice 'PASS: discover affinity: the topic cap defers, never empties a page (only Food available: 12, then the 8 deferred at the end)';
end $$;
rollback to savepoint only_food;

-- ===========================================================================
-- 10. No interests and no engagement: 20261231500000's order, less the topic cap
-- (with a legitimate repost lift in play).
--
-- The daily fair rotation orders creators by md5(author || UTC day), so which posts reach this 30 post page
-- changes from day to day, and C05's post (the fixture's lift) is outside it on some days. To keep a lift in
-- play every day, three legitimate reposts also go to the first recent post that M2's order places at
-- position 3 or later on today's page (the same reposters, inside a savepoint undone after this section).
savepoint lift_today;
select pg_temp.snap('f0_today', '000000f1', null, 30, 'pg_temp.m2_discover_feed');
select id as lift_today from m6_pages where name = 'f0_today' and pos between 3 and 28 and id <> pg_temp.p(5) order by pos limit 1 \gset
insert into social.reposts (reposter_id, post_id) select pg_temp.u('f000000' || k), :'lift_today'::uuid from generate_series(1, 3) k;
select set_config('m6.lift_today', :'lift_today', true) is not null as lift_chosen;

select pg_temp.snap('f0', '000000f1');
select pg_temp.snap('f0', '000000f1', null, 50, 'pg_temp.m2_discover_feed');
do $$
declare
  m2 uuid[] := (select array_agg(id order by pos) from m6_pages where name = 'f0' and fn = 'pg_temp.m2_discover_feed');
  m2topic text[] := (select array_agg(topic order by pos) from m6_pages where name = 'f0' and fn = 'pg_temp.m2_discover_feed');
  want uuid[] := '{}';
  deferred uuid[] := '{}';
  counts jsonb := '{}';
  i integer;
begin
  for i in 1 .. cardinality(m2) loop
    exit when cardinality(want) = 30;
    if coalesce((counts ->> m2topic[i])::integer, 0) >= 12 then
      deferred := deferred || m2[i];
    else
      want := want || m2[i];
      counts := counts || jsonb_build_object(m2topic[i], coalesce((counts ->> m2topic[i])::integer, 0) + 1);
    end if;
  end loop;
  want := (want || deferred)[1:30];
  if pg_temp.ids('f0') <> want then
    raise exception 'FAIL: discover affinity: with no interests and no engagement the order is not 20261231500000''s less the topic cap: % vs %', pg_temp.ids('f0'), want;
  end if;
  if exists (select 1 from m6_pages where name = 'f0' and fn = 'public.app_discover_feed' and (tier <> 1 or reason !~ '^New in .*\. Choose interests to tailor this$')) then
    raise exception 'FAIL: discover affinity: a member with no interests got a tier 2 post or another reason';
  end if;
  if array_position(pg_temp.ids('f0'), current_setting('m6.lift_today')::uuid) is null then
    raise exception 'FAIL: discover affinity: the lift fixture is not in play';
  end if;
  raise notice 'PASS: discover affinity: no interests and no engagement gets 20261231500000''s order (rounds, rotation, the repost lift of 2) less the topic cap';
end $$;
rollback to savepoint lift_today;

-- ===========================================================================
-- 3. Threshold. B (Food): one saved Travel post, commented on and reposted too, is one post.

insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('000000b1'), pg_temp.p(61), now() - interval '2 hours');
insert into social.comments (post_id, author_id, body, created_at) values (pg_temp.p(61), pg_temp.u('000000b1'), 'A long and meaningful comment about this trip', now() - interval '2 hours');
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('000000b1'), pg_temp.p(61), now() - interval '2 hours');
-- A short comment on a second Travel post: not meaningful, so not a signal.
insert into social.comments (post_id, author_id, body, created_at) values (pg_temp.p(62), pg_temp.u('000000b1'), 'Nice trip!', now() - interval '1 hour');
select pg_temp.snap('b0', '000000b1');
-- Likes, views and opens of other Travel posts: never a signal, and they change nothing.
insert into social.likes (user_id, post_id) select pg_temp.u('000000b1'), pg_temp.p(nn) from generate_series(31, 34) nn;
insert into social.post_views (viewer_id, post_id, basis) select pg_temp.u('000000b1'), pg_temp.p(nn), 'visible' from generate_series(31, 34) nn;
insert into social.post_opens (viewer_id, post_id) select pg_temp.u('000000b1'), pg_temp.p(nn) from generate_series(31, 34) nn;
select pg_temp.snap('b1', '000000b1');
do $$
begin
  if pg_temp.learned('000000b1') <> '[]'::jsonb then
    raise exception 'FAIL: discover affinity: one post (saved, commented on and reposted), likes, views, opens or a short comment made an affinity: %', pg_temp.learned('000000b1');
  end if;
  if exists (select 1 from m6_pages where name = 'b1' and reason ~ 'engaged') then
    raise exception 'FAIL: discover affinity: an affinity reason without an affinity';
  end if;
  -- The likes, views and opens changed nothing (the like counts aside, which For you has always shown).
  if (select jsonb_agg(r - 'like_count' - 'liked_by_me' order by pos) from m6_pages where name = 'b0')
     <> (select jsonb_agg(r - 'like_count' - 'liked_by_me' order by pos) from m6_pages where name = 'b1') then
    raise exception 'FAIL: discover affinity: likes, views or opens changed B''s page';
  end if;
  raise notice 'PASS: discover affinity: one post saved, commented on and reposted is one signal (no affinity); likes, views, opens and a short comment never count and change nothing';
end $$;
-- A meaningful comment on a second Travel post: two distinct posts, Travel is learned.
insert into social.comments (post_id, author_id, body, created_at) values (pg_temp.p(62), pg_temp.u('000000b1'), 'This looks like a wonderful place to visit', now() - interval '1 hour');
do $$
begin
  if pg_temp.learned('000000b1') <> '["Travel"]'::jsonb then
    raise exception 'FAIL: discover affinity: two distinct Travel posts did not make Travel an affinity: %', pg_temp.learned('000000b1');
  end if;
  raise notice 'PASS: discover affinity: two distinct posts in a topic (a save and a meaningful comment) make it an affinity';
end $$;
-- An undone repost, an unsaved post or a deleted comment stops counting at once.
delete from social.saves where member_id = pg_temp.u('000000b1') and post_id = pg_temp.p(61);
delete from social.comments where author_id = pg_temp.u('000000b1') and post_id = pg_temp.p(61);
do $$
begin
  if pg_temp.learned('000000b1') <> '["Travel"]'::jsonb then
    raise exception 'FAIL: discover affinity: the current repost of the first post stopped counting';
  end if;
end $$;
delete from social.reposts where reposter_id = pg_temp.u('000000b1') and post_id = pg_temp.p(61);
do $$
begin
  if pg_temp.learned('000000b1') <> '[]'::jsonb then
    raise exception 'FAIL: discover affinity: withdrawn engagement still counts: %', pg_temp.learned('000000b1');
  end if;
  raise notice 'PASS: discover affinity: unsaving, deleting the comment and undoing the repost withdraws the signal at once';
end $$;

-- ===========================================================================
-- 1, 2. H (Food) saved two Travel posts: Travel after Food in each round, at most a third of tier 1.

insert into social.saves (member_id, post_id, saved_at) values
  (pg_temp.u('000000a8'), pg_temp.p(61), now() - interval '3 hours'), (pg_temp.u('000000a8'), pg_temp.p(62), now() - interval '3 hours');
select pg_temp.snap('h1', '000000a8');
do $$
declare
  t1 text[] := (select array_agg(case when reason ~ 'engaged' then 'A' else 'D' end order by pos) from m6_pages where name = 'h1' and tier = 1);
  aff integer := 0;
  n integer := 0;
  s text;
begin
  if pg_temp.learned('000000a8') <> '["Travel"]'::jsonb then
    raise exception 'FAIL: discover affinity: H''s learned topics are %', pg_temp.learned('000000a8');
  end if;
  if not exists (select 1 from m6_pages where name = 'h1' and reason = 'Because you''ve engaged with posts about Travel')
     or exists (select 1 from m6_pages where name = 'h1' and reason ~ 'engaged' and (topic <> 'travel' or tier <> 1)) then
    raise exception 'FAIL: discover affinity: H''s Travel posts lack the affinity reason, or another post has it: %', pg_temp.page('h1');
  end if;
  -- Round one: H's 10 Food creators, then the Travel creators.
  if t1[1:10] <> array_fill('D'::text, array[10]) or t1[11] <> 'A' then
    raise exception 'FAIL: discover affinity: declared posts do not lead the round: %', t1;
  end if;
  foreach s in array t1 loop
    n := n + 1;
    if s = 'A' then aff := aff + 1; end if;
    if 3 * aff > n then
      raise exception 'FAIL: discover affinity: affinity above a third of tier 1 at %: %', n, t1;
    end if;
  end loop;
  if aff > 10 or aff = 0 then
    raise exception 'FAIL: discover affinity: % affinity posts', aff;
  end if;
  if (select array_agg(pos order by pos) from m6_pages where name = 'h1' and tier = 2 and pos <= 28 and pos % 7 = 0) <> array[7, 14, 21, 28] then
    raise exception 'FAIL: discover affinity: affinity took an exploration place';
  end if;
  if exists (select 1 from m6_pages where name = 'h1' and id in (pg_temp.p(61), pg_temp.p(62))) then
    raise exception 'FAIL: discover affinity: H''s saved posts are shown';
  end if;
  raise notice 'PASS: discover affinity: declared Food leads each round, learned Travel follows with "Because you''ve engaged with posts about Travel", % affinity posts, never above a third of tier 1, exploration places kept, saved posts not shown', aff;
end $$;

-- At most 3 affinity topics: G (Food) engaged with 2 posts in each of 5 topics.
insert into social.saves (member_id, post_id, saved_at)
select pg_temp.u('000000a7'), pg_temp.p(nn), now() - make_interval(mins => nn) from generate_series(61, 70) nn;
select pg_temp.snap('g1', '000000a7');
do $$
begin
  if jsonb_array_length(pg_temp.learned('000000a7')) <> 3
     or not (pg_temp.learned('000000a7') <@ '["Travel", "Music", "Film & TV", "Comedy", "Gaming"]'::jsonb) then
    raise exception 'FAIL: discover affinity: G''s learned topics are not 3 of the 5: %', pg_temp.learned('000000a7');
  end if;
  -- The most recent pairs win the tie on count: Travel (61, 62) and Music (63, 64), then Film (65, 66).
  if pg_temp.learned('000000a7') <> '["Travel", "Music", "Film & TV"]'::jsonb then
    raise exception 'FAIL: discover affinity: G''s learned topics are not in the documented order: %', pg_temp.learned('000000a7');
  end if;
  if (select count(*) from m6_pages where name = 'g1' and reason ~ 'engaged') > (select count(*) from m6_pages where name = 'g1' and tier = 1) / 3
     or (select count(distinct topic) from m6_pages where name = 'g1' and reason ~ 'engaged') > 3
     or exists (select 1 from m6_pages where name = 'g1' and reason ~ 'engaged' and topic not in ('travel', 'music', 'film')) then
    raise exception 'FAIL: discover affinity: G''s page breaks the affinity bounds: %', pg_temp.page('g1');
  end if;
  raise notice 'PASS: discover affinity: at most 3 affinity topics (count, then most recent, then topic order); at most a third of tier 1';
end $$;

-- ===========================================================================
-- 7. Sensitive topics: C (Food) saved 5 Health & wellness, 5 Faith and 5 Family posts.

insert into social.saves (member_id, post_id, saved_at)
select pg_temp.u('000000c1'), pg_temp.p(nn), now() - interval '1 hour' from generate_series(71, 85) nn;
select pg_temp.snap('c1', '000000c1');
select pg_temp.snap('c2', '000000c2');
do $$
begin
  if pg_temp.learned('000000c1') <> '[]'::jsonb or exists (select 1 from m6_pages where name = 'c1' and reason ~ 'engaged') then
    raise exception 'FAIL: discover affinity: health, faith or family was inferred: %', pg_temp.learned('000000c1');
  end if;
  if social.discover_inferable_topics() && array['wellness', 'faith', 'family']
     or not (social.discover_inferable_topics() @> array['fitness', 'travel', 'food'])
     or exists (select 1 from unnest(social.discover_inferable_topics()) x where not exists (select 1 from social.topics t where t.slug = x)) then
    raise exception 'FAIL: discover affinity: the inferable allowlist is wrong: %', social.discover_inferable_topics();
  end if;
  -- Declaring Health & wellness still works (C2's own choice).
  if not exists (select 1 from m6_pages where name = 'c2' and topic = 'wellness' and tier = 1 and reason = 'Because you''re interested in Health & wellness') then
    raise exception 'FAIL: discover affinity: a declared Health & wellness interest is not honoured';
  end if;
  raise notice 'PASS: discover affinity: saving 15 Health & wellness, Faith and Family posts infers nothing (no reason line); the allowlist has no wellness, faith or family and keeps Fitness; declaring Health & wellness still works';
end $$;

-- ===========================================================================
-- 6. Exclusion: X (Food, Money, Tech) saves, comments on and reposts (then undoes) posts on its page; likes another.

select pg_temp.snap('x0', '000000aa', null, 50);
create temp table m6_x as
select (select id from m6_pages where name = 'x0' and pos = 2) as saved, (select id from m6_pages where name = 'x0' and pos = 3) as commented,
       (select id from m6_pages where name = 'x0' and pos = 4) as reposted, (select id from m6_pages where name = 'x0' and pos = 5) as liked;
insert into social.likes (user_id, post_id) select pg_temp.u('000000aa'), liked from m6_x;
select pg_temp.snap('x1', '000000aa', null, 50);
do $$
begin
  if (select jsonb_agg(r - 'like_count' - 'liked_by_me' order by pos) from m6_pages where name = 'x0')
     <> (select jsonb_agg(r - 'like_count' - 'liked_by_me' order by pos) from m6_pages where name = 'x1') then
    raise exception 'FAIL: discover affinity: a like changed X''s page';
  end if;
end $$;
insert into social.saves (member_id, post_id) select pg_temp.u('000000aa'), saved from m6_x;
insert into social.comments (post_id, author_id, body) select commented, pg_temp.u('000000aa'), 'ok' from m6_x;
insert into social.reposts (reposter_id, post_id) select pg_temp.u('000000aa'), reposted from m6_x;
delete from social.reposts where reposter_id = pg_temp.u('000000aa');
select pg_temp.snap('x2', '000000aa', null, 50);
do $$
declare
  x m6_x := (select m6_x from m6_x);
begin
  if x.saved is null or x.reposted is null or pg_temp.ids('x2') && array[x.saved, x.commented, x.reposted] then
    raise exception 'FAIL: discover affinity: a saved, commented or (undone) reposted post is still shown: %', pg_temp.ids('x2');
  end if;
  if not (x.liked = any (pg_temp.ids('x2'))) then
    raise exception 'FAIL: discover affinity: a post X only liked is gone';
  end if;
  raise notice 'PASS: discover affinity: posts saved, commented on or reposted (even undone) never appear in For you; a post only liked still does, and a like changes nothing';
end $$;
-- A chosen topic is unchanged: no exclusion there.
do $$
declare
  x m6_x := (select m6_x from m6_x);
  t text;
begin
  t := (select topic from social.posts where id = x.saved);
  perform pg_temp.snap('x3', '000000aa', t, 50);
  if not (x.saved = any (pg_temp.ids('x3'))) then
    raise exception 'FAIL: discover affinity: a chosen topic excluded a saved post';
  end if;
  t := (select topic from social.posts where id = x.commented);
  perform pg_temp.snap('x3', '000000aa', t, 50);
  if not (x.commented = any (pg_temp.ids('x3'))) then
    raise exception 'FAIL: discover affinity: a chosen topic excluded a commented post';
  end if;
  raise notice 'PASS: discover affinity: a chosen topic keeps 20261231500000''s answer (no exclusion, cap or floor)';
end $$;

-- ===========================================================================
-- 8. Personalisation off: A saved two Travel posts; A's twin saved the same ones 40 days ago (no signal, same exclusion).

insert into social.saves (member_id, post_id, saved_at) values
  (pg_temp.u('000000a1'), pg_temp.p(61), now() - interval '5 hours'), (pg_temp.u('000000a1'), pg_temp.p(62), now() - interval '5 hours'),
  (pg_temp.u('000000a2'), pg_temp.p(61), now() - interval '40 days'), (pg_temp.u('000000a2'), pg_temp.p(62), now() - interval '40 days');
select pg_temp.snap('a1_50', '000000a1', null, 50);
select pg_temp.snap('a2', '000000a2');
do $$
begin
  if pg_temp.learned('000000a1') <> '["Travel"]'::jsonb or pg_temp.learned('000000a2') <> '[]'::jsonb then
    raise exception 'FAIL: discover affinity: A and the twin do not differ only in affinity: % %', pg_temp.learned('000000a1'), pg_temp.learned('000000a2');
  end if;
  if not exists (select 1 from m6_pages where name = 'a1_50' and reason ~ 'engaged') then
    raise exception 'FAIL: discover affinity: A''s affinity never shows in 50 posts';
  end if;
end $$;
select pg_temp.call('000000a1', 'select public.app_set_discover_personalised(false)');
select pg_temp.snap('a1off', '000000a1');
select pg_temp.snap('a1off', '000000a1', null, 30, 'pg_temp.m2_discover_feed');
do $$
begin
  if pg_temp.learned('000000a1') <> '[]'::jsonb or exists (select 1 from m6_pages where name = 'a1off' and reason ~ 'engaged') then
    raise exception 'FAIL: discover affinity: personalisation off still uses A''s activity';
  end if;
  if pg_temp.page('a1off') <> pg_temp.page('a2') then
    raise exception 'FAIL: discover affinity: personalisation off is not the no-engagement page: % vs %', pg_temp.page('a1off'), pg_temp.page('a2');
  end if;
  if (select array_agg(pos order by pos) from m6_pages where name = 'a1off' and fn = 'public.app_discover_feed' and tier = 2) <> array[7, 14, 21, 28]
     or exists (select 1 from m6_pages where name = 'a1off' and fn = 'public.app_discover_feed' and id in (pg_temp.p(61), pg_temp.p(62))) then
    raise exception 'FAIL: discover affinity: personalisation off dropped the floor or the exclusion';
  end if;
  raise notice 'PASS: discover affinity: personalisation off gives exactly the no-engagement page (declared order, floor, cap and exclusion kept; no affinity line)';
end $$;

-- ===========================================================================
-- 9. Reset. H learned Travel from saves 3 hours ago.

do $$
declare
  s jsonb := pg_temp.call('000000a8', 'select public.app_reset_discover_learning()');
begin
  if s -> 'learned_topics' <> '[]'::jsonb or (s ->> 'learning_reset_at')::timestamptz <> now() or not (s ->> 'personalised')::boolean then
    raise exception 'FAIL: discover affinity: reset did not clear what was learned: %', s;
  end if;
end $$;
select pg_temp.snap('h2', '000000a8');
-- The reset was 2 hours ago: the saves 3 hours ago stay ignored; one new Travel post is not enough, two are.
update social.profile_details set discover_learning_reset_at = now() - interval '2 hours' where user_id = pg_temp.u('000000a8');
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('000000a8'), pg_temp.p(86), now() - interval '1 hour');
do $$
begin
  if exists (select 1 from m6_pages where name = 'h2' and reason ~ 'engaged') or pg_temp.learned('000000a8') <> '[]'::jsonb then
    raise exception 'FAIL: discover affinity: earlier signals still count after a reset: %', pg_temp.learned('000000a8');
  end if;
end $$;
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('000000a8'), pg_temp.p(87), now() - interval '1 hour');
do $$
begin
  if pg_temp.learned('000000a8') <> '["Travel"]'::jsonb then
    raise exception 'FAIL: discover affinity: learning did not start again after the reset: %', pg_temp.learned('000000a8');
  end if;
  raise notice 'PASS: discover affinity: after a reset nothing is learned (no affinity line) until 2 new posts in a topic are engaged with; earlier ones stay ignored';
end $$;
-- Off, activity while off, then on again: the activity while off is never used.
do $$
declare
  s jsonb;
begin
  s := pg_temp.call('000000a9', 'select public.app_set_discover_personalised(false)');
  if (s ->> 'personalised')::boolean or s ->> 'learning_reset_at' is not null then
    raise exception 'FAIL: discover affinity: turning personalisation off: %', s;
  end if;
  insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('000000a9'), pg_temp.p(88), now() - interval '1 hour'), (pg_temp.u('000000a9'), pg_temp.p(89), now() - interval '1 hour');
  s := pg_temp.call('000000a9', 'select public.app_set_discover_personalised(true)');
  if not (s ->> 'personalised')::boolean or (s ->> 'learning_reset_at')::timestamptz <> now() or s -> 'learned_topics' <> '[]'::jsonb then
    raise exception 'FAIL: discover affinity: turning personalisation back on did not ignore the off period: %', s;
  end if;
  -- On while already on resets nothing.
  update social.profile_details set discover_learning_reset_at = now() - interval '3 days' where user_id = pg_temp.u('000000a9');
  s := pg_temp.call('000000a9', 'select public.app_set_discover_personalised(true)');
  if (s ->> 'learning_reset_at')::timestamptz <> now() - interval '3 days' or pg_temp.learned('000000a9') <> '["Travel"]'::jsonb then
    raise exception 'FAIL: discover affinity: turning it on while on reset learning: %', s;
  end if;
  raise notice 'PASS: discover affinity: turning personalisation off and on again ignores activity from the off period; on while already on changes nothing';
end $$;

-- ===========================================================================
-- 11. The member functions.

do $$
declare
  s jsonb;
  before_row jsonb;
begin
  -- E1 has no profile details row: the defaults.
  if exists (select 1 from social.profile_details where user_id = pg_temp.u('000000e1')) then
    delete from social.profile_details where user_id = pg_temp.u('000000e1');
  end if;
  s := pg_temp.call('000000e1', 'select public.app_discover_settings()');
  if s <> jsonb_build_object('available', true, 'personalised', true, 'learning_reset_at', null, 'learned_topics', '[]'::jsonb) then
    raise exception 'FAIL: discover affinity: settings without a row: %', s;
  end if;
  s := pg_temp.call('000000e1', 'select public.app_set_discover_personalised(false)');
  if (select d.onboarded_at is not null or d.identity is not null or d.bio is not null or d.discover_personalised
      from social.profile_details d where d.user_id = pg_temp.u('000000e1')) is distinct from false then
    raise exception 'FAIL: discover affinity: the setter wrote more than its own column, or nothing';
  end if;
  -- A member with details: only the two columns change.
  insert into social.profile_details as d (user_id, identity, bio, onboarded_at, updated_at)
  values (pg_temp.u('000000e2'), 'fan', 'M6 bio', now() - interval '9 days', now() - interval '9 days')
  on conflict (user_id) do update set identity = excluded.identity, bio = excluded.bio, onboarded_at = excluded.onboarded_at, updated_at = excluded.updated_at;
  before_row := (select to_jsonb(d) - 'discover_personalised' - 'discover_learning_reset_at' from social.profile_details d where d.user_id = pg_temp.u('000000e2'));
  perform pg_temp.call('000000e2', 'select public.app_set_discover_personalised(false)');
  perform pg_temp.call('000000e2', 'select public.app_reset_discover_learning()');
  if (select to_jsonb(d) - 'discover_personalised' - 'discover_learning_reset_at' from social.profile_details d where d.user_id = pg_temp.u('000000e2')) <> before_row then
    raise exception 'FAIL: discover affinity: the setters changed other profile details';
  end if;
  raise notice 'PASS: discover affinity: settings default to on with nothing learned; the setters upsert only their two columns (setup state, bio and updated_at untouched)';
end $$;
do $$
begin
  if pg_temp.call('000000e2', 'select to_jsonb(pg_temp.err(''select public.app_set_discover_personalised(null)''))') #>> '{}' !~ 'invalid_setting' then
    raise exception 'FAIL: discover affinity: a null setting was accepted';
  end if;
end $$;
-- 30 changes an hour (E3 has none yet).
savepoint rate;
do $$
declare
  k integer;
begin
  for k in 1 .. 15 loop
    perform pg_temp.call('000000e3', 'select public.app_set_discover_personalised(' || (k % 2 = 0)::text || ')');
    perform pg_temp.call('000000e3', 'select public.app_reset_discover_learning()');
  end loop;
  if pg_temp.call('000000e3', 'select to_jsonb(pg_temp.err(''select public.app_reset_discover_learning()''))') #>> '{}' !~ 'rate_limited' then
    raise exception 'FAIL: discover affinity: the 31st change in an hour was accepted';
  end if;
  raise notice 'PASS: discover affinity: 30 settings changes an hour, then rate_limited';
end $$;
rollback to savepoint rate;
do $$
declare
  f text;
begin
  foreach f in array array['public.app_discover_settings()', 'public.app_set_discover_personalised(boolean)', 'public.app_reset_discover_learning()', 'public.app_discover_feed(text, integer)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or not (select prosecdef from pg_proc where oid = f::regprocedure) then
      raise exception 'FAIL: discover affinity: % is not members only', f;
    end if;
    if (select pg_get_function_identity_arguments(oid) from pg_proc where oid = f::regprocedure) ~ 'uuid' then
      raise exception 'FAIL: discover affinity: % takes a member id', f;
    end if;
  end loop;
  foreach f in array array['social.discover_inferable_topics()', 'social.discover_learned_topics(uuid)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      raise exception 'FAIL: discover affinity: % is reachable by members', f;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'social.profile_details', 'discover_personalised', 'SELECT')
     or has_column_privilege('authenticated', 'social.profile_details', 'discover_learning_reset_at', 'UPDATE') then
    raise exception 'FAIL: discover affinity: members reach the new columns directly';
  end if;
  raise notice 'PASS: discover affinity: the feed and the three controls are members only, own data only (no member id taken); the helpers and columns are server only';
end $$;
-- Visitors and members without access are refused.
do $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  if pg_temp.err('select public.app_discover_settings()') !~ 'permission denied' then
    raise exception 'FAIL: discover affinity: a visitor read Discover settings';
  end if;
  reset role;
end $$;

-- ===========================================================================
-- 4 at pilot scale. 2000 members, 40000 posts in 30 days, every creator posting in every
-- topic (so each creator's two places could be taken by posts in the member's interests);
-- the member has 3 interests, 200 saves and follows 299 creators. The exploration places
-- are still filled: they are reserved from tier 2 before the creator cap is used up.

savepoint pilot_scale;
update social.posts set created_at = created_at - interval '60 days' where created_at > now() - interval '30 days';
create temp table m6_scale as select n, 'd' || lpad(to_hex(n), 7, '0') as k from generate_series(1, 2000) n;
grant select on m6_scale to supabase_auth_admin;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(k), 'm6-scale-' || n || '@example.test', now(), '{}' from m6_scale;
reset role;
update public.profiles p set username = 'm6s_' || s.n, display_name = 'M6 scale ' || s.n from m6_scale s where p.id = pg_temp.u(s.k);
select count(ops.grant_member_access(pg_temp.u(k), 'fan', 'm6-scale')) as scale_members from m6_scale;
insert into social.posts (author_id, body, topic, created_at)
select pg_temp.u('d' || lpad(to_hex(2 + (k % 1999)), 7, '0')), 'M6 scale post ' || k,
       (array['food','money','tech','learning','music','film','comedy','gaming','art','style','books','fitness','sports','wellness','faith','travel','family'])[1 + k % 17],
       now() - make_interval(mins => k)
from generate_series(1, 40000) k;
insert into social.member_topics (user_id, topic) values (pg_temp.u('d0000001'), 'food'), (pg_temp.u('d0000001'), 'tech'), (pg_temp.u('d0000001'), 'music');
insert into social.saves (member_id, post_id, saved_at)
select pg_temp.u('d0000001'), id, now() - interval '1 day' from social.posts where topic in ('travel', 'art') and created_at > now() - interval '30 days' order by created_at desc limit 200;
insert into social.follows (follower_id, creator_id) select pg_temp.u('d0000001'), pg_temp.u('d' || lpad(to_hex(n), 7, '0')) from generate_series(2, 300) n on conflict do nothing;
-- Fresh statistics, as a live database has.
analyze social.posts; analyze social.follows; analyze social.saves; analyze auth.users; analyze public.profiles; analyze ops.member_access;
select pg_temp.snap('scale', 'd0000001');
select pg_temp.snap('scale50', 'd0000001', null, 50);
do $$
begin
  if (select count(*) from m6_pages where name = 'scale') <> 30
     or (select array_agg(pos order by pos) from m6_pages where name = 'scale' and tier = 2) <> array[7, 14, 21, 28]
     or (select count(distinct topic) from m6_pages where name = 'scale' and tier = 2) <> 4
     or exists (select 1 from m6_pages where name = 'scale' and tier = 2 and topic in ('food', 'tech', 'music')) then
    raise exception 'FAIL: discover affinity at pilot scale: exploration is not 4 different new topics at 7, 14, 21 and 28: %',
      (select array_agg(pos || ':' || tier || ':' || topic order by pos) from m6_pages where name = 'scale');
  end if;
  if (select array_agg(pos order by pos) from m6_pages where name = 'scale50' and tier = 2) <> array[7, 14, 21, 28, 35, 42, 49] then
    raise exception 'FAIL: discover affinity at pilot scale: 50 posts do not have 7 exploration places';
  end if;
  if (select max(c) from (select count(*) c from m6_pages where name in ('scale', 'scale50') group by name, author) x) > 2
     or (select max(c) from (select count(*) c from m6_pages where name = 'scale' group by topic) x) > 12
     or exists (select 1 from m6_pages where name = 'scale' and reason ~ 'engaged' and topic not in ('travel', 'art'))
     or (select count(*) from m6_pages where name = 'scale' and reason ~ 'engaged') > (select count(*) from m6_pages where name = 'scale' and tier = 1) / 3 then
    raise exception 'FAIL: discover affinity at pilot scale: the creator cap, topic cap or affinity bound is broken';
  end if;
  raise notice 'PASS: discover affinity at pilot scale (2000 members, 40000 posts, creators in every topic): 4 exploration posts from 4 new topics at 7, 14, 21 and 28 (7 in 50), still at most 2 per creator, 12 per topic, affinity at most a third of tier 1';
end $$;
-- With the switch off the same member still gets 20261231500000's page.
select pg_temp.switch(false);
select pg_temp.snap('scale_off', 'd0000001');
select pg_temp.snap('scale_off', 'd0000001', null, 30, 'pg_temp.m2_discover_feed');
do $$
begin
  if pg_temp.page('scale_off') <> pg_temp.page('scale_off', 'pg_temp.m2_discover_feed') or jsonb_array_length(pg_temp.page('scale_off')) <> 30 then
    raise exception 'FAIL: discover affinity at pilot scale: switch off differs from 20261231500000';
  end if;
  raise notice 'PASS: discover affinity at pilot scale: switch off, the page is 20261231500000''s';
end $$;
rollback to savepoint pilot_scale;

-- ===========================================================================
-- 11 (switch). Off again: nobody gets affinity, the settings say so, and the feed is 20261231500000's
-- for everyone, whatever they engaged with or chose (personalisation off, resets).

select pg_temp.switch(false);
do $$
declare
  s jsonb := pg_temp.call('000000b1', 'select public.app_discover_settings()');
begin
  if (s ->> 'available')::boolean or s -> 'learned_topics' <> '[]'::jsonb
     or pg_temp.learned('000000a8') <> '[]'::jsonb or pg_temp.learned('000000a7') <> '[]'::jsonb then
    raise exception 'FAIL: discover affinity: with the switch off something was learned or the settings say it is on: %', s;
  end if;
  if (pg_temp.call('000000a1', 'select public.app_discover_settings()') ->> 'personalised')::boolean then
    raise exception 'FAIL: discover affinity: A''s stored choice was lost';
  end if;
  raise notice 'PASS: discover affinity: switch off: nothing is learned for anyone, settings report it unavailable, stored choices are kept';
end $$;
select pg_temp.same_as_m2('switch off, after engagement, personalisation off and resets');
-- A chosen topic is 20261231500000's with the switch on too.
select pg_temp.switch(true);
do $$
declare
  v text;
  t text;
begin
  foreach v in array array['000000a1', '000000b1', '000000f1', '000000a8', '000000aa'] loop
    foreach t in array array['food', 'travel', 'wellness', 'music'] loop
      perform pg_temp.snap('topic', v, t, 30);
      perform pg_temp.snap('topic', v, t, 30, 'pg_temp.m2_discover_feed');
      if pg_temp.page('topic') <> pg_temp.page('topic', 'pg_temp.m2_discover_feed') then
        raise exception 'FAIL: discover affinity: switch on, a chosen topic (%) differs from 20261231500000 for %', t, v;
      end if;
    end loop;
  end loop;
  if pg_temp.err($q$select * from pg_temp.snap('bad', '000000a1', 'no_such_topic')$q$) !~ 'unknown_topic' then
    raise exception 'FAIL: discover affinity: an unknown topic was accepted';
  end if;
  raise notice 'PASS: discover affinity: switch on, a chosen topic is still 20261231500000''s answer; an unknown topic is refused';
end $$;

rollback;

do $$
begin
  if (select enabled from ops.feature_switches where feature = 'discover_affinity') is distinct from false
     or exists (select 1 from social.profile_details where discover_learning_reset_at is not null or not discover_personalised) then
    raise exception 'FAIL: discover affinity: the test left something behind';
  end if;
end $$;
\o
