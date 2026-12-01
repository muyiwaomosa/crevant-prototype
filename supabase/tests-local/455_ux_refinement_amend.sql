-- TEST ONLY (throwaway databases). SP-UX-001 refinement, migration M2
-- (20261231500000), the founder's December 1 amendments:
--   * viewer counts on posts for every member who may see the post
--     (decision F3): app_post_viewer_counts, thresholded at 5, the post's
--     visibility respected, counted as the author's insights count viewers;
--   * reposts as a bounded Discovery signal (decision F4):
--     social.discover_repost_lift and app_discover_feed: at most 2 places
--     inside a tier and round, distinct legitimate recent reposts only.
--
-- Viewer counts: A = ...0ae0451a0001 (author), X = 0002 (another member),
--   B = 0003 (blocks A), S = 0004 (an author suspended below), V1..V6 = 0011..0016.
-- Discovery: D = 0040 (For you), E = 0041 (tiers); creators C1..C8 = 0051..0058,
--   T1, T2 = 0071, 0072 (tier test), U = 0073 (unit checks); reposters
--   R1..R6 = 0061..0066 (accounts 30 days old), N = 0067 (new account),
--   F = 0068 (integrity flag), G = 0069 (restricted), H = 0070 (blocked by U);
--   followers of a "big" creator: 0081..0090.
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ae0451a' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon, service_role;
create function pg_temp.as_member(n uuid) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', n, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(uuid) to authenticated;
create temp table uxa_seen (name text primary key, ids uuid[]);
grant select, insert, update on uxa_seen to authenticated;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'uxa-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0011', '0012', '0013', '0014', '0015', '0016',
                  '0040', '0041', '0051', '0052', '0053', '0054', '0055', '0056', '0057', '0058',
                  '0061', '0062', '0063', '0064', '0065', '0066', '0067', '0068', '0069', '0070', '0071', '0072', '0073',
                  '0081', '0082', '0083', '0084', '0085', '0086', '0087', '0088', '0089', '0090']) n;
reset role;
create temp table uxa_members as
select n from unnest(array['0001', '0002', '0003', '0004', '0011', '0012', '0013', '0014', '0015', '0016',
                           '0040', '0041', '0051', '0052', '0053', '0054', '0055', '0056', '0057', '0058',
                           '0061', '0062', '0063', '0064', '0065', '0066', '0067', '0068', '0069', '0070', '0071', '0072', '0073',
                           '0081', '0082', '0083', '0084', '0085', '0086', '0087', '0088', '0089', '0090']) n;
update public.profiles p set username = 'uxa_' || m.n, display_name = 'Uxa ' || m.n
from uxa_members m where p.id = pg_temp.u(m.n);
select ops.grant_member_access(pg_temp.u(n), 'fan', 'uxa-test') from uxa_members;
-- Reposters' accounts are a month old; N's is new.
update auth.users set created_at = now() - interval '30 days'
where id in (select pg_temp.u(n) from uxa_members where n <> '0067');

-- ===========================================================================
-- 1. Viewer counts on posts (decision F3)

insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('aa01'), pg_temp.u('0001'), 'Uxa six viewers', now() - interval '3 hours'),
  (pg_temp.u('aa02'), pg_temp.u('0001'), 'Uxa four viewers', now() - interval '3 hours'),
  (pg_temp.u('aa03'), pg_temp.u('0001'), 'Uxa deleted by its author', now() - interval '3 hours'),
  (pg_temp.u('aa04'), pg_temp.u('0001'), 'Uxa viewers who engaged', now() - interval '3 hours'),
  (pg_temp.u('aa05'), pg_temp.u('0001'), 'Uxa hidden by a moderator', now() - interval '3 hours'),
  (pg_temp.u('aa06'), pg_temp.u('0004'), 'Uxa by a member suspended below', now() - interval '3 hours');
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u(p), 'visible'
from unnest(array['0011', '0012', '0013', '0014', '0015', '0016']) v, unnest(array['aa01', 'aa03', 'aa05', 'aa06']) p;
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u('aa02'), 'visible' from unnest(array['0011', '0012', '0013', '0014', '0001']) v;
-- aa04: three views, then a member who only commented and one who only saved (5 viewers); a like alone is not a view.
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u('aa04'), 'visible' from unnest(array['0011', '0012', '0013']) v;
insert into social.comments (post_id, author_id, body) values (pg_temp.u('aa04'), pg_temp.u('0014'), 'Uxa a comment from someone who never logged a view');
insert into social.saves (member_id, post_id) values (pg_temp.u('0015'), pg_temp.u('aa04'));
insert into social.likes (user_id, post_id) values (pg_temp.u('0016'), pg_temp.u('aa04'));
-- aa01 opened twice by the same member and viewed again: still one viewer.
insert into social.post_opens (viewer_id, post_id) values (pg_temp.u('0011'), pg_temp.u('aa01'));
update social.posts set deleted_at = now() where id = pg_temp.u('aa03');
update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.u('aa05');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0003'), pg_temp.u('0001'));

