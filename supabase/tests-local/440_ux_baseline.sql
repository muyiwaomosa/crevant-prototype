-- TEST ONLY (throwaway databases). SP-UX-001 baseline, work package M
-- (20261231400000): member milestones (UX-01, UX-03), the Shared list (UX-04),
-- progressive Discovery (UX-11) and aggregate post insights (UX-06).
--
-- Milestones:
--   N  = ...0ae0440a0010 signed in, membership, no username yet (before setup)
--   BO = ...0ae0440b0001 onboarded before the migration (backfilled as welcomed)
--   BM = ...0ae0440b0002 mid-setup before the migration (not backfilled)
-- Insights (A's posts P, P2 and the old post PO):
--   A  = ...0ae0440a0001 the author
--   V1 = ...0002 follower and in A's Clique when viewing; comments
--   V2 = ...0003 follower when viewing, unfollowed since; passive
--   V3 = ...0004 not a follower when viewing (followed and joined the Clique later); saves
--   V4 = ...0005 opened the post only (followed later); a deleted comment; passive
--   V5 = ...0006 no view logged; shares with followers; follower, Clique ended before
--   V6 = ...0007 views; shares outside Splitpost
--   V7 = ...0008 views; completes the video
--   V8 = ...0012 views; a video session that didn't qualify; passive
--   X  = ...0009 another member (refused; views only the old post PO; creator of Q)
-- Shared list: V1 shares P, Q (by X) and D (deleted).
-- Discovery (prefix ...0ae0441a): DV the viewer, interested in Food.
--
-- Share resurfacing on Home (UX-04) is not in 20261231400000: it needs a
-- redefinition of app_feed_items_page, which the held 20261225000000 replaces,
-- so it is not tested here.
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ae0440a' || n)::uuid, 'uxb-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0012']) n;
reset role;
update public.profiles p set username = 'uxb_' || v.n, display_name = 'Uxb ' || v.n
from (values ('0001'), ('0002'), ('0003'), ('0004'), ('0005'), ('0006'), ('0007'), ('0008'), ('0009'), ('0012')) v(n)
where p.id = ('00000000-0000-4000-8000-0ae0440a' || v.n)::uuid;
select ops.grant_member_access(('00000000-0000-4000-8000-0ae0440a' || n)::uuid, 'fan', 'uxb-test')
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0012']) n;
select ops.grant_member_access(('00000000-0000-4000-8000-0ae0440b' || n)::uuid, 'fan', 'uxb-test') from unnest(array['0001', '0002']) n;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ae0440a' || n)::uuid $$;
create function pg_temp.d(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ae0441a' || n)::uuid $$;
grant execute on function pg_temp.u(text), pg_temp.d(text) to authenticated, anon;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon;
create function pg_temp.as_member(n uuid) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', n, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(uuid) to authenticated;

-- ===========================================================================
-- 1. Member milestones (UX-01, UX-03)

do $$
begin
  if (select welcome_completed_at from social.member_milestones where user_id = '00000000-0000-4000-8000-0ae0440b0001') is distinct from '2026-11-20 10:00:00+00'::timestamptz
     or (select tour_completed_at is not null or tour_dismissed_at is not null from social.member_milestones where user_id = '00000000-0000-4000-8000-0ae0440b0001')
     or exists (select 1 from social.member_milestones where user_id = '00000000-0000-4000-8000-0ae0440b0002') then
    raise exception 'FAIL: milestones backfill: onboarded members must be welcomed (at onboarded_at), mid-setup members not';
  end if;
  raise notice 'PASS: milestones: every member onboarded before the migration is recorded as welcomed (existing members never see the welcome again); a member still in setup is not';
end $$;

-- The welcome before setup: N has membership and no username yet.
begin;
select pg_temp.as_member(pg_temp.u('0010'));
set local role authenticated;
do $$
declare
  m jsonb;
  first_at timestamptz;
begin
  if pg_temp.err('select public.app_feed(null, 10)') !~ 'profile_incomplete' then
    raise exception 'FAIL: setup: N should still be before setup';
  end if;
  m := public.app_my_milestones();
  if m <> '{"welcome_completed_at": null, "tour_completed_at": null, "tour_dismissed_at": null}'::jsonb then
    raise exception 'FAIL: milestones: a new member starts with nothing recorded: %', m;
  end if;
  m := public.app_mark_milestone('welcome_completed');
  if (m ->> 'welcome_completed_at') is null or (m ->> 'tour_completed_at') is not null or (m ->> 'tour_dismissed_at') is not null then
    raise exception 'FAIL: milestones: marking the welcome before setup did not record it alone: %', m;
  end if;
  if pg_temp.err($q$select public.app_mark_milestone('tour_started')$q$) !~ 'invalid_request'
     or pg_temp.err($q$select public.app_mark_milestone(null)$q$) !~ 'invalid_request'
     or pg_temp.err($q$select public.app_mark_milestone('')$q$) !~ 'invalid_request' then
    raise exception 'FAIL: milestones: an invalid kind was not refused with invalid_request';
  end if;
  if pg_temp.err('select count(*) from social.member_milestones') !~ 'permission denied' then
    raise exception 'FAIL: milestones: the table is readable directly';
  end if;
end $$;
commit;
create temp table uxb_first as select welcome_completed_at as at from social.member_milestones where user_id = pg_temp.u('0010');
grant select on uxb_first to authenticated;
-- Later, on another device, and after a replay: the record stays the first one.
begin;
select pg_temp.as_member(pg_temp.u('0010'));
set local role authenticated;
do $$
declare
  m jsonb;
begin
  m := public.app_mark_milestone('welcome_completed');
  m := public.app_mark_milestone('tour_dismissed');
  m := public.app_mark_milestone('tour_dismissed');
  m := public.app_mark_milestone('tour_completed');
  if (m ->> 'tour_dismissed_at') is null or (m ->> 'tour_completed_at') is null then
    raise exception 'FAIL: milestones: tour dismissal and completion not both recorded: %', m;
  end if;
end $$;
commit;
do $$
begin
  if (select welcome_completed_at from social.member_milestones where user_id = pg_temp.u('0010')) is distinct from (select at from uxb_first) then
    raise exception 'FAIL: milestones: marking again moved the welcome time';
  end if;
  if (select count(*) from social.member_milestones where user_id = pg_temp.u('0010')) <> 1 then
    raise exception 'FAIL: milestones: more than one record for a member';
  end if;
end $$;
-- Shown once per account: once N finishes setup (a complete profile), the same record answers.
update public.profiles set username = 'uxb_0010', display_name = 'Uxb 0010' where id = pg_temp.u('0010');
begin;
select pg_temp.as_member(pg_temp.u('0010'));
set local role authenticated;
do $$
begin
  if (public.app_my_milestones() ->> 'welcome_completed_at')::timestamptz is distinct from (select at from uxb_first) then
    raise exception 'FAIL: milestones: the record is not the same after setup';
  end if;
  raise notice 'PASS: milestones: before setup (incomplete profile) the welcome is recorded once, the first time only; replays and later marks never move it; tour completion and dismissal are recorded separately; invalid kinds refuse (invalid_request); the table is private';
end $$;
commit;

-- Identity: not signed in, no membership, and required documents not yet accepted.
do $$
begin
  if pg_temp.err('select public.app_my_milestones()') !~ 'not_signed_in' then
    raise exception 'FAIL: milestones: not refused without a signed-in member';
  end if;
end $$;
do $$
begin
  if has_function_privilege('anon', 'public.app_my_milestones()', 'EXECUTE') or has_function_privilege('anon', 'public.app_mark_milestone(text)', 'EXECUTE') then
    raise exception 'FAIL: milestones: visitors can call the functions';
  end if;
end $$;
select ops.revoke_member_access(pg_temp.u('0012'), 'uxb-test');
begin;
select pg_temp.as_member(pg_temp.u('0012'));
set local role authenticated;
do $$
begin
  if pg_temp.err('select public.app_my_milestones()') !~ 'no_pilot_access' or pg_temp.err($q$select public.app_mark_milestone('welcome_completed')$q$) !~ 'no_pilot_access' then
    raise exception 'FAIL: milestones: not refused without membership';
  end if;
end $$;
commit;
select ops.grant_member_access(pg_temp.u('0012'), 'fan', 'uxb-test');
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.1-interim', 'uxb test: documents required');
begin;
select pg_temp.as_member(pg_temp.u('0010'));
set local role authenticated;
do $$
begin
  if pg_temp.err('select public.app_my_milestones()') !~ 'policies_not_accepted'
     or pg_temp.err($q$select public.app_mark_milestone('tour_completed')$q$) !~ 'policies_not_accepted' then
    raise exception 'FAIL: milestones: not refused while a required document is outstanding';
  end if;
end $$;
commit;
select ops.set_policy_requirements('founder', null, null, null, null, 'uxb test: none required');
do $$
begin
  raise notice 'PASS: milestones: refused when not signed in (not_signed_in), without membership (no_pilot_access) and while a required document version is outstanding (policies_not_accepted, not exempt); never callable by visitors';
end $$;

-- ===========================================================================
-- 2. Aggregate post insights (UX-06)

insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('aa01'), pg_temp.u('0001'), 'Uxb post with insights', 'food', now() - interval '2 days'),
  (pg_temp.u('aa02'), pg_temp.u('0001'), 'Uxb second post', 'food', now() - interval '1 day'),
  (pg_temp.u('aa03'), pg_temp.u('0001'), 'Uxb old post', 'food', now() - interval '40 days'),
  (pg_temp.u('aa09'), pg_temp.u('0009'), 'Uxb post by X', 'food', now() - interval '3 days'),
  (pg_temp.u('aa0d'), pg_temp.u('0009'), 'Uxb post deleted later', 'food', now() - interval '3 days');

-- Follow and Clique history (status at view time differs from status now).
insert into social.follow_events (follower_id, creator_id, action, occurred_at) values
  (pg_temp.u('0002'), pg_temp.u('0001'), 'followed', now() - interval '10 days'),
  (pg_temp.u('0003'), pg_temp.u('0001'), 'followed', now() - interval '10 days'),
  (pg_temp.u('0003'), pg_temp.u('0001'), 'unfollowed', now() - interval '12 hours'),
  (pg_temp.u('0004'), pg_temp.u('0001'), 'followed', now() - interval '12 hours'),
  (pg_temp.u('0005'), pg_temp.u('0001'), 'followed', now() - interval '6 hours'),
  (pg_temp.u('0006'), pg_temp.u('0001'), 'followed', now() - interval '20 days');
insert into social.follows (follower_id, creator_id, followed_at) values
  (pg_temp.u('0002'), pg_temp.u('0001'), now() - interval '10 days'),
  (pg_temp.u('0004'), pg_temp.u('0001'), now() - interval '12 hours'),
  (pg_temp.u('0005'), pg_temp.u('0001'), now() - interval '6 hours'),
  (pg_temp.u('0006'), pg_temp.u('0001'), now() - interval '20 days');
insert into social.clique_members (fan_id, creator_id, added_at) values
  (pg_temp.u('0002'), pg_temp.u('0001'), now() - interval '9 days'),
  (pg_temp.u('0004'), pg_temp.u('0001'), now() - interval '6 hours');
insert into social.clique_members (fan_id, creator_id, added_at, removed_at, removal_reason) values
  (pg_temp.u('0006'), pg_temp.u('0001'), now() - interval '19 days', now() - interval '15 days', 'removed');

-- Views, opens and engagement with P.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values
  (pg_temp.u('0001'), pg_temp.u('aa01'), now() - interval '1 day', 'visible'),   -- the author: never counted
  (pg_temp.u('0002'), pg_temp.u('aa01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0003'), pg_temp.u('aa01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0004'), pg_temp.u('aa01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0007'), pg_temp.u('aa01'), now() - interval '1 day', 'visible'),
  (pg_temp.u('0008'), pg_temp.u('aa01'), now() - interval '1 day', 'played'),
  (pg_temp.u('0012'), pg_temp.u('aa01'), now() - interval '1 day', 'played'),
  (pg_temp.u('0009'), pg_temp.u('aa03'), now() - interval '39 days', 'visible');
insert into social.post_opens (viewer_id, post_id, opened_at) values
  (pg_temp.u('0002'), pg_temp.u('aa01'), now() - interval '20 hours'),
  (pg_temp.u('0005'), pg_temp.u('aa01'), now() - interval '1 day');
insert into social.comments (post_id, author_id, body, created_at) values
  (pg_temp.u('aa01'), pg_temp.u('0002'), 'Uxb a comment that stays', now() - interval '20 hours'),
  (pg_temp.u('aa01'), pg_temp.u('0001'), 'Uxb the author answering', now() - interval '19 hours');
insert into social.comments (post_id, author_id, body, created_at, deleted_at) values
  (pg_temp.u('aa01'), pg_temp.u('0005'), 'Uxb a comment deleted', now() - interval '20 hours', now() - interval '19 hours'),
  (pg_temp.u('aa01'), pg_temp.u('0012'), 'Uxb another deleted', now() - interval '20 hours', now() - interval '19 hours');
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.u('0004'), pg_temp.u('aa01'), now() - interval '20 hours');
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0006'), pg_temp.u('aa01'), now() - interval '1 day');
insert into social.shares (member_id, post_id, channel, created_at) values (pg_temp.u('0007'), pg_temp.u('aa01'), 'copy_link', now() - interval '20 hours');
insert into sim.video_sessions (member_id, post_id, duration_ms, started_at, outcome, finished_at) values
  (pg_temp.u('0008'), pg_temp.u('aa01'), 30000, now() - interval '1 day', 'recognized', now() - interval '1 day'),
  (pg_temp.u('0012'), pg_temp.u('aa01'), 30000, now() - interval '1 day', 'not_qualified', now() - interval '1 day');
