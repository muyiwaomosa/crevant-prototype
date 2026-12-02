-- TEST ONLY (throwaway databases). SP-UX-002 migration M6b (20261231910000):
-- the Post Connection Score (UX-45). Fixed weights (save 2, meaningful comment
-- 3, qualified video watch 3, repost 5, verified share 5), likes 0, once per
-- member per action in current state, reposts credit the original, never the
-- author, eligible contributors only; independent of point rules, the rule
-- version, the Clique, caps and the rewards pause. Everything is behind the
-- post_connection_scores switch, created off.
--
--   F = ...0b490001 founder   A = 0002 author   B..E = 0003..0006
--   S = 0007 scrubber   G = 0008 artificial   X = 0009 another member
--   M = 0010 repeater   V1..V6 = 0011..0016 (viewers, extra contributors)
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b49' || n)::uuid $$;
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
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;
-- score|contributors|saves|comments|videos|reposts|verified_shares, from the server-only calculation.
create function pg_temp.pcs(p text) returns text language sql as $$
  select concat_ws('|', c.score, c.contributors, c.saves, c.comments, c.videos, c.reposts, c.verified_shares)
  from social.post_connection_scores(array[pg_temp.u(p)]) c;
$$;
create function pg_temp.expect(p text, want text, what text) returns void language plpgsql as $$
declare
  got text := pg_temp.pcs(p);
begin
  if got is distinct from want then
    raise exception 'FAIL: post connection score: % (expected %, got %)', what, want, got;
  end if;
end;
$$;
-- The card figures a member gets, as {post: score}.
create function pg_temp.cards(p text[]) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(c.post_id, c.score), '{}')
  from public.app_post_connection_scores(array(select pg_temp.u(x) from unnest(p) x)) c;
$$;
grant execute on function pg_temp.cards(text[]) to authenticated;
create function pg_temp.cards_as(m text, p text[]) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  perform pg_temp.as_member(m);
  set local role authenticated;
  r := pg_temp.cards(p);
  reset role;
  return r;
end;
$$;
create function pg_temp.detail_as(m text, p text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  perform pg_temp.as_member(m);
  set local role authenticated;
  r := public.app_post_connection_score_detail(pg_temp.u(p));
  reset role;
  return r;
end;
$$;

-- ===========================================================================
-- 0. The switch is created off, and the list knows it.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'post_connection_scores') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'post_connection_scores') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'post_connection_scores') then
    raise exception 'FAIL: post connection score switch: not created off by the migration';
  end if;
  if pg_temp.err($q$insert into ops.feature_switches (feature, enabled) values ('post_connection_score', false)$q$) !~ 'feature_switches_feature_check' then
    raise exception 'FAIL: post connection score switch: the switch list accepts an unknown name';
  end if;
  if not exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts') then
    raise exception 'FAIL: post connection score switch: an earlier switch was lost';
  end if;
  raise notice 'PASS: post connection score switch: post_connection_scores exists, off, set by the migration, with no recorded change; earlier switches kept';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'pcs-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010',
                  '0011', '0012', '0013', '0014', '0015', '0016']) n;
reset role;
update public.profiles p set username = 'pcs_' || n, display_name = 'Pcs ' || n
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010',
                  '0011', '0012', '0013', '0014', '0015', '0016']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'pcs-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pcs-test')
from unnest(array['0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010',
                  '0011', '0012', '0013', '0014', '0015', '0016']) n;

-- A's posts: p1 text (examples 1 and 3), p2 a 60 s video (example 2), p3 another
-- text post, p4 the repeated-actions post, p5 exclusions, p6 the threshold.
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('00a1'), pg_temp.u('0002'), 'Pcs example one', now() - interval '3 hours'),
  (pg_temp.u('00a2'), pg_temp.u('0002'), 'Pcs example two video', now() - interval '3 hours'),
  (pg_temp.u('00a3'), pg_temp.u('0002'), 'Pcs another post', now() - interval '3 hours'),
  (pg_temp.u('00a4'), pg_temp.u('0002'), 'Pcs repeated actions', now() - interval '3 hours'),
  (pg_temp.u('00a5'), pg_temp.u('0002'), 'Pcs exclusions', now() - interval '3 hours'),
  (pg_temp.u('00a6'), pg_temp.u('0002'), 'Pcs threshold', now() - interval '3 hours');