create function pg_temp.counts(p text[]) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(c.post_id, c.viewers), '{}')
  from public.app_post_viewer_counts(array(select pg_temp.u(x) from unnest(p) x)) c;
$$;
grant execute on function pg_temp.counts(text[]) to authenticated;
-- Where the viewer counts switch (20261231600000) exists, these tests describe it on;
-- 460_viewer_counts_switch.sql tests it off. Turned off again after section 1.
update ops.feature_switches set enabled = true where feature = 'post_viewer_counts';

begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
declare
  got jsonb := pg_temp.counts(array['aa01', 'aa02', 'aa03', 'aa04', 'aa05', 'aa06']);
begin
  if got <> jsonb_build_object(pg_temp.u('aa01'), 6, pg_temp.u('aa04'), 5, pg_temp.u('aa06'), 6) then
    raise exception 'FAIL: viewer counts: another member sees %', got;
  end if;
  if pg_temp.err($q$select * from public.app_post_viewer_counts(array(select gen_random_uuid() from generate_series(1, 101)))$q$) !~ 'too_many' then
    raise exception 'FAIL: viewer counts: more than 100 posts were accepted';
  end if;
  if pg_temp.err('select social.post_viewer_counts(array[]::uuid[])') !~ 'permission denied' then
    raise exception 'FAIL: viewer counts: members can call the unthresholded helper';
  end if;
  raise notice 'PASS: viewer counts: another member sees each live post''s unique viewers at 5 or more (6; 5 counting a member who only commented and one who only saved; a like alone and repeat opens add nothing), nothing below 5 (never 0), nothing for a post deleted by its author or hidden by a moderator; at most 100 posts; the unthresholded helper is server only';
end $$;
commit;

-- The author sees the same figure as their own Post insights.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
begin
  if pg_temp.counts(array['aa01', 'aa02', 'aa04']) <> jsonb_build_object(pg_temp.u('aa01'), 6, pg_temp.u('aa04'), 5)
     or (public.app_post_insights(pg_temp.u('aa01')) ->> 'unique_viewers')::int <> 6
     or (public.app_post_insights(pg_temp.u('aa04')) ->> 'unique_viewers')::int <> 5
     or (public.app_post_insights(pg_temp.u('aa02')) ->> 'suppressed')::boolean is not true then
    raise exception 'FAIL: viewer counts: the author''s count differs from Post insights: % / %', pg_temp.counts(array['aa01', 'aa02', 'aa04']), public.app_post_insights(pg_temp.u('aa01'));
  end if;
  raise notice 'PASS: viewer counts: the author''s eye shows the same unique viewers as Post insights (their own view never counts), and nothing below 5';
end $$;
commit;

-- A block either way: nothing at all.
begin;
select pg_temp.as_member(pg_temp.u('0003'));
set local role authenticated;
do $$
begin
  if pg_temp.counts(array['aa01', 'aa04', 'aa06']) <> jsonb_build_object(pg_temp.u('aa06'), 6) then
    raise exception 'FAIL: viewer counts: a member who blocked the author sees %', pg_temp.counts(array['aa01', 'aa04', 'aa06']);
  end if;
end $$;
commit;