-- P2: four viewers (suppressed).
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values
  (pg_temp.u('0002'), pg_temp.u('aa02'), now() - interval '6 hours', 'visible'),
  (pg_temp.u('0003'), pg_temp.u('aa02'), now() - interval '6 hours', 'visible'),
  (pg_temp.u('0004'), pg_temp.u('aa02'), now() - interval '6 hours', 'visible'),
  (pg_temp.u('0005'), pg_temp.u('aa02'), now() - interval '6 hours', 'visible');

-- What the author sees, as the author.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
create temp table uxb_insights on commit drop as
  select public.app_post_insights(pg_temp.u('aa01')) as p,
         public.app_post_insights(pg_temp.u('aa02')) as p2,
         public.app_my_audience_summary(30) as s30,
         public.app_my_audience_summary(90) as s90;
do $$
declare
  r record;
  expected jsonb := '{"suppressed": false, "threshold": 5, "unique_viewers": 8, "engaged_viewers": 5, "passive_viewers": 3,
                      "engagement_rate": 0.6250, "follower_viewers": 3, "non_follower_viewers": 5, "clique_viewers": 1, "general_viewers": 7}';
begin
  select * into r from uxb_insights;
  if r.p <> expected then
    raise exception 'FAIL: insights: the known fixture gives % (expected %)', r.p, expected;
  end if;
  if r.p2 <> '{"suppressed": true, "threshold": 5, "unique_viewers": null, "engaged_viewers": null, "passive_viewers": null, "engagement_rate": null,
               "follower_viewers": null, "non_follower_viewers": null, "clique_viewers": null, "general_viewers": null}'::jsonb then
    raise exception 'FAIL: insights: four viewers must suppress every figure: %', r.p2;
  end if;
  -- Across the window: each member once (status at their first view); the 40-day-old post is outside 30 days.
  if r.s30 <> expected || '{"days": 30, "posts": 2}'::jsonb then
    raise exception 'FAIL: insights: 30-day audience summary %', r.s30;
  end if;
  if (r.s90 ->> 'unique_viewers')::int <> 9 or (r.s90 ->> 'posts')::int <> 3 or (r.s90 ->> 'non_follower_viewers')::int <> 6 then
    raise exception 'FAIL: insights: 90-day audience summary %', r.s90;
  end if;
  -- No member id anywhere in any answer.
  if (r.p::text || r.p2::text || r.s30::text || r.s90::text) ~* '[0-9a-f]{8}-[0-9a-f]{4}-' then
    raise exception 'FAIL: insights: a member id appears in a response';
  end if;
  raise notice 'PASS: insights: exact figures on the fixture (8 unique incl. an engager with no logged view, 5 engaged by comment, save, share with followers, share outside and completed video; deleted comments and an unqualified video are passive; 3 passive; rate 0.625); the author''s own view and comment never count';
  raise notice 'PASS: insights: follower (3 of 8) and Clique (1 of 8) splits use status at view time (now 4 followers and 2 in the Clique); passive is never negative';
  raise notice 'PASS: insights: below 5 unique viewers every figure is suppressed; the audience summary counts each member once across the window; no member id in any response';