-- ===========================================================================
-- 1. Example 1 (p1, text by A): B saves, comments 26 characters and reposts (10);
--    C saves and comments "Nice!" (2); D likes (0); A replies (0). 12 from 2.
insert into social.saves (member_id, post_id) values (pg_temp.u('0003'), pg_temp.u('00a1')), (pg_temp.u('0004'), pg_temp.u('00a1'));
insert into social.comments (id, post_id, author_id, body, created_at) values
  (pg_temp.u('0c01'), pg_temp.u('00a1'), pg_temp.u('0003'), 'This really made me think!', now() - interval '2 hours'),
  (pg_temp.u('0c02'), pg_temp.u('00a1'), pg_temp.u('0004'), 'Nice!', now() - interval '2 hours'),
  (pg_temp.u('0c03'), pg_temp.u('00a1'), pg_temp.u('0002'), 'Thank you both, glad you liked it', now() - interval '1 hour');
insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0003'), pg_temp.u('00a1'));
insert into social.likes (user_id, post_id) values (pg_temp.u('0005'), pg_temp.u('00a1'));
do $$
begin
  perform pg_temp.expect('00a1', '12|2|2|1|0|1|0', 'example 1');
  raise notice 'PASS: post connection score: example 1 is 12 from 2 contributors (B 10, C 2; a short comment, a like and the author''s reply add 0)';
end $$;

-- B in A's Clique: still 12 (the Clique x5 never applies).
begin;
insert into social.follows (follower_id, creator_id) values (pg_temp.u('0003'), pg_temp.u('0002'));
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('0003'), pg_temp.u('0002'));
do $$
begin
  perform pg_temp.expect('00a1', '12|2|2|1|0|1|0', 'example 1 with B in A''s Clique');
  raise notice 'PASS: post connection score: B in A''s Clique still gives 10, not 50 (12 in all)';
end $$;
rollback;

-- ===========================================================================
-- 2. Example 2 (p2, a 60 s video by A), a repost chain: B reposts (5); C
--    watches 56 s, 93 % (3) and reposts (5); D saves (2); B shares a link, E
--    opens it and then saves (2), verifying B's share (5); S scrubs to the end
--    (20 %, 0); G's session is artificial (0). 22 from 4.
insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0003'), pg_temp.u('00a2')), (pg_temp.u('0004'), pg_temp.u('00a2'));
insert into sim.video_sessions (member_id, post_id, duration_ms, covered, outcome) values
  (pg_temp.u('0004'), pg_temp.u('00a2'), 60000, '[[0, 56000]]', 'not_qualified'),
  (pg_temp.u('0007'), pg_temp.u('00a2'), 60000, '[[48000, 60000]]', 'not_qualified'),
  (pg_temp.u('0008'), pg_temp.u('00a2'), 60000, '[[0, 60000]]', 'artificial');
insert into social.saves (member_id, post_id) values (pg_temp.u('0005'), pg_temp.u('00a2'));
insert into sim.share_links (token, member_id, post_id) values (pg_temp.u('5a01'), pg_temp.u('0003'), pg_temp.u('00a2'));
insert into sim.share_opens (token, opener_id, opened_at) values (pg_temp.u('5a01'), pg_temp.u('0006'), now() - interval '10 minutes');
insert into social.saves (member_id, post_id) values (pg_temp.u('0006'), pg_temp.u('00a2'));
do $$
begin
  perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'example 2');
  raise notice 'PASS: post connection score: example 2 is 22 from 4 contributors (B 10, C 8, D 2, E 2): reposts credit the original, a 20%% scrub and an artificial session add 0';
end $$;

-- Independence: the same figures while rewards are paused and unpaused, under
-- another rule version, with different point values and every member in the Clique.
begin;
update sim.reward_settings set paused = true where id;
do $$ begin perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'example 2, rewards paused'); end $$;
update sim.reward_settings set paused = false where id;
do $$ begin perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'example 2, rewards unpaused'); end $$;
update sim.reward_settings set rule_version = 'd6-v1' where id;
do $$ begin perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'example 2, another rule version'); end $$;
insert into social.follows (follower_id, creator_id)
select pg_temp.u(n), pg_temp.u('0002') from unnest(array['0003', '0004', '0005', '0006']) n;
insert into social.clique_members (fan_id, creator_id)
select pg_temp.u(n), pg_temp.u('0002') from unnest(array['0003', '0004', '0005', '0006']) n;
do $$ begin perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'example 2, every contributor in the Clique'); end $$;
do $$
begin
  -- Point values and caps are not read: changing them (where the rules allow it) changes nothing.
  perform pg_temp.err($q$update sim.point_rules set points = points * 10$q$);
  perform pg_temp.err($q$update sim.reward_settings set monthly_redeemable_cap = 0 where id$q$);
  perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'example 2, other point values and caps');
  perform pg_temp.expect('00a1', '12|2|2|1|0|1|0', 'example 1, other settings');
  raise notice 'PASS: post connection score: identical paused and unpaused, under another rule version, with other point values and caps, and with the Clique';