-- A suspended author: their posts' counts disappear for everyone else.
insert into ops.enforcements (member_id, level, reason, starts_at, actor_id)
values (pg_temp.u('0004'), 'suspension', 'spam', now() - interval '1 minute', pg_temp.u('0002'));
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
begin
  if pg_temp.counts(array['aa06']) <> '{}'::jsonb then
    raise exception 'FAIL: viewer counts: a suspended author''s post still shows a count';
  end if;
  raise notice 'PASS: viewer counts: a block either way or a suspended author shows nothing, as the post itself is not shown';
end $$;
commit;

-- Visitors: nothing.
do $$
begin
  if has_function_privilege('anon', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'social.discover_repost_lift(uuid[])', 'EXECUTE') then
    raise exception 'FAIL: viewer counts: visitors can read counts, or members can call the lift helper';
  end if;
  raise notice 'PASS: viewer counts: signed-in members only; the Discovery lift is server only';
end $$;
update ops.feature_switches set enabled = false where feature = 'post_viewer_counts';

-- ===========================================================================
-- 2. Reposts as a bounded Discovery signal (decision F4)

insert into social.topics (slug, label, sort_order) values
  ('uxa_lift', 'Uxa lift', 94501), ('uxa_tier', 'Uxa tier', 94502), ('uxa_unit', 'Uxa unit', 94503);

-- Eight creators, one recent post each (round 1); C1 and C2 a second recent post, C3 an older one (round 2).
insert into social.posts (id, author_id, body, topic, created_at)
select pg_temp.u('bb5' || k), pg_temp.u('005' || k), 'Uxa round one by C' || k, 'uxa_lift', now() - make_interval(hours => k)
from generate_series(1, 8) k;
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('bb61'), pg_temp.u('0051'), 'Uxa round two by C1', 'uxa_lift', now() - interval '30 hours'),
  (pg_temp.u('bb62'), pg_temp.u('0052'), 'Uxa round two by C2', 'uxa_lift', now() - interval '31 hours'),
  (pg_temp.u('bb63'), pg_temp.u('0053'), 'Uxa round two by C3, ten days old', 'uxa_lift', now() - interval '10 days');

create function pg_temp.feed(p_topic text) returns uuid[] language sql as $$
  select coalesce(array_agg(f.id order by f.n), '{}')
  from (select x.id, row_number() over () as n from public.app_discover_feed(p_topic, 50) x) f;
$$;
grant execute on function pg_temp.feed(text) to authenticated;
-- Every post of `now` is within 2 places of where it stood in `base`, and no post left its band
-- (positions 1..8 are round one, 9..11 round two).
create function pg_temp.bounded(base uuid[], now_ uuid[]) returns boolean language sql as $$
  select cardinality(base) = cardinality(now_)
     and not exists (select 1 from unnest(base) with ordinality b(id, i)
                     where abs(array_position(now_, b.id) - b.i) > 2
                        or (b.i <= 8) <> (array_position(now_, b.id) <= 8));
$$;
grant execute on function pg_temp.bounded(uuid[], uuid[]) to authenticated;
create function pg_temp.repost(who text, post text, ago interval default interval '0') returns void language sql as $$
  insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u(who), pg_temp.u(post), now() - ago);
$$;

-- Before any repost: M's order (rounds, the daily rotation, recency).
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
insert into uxa_seen values ('f0', pg_temp.feed('uxa_lift'));
do $$
declare
  f uuid[] := (select ids from uxa_seen where name = 'f0');
begin
  if cardinality(f) <> 11 or not (f[9:11] @> array[pg_temp.u('bb61'), pg_temp.u('bb62'), pg_temp.u('bb63')]) then
    raise exception 'FAIL: discovery lift: the fixture is not eight round-one posts then three round-two posts: %', f;
  end if;
end $$;
commit;

-- (a) The last post of round one gets three fresh, legitimate reposts: a lift of 2, exactly 2 places up.
select pg_temp.repost(r, right(((select ids from uxa_seen where name = 'f0'))[8]::text, 4)) from unnest(array['0061', '0062', '0063']) r;
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
insert into uxa_seen values ('f1', pg_temp.feed('uxa_lift'));
do $$
declare
  f0 uuid[] := (select ids from uxa_seen where name = 'f0');
  f1 uuid[] := (select ids from uxa_seen where name = 'f1');