end $$;
commit;
-- The fifth viewer: figures appear (exactly at the threshold), and engagement is per post.
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('0006'), pg_temp.u('aa02'), now() - interval '5 hours', 'visible');
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
declare
  p jsonb := public.app_post_insights(pg_temp.u('aa02'));
begin
  if p ->> 'suppressed' <> 'false' or (p ->> 'unique_viewers')::int <> 5 or (p ->> 'engaged_viewers')::int <> 0
     or (p ->> 'passive_viewers')::int <> 5 or (p ->> 'engagement_rate')::numeric <> 0 then
    raise exception 'FAIL: insights: five viewers %', p;
  end if;
  -- A deleted post has no insights.
  if pg_temp.err($q$select public.app_post_insights('00000000-0000-4000-8000-0ae0440aaa0d')$q$) !~ 'not_found'
     or pg_temp.err($q$select public.app_post_insights('00000000-0000-4000-8000-0ae0440affff')$q$) !~ 'not_found'
     or pg_temp.err($q$select public.app_post_insights(null)$q$) !~ 'not_found' then
    raise exception 'FAIL: insights: another member''s or a missing post was not refused';
  end if;
end $$;
commit;
-- Anyone but the author is refused, follower or not.
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_post_insights('00000000-0000-4000-8000-0ae0440aaa01')$q$) !~ 'not_found' then
    raise exception 'FAIL: insights: a follower read the author''s insights';
  end if;
  if (public.app_my_audience_summary(30) ->> 'suppressed') <> 'true' or (public.app_my_audience_summary(30) ->> 'posts')::int <> 0 then
    raise exception 'FAIL: insights: the summary is not the caller''s own: %', public.app_my_audience_summary(30);
  end if;
  raise notice 'PASS: insights: exactly 5 viewers shows figures; engagement is counted per post; non-authors, missing and deleted posts are refused (not_found); the summary only ever covers the caller''s own posts';