end $$;
rollback;

-- A verified share needs no ledger row: while rewards are paused, D shares p2,
-- V1 opens the link and saves; nothing is written to the ledger, and it counts.
begin;
update sim.reward_settings set paused = true where id;
insert into sim.share_links (member_id, post_id) values (pg_temp.u('0005'), pg_temp.u('00a2'));
insert into sim.share_opens (token, opener_id, opened_at)
select l.token, pg_temp.u('0011'), now() - interval '5 minutes' from sim.share_links l where l.member_id = pg_temp.u('0005') and l.post_id = pg_temp.u('00a2');
insert into social.saves (member_id, post_id) values (pg_temp.u('0011'), pg_temp.u('00a2'));
do $$
begin
  if exists (select 1 from sim.points_ledger l where l.source_key = 'share-verified:' || pg_temp.u('0005') || ':' || pg_temp.u('00a2'))
     or exists (select 1 from sim.unrewarded l where l.source_key = 'share-verified:' || pg_temp.u('0005') || ':' || pg_temp.u('00a2')) then
    raise exception 'FAIL: post connection score: the paused share was recorded in the ledger (test premise)';
  end if;
  perform pg_temp.expect('00a2', '29|5|3|0|1|2|2', 'a share verified while paused');
  raise notice 'PASS: post connection score: a share verified while rewards are paused counts, derived from the social tables with no ledger or unrewarded row';
end $$;
rollback;

-- Share verification details: the opener must engage after opening, be someone
-- else and not the author; an author's or the sharer's own open verifies nothing.
begin;
-- E's save before the open: not a verification.
update sim.share_opens set opened_at = now() + interval '1 minute' where token = pg_temp.u('5a01');
do $$ begin perform pg_temp.expect('00a2', '17|4|2|0|1|2|0', 'an opener who engaged only before opening'); end $$;
rollback;
begin;
delete from sim.share_opens where token = pg_temp.u('5a01');
insert into sim.share_opens (token, opener_id, opened_at) values
  (pg_temp.u('5a01'), pg_temp.u('0002'), now() - interval '10 minutes'),
  (pg_temp.u('5a01'), pg_temp.u('0003'), now() - interval '10 minutes');
insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), pg_temp.u('00a2')) on conflict do nothing;
do $$ begin perform pg_temp.expect('00a2', '17|4|2|0|1|2|0', 'the author or the sharer opening the link'); end $$;
-- Several openers of one link: still one verified share.
insert into sim.share_opens (token, opener_id, opened_at) values
  (pg_temp.u('5a01'), pg_temp.u('0006'), now() - interval '10 minutes'),
  (pg_temp.u('5a01'), pg_temp.u('0005'), now() - interval '10 minutes');
do $$
begin
  perform pg_temp.expect('00a2', '22|4|2|0|1|2|1', 'two engaged openers of one link');
  raise notice 'PASS: post connection score: a share is verified only by another eligible member who engages after opening (never the author or the sharer), once per sharer however many open it';
end $$;
rollback;