begin
  if array_position(f1, f0[8]) <> 6 or f1[7:8] <> f0[6:7] or f1[1:5] <> f0[1:5] or f1[9:11] <> f0[9:11] or not pg_temp.bounded(f0, f1) then
    raise exception 'FAIL: discovery lift: three reposts should move the last round-one post exactly 2 places: % then %', f0, f1;
  end if;
  raise notice 'PASS: discovery lift: three fresh legitimate reposts move a post exactly 2 places up inside its round; the others keep their order';
end $$;
commit;

-- More reposts change nothing: the lift is capped at 2.
select pg_temp.repost(r, right(((select ids from uxa_seen where name = 'f0'))[8]::text, 4)) from unnest(array['0064', '0065', '0066']) r;
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
do $$
begin
  if pg_temp.feed('uxa_lift') <> (select ids from uxa_seen where name = 'f1') then
    raise exception 'FAIL: discovery lift: six reposts moved the post further than three: %', pg_temp.feed('uxa_lift');
  end if;
  raise notice 'PASS: discovery lift: six reposts move a post no further than three (capped at 2 places)';
end $$;
commit;

-- A post older than 7 days gets no lift, however often reposted now.
select pg_temp.repost(r, 'bb63') from unnest(array['0061', '0062', '0063', '0064', '0065', '0066']) r;
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
do $$
begin
  if pg_temp.feed('uxa_lift') <> (select ids from uxa_seen where name = 'f1') then
    raise exception 'FAIL: discovery lift: a ten-day-old post was lifted: %', pg_temp.feed('uxa_lift');
  end if;
  raise notice 'PASS: discovery lift: a post older than 7 days is never lifted, however many fresh reposts it has';
end $$;
commit;

-- (d) Rounds hold: every round-two post reposted six times never passes a round-one post.
select pg_temp.repost(r, p) from unnest(array['0061', '0062', '0063', '0064', '0065', '0066']) r, unnest(array['bb61', 'bb62']) p;
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
do $$
declare
  f0 uuid[] := (select ids from uxa_seen where name = 'f0');
  f uuid[] := pg_temp.feed('uxa_lift');
begin
  if not pg_temp.bounded(f0, f) or not (f[9:11] @> array[pg_temp.u('bb61'), pg_temp.u('bb62'), pg_temp.u('bb63')]) or f[11] <> pg_temp.u('bb63') then
    raise exception 'FAIL: discovery lift: a round-two post left its round, or the old post was lifted: %', f;
  end if;
  if (select count(*) from public.app_discover_feed('uxa_lift', 50) x group by x.author_id order by 1 desc limit 1) > 2 then
    raise exception 'FAIL: discovery lift: a creator has more than two posts';
  end if;
  raise notice 'PASS: discovery lift: rounds hold (round-two posts stay after every round-one post however often reposted; the lifted ones pass the unlifted old one inside their round), at most two posts per creator';
end $$;
insert into uxa_seen values ('f2', pg_temp.feed('uxa_lift'));
commit;

-- (e) A "big" creator (the fourth post of round one): ten followers, ten likes, six reposts. Still at most
-- 2 places, inside its round; followers and likes play no part.
insert into uxa_seen select 'big', array[ids[4]] from uxa_seen where name = 'f0';
insert into social.follows (follower_id, creator_id)
select pg_temp.u(f), (select s.author_id from social.posts s where s.id = (select ids[1] from uxa_seen where name = 'big'))
from unnest(array['0081', '0082', '0083', '0084', '0085', '0086', '0087', '0088', '0089', '0090']) f;
insert into social.likes (user_id, post_id)
select pg_temp.u(f), (select ids[1] from uxa_seen where name = 'big')
from unnest(array['0081', '0082', '0083', '0084', '0085', '0086', '0087', '0088', '0089', '0090']) f;
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
do $$
begin
  -- Followers and likes alone move nothing.
  if pg_temp.feed('uxa_lift') <> (select f.ids from uxa_seen f where f.name = 'f2') then
    raise exception 'FAIL: discovery lift: followers or likes changed the order: %', pg_temp.feed('uxa_lift');
  end if;