end $$;
commit;

-- ===========================================================================
-- 3. The Shared list (UX-04)

update social.posts set deleted_at = now() where id = pg_temp.u('aa0d');
insert into social.reposts (reposter_id, post_id, created_at) values
  (pg_temp.u('0002'), pg_temp.u('aa01'), now() - interval '3 hours'),
  (pg_temp.u('0002'), pg_temp.u('aa09'), now() - interval '2 hours'),
  (pg_temp.u('0002'), pg_temp.u('aa0d'), now() - interval '1 hour');
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
declare
  got text;
  page1 record;
begin
  select string_agg(s.body || '@' || s.author_id::text, ' | ' order by s.shared_at desc) into got
  from public.app_member_shares_page(pg_temp.u('0002'), null, 20) s;
  if got is distinct from 'Uxb post by X@' || pg_temp.u('0009') || ' | Uxb post with insights@' || pg_temp.u('0001') then
    raise exception 'FAIL: shared list: % (expected newest first, each attributed to its creator, no deleted post)', got;
  end if;
  -- Counts and comments are the original post's.
  if (select s.comment_count from public.app_member_shares_page(pg_temp.u('0002'), null, 20) s where s.id = pg_temp.u('aa01')) <> 2 then
    raise exception 'FAIL: shared list: the card does not carry the original post''s comments';
  end if;
  -- Paging on the share time.
  select * into page1 from public.app_member_shares_page(pg_temp.u('0002'), null, 1) s;
  if page1.id <> pg_temp.u('aa09')
     or (select string_agg(s.id::text, ',') from public.app_member_shares_page(pg_temp.u('0002'), page1.shared_at, 1) s) <> pg_temp.u('aa01')::text then
    raise exception 'FAIL: shared list: paging';
  end if;
end $$;
commit;
-- Only the member: anyone else, and a missing member, are refused.
begin;
select pg_temp.as_member(pg_temp.u('0001'));
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select count(*) from public.app_member_shares_page('00000000-0000-4000-8000-0ae0440a0002', null, 20)$q$) !~ 'not_found'
     or pg_temp.err($q$select count(*) from public.app_member_shares_page(null, null, 20)$q$) !~ 'not_found' then
    raise exception 'FAIL: shared list: another member''s list was not refused';
  end if;
end $$;
commit;
-- Blocks apply; undoing a share removes it.
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0002'), pg_temp.u('0009'));
begin;
select pg_temp.as_member(pg_temp.u('0002'));
set local role authenticated;
do $$
begin
  if exists (select 1 from public.app_member_shares_page(pg_temp.u('0002'), null, 20) s where s.author_id = pg_temp.u('0009')) then
    raise exception 'FAIL: shared list: a blocked creator''s post is listed';
  end if;
  perform public.app_unrepost(pg_temp.u('aa01'));
  if exists (select 1 from public.app_member_shares_page(pg_temp.u('0002'), null, 20)) then
    raise exception 'FAIL: shared list: undoing a share did not remove it';
  end if;
  raise notice 'PASS: shared list: the member''s shares newest first, the original post attributed to its creator with its own counts; deleted posts and blocked creators left out; paged on the share time; undo removes it; anyone else is refused (not_found)';
end $$;
commit;
delete from social.blocks where blocker_id = pg_temp.u('0002');