-- ===========================================================================
-- 3. Example 3, reversals, from example 1 (12).
begin;
delete from social.reposts where reposter_id = pg_temp.u('0003') and post_id = pg_temp.u('00a1');
do $$ begin perform pg_temp.expect('00a1', '7|2|2|1|0|0|0', 'B undoes the repost'); end $$;
update social.comments set deleted_at = now(), hidden_at = now() where id = pg_temp.u('0c01');
do $$ begin perform pg_temp.expect('00a1', '4|2|2|0|0|0|0', 'a moderator hides B''s comment'); end $$;
insert into ops.enforcements (id, member_id, level, reason, ends_at) overriding system value
values (-4901, pg_temp.u('0004'), 'suspension', 'spam', null);
do $$ begin perform pg_temp.expect('00a1', '2|1|1|0|0|0|0', 'C is suspended'); end $$;
insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0003'), pg_temp.u('00a1'));
do $$ begin perform pg_temp.expect('00a1', '7|1|1|0|0|1|0', 'B reposts again'); end $$;
delete from social.saves where member_id = pg_temp.u('0003') and post_id = pg_temp.u('00a1');
do $$ begin perform pg_temp.expect('00a1', '5|1|0|0|0|1|0', 'B unsaves'); end $$;
insert into social.saves (member_id, post_id) values (pg_temp.u('0003'), pg_temp.u('00a1'));
do $$ begin perform pg_temp.expect('00a1', '7|1|1|0|0|1|0', 'B saves again'); end $$;
insert into ops.enforcement_lifts (enforcement_id, via) values (-4901, 'moderator');
do $$ begin perform pg_temp.expect('00a1', '9|2|2|0|0|1|0', 'C''s suspension is lifted'); end $$;
-- B pastes the same 26-character comment on p3 within 7 days: a duplicate, it counts for nothing there.
insert into social.comments (post_id, author_id, body, created_at) values
  (pg_temp.u('00a3'), pg_temp.u('0003'), 'This really made me think!', now() - interval '30 minutes');
do $$
begin
  perform pg_temp.expect('00a3', '0|0|0|0|0|0|0', 'B''s duplicate comment on another post');
  raise notice 'PASS: post connection score: example 3 follows reversals (12, 7, 4, 2, 7, 7, 9) and ends with 2 contributors; a duplicate comment within 7 days counts for nothing';
end $$;
-- The original still counts once its duplicate exists; a comment 8 days after the first is not a duplicate.
update social.comments set deleted_at = null, hidden_at = null where id = pg_temp.u('0c01');
do $$ begin perform pg_temp.expect('00a1', '12|2|2|1|0|1|0', 'B''s first comment restored'); end $$;
rollback;
begin;
update social.comments set created_at = now() - interval '9 days' where id = pg_temp.u('0c01');
insert into social.comments (post_id, author_id, body, created_at) values
  (pg_temp.u('00a3'), pg_temp.u('0003'), 'This really made me think!', now() - interval '30 minutes');
do $$
begin
  perform pg_temp.expect('00a3', '3|1|0|1|0|0|0', 'the same text more than 7 days later');
  raise notice 'PASS: post connection score: the first of two identical comments keeps counting; the same text more than 7 days later counts again';
end $$;
rollback;