end $$;
commit;
select pg_temp.repost(r, right((select ids[1] from uxa_seen where name = 'big')::text, 4))
from unnest(array['0061', '0062', '0063', '0064', '0065', '0066']) r;
begin;
select pg_temp.as_member(pg_temp.u('0040'));
set local role authenticated;
do $$
declare
  f0 uuid[] := (select ids from uxa_seen where name = 'f0');
  big uuid := (select ids[1] from uxa_seen where name = 'big');
  f uuid[] := pg_temp.feed('uxa_lift');
begin
  if not pg_temp.bounded(f0, f) or array_position(f, big) <> 2 then
    raise exception 'FAIL: discovery lift: a popular creator moved more than 2 places or left its round: % then %', f0, f;
  end if;
  raise notice 'PASS: discovery lift: a creator with ten followers, ten likes and six reposts moves 2 places within its round and no further; followers and likes alone move nothing';
end $$;
commit;

-- (d) Tiers hold. E is interested in uxa_tier only: two tier-one posts; everything else is tier two,
-- and the heavily reposted uxa_lift posts never pass a tier-one post.
insert into social.member_topics (user_id, topic) values (pg_temp.u('0041'), 'uxa_tier');
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('bc01'), pg_temp.u('0071'), 'Uxa tier one, first', 'uxa_tier', now() - interval '5 days'),
  (pg_temp.u('bc02'), pg_temp.u('0072'), 'Uxa tier one, second', 'uxa_tier', now() - interval '6 days');
begin;
select pg_temp.as_member(pg_temp.u('0041'));
set local role authenticated;
do $$
declare
  rows_ record;
  seen_two boolean := false;
begin
  for rows_ in select x.id, x.tier from public.app_discover_feed(null, 50) x loop
    if rows_.tier = 2 then seen_two := true; end if;
    if rows_.tier = 1 and seen_two then
      raise exception 'FAIL: discovery lift: a tier-two post came before a tier-one post';
    end if;
  end loop;
  if (select array_agg(x.id order by x.id) from public.app_discover_feed(null, 50) x where x.tier = 1) <> array[pg_temp.u('bc01'), pg_temp.u('bc02')]
     or exists (select 1 from public.app_discover_feed(null, 50) x where x.tier = 1 and x.topic = 'uxa_lift')
     or not exists (select 1 from public.app_discover_feed(null, 50) x where x.tier = 2) then
    raise exception 'FAIL: discovery lift: the tiers are wrong for E';
  end if;
  raise notice 'PASS: discovery lift: tiers hold (reposted posts outside E''s interests stay in tier two, after every tier-one post)';
end $$;
commit;

-- (b), (c) The lift itself, post by post (as the server computes it for D).
insert into social.posts (id, author_id, body, topic, created_at)
select pg_temp.u('cc0' || k), pg_temp.u('0073'), 'Uxa unit ' || k, 'uxa_unit', now() - interval '1 hour' from generate_series(1, 6) k;
insert into sim.integrity_flags (kind, member_id, other_id, day) values ('pair_concentration', pg_temp.u('0068'), pg_temp.u('0073'), current_date);
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0073'), pg_temp.u('0070'));

create function pg_temp.lift(p text) returns numeric language sql as $$
  select coalesce((select l.signal from social.discover_repost_lift(array[pg_temp.u(p)]) l), 0);
$$;
create function pg_temp.places(p text) returns integer language sql as $$
  select coalesce((select l.places from social.discover_repost_lift(array[pg_temp.u(p)]) l), 0);
$$;

-- cc01: R1 first reposted 3.5 days ago (weight 0.5, lift log2(1.5)); undone and redone now: unchanged, never doubled or refreshed.
select pg_temp.repost('0061', 'cc01', interval '84 hours');
do $$
declare
  before_ numeric := pg_temp.lift('cc01');
begin
  if before_ not between 0.58 and 0.59 or pg_temp.places('cc01') <> 1 then
    raise exception 'FAIL: discovery lift: a 3.5-day-old repost should weigh 0.5 (signal 0.585, 1 place), got %', before_;
  end if;
  delete from social.reposts where reposter_id = pg_temp.u('0061') and post_id = pg_temp.u('cc01');
  if pg_temp.lift('cc01') <> 0 then
    raise exception 'FAIL: discovery lift: an undone repost still counts';
  end if;
  perform pg_temp.repost('0061', 'cc01');
  if pg_temp.lift('cc01') not between 0.58 and 0.59 then
    raise exception 'FAIL: discovery lift: undo and redo changed the lift: % then %', before_, pg_temp.lift('cc01');
  end if;
  if pg_temp.err($q$select pg_temp.repost('0061', 'cc01')$q$) is null then
    raise exception 'FAIL: discovery lift: a second active repost by the same member was accepted';
  end if;
  raise notice 'PASS: discovery lift: one member counts once; an undone repost stops counting; a redo counts from the first repost (no second count, no fresh weight); a second active repost is impossible';