-- ===========================================================================
-- 4. Progressive Discovery (UX-11)
--
--   DV  = 0001 the viewer, interested in Food (one own Food post)
--   C1  = 0002 three Food posts (only the newest two can show)
--   C2  = 0003 one Food post, one Gaming post
--   C3  = 0004 one Travel post
--   C4  = 0005 a hidden Food post, a Food post 40 days old, a recent post with no topic
--   C5  = 0006 muted by DV: a Food post
--   C6  = 0007 blocked by DV: a Food post
--   C7  = 0008 suspended: a Food post
--   C8  = 0009 followed by DV: a Food post
--   C9..C11 = 0010..0012 one Food post each (added later)
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.d(n), 'uxd-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012', '0013']) n;
reset role;
update public.profiles p set username = 'uxd_' || right(p.id::text, 4), display_name = 'Uxd ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-0ae0441a%';
select ops.grant_member_access(pg_temp.d(n), 'fan', 'uxd-test')
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012', '0013']) n;
insert into social.member_topics (user_id, topic) values (pg_temp.d('0001'), 'food');
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.d('a001'), pg_temp.d('0001'), 'Uxd own food post', 'food', now() - interval '1 hour'),
  (pg_temp.d('a021'), pg_temp.d('0002'), 'Uxd C1 food newest', 'food', now() - interval '2 hours'),
  (pg_temp.d('a022'), pg_temp.d('0002'), 'Uxd C1 food second', 'food', now() - interval '3 hours'),
  (pg_temp.d('a023'), pg_temp.d('0002'), 'Uxd C1 food third', 'food', now() - interval '4 hours'),
  (pg_temp.d('a031'), pg_temp.d('0003'), 'Uxd C2 food', 'food', now() - interval '2 hours'),
  (pg_temp.d('a032'), pg_temp.d('0003'), 'Uxd C2 gaming', 'gaming', now() - interval '1 hour'),
  (pg_temp.d('a041'), pg_temp.d('0004'), 'Uxd C3 travel', 'travel', now() - interval '5 hours'),
  (pg_temp.d('a051'), pg_temp.d('0005'), 'Uxd C4 hidden food', 'food', now() - interval '2 hours'),
  (pg_temp.d('a052'), pg_temp.d('0005'), 'Uxd C4 old food', 'food', now() - interval '40 days'),
  (pg_temp.d('a053'), pg_temp.d('0005'), 'Uxd C4 no topic', null, now() - interval '2 hours'),
  (pg_temp.d('a061'), pg_temp.d('0006'), 'Uxd C5 muted food', 'food', now() - interval '2 hours'),
  (pg_temp.d('a071'), pg_temp.d('0007'), 'Uxd C6 blocked food', 'food', now() - interval '2 hours'),
  (pg_temp.d('a081'), pg_temp.d('0008'), 'Uxd C7 suspended food', 'food', now() - interval '2 hours'),
  (pg_temp.d('a091'), pg_temp.d('0009'), 'Uxd C8 followed food', 'food', now() - interval '2 hours');
update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.d('a051');
insert into social.mutes (member_id, creator_id) values (pg_temp.d('0001'), pg_temp.d('0006'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.d('0001'), pg_temp.d('0007'));
insert into ops.enforcements (member_id, level, reason, ends_at) values (pg_temp.d('0008'), 'suspension', 'spam', now() + interval '7 days');
insert into social.follows (follower_id, creator_id) values (pg_temp.d('0001'), pg_temp.d('0009'));

-- Inside each check, DV also follows every member outside this fixture, so
-- other tests' posts never enter For you (rolled back after each check).
create function pg_temp.isolate(p_keep uuid[]) returns void language sql as $$
  insert into social.follows (follower_id, creator_id)
  select pg_temp.d('0001'), m.id from social.visible_members m
  where m.id <> pg_temp.d('0001') and m.id <> all (p_keep)
  on conflict do nothing;
$$;
create function pg_temp.fixture() returns uuid[] language sql as $$
  select array_agg(pg_temp.d(n)) from unnest(array['0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010', '0011', '0012', '0013']) n;
$$;
create function pg_temp.feed(p_topic text default null) returns text language sql stable as $$
  select coalesce(string_agg(f.tier || ':' || f.body, ' | ' order by f.n), '')
  from (select x.*, row_number() over () as n from public.app_discover_feed(p_topic, 50) x) f;
$$;
grant execute on function pg_temp.feed(text) to authenticated;

begin;
select pg_temp.isolate(pg_temp.fixture());
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
declare
  got text := pg_temp.feed();
  r record;
begin
  -- Tier 1 (3 posts, fewer than 6), then tier 2, labelled; a creator's third post never shows. Since D7
  -- (20270118100000) a recent post with no topic is eligible: outside the member's interests, so tier 2.
  if got !~ '^1:[^|]+ \| 1:[^|]+ \| 1:[^|]+ \| 2:[^|]+ \| 2:[^|]+ \| 2:[^|]+$'
     or got !~ 'Uxd C1 food newest' or got !~ 'Uxd C1 food second' or got !~ '1:Uxd C2 food' or got !~ '2:Uxd C2 gaming' or got !~ '2:Uxd C3 travel'
     or got !~ '2:Uxd C4 no topic'
     or got ~ 'third|own|hidden|old food|muted|blocked|suspended|followed' then
    raise exception 'FAIL: discovery: tiers %', got;
  end if;
  -- Within tier 1, every creator's newest before anyone's second.
  if position('Uxd C1 food second' in got) < position('Uxd C2 food' in got) then
    raise exception 'FAIL: discovery: round one before round two: %', got;
  end if;
  for r in select f.tier, f.reason, f.topic_label from public.app_discover_feed(null, 50) f loop
    if (r.tier = 1 and r.reason <> 'Because you''re interested in ' || r.topic_label)
       or (r.tier = 2 and r.reason is distinct from 'New on Splitpost, outside your interests' || coalesce(': ' || r.topic_label, '')) then
      raise exception 'FAIL: discovery: reason % for tier %', r.reason, r.tier;
    end if;
  end loop;
  if public.app_discover_empty_reason() is not null then
    raise exception 'FAIL: discovery: a reason with tier 1 posts: %', public.app_discover_empty_reason();
  end if;
  -- A chosen topic: only that topic, tier 1, no tier 2.
  if pg_temp.feed('travel') <> '1:Uxd C3 travel' then
    raise exception 'FAIL: discovery: chosen topic %', pg_temp.feed('travel');
  end if;
  if pg_temp.err($q$select count(*) from public.app_discover_feed('not_a_topic', 10)$q$) !~ 'unknown_topic' then
    raise exception 'FAIL: discovery: an unknown topic was not refused';
  end if;
  raise notice 'PASS: discovery: a member with interests sees tier 1 (in their interests) then, with fewer than 6, tier 2 (outside their interests), each labelled; at most two per creator, newest first round; a chosen topic shows only that topic';
  raise notice 'PASS: discovery: own, followed, muted, blocked, suspended, hidden and older than 30 days posts never appear; an untopiced recent post appears outside the member''s interests (D7)';
end $$;
-- Ordering never reads engagement: many likes and comments on the last tier 1 post change nothing.
create temp table uxd_before on commit drop as select pg_temp.feed() as f;
reset role;
insert into social.likes (user_id, post_id)
select pg_temp.d(n), pg_temp.d('a031') from unnest(array['0002', '0004', '0005', '0010', '0011']) n;
insert into social.comments (post_id, author_id, body)
select pg_temp.d('a031'), pg_temp.d(n), 'Uxd engagement ' || n from unnest(array['0002', '0004', '0005']) n;
set local role authenticated;
do $$
begin
  if pg_temp.feed() <> (select f from uxd_before) then
    raise exception 'FAIL: discovery: engagement changed the order: % then %', (select f from uxd_before), pg_temp.feed();
  end if;
  raise notice 'PASS: discovery: ordering never reads engagement (likes and comments change nothing)';
end $$;
rollback;

-- Six tier 1 posts: no tier 2.
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.d('a101'), pg_temp.d('0010'), 'Uxd C9 food', 'food', now() - interval '6 hours'),
  (pg_temp.d('a111'), pg_temp.d('0011'), 'Uxd C10 food', 'food', now() - interval '6 hours'),
  (pg_temp.d('a121'), pg_temp.d('0012'), 'Uxd C11 food', 'food', now() - interval '6 hours');