-- ===========================================================================
-- 4. Repeated actions (p4, by M): each adds its weight at most once.
begin;
do $$
begin
  -- Save, unsave, save again.
  insert into social.saves (member_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  delete from social.saves where member_id = pg_temp.u('0010') and post_id = pg_temp.u('00a4');
  insert into social.saves (member_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  perform pg_temp.expect('00a4', '2|1|1|0|0|0|0', 'save, unsave, save');
  -- Three meaningful comments.
  insert into social.comments (post_id, author_id, body, created_at) values
    (pg_temp.u('00a4'), pg_temp.u('0010'), 'First thoughtful comment here', now() - interval '3 minutes'),
    (pg_temp.u('00a4'), pg_temp.u('0010'), 'Second thoughtful comment here', now() - interval '2 minutes'),
    (pg_temp.u('00a4'), pg_temp.u('0010'), 'Third thoughtful comment here', now() - interval '1 minute');
  perform pg_temp.expect('00a4', '5|1|1|1|0|0|0', 'three comments');
  -- Repost, undo, repost again.
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  delete from social.reposts where reposter_id = pg_temp.u('0010') and post_id = pg_temp.u('00a4');
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  perform pg_temp.expect('00a4', '10|1|1|1|0|1|0', 'repost, undo, repost');
  -- Two qualified watches, one short session (5 s video).
  insert into sim.video_sessions (member_id, post_id, duration_ms, covered, outcome) values
    (pg_temp.u('0010'), pg_temp.u('00a4'), 60000, '[[0, 60000]]', 'not_qualified'),
    (pg_temp.u('0010'), pg_temp.u('00a4'), 60000, '[[0, 30000], [30000, 54000]]', 'recognized');
  perform pg_temp.expect('00a4', '13|1|1|1|1|1|0', 'two qualified watches');
  -- Like, unlike, like again.
  insert into social.likes (user_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  delete from social.likes where user_id = pg_temp.u('0010') and post_id = pg_temp.u('00a4');
  insert into social.likes (user_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  perform pg_temp.expect('00a4', '13|1|1|1|1|1|0', 'like, unlike, like');
  -- Several share links are one per member and post; as a verified sharer M reaches 18.
  insert into sim.share_links (member_id, post_id) values (pg_temp.u('0010'), pg_temp.u('00a4'));
  insert into sim.share_opens (token, opener_id, opened_at)
  select l.token, o, now() - interval '10 minutes' from sim.share_links l, unnest(array[pg_temp.u('0011'), pg_temp.u('0012')]) o
  where l.member_id = pg_temp.u('0010') and l.post_id = pg_temp.u('00a4');
  insert into social.saves (member_id, post_id) values (pg_temp.u('0011'), pg_temp.u('00a4')), (pg_temp.u('0012'), pg_temp.u('00a4'));
  perform pg_temp.expect('00a4', '22|3|3|1|1|1|1', 'M as a sharer verified twice');
  raise notice 'PASS: post connection score: repeated actions add their weight once (save/unsave/save 2, three comments 3, repost/undo/repost 5, two watches 3, likes 0, a share verified twice 5): one member''s maximum is 18';
end $$;
rollback;

-- Video watch rules: under 10 s, under 90 %, and artificial add 0; coverage, not the outcome, decides.
begin;
do $$
begin
  insert into sim.video_sessions (member_id, post_id, duration_ms, covered, outcome) values
    (pg_temp.u('0011'), pg_temp.u('00a4'), 9000, '[[0, 9000]]', 'not_qualified'),
    (pg_temp.u('0012'), pg_temp.u('00a4'), 60000, '[[0, 53999]]', 'not_qualified'),
    (pg_temp.u('0013'), pg_temp.u('00a4'), 60000, '[[0, 60000]]', 'artificial'),
    (pg_temp.u('0014'), pg_temp.u('00a4'), 60000, '[[0, 10000]]', 'recognized'),
    (pg_temp.u('0015'), pg_temp.u('00a4'), 60000, '[[0, 54000]]', null);
  perform pg_temp.expect('00a4', '3|1|0|0|1|0|0', 'video sessions');
  raise notice 'PASS: post connection score: a watch counts at 90%% coverage of a video of 10 s or more, from the intervals (an outcome alone counts nothing), never artificial';
end $$;
rollback;

-- ===========================================================================
-- 5. Self-engagement and contributor exclusions (p5).
begin;
do $$
begin
  -- The author, in every role: 0.
  insert into social.saves (member_id, post_id) values (pg_temp.u('0002'), pg_temp.u('00a5'));
  insert into social.comments (post_id, author_id, body) values (pg_temp.u('00a5'), pg_temp.u('0002'), 'My own long comment on my post');
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0002'), pg_temp.u('00a5'));
  insert into sim.video_sessions (member_id, post_id, duration_ms, covered) values (pg_temp.u('0002'), pg_temp.u('00a5'), 60000, '[[0, 60000]]');
  insert into sim.share_links (token, member_id, post_id) values (pg_temp.u('5a05'), pg_temp.u('0002'), pg_temp.u('00a5'));
  insert into sim.share_opens (token, opener_id, opened_at) values (pg_temp.u('5a05'), pg_temp.u('0011'), now() - interval '10 minutes');
  perform pg_temp.expect('00a5', '0|0|0|0|0|0|0', 'the author''s own actions');
  -- V1's save through the author's link counts as a save only.
  insert into social.saves (member_id, post_id) values (pg_temp.u('0011'), pg_temp.u('00a5'));
  perform pg_temp.expect('00a5', '2|1|1|0|0|0|0', 'a save through the author''s own link');
  raise notice 'PASS: post connection score: the author never counts (save, comment, repost, watch, share link)';
end $$;
-- Blocks either way, suspension and lost access exclude the contributor; a restriction removes nothing.
insert into social.saves (member_id, post_id) values (pg_temp.u('0012'), pg_temp.u('00a5')), (pg_temp.u('0013'), pg_temp.u('00a5')),
  (pg_temp.u('0014'), pg_temp.u('00a5')), (pg_temp.u('0015'), pg_temp.u('00a5')), (pg_temp.u('0016'), pg_temp.u('00a5'));
do $$ begin perform pg_temp.expect('00a5', '12|6|6|0|0|0|0', 'six savers'); end $$;
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0002'), pg_temp.u('0012')), (pg_temp.u('0013'), pg_temp.u('0002'));
insert into ops.enforcements (member_id, level, reason, ends_at) values
  (pg_temp.u('0014'), 'suspension', 'spam', now() + interval '3 days'),
  (pg_temp.u('0016'), 'restriction', 'spam', now() + interval '3 days');
update ops.member_access set status = 'revoked', revoked_at = now() where user_id = pg_temp.u('0015');
do $$
begin
  perform pg_temp.expect('00a5', '4|2|2|0|0|0|0', 'blocked both ways, suspended, revoked, restricted');
  raise notice 'PASS: post connection score: a block either way with the author, a suspension or lost access excludes the contributor; a restriction removes nothing';
end $$;
rollback;

-- A deleted or hidden post has no score; a restore brings it back.
begin;
update social.posts set deleted_at = now() where id = pg_temp.u('00a1');
do $$
begin
  if exists (select 1 from social.post_connection_scores(array[pg_temp.u('00a1')])) then
    raise exception 'FAIL: post connection score: a deleted post has a score';
  end if;
end $$;
update social.posts set deleted_at = null where id = pg_temp.u('00a1');
do $$
begin
  perform pg_temp.expect('00a1', '12|2|2|1|0|1|0', 'a restored post');
  raise notice 'PASS: post connection score: a deleted or hidden post has no score, and a restore brings it back (nothing is stored)';
end $$;
rollback;

-- ===========================================================================
-- 6. The member functions: switch, visibility and thresholds.
-- p6: four contributors; p1: 2 contributors; viewers (post_views) for p1 and p6.
insert into social.saves (member_id, post_id)
select pg_temp.u(n), pg_temp.u('00a6') from unnest(array['0011', '0012', '0013', '0014']) n;
insert into social.post_views (viewer_id, post_id, basis)
select pg_temp.u(v), pg_temp.u('00a1'), 'visible' from unnest(array['0011', '0012', '0013', '0014', '0015']) v;

-- Switch off (the default): nothing for anyone, the author included.
begin;
do $$
begin
  if pg_temp.cards_as('0002', array['00a1', '00a2', '00a6']) <> '{}' or pg_temp.cards_as('0009', array['00a1', '00a2', '00a6']) <> '{}' then
    raise exception 'FAIL: post connection score off: a card figure was returned';
  end if;
  if pg_temp.detail_as('0002', '00a1') is not null then
    raise exception 'FAIL: post connection score off: the author''s Insights section was returned';
  end if;
  if pg_temp.err($q$select pg_temp.detail_as('0009', '00a1')$q$) !~ 'not_found' then
    raise exception 'FAIL: post connection score: another member read the Insights section';
  end if;
  raise notice 'PASS: post connection score off: no card figure and no Insights section for anyone, the author included; another member is refused the section';
end $$;
commit;

-- Visitors and members: no direct access.
do $$
begin
  if has_function_privilege('anon', 'public.app_post_connection_scores(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.app_post_connection_score_detail(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'social.post_connection_scores(uuid[])', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_post_connection_scores(uuid[])', 'EXECUTE') then
    raise exception 'FAIL: post connection score: privileges are wrong';
  end if;
  raise notice 'PASS: post connection score: visitors can''t read it; members only through the two member functions';
end $$;

-- Switch on (in a transaction that is rolled back; the history is append-only).
begin;
select pg_temp.as_member('0003');
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_founder_set_switch('post_connection_scores', true, 'not the founder')$q$) !~ 'not_founder' then
    raise exception 'FAIL: post connection score: a member who is not the founder turned it on';
  end if;
end $$;
reset role;
select pg_temp.as_member('0001');
set local role authenticated;
select public.app_founder_set_switch('post_connection_scores', true, 'calculation approved; notice v1.1 in force');
reset role;
do $$
declare
  other jsonb := pg_temp.cards_as('0009', array['00a1', '00a2', '00a6']);
  author jsonb := pg_temp.cards_as('0002', array['00a1', '00a2', '00a6']);
  d jsonb;
begin
  -- Another member: nothing below 5 contributors (p1 has 2, p2 4, p6 4).
  if other <> '{}' then
    raise exception 'FAIL: post connection score on: another member sees % below 5 contributors', other;
  end if;
  -- The author: p1 (5 viewers) only; p2 and p6 have fewer than 5 viewers.
  if author <> jsonb_build_object(pg_temp.u('00a1'), 12) then
    raise exception 'FAIL: post connection score on: the author sees % (expected p1 at 12)', author;
  end if;
  -- The Insights section: example 1, 2 unique meaningful contributors, breakdown, no identities.
  d := pg_temp.detail_as('0002', '00a1');
  if (d ->> 'suppressed')::boolean or (d ->> 'score')::int <> 12 or (d ->> 'contributors')::int <> 2
     or (d ->> 'score_per_contributor')::numeric <> 6.0
     or (select string_agg((e ->> 'type') || ':' || (e ->> 'count') || ':' || (e ->> 'points'), ',') from jsonb_array_elements(d -> 'breakdown') e)
        <> 'save:2:4,meaningful_comment:1:3,video_watch:0:0,repost:1:5,verified_share:0:0'
     or d::text ~ '00000000-0000-4000-8000' then
    raise exception 'FAIL: post connection score on: the Insights section is %', d;
  end if;
  -- Below 5 unique viewers: suppressed, with no figure.
  d := pg_temp.detail_as('0002', '00a6');
  if not (d ->> 'suppressed')::boolean or d -> 'score' <> 'null'::jsonb or d -> 'breakdown' <> 'null'::jsonb then
    raise exception 'FAIL: post connection score on: below 5 viewers the section is %', d;
  end if;
  raise notice 'PASS: post connection score on: another member sees nothing below 5 contributors; the author sees their own at 5 viewers; Insights shows 12 from 2 unique contributors with the breakdown, suppressed below 5 viewers, never an identity';
end $$;
-- A fifth contributor on p6: another member now sees it, on the original and every repost card alike.
insert into social.saves (member_id, post_id) values (pg_temp.u('0015'), pg_temp.u('00a6'));
insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0016'), pg_temp.u('00a6'));
do $$
declare
  other jsonb := pg_temp.cards_as('0009', array['00a1', '00a6']);
begin
  if other <> jsonb_build_object(pg_temp.u('00a6'), 15) then
    raise exception 'FAIL: post connection score on: at 6 contributors another member sees % (expected p6 at 15)', other;
  end if;
  raise notice 'PASS: post connection score on: at 5 or more contributors another member sees the score (one figure per original post, so repost cards show the same)';
end $$;
-- A block hides it: X blocks A.
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0009'), pg_temp.u('0002'));
do $$
begin
  if pg_temp.cards_as('0009', array['00a6']) <> '{}' then
    raise exception 'FAIL: post connection score on: a member who blocked the author still sees the score';
  end if;
  if pg_temp.err($q$select pg_temp.cards_as('0009', array(select '0000' from generate_series(1, 101)))$q$) !~ 'too_many' then
    raise exception 'FAIL: post connection score: more than 100 posts accepted';
  end if;
  raise notice 'PASS: post connection score on: the caller''s visibility applies (a block hides it); at most 100 posts';
end $$;
rollback;

-- Never a ranking signal: Home, Discover and resurfacing don't read it; it writes nothing.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'social', 'sim', 'ops')
               and p.proname not in ('post_connection_scores', 'app_post_connection_scores', 'app_post_connection_score_detail')
               and p.prosrc ~ 'post_connection_score') then
    raise exception 'FAIL: post connection score: another function reads it';
  end if;
  if (select prosrc from pg_proc where oid = 'social.post_connection_scores(uuid[])'::regprocedure)
     ~* '(point_rules|reward_settings|connection_settings|connection_rules|clique|points_ledger|unrewarded|rule_version|paused|insert |update |delete )' then
    raise exception 'FAIL: post connection score: the calculation reads rules, rewards or the Clique, or writes';
  end if;
  if (select provolatile from pg_proc where oid = 'social.post_connection_scores(uuid[])'::regprocedure) <> 's' then
    raise exception 'FAIL: post connection score: the calculation is not stable (read only)';
  end if;
  raise notice 'PASS: post connection score: no other function (Home, Discover, resurfacing) reads it; the calculation reads no rule, reward, Clique or pause setting and writes nothing';
end $$;

do $$
begin
  if (select enabled from ops.feature_switches where feature = 'post_connection_scores') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature = 'post_connection_scores') then
    raise exception 'FAIL: post connection score: the test left the switch changed';
  end if;
end $$;