end $$;

-- cc02: the author's own repost; cc03: a new account, a flagged member, a restricted member and a member the
-- author blocked: none count. Then one legitimate fresh repost: lift 1.
select pg_temp.repost('0073', 'cc02');
select pg_temp.repost(r, 'cc03') from unnest(array['0067', '0068', '0069', '0070']) r;
-- G is restricted after reposting (a restriction also stops new reposts).
insert into ops.enforcements (member_id, level, reason, starts_at, ends_at, actor_id)
values (pg_temp.u('0069'), 'restriction', 'spam', now() - interval '1 minute', now() + interval '7 days', pg_temp.u('0002'));
-- cc04: a repost first made 8 days ago counts for nothing.
select pg_temp.repost('0062', 'cc04', interval '8 days');
-- cc05: a member suspended after reposting no longer counts.
select pg_temp.repost('0063', 'cc05');
do $$
begin
  if pg_temp.lift('cc02') <> 0 then
    raise exception 'FAIL: discovery lift: the author''s own repost counts';
  end if;
  if pg_temp.lift('cc03') <> 0 then
    raise exception 'FAIL: discovery lift: a new account, a flagged, restricted or blocked member counts: %', pg_temp.lift('cc03');
  end if;
  if pg_temp.lift('cc04') <> 0 then
    raise exception 'FAIL: discovery lift: a repost older than 7 days counts';
  end if;
  if pg_temp.lift('cc05') not between 0.99 and 1.0 or pg_temp.places('cc05') <> 1 then
    raise exception 'FAIL: discovery lift: one fresh legitimate repost should give 1, got %', pg_temp.lift('cc05');
  end if;
end $$;
select pg_temp.repost('0064', 'cc03');
insert into ops.enforcements (member_id, level, reason, starts_at, actor_id)
values (pg_temp.u('0063'), 'suspension', 'spam', now() - interval '1 minute', pg_temp.u('0002'));
do $$
begin
  if pg_temp.lift('cc03') not between 0.99 and 1.0 then
    raise exception 'FAIL: discovery lift: one legitimate repost among excluded ones should give 1, got %', pg_temp.lift('cc03');
  end if;
  if pg_temp.lift('cc05') <> 0 then
    raise exception 'FAIL: discovery lift: a suspended member''s repost still counts';
  end if;
  if exists (select 1 from social.discover_repost_lift(array(select id from social.posts)) l
             where l.signal > 2 or l.signal < 0 or l.places not in (0, 1, 2) or l.places <> round(l.signal)) then
    raise exception 'FAIL: discovery lift: a lift outside 0 to 2 places';
  end if;
  -- cc06: two reposts first made 6 days ago (weight 1/7 each): signal log2(1 + 2/7) = 0.36, no place at all.
  perform pg_temp.repost(r, 'cc06', interval '144 hours') from unnest(array['0061', '0062']) r;
  if pg_temp.places('cc06') <> 0 or pg_temp.lift('cc06') not between 0.35 and 0.37 then
    raise exception 'FAIL: discovery lift: decayed reposts should give a signal of 0.36 and no place, got %', pg_temp.lift('cc06');
  end if;
  raise notice 'PASS: discovery lift: self-reposts, new accounts (under 7 days), integrity-flagged, restricted, suspended and blocked-by-author members, and reposts older than 7 days never count; one legitimate fresh repost gives 1; no lift exceeds 2';
end $$;