begin;
select pg_temp.isolate(pg_temp.fixture());
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if (select count(*) from public.app_discover_feed(null, 50) f where f.tier = 1) <> 6
     or exists (select 1 from public.app_discover_feed(null, 50) f where f.tier = 2) then
    raise exception 'FAIL: discovery: with 6 tier 1 posts tier 2 was added: %', pg_temp.feed();
  end if;
  raise notice 'PASS: discovery: tier 2 is added only while tier 1 has fewer than 6 posts';
end $$;
rollback;

-- Interests that match nothing recent: outside_interests_only.
begin;
select pg_temp.isolate(pg_temp.fixture());
delete from social.member_topics where user_id = pg_temp.d('0001');
insert into social.member_topics (user_id, topic) values (pg_temp.d('0001'), 'music');
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if exists (select 1 from public.app_discover_feed(null, 50) f where f.tier = 1)
     or not exists (select 1 from public.app_discover_feed(null, 50) f where f.tier = 2)
     or public.app_discover_empty_reason() is distinct from 'outside_interests_only' then
    raise exception 'FAIL: discovery: outside interests only: % / %', pg_temp.feed(), public.app_discover_empty_reason();
  end if;
end $$;
rollback;
-- No interests: everything is tier 1, as in For you today, the untopiced post included (D7).
begin;
select pg_temp.isolate(pg_temp.fixture());
delete from social.member_topics where user_id = pg_temp.d('0001');
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if exists (select 1 from public.app_discover_feed(null, 50) f where f.tier <> 1) or (select count(*) from public.app_discover_feed(null, 50)) <> 9
     or not exists (select 1 from public.app_discover_feed(null, 50) f
                    where f.body = 'Uxd C4 no topic' and f.topic is null and f.topic_label is null
                      and f.reason = 'New on Splitpost. Choose interests to tailor this')
     or public.app_discover_empty_reason() is not null then
    raise exception 'FAIL: discovery: no interests: % / %', pg_temp.feed(), public.app_discover_empty_reason();
  end if;
end $$;
rollback;
-- Following everyone: follows_everyone, and For you is empty.
begin;
select pg_temp.isolate('{}');
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if exists (select 1 from public.app_discover_feed(null, 50)) or public.app_discover_empty_reason() is distinct from 'follows_everyone' then
    raise exception 'FAIL: discovery: follows everyone: % / %', pg_temp.feed(), public.app_discover_empty_reason();
  end if;