-- ===========================================================================
-- 3. Cover change records: kept 30 days, removed with the account, kept while a report holds the cover

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'uxa-' || n || '@example.test', now(), '{}' from unnest(array['0091', '0092', '0093']) n;
reset role;
-- P (0091) and Q (0092) each have a recent and a 40-day-old cover event; R (0093) only a recent one.
insert into social.cover_events (user_id, action, occurred_at) values
  (pg_temp.u('0091'), 'committed', now() - interval '1 hour'), (pg_temp.u('0091'), 'focus_set', now() - interval '40 days'),
  (pg_temp.u('0092'), 'committed', now() - interval '1 hour'), (pg_temp.u('0092'), 'moderator_removed', now() - interval '40 days'),
  (pg_temp.u('0093'), 'committed', now() - interval '1 hour');
-- A kept profile report about Q holds one of Q's cover files.
insert into ops.content_reports (id, reporter_id, target_type, target_id, target_owner_id, reason, priority)
values ('00000000-0000-4000-8000-0ae0451af001', pg_temp.u('0093'), 'profile', pg_temp.u('0092'), pg_temp.u('0092'), 'spam', false);
insert into ops.cover_report_holds (report_id, path)
values ('00000000-0000-4000-8000-0ae0451af001', pg_temp.u('0092') || '/00000000-0000-4000-8000-0ae0451af002.jpg');
create function pg_temp.events(n text) returns text language sql as $$
  select coalesce(string_agg(action, ',' order by occurred_at), '') from social.cover_events where user_id = pg_temp.u(n);
$$;
create function pg_temp.drain() returns void language plpgsql as $$
begin
  execute 'set local role service_role';
  perform count(*) from public.svc_media_drain_claim(1);
  execute 'reset role';
end;
$$;

do $$
begin
  -- Never changed, and a live row can't be deleted directly.
  if pg_temp.err($q$update social.cover_events set action = 'removed' where user_id = '00000000-0000-4000-8000-0ae0451a0091'$q$) !~ 'append-only'
     or pg_temp.err($q$delete from social.cover_events where user_id = '00000000-0000-4000-8000-0ae0451a0091' and occurred_at > now() - interval '1 day'$q$) !~ 'append-only'
     or pg_temp.err('truncate social.cover_events') !~ 'append-only' then
    raise exception 'FAIL: cover events: a live record could be changed, deleted or truncated';
  end if;
  -- The scheduled drain claim purges records older than 30 days, except while a report holds the member's cover.
  perform pg_temp.drain();
  if pg_temp.events('0091') <> 'committed' or pg_temp.events('0092') <> 'moderator_removed,committed' or pg_temp.events('0093') <> 'committed' then
    raise exception 'FAIL: cover events: the 30-day purge is wrong: P %, Q %, R %', pg_temp.events('0091'), pg_temp.events('0092'), pg_temp.events('0093');
  end if;
  raise notice 'PASS: cover events: never changed; the drain claim purges records older than 30 days and keeps recent ones and those of a member whose cover a kept report holds';
end $$;

-- Account deletion: P's records go with the account; Q's stay while the report holds Q's cover.
delete from auth.users where id in (pg_temp.u('0091'), pg_temp.u('0092'));
do $$
begin
  if pg_temp.events('0091') <> '' then
    raise exception 'FAIL: cover events: they outlived the account: %', pg_temp.events('0091');
  end if;
  if pg_temp.events('0092') <> 'moderator_removed,committed' then
    raise exception 'FAIL: cover events: a held member''s records were removed with the account: %', pg_temp.events('0092');
  end if;
  perform pg_temp.drain();
  if pg_temp.events('0092') <> 'moderator_removed,committed' then
    raise exception 'FAIL: cover events: the drain purged records a kept report still holds';
  end if;
  -- The report's data is purged (90 days after resolution): the hold ends, and the next drain removes them.
  update ops.content_reports set status = 'dismissed', resolved_at = now(), details = null, snapshot = null, data_purged_at = now()
  where id = '00000000-0000-4000-8000-0ae0451af001';
  perform pg_temp.drain();
  if pg_temp.events('0092') <> '' or pg_temp.events('0093') <> 'committed' then
    raise exception 'FAIL: cover events: after the hold ended the deleted account''s records stayed (%), or a live member''s went (%)', pg_temp.events('0092'), pg_temp.events('0093');
  end if;
  raise notice 'PASS: cover events: account deletion removes them, except while a kept report holds the member''s cover; once the hold ends the next drain removes them; a live member''s recent records stay';
end $$;