end $$;
rollback;
-- Nobody unfollowed has posted in 30 days (C12 = 0013 has no posts; C4's are hidden, old or untopiced, so leave C4 out too).
begin;
select pg_temp.isolate(array[pg_temp.d('0013')]);
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if exists (select 1 from public.app_discover_feed(null, 50)) or public.app_discover_empty_reason() is distinct from 'no_recent_posts' then
    raise exception 'FAIL: discovery: no recent posts: % / %', pg_temp.feed(), public.app_discover_empty_reason();
  end if;
end $$;
rollback;
-- Only an untopiced recent post (C4): before D7 For you was empty (no_topics); since D7 (20270118100000) the post is
-- shown, outside the member's interests, and the reason says so truthfully.
begin;
select pg_temp.isolate(array[pg_temp.d('0005')]);
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if pg_temp.feed() <> '2:Uxd C4 no topic' or public.app_discover_empty_reason() is distinct from 'outside_interests_only' then
    raise exception 'FAIL: discovery: only an untopiced post: % / %', pg_temp.feed(), public.app_discover_empty_reason();
  end if;
  raise notice 'PASS: discovery: empty reasons from real counts: follows_everyone, no_recent_posts, outside_interests_only (tier 2 only, an untopiced post included); never no_topics since D7; null when tier 1 has posts or the member has no interests';
end $$;
rollback;

-- Tier 3 is the existing people discovery (app_discover_people, unchanged): it marks the creators the member follows, so the app lists the others.
begin;
select pg_temp.isolate(pg_temp.fixture());
select pg_temp.as_member(pg_temp.d('0001'));
set local role authenticated;
do $$
begin
  if not exists (select 1 from public.app_discover_people('uxd_', null, 50) p where p.id = pg_temp.d('0013') and not p.followed_by_me)
     or not exists (select 1 from public.app_discover_people('uxd_', null, 50) p where p.id = pg_temp.d('0009') and p.followed_by_me) then
    raise exception 'FAIL: discovery: people discovery does not mark which creators the member follows';
  end if;
  raise notice 'PASS: discovery: tier 3 (people) is app_discover_people, which tells creators the member doesn''t follow from those they do';
end $$;
rollback;

-- ===========================================================================
-- 5. Share resurfacing on Home (UX-04)
--
--   V  = ...0ae0442a0001 the viewer; follows C, F1, F2, F3, M and B
--   C  = 0002 a creator V follows      F1, F2, F3 = 0003..0005 followed sharers
--   U  = 0006 an unfollowed sharer     M  = 0007 followed, muted by V
--   B  = 0008 followed, blocks V       X  = 0009 a creator V blocks
--   Y  = 0010 a creator V doesn't follow
create function pg_temp.r(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ae0442a' || n)::uuid $$;
grant execute on function pg_temp.r(text) to authenticated;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.r(n), 'uxr-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010']) n;
reset role;
update public.profiles p set username = 'uxr_' || right(p.id::text, 4), display_name = 'Uxr ' || right(p.id::text, 4)
where p.id::text like '00000000-0000-4000-8000-0ae0442a%';
select ops.grant_member_access(pg_temp.r(n), 'fan', 'uxr-test')
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010']) n;
insert into social.follows (follower_id, creator_id)
select pg_temp.r('0001'), pg_temp.r(n) from unnest(array['0002', '0003', '0004', '0005', '0007', '0008']) n;
insert into social.mutes (member_id, creator_id) values (pg_temp.r('0001'), pg_temp.r('0007'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.r('0008'), pg_temp.r('0001')), (pg_temp.r('0001'), pg_temp.r('0009'));
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.r('b001'), pg_temp.r('0002'), 'Uxr p1 followed creator, three followed sharers', now() - interval '2 days'),
  (pg_temp.r('b002'), pg_temp.r('0002'), 'Uxr p2 shared 10 days after posting', now() - interval '10 days'),
  (pg_temp.r('b003'), pg_temp.r('0002'), 'Uxr p3 shared 15 days ago', now() - interval '20 days'),
  (pg_temp.r('b004'), pg_temp.r('0002'), 'Uxr p4 saved before the share', now() - interval '1 day'),
  (pg_temp.r('b005'), pg_temp.r('0002'), 'Uxr p5 commented after the share', now() - interval '1 day'),
  (pg_temp.r('b006'), pg_temp.r('0002'), 'Uxr p6 first shared by a muted member', now() - interval '1 day'),
  (pg_temp.r('b007'), pg_temp.r('0009'), 'Uxr p7 by a blocked creator', now() - interval '1 day'),
  (pg_temp.r('b008'), pg_temp.r('0001'), 'Uxr p8 the viewer''s own', now() - interval '1 day'),
  (pg_temp.r('b009'), pg_temp.r('0002'), 'Uxr p9 hidden', now() - interval '1 day'),
  (pg_temp.r('b010'), pg_temp.r('0002'), 'Uxr p10 shared by a member who blocks the viewer', now() - interval '1 day'),
  (pg_temp.r('b011'), pg_temp.r('0010'), 'Uxr p11 unfollowed creator', now() - interval '1 day'),
  (pg_temp.r('b012'), pg_temp.r('0002'), 'Uxr p12 the viewer shared first', now() - interval '1 day'),
  (pg_temp.r('b013'), pg_temp.r('0002'), 'Uxr p13 commented before the share', now() - interval '1 day');
insert into social.reposts (reposter_id, post_id, created_at) values
  (pg_temp.r('0006'), pg_temp.r('b001'), now() - interval '34 hours'),   -- U: not followed, ignored
  (pg_temp.r('0003'), pg_temp.r('b001'), now() - interval '24 hours'),   -- F1: the first followed share
  (pg_temp.r('0004'), pg_temp.r('b001'), now() - interval '12 hours'),
  (pg_temp.r('0005'), pg_temp.r('b001'), now() - interval '6 hours'),
  (pg_temp.r('0003'), pg_temp.r('b002'), now() - interval '2 hours'),
  (pg_temp.r('0003'), pg_temp.r('b003'), now() - interval '15 days'),
  (pg_temp.r('0003'), pg_temp.r('b004'), now() - interval '10 hours'),
  (pg_temp.r('0003'), pg_temp.r('b005'), now() - interval '10 hours'),
  (pg_temp.r('0007'), pg_temp.r('b006'), now() - interval '20 hours'),
  (pg_temp.r('0003'), pg_temp.r('b006'), now() - interval '10 hours'),
  (pg_temp.r('0003'), pg_temp.r('b007'), now() - interval '10 hours'),
  (pg_temp.r('0003'), pg_temp.r('b008'), now() - interval '10 hours'),
  (pg_temp.r('0003'), pg_temp.r('b009'), now() - interval '10 hours'),
  (pg_temp.r('0008'), pg_temp.r('b010'), now() - interval '5 hours'),
  (pg_temp.r('0004'), pg_temp.r('b011'), now() - interval '3 hours'),
  (pg_temp.r('0001'), pg_temp.r('b012'), now() - interval '12 hours'),
  (pg_temp.r('0003'), pg_temp.r('b012'), now() - interval '10 hours'),
  (pg_temp.r('0003'), pg_temp.r('b013'), now() - interval '10 hours');
update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.r('b009');
insert into social.saves (member_id, post_id, saved_at) values (pg_temp.r('0001'), pg_temp.r('b004'), now() - interval '11 hours');
insert into social.comments (post_id, author_id, body, created_at) values
  (pg_temp.r('b005'), pg_temp.r('0001'), 'Uxr a comment after the share', now() - interval '9 hours'),
  (pg_temp.r('b013'), pg_temp.r('0001'), 'Uxr a comment before the share', now() - interval '11 hours');

create function pg_temp.resurfaced() returns text language sql stable as $$
  select coalesce(string_agg(right(x.id::text, 4) || ':' || x.shared_by_username || '+' || x.other_sharers, ' ' order by x.n), '')
  from (select f.*, row_number() over () as n from public.app_feed_resurfaced(100) f) x
  where x.id::text like '00000000-0000-4000-8000-0ae0442a%';
$$;
grant execute on function pg_temp.resurfaced() to authenticated;
create temp table uxr_first as select created_at as at from social.reposts where reposter_id = pg_temp.r('0003') and post_id = pg_temp.r('b001');
grant select on uxr_first to authenticated;

begin;
select pg_temp.as_member(pg_temp.r('0001'));
set local role authenticated;
do $$
declare
  got text := pg_temp.resurfaced();
  r record;
begin
  -- Newest resurfacing first: p11 (3 hours), p5 (10 hours), p1 (24 hours).
  if got <> 'b011:uxr_0004+0 b005:uxr_0003+0 b001:uxr_0003+2' then
    raise exception 'FAIL: resurfacing: got % (expected p11, p5, p1)', got;
  end if;
  -- One card, the original post: its own id, creator, time and counts, resurfacing at the first followed share.
  select * into r from public.app_feed_resurfaced(100) f where f.id = pg_temp.r('b001');
  if r.author_id <> pg_temp.r('0002') or r.created_at > now() - interval '47 hours' or r.is_mine
     or r.resurfaced_at <> (select at from uxr_first)
     or r.shared_by_id <> pg_temp.r('0003') or r.shared_by_display_name <> 'Uxr 0003' then
    raise exception 'FAIL: resurfacing: the card is not the original post at the first followed share: %', r;
  end if;
  if (select count(*) from public.app_feed_resurfaced(100) f where f.id = pg_temp.r('b001')) <> 1 then
    raise exception 'FAIL: resurfacing: a duplicate card';
  end if;
  raise notice 'PASS: resurfacing: a share by someone the member follows resurfaces the original post once, at the first followed share, labelled with that sharer and the count of other followed sharers (2), even though the member follows the creator; an unfollowed creator''s post resurfaces too';
  raise notice 'PASS: resurfacing: not when shared more than 7 days after posting or more than 7 days ago, nor when the member saved, commented on or shared it before the share (a comment after it doesn''t count)';
  raise notice 'PASS: resurfacing: never the member''s own or a hidden post, a blocked creator, a sharer who blocks the member, or a muted first sharer';
end $$;
commit;
-- A later share by another followed member doesn't move it again; it only adds to the count.
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.r('0005'), pg_temp.r('b011'), now() - interval '1 hour');
begin;
select pg_temp.as_member(pg_temp.r('0001'));
set local role authenticated;
do $$
begin
  if pg_temp.resurfaced() <> 'b011:uxr_0004+1 b005:uxr_0003+0 b001:uxr_0003+2' then
    raise exception 'FAIL: resurfacing: a second share moved the card: %', pg_temp.resurfaced();
  end if;
  raise notice 'PASS: resurfacing: a second followed share never moves the card again (at most once); it adds a name to the count';
end $$;
commit;
-- Muting the creator removes it; nobody else sees the viewer's resurfacing.
insert into social.mutes (member_id, creator_id) values (pg_temp.r('0001'), pg_temp.r('0010'));
begin;
select pg_temp.as_member(pg_temp.r('0001'));
set local role authenticated;
do $$
begin
  if pg_temp.resurfaced() <> 'b005:uxr_0003+0 b001:uxr_0003+2' then
    raise exception 'FAIL: resurfacing: a muted creator''s post resurfaced: %', pg_temp.resurfaced();
  end if;
end $$;
commit;
begin;
select pg_temp.as_member(pg_temp.r('0006'));
set local role authenticated;
do $$
begin
  if pg_temp.resurfaced() <> '' then
    raise exception 'FAIL: resurfacing: a member who follows no sharer sees %', pg_temp.resurfaced();
  end if;
  raise notice 'PASS: resurfacing: muting the creator removes it; a member who follows none of the sharers sees nothing';
end $$;
commit;

-- Where the held official account exists and is set up (staging), its posts never resurface (Home leaves them out).
select (to_regclass('social.official_account') is not null) as uxr_official_table \gset
\if :uxr_official_table
select exists (select 1 from social.official_account) as uxr_official_set_up \gset
\if :uxr_official_set_up
insert into social.posts (id, author_id, body, created_at)
select pg_temp.r('b0f1'), o.user_id, 'Uxr an official announcement', now() - interval '1 day' from social.official_account o;
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.r('0003'), pg_temp.r('b0f1'), now() - interval '2 hours');
begin;
select pg_temp.as_member(pg_temp.r('0001'));
set local role authenticated;
do $$
begin
  if exists (select 1 from public.app_feed_resurfaced(100) f where f.id = pg_temp.r('b0f1')) then
    raise exception 'FAIL: resurfacing: an official post resurfaced';
  end if;
  raise notice 'PASS: resurfacing: posts by the official account never resurface';
end $$;
commit;
\endif
\endif
